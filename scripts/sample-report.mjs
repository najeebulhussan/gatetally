// Exercise report generation against an isolated Git history. Nothing is committed to the caller's repo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'gatetally-example-'));
const env = { ...process.env, GIT_AUTHOR_DATE: '2026-01-10T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-10T00:00:00Z' };
const run = (program, args) => execFileSync(program, args, { cwd: root, env, encoding: 'utf8' });
const git = (...args) => run('git', args);
const tool = (...args) => run(process.execPath, [resolve('tools/gatetally.mjs'), ...args]);
function put(file, data) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), data);
}
const policy = JSON.parse(readFileSync('examples/monorepo.json', 'utf8'));
policy.mode = 'observe';
policy.cases = [
  { name: 'API edit', files: ['services/api/index.js'], expect: ['api', 'integration'] },
  { name: 'Web edit', files: ['apps/web/app.js'], expect: ['web'] },
  { name: 'Guide', files: ['docs/index.md'], expect: [] },
];
const paths = ['services/api/index.js', 'apps/web/app.js', 'tests/integration/suite.js',
  'packages/contracts/model.json', 'docs/index.md', 'Makefile', 'infra/config.json', 'README.md', 'package-lock.json'];
try {
  git('init', '-q', '-b', 'main');
  tool('init', '--run', 'make test');
  put('gatetally.json', JSON.stringify(policy));
  tool('sync');
  paths.forEach(file => put(file, 'initial\n'));
  const sequence = [[], [0], [1], [3], [4], [1, 2], [1], [6], [2], [1, 4], [7], [0, 1], [0]];
  sequence.forEach((changes, i) => {
    for (const n of changes) put(paths[n], 'Revision ' + i + '\n');
    git('add', '-A');
    git('-c', 'user.name=GateTally Example', '-c', 'user.email=sample@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Example ' + i);
  });
  tool('doctor', '--strict');
  tool('report');
  const report = readFileSync(join(root, 'gatetally-report.html'), 'utf8')
    .replace('class="meta">observe', 'class="meta">Sample history · observe');
  writeFileSync('gatetally-report.html', report, { flag: 'wx' });
  console.log('Created gatetally-report.html from 12 synthetic comparisons.');
} finally {
  rmSync(root, { recursive: true, force: true });
}
