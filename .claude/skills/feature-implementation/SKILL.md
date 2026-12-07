---
name: feature-implementation
description: >-
  Requires documentation in the same change as every feature implementation or later change to a
  feature in huxtrix. Internal docs are always required; a user doc only when a person using the app
  can see or do the feature. Use when implementing a feature, adding or modifying behavior, or
  implementing a ticket.
---

# Feature implementation

Ship the documentation in the same change as the code. Leave nothing for a follow-up.

When the work comes from an issue, read it first with [write-issue](../write-issue/SKILL.md). The
issue's architecture decisions become the Decisions section of the internal doc.

## When this applies

A new doc, or an update to the existing one, is required when the change alters how a feature
behaves, its API, or a decision already recorded. Formatting, comments, and refactors that change
none of those do not get a doc.

## Audiences

- **Internal** (`docs/internal/<feature>.md`): always required. This includes libraries,
  infrastructure, and other technical features a person using the app never encounters.
- **User** (`docs/user/<feature>.md`): only for an app-facing feature, something a person using the
  product can see or do. The reader is that person, not a calling developer. Do not write a user doc
  to explain an API, a package, or an implementation choice.

[`docs/internal/logger.md`](../../../docs/internal/logger.md) is the internal-only example and the
depth to match. It has no user doc.

One file per feature per audience that applies. Use a directory only when a single file stops being
readable. When the feature already has a file, update it. Add a link to each new file from
[`docs/README.md`](../../../docs/README.md).

## What to update

| Change                          | Internal doc | User doc                                                       |
| ------------------------------- | ------------ | -------------------------------------------------------------- |
| New technical feature           | Create       | Do not create                                                  |
| New app-facing feature          | Create       | Create                                                         |
| Change to a technical feature   | Update       | Leave absent                                                   |
| Change to an app-facing feature | Update       | Update when what the person using the app observes has changed |

A behavior change, an API change, or a changed decision belongs in the internal doc, with the
decision and why it was made.

## Internal template

```markdown
# <Feature>

## Purpose

What the feature is for.

## Implementation

How it runs, and which files own each part.

## Decisions

- **<Choice>.** Why, and what follows from it.

## Limits

What the implementation does not cover.
```

## User template

App-facing features only.

```markdown
# <Feature>

## Purpose

What the person using the app can do with this.

## Behavior

What they see, and what happens in the cases they hit.

## Decisions

Choices that change what they observe. Omit this section when there are none.

## Limits

What the feature does not do for them.
```

## Pull requests

The docs belong in the PR, and the PR body is not a substitute for `docs/`. Open it with
[create-pr](../create-pr/SKILL.md).
