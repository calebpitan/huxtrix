# Reading a post

## Purpose

Every published post has its own page, which anyone with the link can read.

## Behavior

- An article lives at `/<username>/<slug>`, for example `/ada/on-engines`. A short post lives at
  `/<username>/<id>`. Opening an article by its id, or an id in lower case, takes you to its one
  address.
- An article shows its cover, title, subtitle, the author, the space it was posted in, the date and
  how long it takes to read, then the body and its tags. A short post shows the author, the date,
  its text with its line breaks, and its pictures.
- Links in a post open in a new tab. A post can hold formatted text, headings, quotes, lists and
  checklists, code with colours, equations and images.
- A post for members of a space shows "Members only" to its author. Anyone else sees a "Private"
  page: sign in, or switch account if you're signed in, and you come back to the same post.
- A post that doesn't exist shows "This post isn't here", with a link to the author's profile. An
  author who doesn't exist shows "Profile not found".

## Limits

- Only the author can read a members-only post for now: spaces don't have members yet.
- The username in the address must match its case exactly, and has no `@`.
- The date is shown in UTC, so near midnight it can differ from your own day by one.
- A very long post is cut, and the page says the rest can't be shown. Very long code blocks are
  shown without colours, and equations past a limit are shown as their source.
- There is no button to copy a post's link; use the address bar.
