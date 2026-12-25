# Publish

## Purpose

Choose where an article appears, then publish it. A short post stays on Create and does not use this
page.

## Behavior

Next on an article opens this page. What you already wrote is still there. Back to editing returns
to the article. On a phone the top bar says Back and Publish. On a wide window the column header
also has Save draft, and the save status: Saving… while a save is on its way, Draft saved when what
you see is stored, and Could not save otherwise. When saving stops, a notice under the header says
why, as in the editor.

The page asks where the article appears.

- Space is required. The choices are Tech, Food, DIY, Productivity, Home, Life, and Maths & Science.
  The one you pick is filled and shows a check. While the spaces load, grey pills stand in for them.
  If they cannot be loaded, the page says “Couldn't load spaces.” and offers Try again.
- Cover image is optional. You can drop a picture or browse for one: a JPEG, PNG, WebP, or GIF of up
  to 10 MB. It shows in the box at once, with a bar while it uploads and "Processing…" after. If it
  fails, the box says why, and offers Retry when trying again can help. You can replace it or remove
  it. While a new picture uploads, your draft keeps the old one; removing a new picture that failed
  brings the old one back. If you drop several pictures, the first is the cover and a line says how
  many others were not used. 16:9 works best.
- Tags take up to five. As you type, the field suggests tags that start with what you typed, and you
  can create one that is not in the list. Press space to finish a tag as you typed it. Press Enter
  to add the highlighted row, which is the top suggestion unless you moved to another row. A tag is
  kept in lower case, and a leading # is dropped, so “Git”, “ git ” and “#git” are all the tag git.
  A tag is at most 40 characters. Each tag has an X that removes it. The count reads how many of
  five you have used. A sixth tag is refused. If suggestions cannot be loaded, the list says
  “Suggestions unavailable”, and you can still create the tag.
- Visibility is Everyone or Space members.
- Allow rewards is on when you arrive. You can turn it off.
- Publish now is immediate. Schedule picks a date and a time. Clear removes that time. Nothing is
  sent out on a timer.

Publish checks the article first. If something would stop it from being published, the page says
what beside that part and publishes nothing: a missing title, a missing space or one that no longer
exists, more than five tags, or something in the writing that cannot be published yet (such as a
toggle list, a table or a link without a usable address). What is edited on the previous page, the
title and the writing, is listed under the header. The cursor moves to the first thing to fix. A
message goes as soon as you change what it is about, and switching between Article and Post clears
them all. A message about a post with no writing also goes when you add an image, and one about too
many images goes when you change the writing, the cover or the images. If you change it back to what
it was, the message comes back, because it is true again. Publish checks again when you press it.
When nothing is in the way, Publish asks “Publish this?”. Cancel leaves the draft as it is. If you
set a time in Schedule, the question also says that scheduling is not available yet and that
confirming publishes now, not at the time you set.

Confirming saves your latest changes first, then publishes. Every Publish button says Publishing…
and nothing on the page can be changed until it is done. Then the page goes to the published
article. The draft leaves your drafts. Going Back to it takes you to the article again.

If your latest changes cannot be saved, or the server does not answer, nothing is published, and the
page says so above the form, with the cursor there. Publishing again is safe: it never publishes the
article twice. Once your changes are saved again, that message goes. If the draft was changed in
another tab or on another device, nothing is published: when you had unsaved changes, a dialog asks
which version to keep; otherwise the page shows the latest version. Review it, then publish.

On a wide window the right side shows the article as a feed card, then a checklist. Preview, beside
“In the feed”, opens the article as it reads. The card uses the subtitle as the excerpt, or the
first paragraph when the subtitle is empty, and it shows the cover when you added one. A line under
the card reminds you of that while the subtitle or the cover is missing. The checklist marks title
and subtitle, the space, the tags, and the cover only when those are filled in. A finished row is a
green circle with a check. An open row is a dashed circle. The cover can stay empty. Below that
width the card is hidden and the same checklist sits under the form.

There is no control for sharing the article as a highlight.

## Decisions

- Publish asks before it posts, and it stays available even when a required field is empty.
- Nothing can be changed while publishing, so what you see is what is published.
- Schedule does not publish later: Publish always publishes now.
- A short post sent to this page returns to Create.
- A very long code block is published with all its code, shown without colours.

## Limits

Changes on this page save themselves, as in the editor. A cover is saved with the draft once it has
finished uploading: until a new cover has finished uploading, the saved draft keeps the old one, and
if the upload fails the old one stays. A draft that was never saved is saved first, then its cover
uploads. Publish waits for images still uploading. If a picture in the article didn't upload,
Publish says so and that you go back to editing to see why; nothing is published. These messages go
by themselves once the picture has finished uploading, or once you remove the one that failed. The
chosen time is not saved, and nothing publishes on a schedule. On a narrow window there is no feed
card, and Save draft stays on the wide header.
