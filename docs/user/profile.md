# Profile

## Purpose

Every account has a profile page at `/<username>`. It shows the person's name, picture, summary, and
social links.

## Behavior

- Opening `/<username>` for an existing account shows that person's profile.
- Opening a username that no account has shows a "profile not found" page that names the username
  you tried. This covers a mistyped link and a username that is no longer in use. From there you can
  look the person up by name, or go home.
- A username has at most 30 characters: a letter, then letters and digits, with single `_` or `.`
  between them. A few names the app uses for its own pages, such as `settings` or `explore`, can't
  be chosen; the form says "That username is not available."

## Limits

- The "profile not found" page does not suggest similar usernames, and "Find people" doesn't work
  yet because search isn't available.
