# Profile

## Purpose

Every account has a profile page at `/<username>`. It shows the person's name, picture, summary, and
social links.

## Behavior

- Opening `/<username>` for an existing account shows that person's profile.
- Opening a username that no account has shows a "page not found" page. This covers a mistyped link
  and a link to a username that is no longer in use.

## Limits

- The "page not found" page is a plain one. It does not suggest similar usernames or link back to
  the feed.
