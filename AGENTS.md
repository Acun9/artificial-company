# Working on Artificial Company

## Start with one user scenario

For owner work, start with `DEVIR.md` in the current sibling checkout of `artificial-company-internal` or its authorized repository connection. Compare its verified application revision with the checkout before relying on its test results. If private notes are unavailable, report the missing access. Public contributors can work from the relevant README section and acceptance tests.

For a review, planning request or a set of fixes the owner has already selected, use that scope directly. Ask what they want to do in the office only when an implementation request has no active example or observable goal. For each change, state the expected result, reproduce the first difference and verify the outcome. When features interact, test the whole flow with the same account.

## Load only what the task needs

Read the relevant topic in the private `PROJE_KARARLARI.md` when a product rule matters. Open the archive only for a specific historical question. Use one agent for small tasks and relevant Superpowers skills. For code or tests, start with compact Graphify results, then search locally for missing, stale or uncommitted details. Reuse findings within the session. Keep long logs local and surface the first useful failure and final counts.

Get owner approval for new product decisions and clarify conflicts. Keep approved rules and open questions distinct. When a rule changes, record its date, scope, previous rule and source in the private repository.

Update `PROJE_KARARLARI.md` only when the owner approves a new product decision or an existing decision changes. Write each decision once under the relevant heading. When a decision changes, replace the old wording with the current rule.

## Verify and hand off

Run focused checks during development. Use `npm.cmd run verify` for full Windows verification with isolated data. State which outcomes were simulated or unverified. At handoff, replace the old status in `DEVIR.md` only if the next session needs a changed task, acceptance criterion, verified result or next step.

Once the relevant checks pass, you may commit the agreed work locally. Review `git status --short` and `git diff --cached` in each affected repository before committing.

Push to `main` when the owner asks you to send the verified changes. Advance approval for the task and repository is enough once its conditions are met. Handle each repository separately. Review the full target-branch diff for a pull request. Base public summaries on public documentation or tests.
