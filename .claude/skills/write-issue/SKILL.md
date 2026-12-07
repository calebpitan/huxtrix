---
name: write-issue
description: >-
  Files a bug, feature, or task issue on the huxtrix GitHub tracker with the same sections as the
  repository's issue forms, and reads an issue before implementing it. Use when the user asks to
  file, open, write, or draft a ticket, issue, bug report, or feature request, or to pick up or plan
  from an issue number.
---

# Write an issue

GitHub Issues is the ticket tracker. The forms in `.github/ISSUE_TEMPLATE/` define what each ticket
holds. `gh issue create` does not run a form, so write the body with the form's sections, in the
form's order, as `###` headings. Read the form file before writing; it is the source of truth.

How tickets move through triage is in
[`docs/internal/issue-tracking.md`](../../../docs/internal/issue-tracking.md).

## Pick the form

| The work                                         | Form          | Labels              | Title      |
| ------------------------------------------------ | ------------- | ------------------- | ---------- |
| Behavior differs from what it should be          | `bug.yml`     | `bug`, `triage`     | `bug: …`   |
| New capability, or a feature behaves differently | `feature.yml` | `feature`, `triage` | `feat: …`  |
| No behavior change: refactor, chore, tooling     | `task.yml`    | `task`, `triage`    | `chore: …` |

The title after the prefix is lowercase and says what is wrong or what will be possible.

## Before writing

- Search for a duplicate: `gh issue list --state all --search "<keywords>"`. If one exists, comment
  there instead.
- For a bug, reproduce it or read the code path, so Suspected cause points at real files. Mark a
  guess as a guess.
- For a feature, read the docs in `docs/internal/` for the area. The structural plan names the real
  packages and folders, and follows CLAUDE.md on where components live.

## Writing the body

- Keep every required section. When the user has not given the content, write `_TBD_` rather than
  inventing it, and list what is missing under Open questions (feature) or tell the user (bug).
- Do not invent designs, Figma links, screenshots, environments, or log output.
- Acceptance criteria are `- [ ]` items that someone other than the implementer can check.
- Screenshots and videos cannot be attached through `gh`. Tell the user to drag them into the issue
  after it is created, and name the section they belong in.

```bash
gh issue create --title "feat: attach a gallery to a short post" \
  --label feature --label triage --body "$(cat <<'EOF'
### Problem
...

### Acceptance criteria
- [ ] ...
EOF
)"
```

Add `area:` and `priority:` labels only when the user says so, or when they are certain from the
request. Otherwise leave them to triage. Do not add `ready`; the user decides that.

Give the user the issue URL.

## Splitting a feature

When a feature is too large for one PR, create the parent first, then each part as its own issue and
attach it with `gh api` or the GitHub MCP `sub_issue_write` tool. Each sub-issue carries the
acceptance criteria it is responsible for.

## Implementing from an issue

Read it with `gh issue view <n> --comments`. Plan from its structural plan and architecture
decisions, and treat the acceptance criteria as the test plan. If the issue lacks `ready` or has
unanswered open questions, raise them before building. Follow
[feature-implementation](../feature-implementation/SKILL.md): the issue's architecture decisions
move into `docs/internal/<feature>.md`. The PR body starts with `Closes #<n>`; see
[create-pr](../create-pr/SKILL.md).
