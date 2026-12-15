// Install the packed CLI from a local tarball in an empty repository and npm cache.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'gatetally-pack-'));
const cwd = join(root, 'consumer');
mkdirSync(cwd);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const env = { ...process.env, npm_config_cache: join(root, 'npm-cache'),
  npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
  npm_config_update_notifier: 'false' };
const exec = (file, args, dir = cwd) => execFileSync(file, args,
  { cwd: dir, encoding: 'utf8', timeout: 60000, env }).trim();
const npm = (args, dir) => process.env.npm_execpath ?
  exec(process.execPath, [process.env.npm_execpath, ...args], dir) : exec('npm', args, dir);
try {
  const [tar] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', root], process.cwd()));
  assert.ok(tar.files.some(f => f.path === pkg.bin.gatetally && f.mode & 0o111));
  assert.ok(!tar.files.some(f => f.path.startsWith('test/') || f.path.startsWith('.github/')));
  const installed = (...args) => npm(['exec', '--offline', '--yes', '--ignore-scripts',
    '--package=' + join(root, tar.filename), '--', 'gatetally', ...args]);
  assert.equal(installed('--version'), pkg.version);
  exec('git', ['init', '-qb', 'main']);
  installed('init', '--run', 'node --version');
  const cli = (...args) => exec(process.execPath, ['tools/gatetally.mjs', ...args]);
  assert.equal(cli('--version'), pkg.version);
  const commit = () => {
    exec('git', ['add', '-A']);
    exec('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Sample']);
  };
  commit();
  writeFileSync(join(cwd, 'main.js'), 'export const id = 1;\n');
  commit();
  cli('check');
  cli('doctor', '--strict');
  assert.deepEqual(JSON.parse(cli('plan', '--base', 'HEAD^', '--json')).scheduled, ['tests']);
  cli('report');
  assert.match(readFileSync(join(cwd, 'gatetally-report.html'), 'utf8'), /1 of 1 possible test jobs/);
  console.log(`Verified ${tar.filename} in an offline npm cache and a fresh Git repository.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
