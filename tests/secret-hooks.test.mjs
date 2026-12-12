import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const install = resolve('scripts/install-secret-hooks.mjs');
const marker = randomBytes(16).toString('hex');
const token = ['ghp', randomBytes(18).toString('hex')].join('_');
const env = {
  ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_AUTHOR_NAME: 'Local fixture', GIT_AUTHOR_EMAIL: 'fixture@example.org',
  GIT_COMMITTER_NAME: 'Local fixture', GIT_COMMITTER_EMAIL: 'fixture@example.org',
};
for (const key of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete env[key];

function run(cwd, command, ...args) {
  const result = spawnSync(command, args, {cwd, env, encoding:'utf8', windowsHide:true});
  assert.ifError(result.error);
  const output = result.stdout + result.stderr;
  assert.ok(!output.includes(marker) && !output.includes(token), 'hook output disclosed a value');
  return {status:result.status, output};
}

function ok(result) {
  assert.equal(result.status, 0, result.output);
  return result.output.trim();
}

function blocked(result, reason = / at .*:\d+|Sensitive file/) {
  assert.notEqual(result.status, 0, 'Git accepted a synthetic credential');
  assert.match(result.output, /secret check.*blocked/i);
  assert.match(result.output, reason);
}

// Every remote lives inside the disposable fixture.
function fixture(t) {
  const base = realpathSync(tmpdir());
  const dir = mkdtempSync(join(base, 'ac-hooks iş-'));
  t.after(() => {
    assert.equal(dirname(realpathSync(dir)), base);
    assert.equal(realpathSync(dir), dir);
    rmSync(dir, {recursive:true, force:true, maxRetries:3});
  });
  const git = (...args) => run(dir, 'git', ...args);
  const setup = () => run(process.cwd(), process.execPath, install, dir);
  const write = (file, body) => writeFileSync(join(dir, file), body);
  const stage = (file, body) => {
    write(file, body);
    ok(git('add', '--', file));
  };
  ok(git('init', '--quiet', '--template=', '--initial-branch=main'));
  ok(setup());
  return {dir, git, setup, write, stage};
}

test('the installer accepts a Windows short path for the root and rejects a subdirectory', t => {
  const {dir} = fixture(t);
  const short = ok(run(dir, 'powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; (New-Object -ComObject Scripting.FileSystemObject).GetFolder((Get-Location).Path).ShortPath'));
  const setup = path => run(process.cwd(), process.execPath, install, path);
  ok(setup(short));
  const nested = mkdtempSync(join(dir, 'nested-'));
  assert.notEqual(setup(nested).status, 0);
});

test('commit checks the index and message without printing values or blocking placeholders', t => {
  const {git, stage, write} = fixture(t);
  stage('safe file.txt', 'credential ' + token);
  write('safe file.txt', 'clean working copy');
  blocked(git('commit', '-m', 'First commit'));
  const safe = 'API_KEY=$' + '{AC_API_KEY}\nDB_PASSWORD=<replace-me>\n';
  stage('safe file.txt', safe);
  write('safe file.txt', 'credential ' + token);
  blocked(git('commit', '-m', 'Message ' + token));
  ok(git('commit', '-m', 'Read values from environment variables'));
  assert.equal(ok(git('show', 'HEAD:safe file.txt')), safe.trim());
});

test('blocks sensitive filenames, literal credentials and database URLs in ordinary text', t => {
  const {git, stage} = fixture(t);
  for (const body of [
    'DB_PASSWORD=Kisa' + marker.slice(0, 3), JSON.stringify({username: marker.slice(0, 7)}),
    'const apiKey = "' + marker + '";', 'Authorization: Bearer ' + marker,
    'postgresql://local:' + marker + '@localhost/demo', ['-----BEGIN', 'PRIVATE KEY-----'].join(' '),
  ]) {
    stage('settings örnek.txt', body + '\n');
    blocked(git('commit', '-m', 'Settings'));
  }
  stage('settings örnek.txt', 'ordinary content');
  stage('.env.example', ['AC_GITHUB_CLIENT_SECRET', marker].join('=') + '\n');
  blocked(git('commit', '-m', 'Real values in a template'));
  stage('.env.example', 'API_KEY=<replace-me>\n');
  ok(git('commit', '-m', 'Clean templates'));
  stage('credentials.json', '{}');
  blocked(git('commit', '-m', 'Credentials'));
  ok(git('rm', '--cached', 'credentials.json'));
  stage('.env.local', '');
  blocked(git('commit', '-m', 'Empty sensitive file'));
});

test('push refuses intermediate secrets and messages, allows clean updates and deletes', t => {
  const {dir, git, stage} = fixture(t);
  const remote = join(dir, 'remote.git');
  ok(git('init', '--bare', '--quiet', '--template=', remote));
  ok(git('remote', 'add', 'origin', remote));
  stage('notes.txt', 'Initial');
  ok(git('commit', '-m', 'Initial'));
  ok(git('push', 'origin', 'main'));
  const initial = ok(git('rev-parse', 'HEAD'));
  const importCommit = message => ok(git('-c', 'core.hooksPath=empty-fixture', 'commit', '--quiet', '-m', message));
  stage('notes.txt', token);
  importCommit('Imported history');
  stage('notes.txt', 'Clean again');
  ok(git('commit', '-m', 'Remove synthetic example'));
  blocked(git('push', 'origin', 'main'));
  blocked(git('push', 'origin', 'HEAD:refs/heads/new-branch'));
  assert.equal(ok(git('--git-dir', remote, 'rev-parse', 'main')), initial);
  ok(git('switch', '--detach', initial));
  stage('notes.txt', 'Normal text');
  importCommit('Imported ' + token);
  blocked(git('push', 'origin', 'HEAD:refs/heads/main'));
  ok(git('commit', '--amend', '-m', 'Clean message'));
  ok(git('push', 'origin', 'HEAD:refs/heads/main', 'HEAD:refs/heads/other'));
  ok(git('push', 'origin', ':refs/heads/other'));
});

test('blocks local instructions and database archives even when force-added', t => {
  const {git, write} = fixture(t);
  write('.gitignore', readFileSync(resolve('.gitignore'), 'utf8'));
  for (const file of ['AGENTS.override.md', 'office.dump', 'office.backup', 'office.sql.gz']) {
    write(file, 'Local data');
    ok(git('check-ignore', '--', file));
    ok(git('add', '--force', '--', file));
    blocked(git('commit', '-m', 'Unintended local data'), /Sensitive file/);
    ok(git('rm', '--cached', '--', file));
  }
});

test('push rejects an annotated tag message and a sensitive file imported on a new branch', t => {
  const {dir, git, stage} = fixture(t);
  const remote = join(dir, 'remote.git');
  ok(git('init', '--bare', '--quiet', '--template=', remote));
  stage('notes.txt', 'Initial');
  ok(git('commit', '-m', 'Initial'));
  ok(git('tag', '-a', 'sample', '-m', 'Imported ' + token));
  blocked(git('push', remote, 'refs/tags/sample'), /message:/);
  stage('credentials.json', '{}');
  ok(git('-c', 'core.hooksPath=empty-fixture', 'commit', '--quiet', '-m', 'Imported config'));
  blocked(git('push', remote, 'main'), /Sensitive file/);
  assert.equal(ok(git('--git-dir', remote, 'for-each-ref')), '');
});

test('reinstallation preserves custom hooks and a missing scanner stops commits', t => {
  const {dir, git, setup, stage, write} = fixture(t);
  ok(setup());
  const custom = '#!/bin/sh\nexit 0\n';
  write('.git/hooks/pre-push', custom);
  assert.notEqual(setup().status, 0);
  assert.equal(readFileSync(join(dir, '.git/hooks/pre-push'), 'utf8'), custom);
  rmSync(join(dir, '.git/hooks/ac-secrets/gitleaks.exe'));
  stage('notes.txt', 'Normal');
  blocked(git('commit', '-m', 'Must not silently skip the scan'), /could not finish/);
});
