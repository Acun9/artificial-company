# Contributing to Artificial Company

For a bug report, describe one office action, the roles involved, the expected result and what happened. Include the revision and operating system. Use fictional accounts and sanitized examples. Send possible security issues through [private reporting](SECURITY.md).

## Make a change

1. Read the [license](LICENSE.md) and [asset policy](ASSETS.md). Only submit work you can share under the applicable terms. Discuss changes to access, privacy or licensing with the maintainer first.
2. Fork the project and create a branch from `main`. Follow the [Windows setup](README.md#run-on-windows). Install Chrome for browser tests.
3. Run `npm.cmd run secrets:install` on Windows x64, then `npm.cmd ci --ignore-scripts`. Reinstall the hooks when they change. Keep local data, credentials and backups outside the checkout.
4. Add a test for behavior changes. Keep both interface languages in sync. Exercise each affected role when changing permissions.
5. Choose [local checks based on risk](AGENTS.md#verify-the-result). Run `npm.cmd run verify` for database, permission or broad changes and before pushing to GitHub. Reuse a passing full run if the code, tests and configuration are unchanged. For changes to the scanner or hooks, run `npm.cmd run test:secrets` as well.
6. Review `git status --short` and `git diff --cached`, then run `npm.cmd run secrets:check` before committing. Inspect every outgoing commit and any media manually.

## Open a pull request

Explain the user-visible result and list the tests you ran, simulations and any skips. For UI work, add a screenshot with synthetic data. Keep private logs and third-party code you cannot redistribute out of the submission.

GitHub Actions checks the proposed changes for secrets and runs the Windows suite. A remote check happens after upload. Check locally before pushing.
