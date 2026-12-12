import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

function fixture(t) {
  const temp = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(temp, 'ac-clean-test-'));
  t.after(() => {
    assert.equal(dirname(realpathSync.native(root)), temp);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  function write(path, data = 'keep') {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    return file;
  }
  write('package.json', JSON.stringify({ name: 'artificial-company', version: '0.10.0', type: 'module' }));
  const script = write('scripts/clean.mjs');
  copyFileSync(new URL('../scripts/clean.mjs', import.meta.url), script);
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: temp, encoding: 'utf8' });
  return { root, write, run };
}

test('cleanup previews old builds and cache, preserving data, current builds and other files', t => {
  const {root, write, run} = fixture(t);
  const kept = [
    'target/artificial-company-0.10.0.jar', 'target/artificial-company-0.10.0.jar.original',
    'target/artificial-company-0.11.0.jar', 'target/other-0.1.0.jar', 'target/stage-postgres/PG_VERSION',
    'target/notes.mjs', '.local/visual/office.png', '.local/notes.txt', 'node_modules/example/index.js',
  ].map(path => write(path));
  const old = ['target/artificial-company-0.9.0.jar', 'target/artificial-company-0.9.0.jar.original',
    '.local/npm-cache/_cacache/index-v5/aa/bb/' + 'c'.repeat(60)].map(path => write(path));
  const preview = run();
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /0\.9\.0\.jar/);
  assert.ok(old.every(existsSync));
  const applied = run('--apply');
  assert.equal(applied.status, 0, applied.stderr);
  assert.ok(old.every(path => !existsSync(path)));
  assert.ok(!existsSync(join(root, '.local/npm-cache')));
  assert.equal(run('--apply').status, 0);
  for (const path of kept) assert.equal(readFileSync(path, 'utf8'), 'keep');
});

test('cleanup refuses unknown options and links before deleting anything', t => {
  const {root, write, run} = fixture(t);
  const jar = write('target/artificial-company-0.9.0.jar');
  assert.notEqual(run('--apply', '../').status, 0);
  assert.ok(existsSync(jar));
  const saved = write('outside/office.dump');
  const cache = join(root, '.local/npm-cache');
  mkdirSync(cache, {recursive:true});
  symlinkSync(dirname(saved), join(cache, '_cacache'), 'junction');
  assert.notEqual(run('--apply').status, 0);
  assert.ok(existsSync(jar));
  assert.ok(existsSync(saved));
});

test('cleanup leaves unrecognized files and directories in a former cache alone', t => {
  const {root, write, run} = fixture(t);
  const file = write('.local/npm-cache/office.dump');
  const empty = join(root, '.local/npm-cache/archive');
  mkdirSync(empty);
  assert.equal(run('--apply').status, 0);
  assert.ok(existsSync(file));
  assert.ok(existsSync(empty));
});
