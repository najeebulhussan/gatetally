import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sandbox, cli } from './helpers.mjs';

function project(t) {
  const x = sandbox(t);
  copyFileSync(new URL('../examples/monorepo.json', import.meta.url), x.path('gatetally.json'));
  x.put('services/api/a.js');
  x.put('tests/integration/old.txt', 'remove');
  const base = x.commit();
  const compare = (...flags) => {
    const result = x.run(['plan', '--json', '--base', base, ...flags]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { ...x, base, compare };
}

test('real Git diff inspects all 4,182 paths including the final service file', t => {
  const x = project(t);
  for (let i = 0; i < 4181; i++) x.put('docs/page-' + i + '.md');
  x.put('services/api/billing.js');
  x.commit();
  const result = x.compare();
  assert.equal(result.changed, 4182);
  assert.equal(result.ignored, 4181);
  assert.equal(result.jobs[1].file, 'services/api/billing.js');
  assert.deepEqual(result.selected, ['api', 'integration']);
});

test('renames cover both owners and deletions are visible', t => {
  const x = project(t);
  x.put('apps/web/.keep');
  renameSync(x.path('services/api/a.js'), x.path('apps/web/moved.js'));
  rmSync(x.path('tests/integration/old.txt'));
  x.commit();
  const result = x.compare();
  assert.deepEqual(result.selected, ['api', 'web', 'integration']);
  assert.equal(result.jobs[1].file, 'services/api/a.js');
  assert.equal(result.jobs[3].file, 'tests/integration/old.txt');
});

test('NUL delimiting preserves unusual names and prevents log commands', { skip: process.platform === 'win32' }, t => {
  const x = project(t);
  const path = 'apps/web/a b\\雪\n::warning::no.txt';
  x.put(path);
  x.commit();
  assert.equal(x.compare().jobs[2].file, path);
  const output = x.run(['plan', '--base', x.base]).stdout;
  assert.doesNotMatch(output, /\n::warning/);
});

test('diverged topic ignores base-only changes for PRs, direct diff includes them', t => {
  const x = project(t);
  x.git('checkout', '-qb', 'topic');
  x.put('apps/web/app.js');
  const topic = x.commit();
  x.git('checkout', '-q', 'main');
  x.put('services/api/main.js');
  x.commit();
  const run = (...args) => JSON.parse(x.run(['plan', '--json', '--base', 'main', '--head', topic, ...args]).stdout);
  assert.deepEqual(run().selected, ['web']);
  assert.deepEqual(run('--direct').selected, ['api', 'web', 'integration']);
});

test('missing base and shallow clones fall back to all jobs', t => {
  const x = project(t);
  assert.equal(x.compare('--head', 'missing').selected.length, 4);
  const clone = sandbox(t);
  x.put('docs/a');
  x.commit();
  clone.git('clone', '-q', '--depth=1', pathToFileURL(x.root).href, 'shallow');
  const shallow = JSON.parse(execFileSync(process.execPath, [cli, 'plan', '--base', 'HEAD', '--json'],
    { cwd: clone.path('shallow'), encoding: 'utf8' }));
  assert.equal(shallow.full.why, 'shallow history');
  assert.equal(shallow.selected.length, 4);
});

test('unmodified committed trees produce no changed paths', t => {
  const x = project(t);
  x.put('apps/web/untracked');
  assert.deepEqual(x.compare().selected, []);
});

test('CI reads PR, queue and push events, and writes only trusted identifiers', t => {
  const x = project(t);
  x.put('apps/web/a.js');
  const head = x.commit();
  assert.equal(x.run(['sync']).status, 0);
  function event(name, payload) {
    x.put('event.json', JSON.stringify(payload));
    x.put('out', '');
    x.put('summary', '');
    const r = x.run(['ci-plan'], { GITHUB_EVENT_NAME: name, GITHUB_SHA: head,
      GITHUB_EVENT_PATH: x.path('event.json'), GITHUB_OUTPUT: x.path('out'),
      GITHUB_STEP_SUMMARY: x.path('summary') });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(readFileSync(x.path('summary'), 'utf8'), /apps\/web/);
    return readFileSync(x.path('out'), 'utf8');
  }
  assert.equal(event('pull_request', { pull_request: { base: { sha: x.base }, head: { sha: head } } }),
    'selected=["web"]\n');
  assert.equal(event('merge_group', { merge_group: { base_sha: x.base, head_sha: head } }),
    'selected=["web"]\n');
  assert.equal(event('push', { before: x.base, after: head }), 'selected=["web"]\n');
  for (const [name, payload] of [['workflow_dispatch', {}], ['pull_request', {}],
    ['push', { before: '0'.repeat(40), after: head }], ['push', { before: x.base, after: x.base }]]) {
    assert.equal(event(name, payload), 'selected=["contracts","api","web","integration"]\n');
  }
});

test('replay evaluates current rules on first-parent commits without checking anything out', t => {
  const x = project(t);
  x.put('docs/one.md');
  x.commit();
  x.git('checkout', '-qb', 'feature');
  x.put('apps/web/view.ts');
  x.commit();
  x.git('checkout', '-q', 'main');
  x.git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', 'merge', '--no-ff', 'feature', '-qm', 'Merge fixture');
  x.put('services/api/route.js');
  const sha = x.commit();
  x.put('not-committed', 'keep me');
  const r = x.run(['replay', '--last', '20', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const summary = JSON.parse(r.stdout);
  assert.deepEqual(summary.rows.map(row => row.selected), [['api', 'integration'], ['web'], []]);
  assert.equal(summary.comparisons, 3);
  assert.equal(summary.scheduled, 3);
  assert.equal(summary.skipped, 9);
  assert.equal(summary.potential, 12);
  assert.equal(x.git('rev-parse', 'HEAD'), sha);
  assert.equal(readFileSync(x.path('not-committed'), 'utf8'), 'keep me');
  assert.match(x.run(['replay', '--last', '1']).stdout, /2\/4 test jobs selected/);
});

test('replay explains a full run and rejects misleading sample sizes', t => {
  const x = project(t);
  assert.equal(x.run(['replay']).status, 2);
  x.put('new-service/module');
  x.commit();
  assert.match(x.run(['replay']).stdout, /unmapped path "new-service\/module"/);
  for (const size of ['0', '1.5', 'NaN', '501']) {
    assert.equal(x.run(['replay', '--last', size]).status, 2);
  }
});
