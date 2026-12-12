import { lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--apply')) {
  throw new Error('Use npm run clean to preview or npm run clean -- --apply to remove the listed files.');
}
const root = realpathSync.native(join(import.meta.dirname, '..'));
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (name !== 'artificial-company' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Unexpected package');

// Inspect the whole plan first. Never descend through a junction or symbolic link.
function inspect(path) {
  const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(`Refusing linked path: ${path}`);
  return stat;
}

const files = [];
const directories = [];
if (inspect('target')?.isDirectory()) {
  for (const file of readdirSync(join(root, 'target'))) {
    const match = /^artificial-company-(\d+\.\d+\.\d+)\.jar(?:\.original)?$/.exec(file);
    if (!match || match[1].localeCompare(version, 'en', { numeric: true }) >= 0) continue;
    const path = 'target/' + file;
    if (inspect(path).isFile()) files.push(path);
  }
}

// Only the old launcher's project-local cache. Leave unrelated files in place.
const cache = '.local/npm-cache';
function collectCache(path) {
  const before = files.length;
  for (const entry of readdirSync(join(root, path))) {
    const child = path + '/' + entry;
    const stat = inspect(child);
    if (stat.isDirectory()) {
      collectCache(child);
    } else if (stat.isFile()) {
      const key = child.slice(cache.length + 1);
      if (/^_cacache\/(?:content-v2\/sha512|index-v5)\/[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{60,124}$/.test(key)
          || /^_logs\/[\d_TZ-]+-debug-\d+\.log$/.test(key)
          || key === '_update-notifier-last-checked') files.push(child);
    }
  }
  if (files.length > before || path === cache + '/_cacache/tmp') directories.push(path);
}
if (inspect('.local')?.isDirectory() && inspect(cache)?.isDirectory()) collectCache(cache);

const bytes = files.reduce((total, path) => total + inspect(path).size, 0);
const jars = files.filter(path => path.startsWith('target/'));
for (const path of jars) console.log(path);
console.log(`${cache}: ${files.length - jars.length} cache files`);
if (args[0] === '--apply') {
  for (const path of files) unlinkSync(join(root, path));
  for (const path of directories) {
    if (!readdirSync(join(root, path)).length) rmdirSync(join(root, path));
  }
}
console.log(`${args.length ? 'Removed' : 'Preview'}: ${files.length} files, ${(bytes / 1024 ** 2).toFixed(2)} MiB`);
