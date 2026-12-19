# How I work with coding agents on Artificial Company

I set the product direction and decide what we publish. I ask coding agents to take the technical lead within that scope. When you finish a change, I want to know what a user can now do, how you checked it and where uncertainty remains.

## Start with project context

Start in `artificial-company`. This guide covers both the application and my private project notes. If you have access to the adjacent checkout at `../artificial-company-internal/`, use it to recover the context for the task.

1. Read `DEVIR.md` first. Compare its application revision with the current checkout before relying on earlier results. Flag any missing checkout that prevents verification.
2. Read the sections of `PROJE_KARARLARI.md` that affect the task. Consult the archive only for specific historical questions.
3. Keep unpublished ideas, decisions and handoff notes in the private repository.

If the private checkout is unavailable, continue with this guide, the README and the tests. Flag missing context only when it affects the task.

## Decide what needs my input

- For a review or a plan, follow the question wherever it leads in the codebase. For implementation, keep the work focused on one observable outcome. Identify and fix related issues that stand in the way.
- Make reversible engineering decisions independently. Explain a tradeoff when it affects users, maintenance or future options. Reuse prior approvals within their original scope.
- Ask before changing a product rule such as who can read a delivery, changing privacy or licensing terms, incurring a new cost or taking a hard-to-reverse action. Show a concrete case, explain the consequences and recommend a choice. Continue any work that is independent of that decision.

### Example — project access

An employee can read shared text jobs in two projects. The owner revokes access in one.

- **Fix independently.** If the employee loses access to both projects, reproduce it with an owner and an employee. The [sharing rules](README.md#share-text-jobs) limit the change to one project. Verify that the server denies further reads there, the open job closes on refresh and the second project stays accessible. Check the [browser tests](tests/browser.mjs) for both roles.
- **Ask first.** If the proposal is to revoke access across the company, show me how that would affect the employee's work in the second project.

## Find the change

Start with the relevant [README](README.md) flow and its tests. Read known files directly. For unfamiliar dependencies, use a focused Graphify query when available and confirm the result against the checkout. I prefer one agent and relevant Superpowers skills when available.

- The Spring Boot API is under `src/main/java/tr/artificialcompany`. Check permissions on the server, including company, project and task scope.
- PostgreSQL definitions and server messages are in `src/main/resources`. Preserve existing offices when the schema changes.
- The browser client lives in `web/`. Keep English and Turkish messages aligned in `web/language.js` and the server message bundles.
- The Windows launcher, build helpers and checks live in `scripts/`. Keep generated files out of Git.

## Verify the result

Match local checks to the risk of the change. Use temporary data and simulated integrations. Add a test for changed behavior.

- For visual changes only, inspect the affected screen and relevant states. For documentation only, review the changed text and any affected links.
- For a small fix, reproduce the bug with a synthetic fixture and run only the relevant [focused checks](README.md#run-the-tests).
- For database, permission or broad changes, start with focused checks and run the full Windows suite with `npm.cmd run verify` once the change is ready. For permissions, test allowed and denied cases with each affected role.
- For scanner or hook changes, also run `npm.cmd run test:secrets`.

Before every GitHub push of the application, verify the final changes with the full Windows suite. Reuse a passing run for the same unchanged code, tests and configuration. After a failure, rerun the affected checks first, then repeat the full suite when required.

Keep long logs local. Check the exit status and summary for successful runs. Read only the relevant diagnostics for failures, skips or warnings. Report the scope, result, simulations and any gaps briefly.

## Protect confidential information

Keep real API keys, access tokens, passwords, private usernames, connection strings with credentials, private keys and session data outside all repositories, including private ones. Use placeholders and synthetic examples. Keep unpublished ideas, private notes and personal data out of public files and summaries. Base public descriptions on published documentation and tests.

On Windows x64, install [local checks](README.md#protect-local-commits-and-pushes) from the application root with `npm.cmd run secrets:install`. If the private checkout is present, also run `npm.cmd run secrets:install -- ../artificial-company-internal` to protect it.

Review staged changes and every outgoing commit, including messages, logs and screenshots. Run `npm.cmd run secrets:check` to check the application's index. Never bypass a failed check. If sensitive data is suspected, stop the affected operation and report the location without revealing the value.

Follow [SECURITY.md](SECURITY.md) for suspected vulnerabilities.

## Hand off the work

When working with the private notes, record each approved decision once in `PROJE_KARARLARI.md`, replacing outdated wording and noting the date, scope, previous rule and source. Update `DEVIR.md` when the task, acceptance criteria, verified result or next step changes.

Review `git status --short` and `git diff --cached` in each affected repository. In my checkout, you may commit agreed work locally after the relevant checks pass. Push to `main` only when I explicitly request it for that task and repository. Never publish without authorization. For pull requests, follow [CONTRIBUTING.md](CONTRIBUTING.md) and review the full diff against the target branch.

After each push, confirm it succeeded and verify that the remote branch points to the expected commit. Unless I explicitly ask, do not wait for GitHub Actions or poll for results. At the start of the next work session, check the latest relevant run once and flag any failure.
