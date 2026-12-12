# Working on Artificial Company

## Find the change

Start with the relevant [README](README.md) flow and its tests. Keep the change focused on one observable outcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

- The Spring Boot API is under `src/main/java/tr/artificialcompany`. Check permissions on the server, including company, project and task scope.
- PostgreSQL definitions and server messages are in `src/main/resources`. Preserve existing offices when the schema changes.
- The browser client lives in `web/`. Keep English and Turkish messages aligned in `web/language.js` and the server message bundles.
- The Windows launcher, build helpers and checks live in `scripts/`. Keep generated files out of Git.

## Verify the result

Reproduce bugs with synthetic fixtures. Include allowed and denied cases for permission changes. Run focused tests first, then `npm.cmd run verify` on Windows. Run `npm.cmd run test:secrets` for hook changes. Report failures, skips, simulations and unverified steps. Use temporary local data and simulated integrations for tests.

## Protect confidential information

Never stage, commit or push real API keys, access tokens, passwords, private usernames, connection strings with credentials, private keys or session data to any repository. Keep private notes and personal data out of the public repository and public summaries. Use placeholders and synthetic examples.

Review staged changes and every outgoing commit, including messages, logs and screenshots. Install local checks with `npm.cmd run secrets:install` on Windows x64. Run `npm.cmd run secrets:check` to check the index. Never bypass a failed check. If sensitive data is suspected, stop the affected operation and report the location without revealing the value.

Check `git status --short`, `git diff --cached` and the full pull request diff. Never publish without authorization. Follow [SECURITY.md](SECURITY.md) for suspected vulnerabilities.
