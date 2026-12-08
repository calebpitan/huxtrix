---
name: create-pr
description: >-
  Commits, pushes, and opens a GitHub pull request against main for huxtrix. Use when the user asks
  to open a PR or push a branch for review. Also use it on your own judgment when a unit of work (a
  feature, a fix, a ticket) is implemented, validated, and its initial local development is done.
---

# Create a pull request

Open the PR against `main` with `gh`, then give the user the PR URL.

## When to open one without being asked

Open a PR when a coherent unit of work is finished and checked: the feature, fix, or ticket works
locally, `yarn typecheck` and `yarn lint` pass, and the docs required by
[feature-implementation](../feature-implementation/SKILL.md) are in the change. Do not open a PR for
half-built work, or while the user is still iterating on the result. When it is unclear whether the
work is done, ask once.

## Prepare

Run in parallel:

- `git status`
- `git diff` and `git diff --cached`
- `git log -15 --oneline`
- `git branch -vv`

If the branch already has commits, also run `git log main..HEAD --oneline` and
`git diff main...HEAD`.

Opening a PR includes committing the work when it is still uncommitted. Leave unrelated local edits
unstaged.

Never update git config. Never skip hooks. Never force-push `main`. Do not use `git rebase -i` or
`git add -i`.

## Branch

If `HEAD` is `main`, create a branch before the commit:

```text
type/short-topic
```

Examples already in the repo: `feat/popular-mobile-tiles`, `fix/hydrate-auth-session`.

If `HEAD` is already a feature branch, stay on it.

## Commit

Subject line, matching `git log`:

```text
type(scope): imperative summary
```

Types in use: `feat`, `fix`, `refactor`. The subject says why. Body is one sentence when the subject
is not enough. End the message with the attribution lines the session specifies.

```bash
git add <paths>
git commit -m "$(cat <<'EOF'
feat(logger): record request failures with structured logs

Replace console.error so production failures keep their cause.

<attribution lines>
EOF
)"
git status
```

Do not commit `dist/`, `.next/`, `.turbo/`, `*.tsbuildinfo`, or `.env*` other than `.env.example`.
Do commit `yarn.lock` when dependencies change, and `.nvmrc` when `engines.node` changes.

If the hook rejects the commit, fix the problem and make a new commit. Do not amend a rejected
commit.

## Push and open

```bash
git push -u origin HEAD
gh pr create --base main --title "type(scope): summary" --body "$(cat <<'EOF'
<body>
EOF
)"
```

The title uses the same subject style as the commit.

## Pull request body

Write what a reviewer has to verify. Do not list files. End the body with the attribution lines the
session specifies.

When the work comes from an issue, the body starts with `Closes #<n>` and the test plan covers the
issue's acceptance criteria. Leave the line out when there is no issue.

```markdown
Closes #<n>

## Summary

- One to three bullets. Each bullet is a behavior change.

## Behavior

Include this when the change has operational consequences, or when the user asks to document the
work.

- What the user or operator observes
- Decisions that are easy to miss (levels, redaction, what stays off the client)
- Limits

## Test plan

- [ ] A concrete check, including the edge this change fixes
```

Recent PRs use a short Summary plus a checkbox test plan. Read `gh pr view <n> --json title,body`
when the tone is unclear.
