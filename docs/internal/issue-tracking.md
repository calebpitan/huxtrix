# Issue tracking

## Purpose

GitHub Issues on `calebpitan/huxtrix` is the ticket tracker. Every bug, feature, and piece of
technical work starts as an issue, and the issue holds everything needed to plan it: the repro and
evidence for a bug; the design, architecture decisions, structural plan, and acceptance criteria for
a feature.

## Implementation

- `.github/ISSUE_TEMPLATE/bug.yml`, `feature.yml`, and `task.yml` are issue forms. Each one applies
  its type label and `triage` when the issue is opened.
- `.github/ISSUE_TEMPLATE/config.yml` turns off blank issues, so every issue uses a form.
- `.github/pull_request_template.md` starts each PR with `Closes #`, which closes the issue on
  merge.
- The [write-issue](../../.claude/skills/write-issue/SKILL.md) skill files issues from Claude with
  the same sections as the forms.

### Templates

| Form    | Use for                                                  | Title prefix |
| ------- | -------------------------------------------------------- | ------------ |
| Bug     | Behavior that differs from what it should be             | `bug:`       |
| Feature | A new capability, or a change to how a feature behaves   | `feat:`      |
| Task    | Refactors, chores, upgrades, tooling: no behavior change | `chore:`     |

Screenshots and recordings are dragged into any text box of the form. GitHub hosts them on the
issue.

### Labels

| Label                                                       | Meaning                                         |
| ----------------------------------------------------------- | ----------------------------------------------- |
| `bug`, `feature`, `task`                                    | Ticket type. Set by the form.                   |
| `triage`                                                    | New and not yet reviewed. Set by the form.      |
| `ready`                                                     | Complete enough to plan and pick up.            |
| `blocked`                                                   | Waiting on another issue or an outside answer.  |
| `needs repro`                                               | A bug nobody has reproduced from the steps yet. |
| `needs design`                                              | A feature waiting on design.                    |
| `priority: p0` to `priority: p3`                            | p0 drop everything; p3 when there is time.      |
| `area: create`, `area: feed`, `area: profile`, `area: auth` | App surfaces.                                   |
| `area: api`, `area: datasource`, `area: logger`             | Packages.                                       |
| `area: tooling`, `documentation`                            | Build, CI, dev tooling; docs.                   |

The GitHub defaults `duplicate`, `invalid`, `wontfix`, `question`, `help wanted`, and
`good first issue` stay.

### Lifecycle

1. **Open.** The reporter fills a form. The issue carries its type and `triage`.
2. **Triage.** Turn the Area dropdown into `area:` labels and the bug Severity into a `priority:`
   label. Close duplicates as `duplicate`. Remove `triage`.
3. **Ready.** A bug is ready when its steps reproduce it. A feature is ready when Design,
   Architecture decisions, Structural plan, and Acceptance criteria are filled in and Open questions
   are answered. Add `ready`.
4. **Work.** Branch as `type/short-topic`. Large features are split into sub-issues of the parent.
5. **Close.** The PR body says `Closes #<n>`, and its test plan covers the acceptance criteria.
   Merging closes the issue.

## Decisions

- **Issue forms, not Markdown templates.** Forms make the repro, environment, design, and acceptance
  criteria required fields, so an incomplete ticket cannot be submitted.
- **Labels for type, priority, and status.** Issue types and custom fields are organization
  features, and this repository is owned by a user account. Labels work on both.
- **Severity and area are dropdowns, applied as labels at triage.** Forms cannot set labels from a
  field, and an Action to do so is not worth maintaining yet.
- **Architecture decisions live on the issue first.** When the feature ships they move into its
  `docs/internal/<feature>.md`, which stays the lasting record.

## Limits

- No project board yet. Filter by label, for example `is:open label:ready label:"priority: p1"`.
- Labels are created by hand with `gh label create`. Nothing keeps them in sync with this file.
