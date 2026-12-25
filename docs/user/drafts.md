# Drafts

How Create keeps what you write: for articles and for short posts alike.

## Saving as you write

Your draft saves itself a few seconds after you stop typing, and at least once a minute while you
keep typing. Moving the cursor or selecting text is not a change and saves nothing. A title, a
subtitle, a tag, or some writing is enough to save; a space or an option alone is not.

The first save gives the draft its own address: the address bar changes from `/create` to `/create/`
and the draft's id, without reloading, and the cursor, the selection and Undo stay as they were. On
the publish page it changes from `/create/publish` to the draft's own publish page the same way.
That address opens the draft again later.

Save draft, in the header, saves every draft you have open in Create at once.

## What the page tells you

An article's header shows Saving… while a save is on its way, Saved, with a green dot, while what
you see is what is stored, and Could not save when a save failed, you are offline, or saving
stopped. Once a save has failed, it keeps saying Could not save while the page tries again, until a
save gets through, or, offline, until you undo the change before it could be sent. A short post
shows nothing while saving works, and Could not save when it does not.

When saving stops, a notice under the header says why: the draft is too long, it was changed
elsewhere, it was deleted or published, or you were signed out. When you were signed out, Sign in
opens a new tab; sign in there, then choose Try again. A published draft's notice links to the post.
On a narrow window the notice also says when a save failed or you are offline, with Try again, and
it stays in place while the page retries.

A screen reader hears about saving only when something goes wrong (a save failed, you went offline,
or saving stopped, worded as the notice is) and once more when saving works again ("Saved"). Typing,
and each retry, say nothing.

## A draft that was deleted or published

When a save finds the draft deleted, or already published, the editor becomes read-only: the text
stays, and you can still select and copy it, but nothing you type changes it. The notice says what
happened. A draft changed in another tab stays editable; the notice says so.

## Leaving

Leaving Create asks only when something could not be saved: a save failed (also while it is being
tried again), you are offline, or the draft was refused. Try again saves every open draft and then
leaves. Leave anyway leaves without the unsaved changes. Otherwise you leave at once and the changes
are sent as you go. Closing or reloading the tab asks, with the browser's own question, only when a
change might not reach the server in time. Moving between Create and the publish page keeps the
draft and does not ask.

Coming back to a draft within a minute of leaving it with changes still unsent shows it as you left
it, and those changes are saved together with what you type next.

## Back and Forward

The browser's Back and Forward buttons bring back the draft you wrote on that page, also when you
pressed Next or left within a few seconds of typing, before the first save came back: the page moves
to the draft's own address and shows it. Following the Create link (the "+") or typing `/create`
starts a new, empty draft; a saved one stays at its own address.

## Limits

- A change made in the last seconds before you leave Create is sent after you leave, and tried again
  for up to a minute. If none of those tries gets through, the change is lost, and you are not asked
  first, because nothing had failed yet when you left. A new draft in that state was never stored,
  so it is in no list. A way to recover such changes is planned (#73).
- In development builds the leave prompt does not open for link clicks (#53); production builds ask.
- Back to a page whose draft this tab no longer knows (the tab was closed, or the draft was never
  saved and its minute ran out) shows what the server has at that address: an empty draft at that id
  if nothing was ever stored.
