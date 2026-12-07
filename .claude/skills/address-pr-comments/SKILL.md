---
name: address-pr-comments
description: >-
  Pulls every review comment on a huxtrix pull request, verifies each claim against the code,
  decides to fix, push back, or ask, then commits, pushes, and replies. Stops for the user's
  approval first when the fixes would be large or move the PR away from what it set out to do. Use
  when the user asks to address, handle, resolve, or respond to PR comments or review feedback.
---

# Address PR comments

A review comment is a claim, not an instruction. Check it against the code before acting on it. A
reviewer, human or bot, can be wrong, can be missing context, or can be asking for something outside
the PR. Agree when the claim holds, push back when it does not, and say why either way.

Work in four steps: collect every comment, evaluate all of them, decide whether the user has to
approve a plan, then address them in one pass.

## 1. Collect every comment at once

Find the PR. With no number given, use the one for the current branch:

```bash
gh pr view --json number,title,body,url,headRefName,baseRefName,author
```

Check out its branch and make sure it is current: `git status`, then `git pull --ff-only`. Stop and
tell the user if the tree has uncommitted work that is not yours.

Pull all three kinds of feedback. Inline threads come from GraphQL because REST does not say whether
a thread is resolved or outdated:

```bash
gh api graphql -F owner=calebpitan -F repo=huxtrix -F number=<n> -f query='
query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) {
        nodes {
          id isResolved isOutdated path line originalLine
          comments(first: 50) {
            nodes { databaseId author { login } body diffHunk createdAt }
          }
        }
      }
      reviews(first: 50) { nodes { author { login } state body submittedAt } }
      comments(first: 100) { nodes { databaseId author { login } body createdAt } }
    }
  }
}'
```

- `reviewThreads`: inline comments on lines. Skip threads that are already resolved.
- `reviews`: the summary text a reviewer submits with a review. Often empty; read it when it is not.
- `comments`: general conversation on the PR.

Paginate if any list returns 100 nodes. Ignore your own earlier replies and bot noise such as CI
status, deploy previews, and coverage reports unless they report a real failure.

Also read the PR itself so you can judge scope: its body, `git log <base>..HEAD --oneline`, and
`git diff <base>...HEAD`.

Do not edit anything until every comment has been read and evaluated.

## 2. Evaluate each comment

For each thread, open the file at the current `HEAD`, not just the `diffHunk`. An outdated thread
may already be fixed, or the line may have moved.

Then validate the claim:

- **Bug claims.** Trace the code path. Find the input or state that triggers it. If you cannot
  construct one, the claim is unproven. Run the code, `yarn typecheck`, or `yarn lint` when that
  settles it faster than reading.
- **API or library claims** ("this is deprecated", "this re-renders", "this leaks"). Check the
  version in `package.json` and the library source or docs. Do not take the reviewer's word or your
  memory as proof.
- **Convention claims.** Check `CLAUDE.md`, the skills in `.claude/skills/`, `docs/`, and how the
  rest of the codebase does it. A convention the repo does not follow is a preference, not a rule.
- **Style and naming.** Accept when it is clearly better or matches the repo. Otherwise it is the
  reviewer's taste against the author's; say so and keep the original unless the user decides
  otherwise.
- **Questions.** Answer them. A question is not a request to change code.

Give each comment one verdict:

| Verdict      | Meaning                                                                      |
| ------------ | ---------------------------------------------------------------------------- |
| `fix`        | The claim holds and the fix belongs in this PR.                              |
| `partial`    | Part of it holds. Fix that part, explain why the rest does not.              |
| `push back`  | The claim is wrong, unproven, or the current code is the better trade-off.   |
| `answer`     | A question or remark that needs a reply and no change.                       |
| `follow-up`  | Valid, but outside this PR's scope. Propose an issue instead of fixing here. |
| `already`    | Already handled at `HEAD`. Point to where.                                   |
| `needs user` | A product or design decision the code cannot settle.                         |

Push back with evidence: the line, the code path, the doc, the test output. "I disagree" without a
reason is as weak as "good catch" without a check. Do not agree to end the conversation, and do not
open a reply with an apology or praise.

When two comments conflict, or a fix for one would undo another, resolve it in the evaluation, not
by applying both.

## 3. Decide whether the user must approve a plan

Present a plan and stop for approval before changing anything when any of these is true:

- A `fix` changes the PR's design: a new abstraction, a different data flow, a schema or migration
  change, a public API or tRPC contract change, or a different component structure.
- The fixes together touch files or modules the PR did not touch, beyond a trivial import.
- The fixes would roughly add a third or more to the PR's diff, or rewrite a large part of it.
- A verdict is `needs user`, or you are not confident in a `push back` on a substantive point.
- Addressing a comment would change behavior the PR description promises.

The plan lists every comment, with its verdict, the evidence, and for each `fix` what will change
and where. Mark which items cause the drift and offer the smaller option where one exists, such as a
`follow-up` issue instead of the large change. Use `AskUserQuestion` for the choices that need the
user, or end the turn with the plan and wait. Make no edits, commits, pushes, or replies until the
user approves. Then do what they approved, not more.

When none of these is true, go straight to step 4 and report the triage in the final summary.

## 4. Address all of them

Make every `fix` and `partial` change in one pass.

- Follow `CLAUDE.md` and the skills that apply, such as
  [feature-implementation](../feature-implementation/SKILL.md) when a fix changes feature behavior:
  its docs change goes in the same commit.
- Run `yarn typecheck` and `yarn lint` on the result. Fix what you broke. If a check was already
  failing on the base, say so instead of fixing unrelated code.
- Commit in the repo's style, `type(scope): imperative summary`, ending with the session's
  attribution lines. One commit is fine for small fixes; split by concern when they are unrelated.
  Never amend or force-push commits that are already on the remote. Never skip hooks.
- `git push`.

Then reply to every unresolved thread, after the push so replies can cite the commit:

```bash
# reply in an inline thread
gh api repos/calebpitan/huxtrix/pulls/<n>/comments/<comment-databaseId>/replies -f body='<reply>'

# reply to a general PR comment or review summary
gh pr comment <n> --body '<reply>'
```

- `fix`: what changed and the short commit SHA. One or two sentences.
- `partial`: what changed, and why the rest did not.
- `push back`: the reason and the evidence. Leave the thread open for the reviewer.
- `answer`, `already`: the answer, or where it is handled.
- `follow-up`: why it is out of scope. Create the issue only if the user agreed to it.

Resolve a thread only when it was fixed and the reviewer's point is fully met:

```bash
gh api graphql -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }' -F id=<thread-id>
```

Do not resolve threads where you pushed back, answered a question, or deferred. The reviewer closes
those.

## Report

Tell the user, in a short table or list: each comment, its verdict, and one line of what happened.
Lead with pushbacks and anything that still needs them. Give the commit SHAs and the PR URL.
