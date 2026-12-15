import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePolicy, plan, validate } from '../tools/gatetally.mjs';

function example() {
  return parsePolicy(readFileSync(new URL('../examples/monorepo.json', import.meta.url), 'utf8'));
}
const all = ['contracts', 'api', 'web', 'integration'];
const selection = (...files) => plan(example(), { files }).selected;

test('one change selects direct and transitive dependents', () => {
  assert.deepEqual(selection('packages/contracts/a.ts'), all);
  assert.deepEqual(selection('services/api/app.js'), ['api', 'integration']);
  assert.deepEqual(selection('apps/web/main.js', 'README.md'), ['web']);
});

test('overlapping owners are unioned and cycles terminate', () => {
  const p = example();
  p.jobs[2].paths.push('services/api/v2/');
  p.jobs[3].affects = ['api'];
  const r = plan(p, { files: ['services/api/v2/x'] });
  assert.deepEqual(r.selected, ['api', 'web', 'integration']);
  assert.equal(r.jobs[3].why, 'affected by api');
});

test('explicitly ignored files can select zero jobs', () => {
  assert.deepEqual(selection('README.md', 'docs/intro.md'), []);
  assert.deepEqual(selection(), []);
});

test('a new or similarly named directory triggers the full suite', () => {
  assert.deepEqual(selection('services/api2/x'), all);
  assert.deepEqual(selection('apps/web/ui.js', 'new-root/file'), all);
  assert.deepEqual(selection('DOCS/guide.md'), all);
  assert.deepEqual(selection('README.md.old'), all);
});

test('CI and shared files always win over ignore rules', () => {
  const p = example();
  p.ignore.push('infra/', '.github/', 'gatetally.json', 'tools/', 'apps/');
  for (const file of ['infra/main.tf', '.github/workflows/ci.yml', 'gatetally.json',
    'tools/gatetally.mjs', '.github/actions/internal/action.yml']) {
    assert.deepEqual(plan(p, { files: [file] }).selected, all);
  }
  assert.deepEqual(plan(p, { files: ['apps/web/a'] }).selected, ['web']);
});

test('always jobs run even for an empty comparison', () => {
  const p = example();
  p.jobs[1].always = true;
  assert.deepEqual(plan(p, { files: [] }).selected, ['api', 'integration']);
});

test('incomplete comparisons run everything and report an unknown count', () => {
  const r = plan(example(), { files: [], fallback: 'missing history' });
  assert.deepEqual(r.selected, all);
  assert.equal(r.changed, null);
});

test('duplicate JSON keys, even escaped, are rejected', () => {
  assert.throws(() => parsePolicy('{"jobs": [], "jo\\u0062s": []}'), /Duplicate/);
  assert.throws(() => parsePolicy('{"jobs": [{"id":"a","id":"b"}]}'), /Duplicate/);
  const p = example();
  p.jobs[0].run = 'echo "a:b" && echo \'{ "x": 1 }\'';
  assert.deepEqual(parsePolicy(JSON.stringify(p)), p);
});

test('policy typos cannot silently disable a rule', () => {
  for (const patch of [
    { paths: ['src/**'] }, { paths: ['../src'] }, { paths: ['/etc/'] }, { paths: [''] },
    { paths: ['!src/'] }, { paths: ['a\\b'] }, { paths: [] }, { paths: 'a' },
    { id: 'api' }, { id: 'x: y' }, { id: 'A' }, { always: 'false' },
    { affects: ['typo'] }, { affect: [] }, { run: '' }, { run: 'echo ${{ secrets.X }}' },
  ]) {
    const p = example();
    Object.assign(p.jobs[0], patch);
    assert.throws(() => validate(p), JSON.stringify(patch));
  }
  for (const patch of [{ jobs: [] }, { ignored: [] }, { push: 'main*' }, { shared: null }]) {
    assert.throws(() => validate({ ...example(), ...patch }));
  }
});
