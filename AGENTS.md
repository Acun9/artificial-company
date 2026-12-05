# Working on Artificial Company

## Start each task

Use Superpowers skills when they are relevant to the task.

Read the README sections and tests relevant to the workflow you are changing. Public checkouts can use the documented behavior and acceptance tests.

To locate code, callers, or tests, request compact results from Graphify first. Read only relevant local sections. Use a targeted local search for unavailable, stale or incomplete results and for uncommitted changes.

For owner work, read `DEVIR.md` first from the authorized private companion repository: use the sibling checkout if it is available and current, or a configured, authorized repository connection. Check the handoff's application revision against the application checkout before resuming. If you cannot read the private notes, do not guess the next stage; report the missing access. Public contributions can still follow the public README and tests.

Use `SURUM_PLANI.md` only for the relevant stage and acceptance criteria. Read the relevant current section of `PROJE_KARARLARI.md` for product decisions; open its decision history or the handoff archive only when needed. Keep `DEVIR.md` limited to verified status, pending work, and the next step.

If a request conflicts with an existing decision, determine whether the owner explicitly changed the rule. If the choice is unclear, ask about that specific conflict and continue any independent work.

## Maintain decisions in the owner's checkout

- Keep decisions, history and open questions in the local decision record. Identify the owner's explicit instruction or approval. Label examples and proposals. Keep unresolved behavior under open questions.
- When a decision changes, update the rule and record the date, scope, superseded rule and source (the owner's request or an approved issue or pull request).
- Update the record alongside implementation, or on its own for a decision alone. Refactors and fixes that follow an existing rule need no decision update. Keep private records and their history in `artificial-company-internal`. Review, commit and push each repository's changes separately.

## Verify work

1. Review new and modified files with `git status --short`. Before a commit, inspect `git diff --cached`. For a pull request, review the complete diff against the target branch.
2. Compare the behavior with the relevant product decisions and run the checks for the affected workflow. Resolve any discrepancy.
3. Summarize any user-visible change and its verification. In public summaries, describe the behavior using the published documentation or tests. Explain any check that could not run.

## Approval after significant changes

After a significant development milestone, finish the relevant verification and summarize the changes and test results. By default, pause for the project owner's explicit approval before committing and pushing. An explicit advance approval for the active task satisfies this requirement only within its stated scope, including repository, changes, and verification conditions. The role-specific approvals in the private `HEDEFLER.md` only apply when the owner has assigned that role's workflow and the change is covered; do not treat them as general permission. New product decisions still need the owner's approval.
