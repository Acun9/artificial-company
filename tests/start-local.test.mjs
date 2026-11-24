import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
  writeFileSync(join(sibling, 'db-password'), '   ');
  assert.match(start(sibling), /The local PostgreSQL password file is empty/);
});

test('office data commands check archive paths and target names before connecting', { skip: process.platform !== 'win32' }, t => {
  const fixture = mkdtempSync(join(tmpdir(), 'ac-office-data-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const script = new URL('../scripts/office-data.ps1', import.meta.url);
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const dataRoot = join(fixture, 'offline-office');
  function run(action, archive, database) {
    const result = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      join(import.meta.dirname, '..', 'scripts', 'office-data.ps1'),
      '-Action', action, '-Archive', archive, '-Database', database, '-DataRoot', dataRoot, '-DbPort', '65421'],
    { encoding: 'utf8', timeout: 30_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  }

  const archive = join(fixture, 'office.dump');
  assert.match(run('Restore', archive, 'postgres'), /Restore requires a new database name/);
  assert.match(run('Restore', archive, 'restored_office'), /Choose an existing archive file/);
  copyFileSync(script, archive);
  assert.match(run('Backup', archive, 'postgres'), /Choose an unused archive filename/);
  assert.equal(existsSync(dataRoot), false);
  mkdirSync(dataRoot);
  const freshArchive = join(fixture, 'fresh.dump');
  assert.match(run('Backup', freshArchive, 'postgres'), /Start the local office with the selected DataRoot first/);
  writeFileSync(join(dataRoot, 'db-password'), '   ');
  assert.match(run('Backup', freshArchive, 'postgres'), /The local PostgreSQL password file is empty/);
  assert.equal(existsSync(freshArchive), false);
});
