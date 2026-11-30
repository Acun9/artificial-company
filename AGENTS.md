# Working on Artificial Company

## Start each task

Use Superpowers skills when they are relevant to the task.

Read the README sections and tests relevant to the workflow you are changing. Public checkouts can use the documented behavior and acceptance tests.

To locate code, callers, or tests, request compact results from Graphify first. Read only relevant local sections. Use a targeted local search for unavailable, stale or incomplete results and for uncommitted changes.

In the owner's workspace, private documents live in the sibling checkout `../artificial-company-internal/`. Read the introduction of its `PROJE_KARARLARI.md` up to the first numbered section, then search for relevant decisions and open questions. Consult decision history when you need a rule's rationale or predecessor. Use the relevant stage in its `SURUM_PLANI.md` for planning, implementation and acceptance criteria.

Read the sibling checkout's `DEVIR.md` if available and verify pending work against the application checkout. Keep current status, pending work and the next step in the handoff. Open its linked archive only when needed.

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

After a significant development milestone, finish the relevant verification, summarize the changes and test results, and pause development for the project owner's approval. Obtain explicit approval before committing and pushing that milestone to GitHub.
