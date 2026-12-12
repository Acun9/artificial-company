// Local Windows setup. The scanner and its rules live outside the working tree.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const zipHash = 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e';
const exeHash = '17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c';
const url = 'https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_windows_x64.zip';
const digest = data => createHash('sha256').update(data).digest('hex');

async function scanner(cache) {
  if (existsSync(cache)) {
    const data = readFileSync(cache);
    if (digest(data) === exeHash) return data;
  }
  const response = await fetch(url, {signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error('Gitleaks download failed');
  const archive = Buffer.from(await response.arrayBuffer());
  if (digest(archive) !== zipHash) throw new Error('Gitleaks archive checksum mismatch');
  const dir = mkdtempSync(join(tmpdir(), 'ac-gitleaks-'));
  const file = join(dir, 'release.zip');
  try {
    writeFileSync(file, archive);
    const result = spawnSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xOf', file, 'gitleaks.exe'],
      {windowsHide:true, maxBuffer:64 * 1024 * 1024});
    if (result.status !== 0 || digest(result.stdout) !== exeHash) throw new Error('Gitleaks extraction or verification failed');
    return result.stdout;
  } finally {
    if (existsSync(file)) unlinkSync(file);
    rmdirSync(dir);
  }
}

function hooksAt(cwd) {
  const git = (...args) => spawnSync('git', args, {cwd, encoding:'utf8', windowsHide:true});
  const root = git('rev-parse', '--show-toplevel');
  // Git expands Windows short names even when TEMP uses an 8.3 path.
  if (root.status !== 0 || realpathSync.native(root.stdout.trim()) !== realpathSync.native(cwd)) {
    throw new Error('Expected a Git working tree root');
  }
  if (git('config', '--get', 'core.hooksPath').status !== 1) throw new Error('Existing core.hooksPath preserved. Check it before installing.');
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  if (common.status !== 0) throw new Error('Git directory not found');
  return join(common.stdout.trim(), 'hooks');
}

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('This installer requires Windows x64');
const hooks = hooksAt(resolve(process.argv[2] ?? '.'));
const files = new Map();
for (const name of ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push']) {
  const path = join(hooks, name);
  const script = '#!/bin/sh\nexec node "$(dirname "$0")/ac-secrets/check.mjs" ' + name + ' "$@"\n';
  if (existsSync(path) && readFileSync(path, 'utf8') !== script) throw new Error('Existing hook preserved: ' + name);
  files.set(path, script);
}
const folder = join(hooks, 'ac-secrets');
const binary = await scanner(join(hooksAt(process.cwd()), 'ac-secrets', 'gitleaks.exe'));
mkdirSync(folder, {recursive:true});
for (const file of ['check.mjs', 'gitleaks.toml']) {
  writeFileSync(join(folder, file), readFileSync(new URL('./secret-hooks/' + file, import.meta.url)));
}
writeFileSync(join(folder, 'gitleaks.exe'), binary);
for (const [path, script] of files) writeFileSync(path, script, {mode:0o755});
console.log('Installed local secret checks for commits, merges, messages and pushes.');
