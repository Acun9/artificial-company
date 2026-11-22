import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

test('the Windows launcher keeps data outside the project directory', { skip: process.platform !== 'win32' }, t => {
  const fixture = mkdtempSync(join(tmpdir(), 'ac-data-root-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const project = join(fixture, 'Office Project');
  mkdirSync(join(project, 'scripts'), { recursive: true });
  for (const file of ['start-local.ps1', 'check-data-root.mjs', 'postgres-local.ps1']) {
    copyFileSync(new URL('../scripts/' + file, import.meta.url), join(project, 'scripts', file));
  }
  const alias = join(fixture, 'alias');
  symlinkSync(project, alias, 'junction');

  // Restrict PATH so the launcher stops before building or starting a database.
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path') delete env[key];
  }
  env.Path = dirname(process.execPath);
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  function start(dataRoot) {
    const result = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      join(project, 'scripts', 'start-local.ps1'), '-DataRoot', dataRoot],
    { cwd: project, env, encoding: 'utf8', timeout: 30_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  }

  for (const path of [project, project + '\\', '.\\data\\nested', join(project.toUpperCase(), 'new'),
    join(alias, 'data', 'nested')]) {
    const output = start(path);
    assert.deepEqual(readdirSync(project), ['scripts'], path);
    assert.match(output, /DataRoot must be outside the project directory/);
  }
  const sibling = project + '-data';
  start(sibling + '\\');
  assert.ok(existsSync(join(sibling, 'instance.lock')));
});
