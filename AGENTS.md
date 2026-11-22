# Working on Artificial Company

## Start each task

Read the README and the tests for the workflow you are changing. In the project owner's checkout, also read the local `.local/PROJE_KARARLARI.md` decision record before starting every task. Identify the decisions and open questions affected by the request. Public checkouts can use the documented behavior and acceptance tests without access to the owner's notes.

In the project owner's checkout, read `.local/DEVIR.md` at the start of each task when it exists. Use it to pick up pending work and verify its status against the current working copy. Keep the handoff note under the Git-ignored `.local/` directory and out of Git. If the note is absent, continue with the README, available decisions, and relevant tests.

If a request conflicts with an existing decision, determine whether the owner explicitly changed the rule. If the choice is unclear, ask about that specific conflict and continue any independent work.

## Maintain decisions in the owner's checkout

- Keep product decisions, their history and open questions together in the local decision record. Record the owner's explicit instruction or approval. Identify examples and proposals as such. Leave unresolved product behavior as an open question.
- When a decision changes, update the current rule and record the date, scope, source and superseded rule. Identify the owner's request or link to the approved issue or pull request.
- Keep an implementation change and its decision update together in the working copy. For a decision alone, update the record. Avoid unrelated edits to the record for refactors and fixes that already follow an existing decision. Keep the private decision record out of Git.

## Verify work

1. Review new and modified files with `git status --short`. Before a commit, inspect `git diff --cached`. For a pull request, review the complete diff against the target branch.
2. Compare the behavior with the relevant product decisions and run the checks for the affected workflow. Resolve any discrepancy.
3. Summarize any user-visible change and its verification. In public summaries, describe the behavior using the published documentation or tests. Explain any check that could not run.

## Approval after significant changes

After a significant development milestone, finish the relevant verification, summarize the changes and test results, and pause development for the project owner's approval. Obtain explicit approval before committing and pushing that milestone to GitHub.

These instructions guide Codex. Git hooks and required checks need separate configuration. A local pre-commit hook can be bypassed with `--no-verify`. Branch protection can enforce pull request checks on GitHub. [Git hooks](https://git-scm.com/docs/githooks#_pre_commit) · [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches)
