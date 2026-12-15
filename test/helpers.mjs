import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const cli = fileURLToPath(new URL('../tools/gatetally.mjs', import.meta.url));
export function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'gatetally-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = file => join(root, file);
  function put(file, content = 'content\n') {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), content);
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  function commit(message = 'fixture') {
    git('add', '-A');
    git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  }
  const run = (args, env = {}) => spawnSync(process.execPath, [cli, ...args], {
    cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 30000,
  });
  git('init', '-q', '-b', 'main');
  return { root, path, put, git, commit, run };
}
