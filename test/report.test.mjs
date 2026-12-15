import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sandbox } from './helpers.mjs';

function fixture(t) {
  const x = sandbox(t);
  assert.equal(x.run(['init', '--run', 'echo setup']).status, 0);
  x.put('gatetally.json', JSON.stringify({ mode: 'observe', ignore: ['docs/'], jobs: [
    { id: 'api', run: 'echo NEVER_DISPLAY_COMMAND', paths: ['src/'] },
    { id: 'web', run: 'make web', paths: ['web/'] },
  ] }));
  assert.equal(x.run(['sync']).status, 0);
  x.commit('initialize');
  x.put('docs/private.md');
  x.commit('NEVER_DISPLAY_COMMIT');
  x.put('src/private.js');
  x.commit();
  x.put('private-file', 'NEVER_DISPLAY_CONTENT');
  x.commit();
  return x;
}

test('offline reports show exact test counts without paths, subjects or commands', t => {
  const x = fixture(t);
  const r = x.run(['report']);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(x.path('gatetally-report.html'), 'utf8');
  assert.match(html, /3 of 6 possible test jobs/);
  assert.match(html, /Observation mode still runs every suite/);
  assert.match(html, /50%/);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /private|NEVER_DISPLAY|<script|http[s]?:|<iframe/i);
  for (const type of ['full', 'partial', 'none']) {
    assert.ok(html.includes('<details class="' + type + '">'));
    assert.ok(html.includes('id="' + type + '"'));
  }
  assert.equal((html.match(/<details/g) ?? []).length, 3);
  assert.equal(x.run(['report']).status, 2);
  assert.equal(readFileSync(x.path('gatetally-report.html'), 'utf8'), html);
});

test('reports respect sample limits and reject drift, unsafe targets and empty history', t => {
  const x = fixture(t);
  assert.equal(x.run(['report', '--out', 'result.html', '--last', '1']).status, 0);
  const html = readFileSync(x.path('result.html'), 'utf8');
  assert.match(html, /2 of 2 possible test jobs/);
  assert.match(html, /No commits match this filter/);
  assert.equal(x.run(['report', '--out', 'file.js']).status, 2);
  x.put('.github/workflows/gatetally.yml', 'different');
  assert.equal(x.run(['report']).status, 2);
  const empty = sandbox(t);
  empty.run(['init', '--run', 'make']);
  empty.commit();
  assert.equal(empty.run(['report']).status, 2);
});
