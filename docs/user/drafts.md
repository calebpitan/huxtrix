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
save gets through, or, offline, until you undo the change before it could be sent. After the status,
the header counts the words and the minutes to read; when the window is too narrow for both, the
counts go first, and a status that does not fit is left out rather than cut short. A short post
shows nothing while saving works, and Could not save when it does not.

Whenever a save is failing, you are offline, or saving stopped, a notice under the header says so in
full, at every window width: that is where to read it. When saving stops, it says why: the draft is
too long, it was changed elsewhere, it was deleted or published, or you were signed out. When you
were signed out, Sign in opens a new tab; sign in there, then choose Try again. A published draft's
notice links to the post. When a save failed, the notice has Try again, and it stays in place while
the page retries.

When a save cannot get through but this browser has kept your latest changes, the header says Saved
on this device instead of Could not save, and the notice says so too. The next time you open the
draft in this browser, signed in to the same account, it comes back as you left it and is saved. The
copy is kept only in this browser, for this account, for up to 30 days. A picture that had not
finished uploading is not in it, and you have to add it again. After a draft is published or
deleted, nothing is kept.

A screen reader hears about saving only when something goes wrong (a save failed, you went offline,
or saving stopped, worded as the notice is) and once more when saving works again ("Saved"). Typing,
and each retry, say nothing.

## A draft that was deleted or published

When a save finds the draft deleted, or already published, the editor becomes read-only: the text
stays, and you can still select and copy it, but nothing you type changes it. The notice says what
happened.

## A draft changed somewhere else

When this draft was saved in another tab or on another device after this page last saved, saving
here stops so nothing is overwritten, and a dialog asks what to keep. It shows when the saved copy
last changed, each detail that differs (this device's and the saved copy's), and the text as one
document: text only on this device is underlined, text only in the saved copy is struck through, and
a screen reader hears which side each is on. In a long draft, paragraphs that are the same on both
sides are folded into one line, such as "12 unchanged paragraphs", with one paragraph shown on each
side of a change. Nothing is lost until you choose:

- **Keep this version** saves what this device has over the saved copy. The dialog closes at once,
  and the draft saves as it always does; the line under the header says "Kept this version." once it
  is saved.
- **Use the saved copy** shows the saved copy here; what only this device had is discarded. Its
  pictures (the cover, the gallery and the images in the text) are kept, including ones added on the
  other device. A picture this page was already showing stays as it was; one added on the other
  device may say it can't be shown right now until the page has fetched it. Pictures you added here
  that the saved copy doesn't have are dropped, and an upload still on its way is stopped.
- **Keep both as two drafts** keeps this version here and saves the saved copy as a separate draft,
  titled "Copy of …". Its images, cover and gallery are not copied. This version keeps its own
  pictures.

If this browser kept changes that never got saved, and the draft was then changed in another tab or
on another device, opening the draft here brings your changes back and shows this same dialog. Use
the saved copy also removes the changes this browser kept, so they don't come back the next time.

The pictures you added here are part of "this version": Keep this version saves them. The dialog
says when the cover or the gallery differs, in words ("Cover changed", how many images each side
has).

The dialog can't be dismissed without a choice, and its choices wait while the draft is being
published. Nothing is sent while it is open until you press a choice. If Keep both can't save the
copy (you're offline, say), the dialog stays open and says why; press it again to retry, or choose
another way. If you were signed out, choose Keep this version: the notice under the header then
offers Sign in. A copy that was already on its way when you chose another way may still appear in
your drafts. If the dialog can't load, a notice says to copy what you need; Try again loads it. If
the saved copy is identical to what you have, there is nothing to choose and no dialog shows.

If publishing finds that the draft changed elsewhere and nothing here was unsaved, the page shows
the latest version in place and asks you to review it, then publish.

## Leaving

Leaving Create asks only when something could not be saved: a save failed (also while it is being
tried again), you are offline, or the draft was refused. Try again saves every open draft and then
leaves. When this browser has kept the latest changes of every draft that could not be saved, the
question is "Saved on this device only", and Leave leaves: the changes are not lost, and they are
saved the next time you open the draft in this browser, signed in to the same account. When it has
not kept them all, the question is "Unsaved changes will be lost", and Leave anyway leaves without
the changes this browser has not kept.

It also asks when an image in any open draft is not in the draft yet: one still uploading would be
stopped ("An image is still uploading"), and one that didn't upload and is still shown was never
added ("An image didn't upload"). Keep editing stays, and the upload goes on; Leave leaves without
it. There is no Try again then, since trying again cannot save a picture. This is what it asks even
when this browser has kept your text, since a picture that had not finished uploading is not kept;
it then speaks only of the picture. An image you removed, or one that finished uploading, does not
ask. When nothing is at risk you leave at once and the changes are sent as you go. Closing or
reloading the tab asks, with the browser's own question, only when a change might not reach the
server in time. Moving between Create and the publish page keeps the draft and does not ask.

Coming back to a draft within a minute of leaving it with changes still unsent shows it as you left
it, and those changes are saved together with what you type next.

## Back and Forward

The browser's Back and Forward buttons bring back the draft you wrote on that page, also when you
pressed Next or left within a few seconds of typing, before the first save came back: the page moves
to the draft's own address and shows it. Following the Create link (the "+") or typing `/create`
starts a new, empty draft; a saved one stays at its own address.

## Your drafts

Your drafts are the articles and short posts you have started and not published. You can go back to
any of them, and delete the ones you no longer want.

Beside the article editor, on a wide window, Drafts lists your three most recently edited drafts,
not counting the one you are writing. Each shows its title and when it was last edited, such as
“Edited 2 hours ago”. An article without a title reads “Untitled”; a short post reads “Short post”.
Click a draft to open it. What you were typing in the draft you leave is kept, and saving it starts
at once. With no drafts, the section says “No drafts yet”, and has no View all; when the draft you
are writing is your only one, it says “No other drafts”.

When Drafts is not beside the editor (a narrower window, or a short post), a Drafts link at the top
opens the Drafts page instead. Following it starts saving the draft you leave.

View all opens the Drafts page, at `/create/drafts`. It lists every draft, the most recently edited
first, articles and short posts. Point at a time to see the exact date and time. With no drafts, it
says “No drafts yet” and offers Start a draft. Back returns to the draft you came from, and New
draft starts a new one. On a narrower window both are in the bar at the top.

To delete a draft, use the bin beside it. You are asked “Delete …?”, with the draft's title, and
told that it can't be undone. Delete removes it; it leaves both lists once it is deleted, and a
screen reader hears that it was deleted. If deleting fails, the draft stays and the page says so:
try again. Deleting a draft that is saving, or whose saving is failing, waits for the save already
on its way, then deletes the draft; changes not saved yet go with it. If a save gets no answer, this
can take up to half a minute. A deleted draft can't be brought back, and going back to it shows the
Drafts page instead.

A draft whose text this page can't read opens to a notice. Its See your drafts link opens the Drafts
page, where you can delete it.

The lists follow your writing: a draft you change moves to the top with its new title, and a new
draft shows once it is first saved, without a reload. A draft you make or change in another tab
shows here when you come back to this tab.

Signed out, the Drafts page asks you to sign in.

## Limits

- A change made in the last seconds before you leave Create is sent after you leave, and tried again
  for up to a minute. If none of those tries gets through, the change is lost, and you are not asked
  first, because nothing had failed yet when you left. A new draft in that state was never stored,
  so it is in no list. This browser keeps a copy of those changes: open the draft again here, signed
  in to the same account, and they come back and are saved.
- A draft deleted on another device is gone here too, with anything typed here that had not been
  saved.
- Back to a page whose draft this tab no longer knows (the tab was closed, or the draft was never
  saved and its minute ran out) shows what the server has at that address: an empty draft at that id
  if nothing was ever stored.
- The list holds your 200 most recently edited drafts. There is no search, sorting, or paging, and
  drafts are deleted one at a time. On a touch screen the exact time of an edit is not shown.
