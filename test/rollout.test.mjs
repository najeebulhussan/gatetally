import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, symlinkSync } from 'node:fs';
import { coverage, plan, render, testPolicy, validate, verify } from '../tools/gatetally.mjs';
import { sandbox } from './helpers.mjs';

const jobs = [
  { id: 'api', paths: ['api/'], affects: ['integration'], run: 'make api' },
  { id: 'integration', paths: ['integration/'], run: 'make integration' },
];
const ids = jobs.map(j => j.id);
const policy = { mode: 'observe', jobs, ignore: ['docs/'], cases: [
  { name: 'Docs only', files: ['docs/one.md'], expect: [] },
  { name: 'API update', files: ['api/server'], expect: ['integration', 'api'] },
] };

test('observation runs everything while cases enforce exact proposed sets', () => {
  const r = plan(policy, { files: ['docs/home'] });
  assert.deepEqual(r.selected, []);
  assert.deepEqual(r.scheduled, ids);
  assert.deepEqual(plan({ ...policy, mode: 'enforce' }, { files: ['docs/home'] }).scheduled, []);
  assert.ok(testPolicy(policy).every(c => c.ok));
  const p = structuredClone(policy);
  delete p.jobs[0].affects;
  assert.deepEqual(testPolicy(p)[1].missing, ['integration']);
  delete p.ignore;
  assert.deepEqual(testPolicy(p)[0].extra, ids);
});

test('invalid modes, duplicate examples and unknown references fail validation', () => {
  for (const patch of [
    { mode: 'enabled' }, { mode: null }, { cases: {} }, { cases: [...policy.cases, policy.cases[0]] },
    ...[{ expect: ['missing'] }, { files: ['docs/'] }, { name: '::bad' },
      { expect: ['api', 'api'] }, { expected: [] }, { files: ['../skip'] }]
      .map(c => ({ cases: [{ ...policy.cases[0], ...c }] })),
  ]) assert.throws(() => validate({ ...policy, ...patch }));
});

test('observation detects a failure that enforcement would have skipped', () => {
  const needs = { plan: { result: 'success', outputs: { selected: JSON.stringify(ids), proposed: '[]' } },
    test_api: { result: 'failure' }, test_integration: { result: 'success' } };
  const v = verify(ids, needs, [], true);
  assert.equal(v.ok, false);
  assert.match(v.issues.join(' '), /missed a failure in api/);
  needs.test_api.result = 'success';
  assert.equal(verify(ids, needs, [], true).ok, true);
  needs.plan.outputs.selected = '[]';
  needs.test_api.result = needs.test_integration.result = 'skipped';
  assert.equal(verify(ids, needs, [], true).ok, false);
  assert.equal(verify(ids, needs, ['api']).ok, false);
  needs.plan.outputs.selected = JSON.stringify(ids);
  delete needs.plan.outputs.proposed;
  assert.match(verify(ids, needs, [], true).issues[0], /malformed/);
});

test('CI observation writes both output lists and the generated gate checks real exit codes',
  { skip: process.platform === 'win32' }, t => {
    const x = sandbox(t);
    x.put('gatetally.json', JSON.stringify(policy));
    const before = x.commit();
    x.put('docs/intro');
    const after = x.commit();
    assert.equal(x.run(['sync']).status, 0);
    x.put('event', JSON.stringify({ before, after }));
    const r = x.run(['ci-plan'], { GITHUB_EVENT_NAME: 'push', GITHUB_SHA: after,
      GITHUB_EVENT_PATH: x.path('event'), GITHUB_OUTPUT: x.path('out'), GITHUB_STEP_SUMMARY: x.path('summary') });
    assert.equal(r.status, 0, r.stderr);
    const outputs = Object.fromEntries(readFileSync(x.path('out'), 'utf8').trim().split('\n').map(s => s.split('=')));
    assert.deepEqual(outputs, { selected: '["api","integration"]', proposed: '[]' });
    assert.match(r.stdout, /Observation mode/);
    const yaml = render(policy);
    assert.match(yaml, /proposed: \${{ steps.choose.outputs.proposed }}/);
    const script = yaml.split('        run: |\n').at(-1).replace(/^ {10}/gm, '');
    for (const status of ['failure', 'success', 'skipped']) {
      const needs = { plan: { result: 'success', outputs },
        test_api: { result: status }, test_integration: { result: 'success' } };
      const result = spawnSync('bash', ['-e'], { input: script, cwd: x.root, encoding: 'utf8',
        env: { ...process.env, RESULTS: JSON.stringify(needs), GITHUB_STEP_SUMMARY: x.path('summary') } });
      assert.equal(result.status, status === 'success' ? 0 : 1, result.stderr);
      if (status === 'failure') assert.match(result.stdout, /missed a failure in api/);
    }
  });

test('doctor reports unused rules, overlap precedence and unclassified files', () => {
  const result = coverage({ ...policy, shared: ['api/shared/'], ignore: ['docs/', 'api/', 'old/'] },
    ['docs/a', 'api/shared/data', 'api/server', 'unknown', 'gatetally.json']);
  assert.deepEqual(result.counts, { owned: 1, ignored: 1, shared: 2, unmapped: 1 });
  assert.deepEqual(result.byJob, { api: 1, integration: 0 });
  assert.deepEqual(result.examples, ['unknown']);
  assert.deepEqual(result.unused.map(r => r.path), ['integration/', 'api/', 'old/']);
});

test('doctor exits nonzero on drift or broken cases and makes warnings optional', t => {
  const x = sandbox(t);
  assert.equal(x.run(['init', '--run', 'echo hello']).status, 0);
  assert.equal(JSON.parse(readFileSync(x.path('gatetally.json'))).mode, 'observe');
  x.put('gatetally.json', JSON.stringify(policy));
  x.put('api/x');
  x.put('integration/y');
  x.put('docs/test');
  assert.equal(x.run(['sync']).status, 0);
  x.commit();
  assert.equal(x.run(['doctor', '--strict']).status, 0);
  x.put('new/file');
  x.git('add', 'new');
  assert.equal(x.run(['doctor']).status, 0);
  assert.equal(x.run(['doctor', '--strict']).status, 1);
  const bad = structuredClone(policy);
  delete bad.jobs[0].affects;
  x.put('gatetally.json', JSON.stringify(bad));
  const result = x.run(['doctor', '--json']);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).issues.map(i => i.code), ['GT001', 'GT003', 'GT102']);
  for (const command of ['check', 'sync', 'ci-plan']) {
    const r = x.run([command]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Missing \[integration\]/);
  }
});

test('plan --staged reads only the index and rejects ambiguous inputs', t => {
  const x = sandbox(t);
  x.put('gatetally.json', JSON.stringify(policy));
  x.put('api/service');
  x.commit();
  x.put('integration/test');
  x.git('add', 'integration');
  x.put('api/service', 'not staged');
  const result = JSON.parse(x.run(['plan', '--staged', '--json']).stdout);
  assert.deepEqual(result.selected, ['integration']);
  assert.deepEqual(result.scheduled, ids);
  assert.equal(x.run(['plan', '--staged', '--file', 'a']).status, 2);
});

test('init and sync reject symlinked output directories', { skip: process.platform === 'win32' }, t => {
  const x = sandbox(t);
  const other = sandbox(t);
  symlinkSync(other.root, x.path('.github'));
  assert.equal(x.run(['init', '--run', 'make']).status, 2);
  assert.ok(!existsSync(x.path('gatetally.json')));
  x.put('gatetally.json', JSON.stringify(policy));
  assert.equal(x.run(['sync']).status, 2);
  assert.ok(!existsSync(other.path('workflows')));
});

test('a target branch rename selects both owners and a wrong checkout runs all jobs', t => {
  const x = sandbox(t);
  x.put('api/a', 'one\ntwo\nthree\nfour\nfive\n');
  const mergedPolicy = { jobs: [
    { id: 'old', paths: ['api/'], run: 'make old' },
    { id: 'new', paths: ['web/'], run: 'make new' },
    { id: 'other', paths: ['misc/'], run: 'make other' },
  ] };
  x.put('gatetally.json', JSON.stringify(mergedPolicy));
  x.commit();
  x.git('checkout', '-qb', 'topic');
  x.put('api/a', 'ONE\ntwo\nthree\nfour\nfive\n');
  const head = x.commit();
  x.git('checkout', '-q', 'main');
  x.put('web/.keep');
  renameSync(x.path('api/a'), x.path('web/a'));
  const base = x.commit();
  x.git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', 'merge', '--no-ff', 'topic', '-qm', 'Test PR');
  const merge = x.git('rev-parse', 'HEAD');
  assert.equal(x.run(['sync']).status, 0);
  function run(sha, target) {
    x.put('event', JSON.stringify({ pull_request: { base: { sha: target }, head: { sha: head } } }));
    x.put('out', '');
    const r = x.run(['ci-plan'], { GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: sha,
      GITHUB_EVENT_PATH: x.path('event'), GITHUB_OUTPUT: x.path('out'), GITHUB_STEP_SUMMARY: x.path('note') });
    assert.equal(r.status, 0, r.stderr);
    return readFileSync(x.path('out'), 'utf8').trim();
  }
  assert.equal(run(merge, base), 'selected=["old","new"]');
  assert.equal(run(head, base), 'selected=["old","new","other"]');
  assert.equal(run(merge, head), 'selected=["old","new","other"]');
});

test('doctor catches a different vendored CLI and exposes actionable installation warnings', t => {
  const x = sandbox(t);
  const init = x.run(['init', '--mode', 'enforce', '--run', 'make test']);
  assert.equal(init.status, 0, init.stderr);
  const observe = JSON.parse(x.run(['doctor', '--json']).stdout);
  assert.equal(observe.mode, 'enforce');
  assert.deepEqual(observe.issues.map(issue => issue.code), ['GT101', 'GT101', 'GT101']);
  x.commit();
  x.put('tools/gatetally.mjs', 'throw new Error("this copy must not be executed")');
  const r = x.run(['doctor', '--json']);
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).issues.map(issue => issue.code), ['GT002']);
});

test('workflow pins always jobs even when handed a valid but incomplete selection',
  { skip: process.platform === 'win32' }, t => {
    const x = sandbox(t);
    const yaml = render({ jobs: [{ id: 'audit', always: true, run: 'make audit' }] });
    const script = yaml.split('        run: |\n').at(-1).replace(/^ {10}/gm, '');
    const needs = { plan: { result: 'success', outputs: { selected: '[]' } },
      test_audit: { result: 'skipped' } };
    const result = spawnSync('bash', ['-e'], { input: script, cwd: x.root, encoding: 'utf8',
      env: { ...process.env, RESULTS: JSON.stringify(needs), GITHUB_STEP_SUMMARY: x.path('summary') } });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /unconditional job was omitted/);
  });
