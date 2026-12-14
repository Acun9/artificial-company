# Working on Artificial Company

## Find the change

Start with the relevant [README](README.md) flow and its tests. Keep the change focused on one observable outcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

- The Spring Boot API is under `src/main/java/tr/artificialcompany`. Check permissions on the server, including company, project and task scope.
- PostgreSQL definitions and server messages are in `src/main/resources`. Preserve existing offices when the schema changes.
- The browser client lives in `web/`. Keep English and Turkish messages aligned in `web/language.js` and the server message bundles.
- The Windows launcher, build helpers and checks live in `scripts/`. Keep generated files out of Git.

## Verify the result

Match local checks to the risk of the change. Use temporary data and simulated integrations.

- For visual changes only, inspect the affected screen and relevant states. For documentation only, review the changed text and any affected links.
- For a small fix, reproduce the bug with a synthetic fixture and run only the relevant [focused checks](README.md#run-the-tests).
- For database, permission or broad changes, start with focused checks and run the full Windows suite with `npm.cmd run verify` once the change is ready. Test both allowed and denied cases for permission changes.
- For scanner or hook changes, also run `npm.cmd run test:secrets`.

Before every GitHub push, verify the final changes with the full Windows suite. Reuse a passing run for the same unchanged code, tests and configuration. After a failure, rerun the affected checks first, then repeat the full suite when required.

Keep long logs local. Check the exit status and summary for successful runs. Read only the relevant diagnostics for failures, skips or warnings. Report the scope, result, simulations and any gaps briefly.

## Protect confidential information

Never stage, commit or push real API keys, access tokens, passwords, private usernames, connection strings with credentials, private keys or session data to any repository. Keep private notes and personal data out of the public repository and public summaries. Use placeholders and synthetic examples.

Review staged changes and every outgoing commit, including messages, logs and screenshots. Install local checks with `npm.cmd run secrets:install` on Windows x64. Run `npm.cmd run secrets:check` to check the index. Never bypass a failed check. If sensitive data is suspected, stop the affected operation and report the location without revealing the value.

Check `git status --short`, `git diff --cached` and the full pull request diff. Never publish without authorization. Follow [SECURITY.md](SECURITY.md) for suspected vulnerabilities.
