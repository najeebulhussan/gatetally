import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { render, verify } from '../tools/gatetally.mjs';
import { sandbox } from './helpers.mjs';

const jobs = [
  { id: 'api', paths: ['src/'], run: 'make api' },
  { id: 'web', paths: ['web/'], run: 'make web' },
];
const ids = jobs.map(j => j.id);
const workflow = '.github/workflows/gatetally.yml';
const results = (selected, api = 'success', web = 'skipped') => ({
  plan: { result: 'success', outputs: { selected: JSON.stringify(selected) } },
  test_api: { result: api }, test_web: { result: web },
});

test('all 100 selection and result combinations match the strict truth table', () => {
  const outcomes = ['success', 'skipped', 'failure', 'cancelled', 'missing'];
  for (const selected of [[], ['api'], ['web'], ids]) {
    for (const api of outcomes) for (const web of outcomes) {
      const expected = api === (selected.includes('api') ? 'success' : 'skipped') &&
        web === (selected.includes('web') ? 'success' : 'skipped');
      assert.equal(verify(ids, results(selected, api, web)).ok, expected);
    }
  }
});

test('no missing job, duplicate id, missing plan or parser error can pass', () => {
  for (const selected of [['api', 'api'], ['unknown'], null, 'api', 0, {}]) {
    assert.equal(verify(ids, results(selected)).ok, false);
  }
  for (const plan of [null, { result: 'success' }, { result: 'success', outputs: { selected: '[' } },
    { result: 'failure', outputs: { selected: '["api"]' } },
    { result: 'skipped', outputs: { selected: '["api"]' } }]) {
    assert.equal(verify(ids, { ...results(['api']), plan }).ok, false);
  }
  const needs = results(['api']);
  delete needs.test_web;
  assert.equal(verify(ids, needs).ok, false);
});

test('the final job always depends on every suite, without a checkout', () => {
  const yaml = render({ jobs });
  assert.match(yaml, /  pull_request:\n/);
  assert.match(yaml, /  merge_group:\n/);
  assert.doesNotMatch(yaml, /pull_request_target|paths:|paths-ignore:|continue-on-error:|  push:/);
  assert.equal(yaml.match(/uses: actions\/checkout@[a-f0-9]{40}/g).length, 3);
  assert.equal(yaml.match(/persist-credentials: false/g).length, 3);
  assert.match(yaml, /fetch-depth: 0/);
  const gate = yaml.split('\n  gate:\n')[1];
  assert.match(gate, /needs: \[plan, test_api, test_web\]/);
  assert.match(gate, /always\(\)/);
  assert.match(gate, /permissions: \{\}/);
  assert.doesNotMatch(gate, /uses:|checkout/);
});

test('execute the generated gate exactly as emitted in Bash', { skip: process.platform === 'win32' }, t => {
  const x = sandbox(t);
  const script = render({ jobs }).split('        run: |\n').at(-1).replace(/^ {10}/gm, '');
  for (const [needs, status] of [
    [results([],'skipped'), 0], [results(['api']), 0], [results(ids, 'success', 'success'), 0],
    [results(['api'], 'skipped'), 1], [results(['web'], 'skipped', 'cancelled'), 1],
    [results(['api'], 'failure'), 1], [{}, 1],
  ]) {
    x.put('summary', '');
    const r = spawnSync('bash', ['-e', '-o', 'pipefail'], {
      input: script, cwd: x.root, encoding: 'utf8',
      env: { ...process.env, RESULTS: JSON.stringify(needs), GITHUB_STEP_SUMMARY: x.path('summary') },
    });
    assert.equal(r.status, status, r.stderr);
    assert.match(readFileSync(x.path('summary'), 'utf8'), status ? /BLOCK/ : /PASS/);
  }
});

test('init vendors a working tool without executing configured test commands', t => {
  const x = sandbox(t);
  const args = ['init', '--run', 'echo test > unexpected'];
  assert.equal(x.run(args).status, 0);
  assert.ok(existsSync(x.path(workflow)));
  assert.equal(x.run(args).status, 2);
  const installed = x.path('tools/gatetally.mjs');
  assert.match(execFileSync(process.execPath, [installed, 'check'], { cwd: x.root, encoding: 'utf8' }),
    /matches/);
  assert.equal(x.run(['plan', '--file', 'a']).status, 0);
  assert.equal(existsSync(x.path('unexpected')), false);
});

test('check catches drift including changes to paths alone', t => {
  const x = sandbox(t);
  x.put('gatetally.json', JSON.stringify({ jobs }));
  assert.equal(x.run(['sync']).status, 0);
  const yml = readFileSync(x.path(workflow), 'utf8');
  assert.equal(x.run(['sync']).status, 0);
  assert.equal(readFileSync(x.path(workflow), 'utf8'), yml);
  assert.equal(x.run(['check']).status, 0);
  x.put('gatetally.json', JSON.stringify({ jobs, ignore: ['docs/'] }));
  assert.equal(x.run(['check']).status, 2);
  assert.match(x.run(['ci-plan']).stderr, /stale/);
  assert.equal(x.run(['sync']).status, 0);
  assert.equal(x.run(['check']).status, 0);
  x.put(workflow, 'name: unrelated\n');
  assert.equal(x.run(['sync']).status, 2);
  assert.equal(readFileSync(x.path(workflow), 'utf8'), 'name: unrelated\n');
});

test('demo is standalone and demonstrates both verdicts', t => {
  const x = sandbox(t);
  const r = x.run(['demo']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4182 changed/);
  assert.match(r.stdout, /BLOCK[\s\S]+PASS/);
});
