import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function block(message) {
  console.error('Secret check blocked this operation. ' + message);
  process.exit(1);
}

// Never forward raw subprocess output. Even diagnostics can contain credentials.
function run(command, args, input) {
  const result = spawnSync(command, args, {
    input, encoding:'utf8', maxBuffer:32 * 1024 * 1024, windowsHide:true,
  });
  if (result.error || result.status === null) throw new Error();
  return result;
}

function git(...args) {
  const result = run('git', args);
  if (result.status !== 0) throw new Error();
  return result.stdout;
}

function scan(args, input) {
  const dir = import.meta.dirname;
  const result = run(join(dir, 'gitleaks.exe'), [
    ...args, '--config', join(dir, 'gitleaks.toml'), '--gitleaks-ignore-path', dir,
    '--ignore-gitleaks-allow', '--no-color', '--no-banner', '--redact=100',
    '--log-level', 'error', '--exit-code', '42', '--report-format', 'json', '--report-path', '-',
  ], input);
  if (result.status === 0) return;
  if (result.status !== 42) throw new Error();
  const [hit] = JSON.parse(result.stdout);
  const location = input === undefined ? JSON.stringify(hit.File) : 'message';
  const commit = hit.Commit ? ' in ' + hit.Commit.slice(0, 10) : '';
  block(hit.RuleID + ' at ' + location + ':' + hit.StartLine + commit + '. Remove the sensitive data and retry.');
}

function checkPaths(names) {
  for (const name of names.split('\0')) {
    const file = name.split('/').at(-1);
    const env = /^\.env(?:\.|$)/i.test(file) && !/\.(example|sample|template)$/i.test(file);
    if (env || /(?:^|\/)\.local\//i.test(name)
        || /^AGENTS\.override\.md$/i.test(file) || /\.(?:dump|backup|sql\.gz)$/i.test(file)
        || /^(?:db-password|\.pgpass|pgpass\.conf|credentials\.json|secrets\.json|id_rsa|id_ecdsa|id_ed25519)$/i.test(file)
        || /\.(?:key|pem|p12|pfx|jks|ppk)$/i.test(file)) {
      block('Sensitive file ' + JSON.stringify(name) + '. Keep it outside Git.');
    }
  }
}

const paths = ['--no-renames', '--name-only', '--diff-filter=AMT', '-z'];
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
function push(updates) {
  for (const line of updates.trim().split('\n')) {
    if (!line) continue;
    const [, local, , remote] = line.trim().split(' ');
    if (!oid.test(local) || !oid.test(remote)) throw new Error();
    if (/^0+$/.test(local)) continue; // deletion
    let tip = local;
    while (git('cat-file', '-t', tip).trim() === 'tag') {
      const tag = git('cat-file', 'tag', tip);
      scan(['stdin'], tag);
      tip = tag.split('\n', 1)[0].slice(7);
      if (!oid.test(tip)) throw new Error();
    }
    if (git('cat-file', '-t', tip).trim() !== 'commit') throw new Error();
    // With no known base, cover the entire reachable history of the new ref.
    const known = !/^0+$/.test(remote) && run('git', ['cat-file', '-e', remote + '^{commit}']).status === 0;
    const range = known ? remote + '..' + tip : tip;
    const log = ['--root', '--diff-merges=first-parent', '--no-renames', '--no-ext-diff', '--no-textconv', range];
    checkPaths(git('log', '--format=', ...paths, ...log, '--'));
    const messages = git('log', '--format=%B', '--no-patch', range, '--');
    if (messages) scan(['stdin'], messages);
    scan(['git', '--log-opts=' + log.join(' ')]);
  }
}

try {
  switch (process.argv[2]) {
    case 'pre-commit':
    case 'pre-merge-commit':
      checkPaths(git('diff', '--cached', ...paths, '--'));
      scan(['git', '--pre-commit', '--staged']);
      break;
    case 'commit-msg':
      scan(['stdin'], readFileSync(process.argv[3], 'utf8'));
      break;
    case 'pre-push':
      push(readFileSync(0, 'utf8'));
      break;
    default: throw new Error();
  }
} catch {
  block('The scan could not finish. Check Git and rerun npm.cmd run secrets:install from the application checkout.');
}
