# Article editor

## Purpose

Write an article, read it back, and continue to the publish step. You can also switch the header to
a short post and post from this page.

## Behavior

Open Create. The page uses the same sidebar as the rest of Huxtrix.

You need to be signed in. Signed out, Create and the publish page show “Got your ticket?” with Sign
in and Create account. After you sign in or create an account, you come back to the page you opened.

On a wide window the header, the format pill, and the writing share one column. The pill sits just
inside the header, and the space, the cover, the title, the subtitle, and the writing sit further
in, on one left edge. The title is large and tight. The subtitle is a medium weight and dimmer than
the title. The pill has a faint fill. It holds undo, redo, insert, text style, bold, italic,
strikethrough, code, highlight, link, the three lists, and indent. More holds keyboard input,
superscript, and subscript, and sits at the pill’s right end. On a narrow screen the controls scroll
sideways inside the pill.

While you are writing, two chips sit above the title. Each is about 40px tall, and the page color
shows through them. The space chip has a solid border. Add cover has a dashed border until you pick
an image. The space chip reads “Choose a space” until you pick one. Opening it shows a search box
and up to twenty spaces. Today those are Tech, Food, DIY, Productivity, Home, Life, and Maths &
Science. Each one shows a member count. Maths & Science shows 115k members. Typing a name finds a
space even when it was not among those twenty. The chip then shows the name you picked, such as
Tech. While the list of spaces loads, opening the chip says “Loading spaces…”, and a chip whose
space is not known yet reads “Loading space…”. If the list cannot be loaded, the menu says “Couldn't
load spaces.” and offers Try again.

Add cover picks an image from your computer and shows it on the chip. Choose the image again to
replace it, or remove it. Reloading the page clears the image. It is not uploaded.

Pictures you attached on a short post show in the writing after you turn that post into an article.
They sit after the paragraph, in one grid. Image in the insert menu also picks pictures from your
computer, and you can pick several at once. One picture sits in a 4:3 frame with a light fill behind
it, and the whole picture stays visible. Pictures that follow each other share that same frame as
squares. The frame stays the same size as you add more, and the squares get smaller, down to a small
limit. Past that, the frame scrolls. While you are writing, each picture has a remove button, and
the frame has a button to add more from your computer. Those join the same group. In a grid, drag a
square onto another to change their order. Click a square to open it. A drag does not open it.
Swipe, the arrow keys, or the arrows on either side move through the pictures in that group. Escape,
the dark area, or Close dismisses it. A paragraph between pictures shows each one in its own frame.
Reloading the page clears them. They are not uploaded.

An empty line reads “Type / to insert a heading, image, code block…”. Typing / opens the insert
menu. A code block is a rounded panel with the language and a copy icon in its top corner. Copy
copies the code.

Preview hides the chips and shows the title, the subtitle, and the writing. Pictures stay in the
same frames, and a square still opens. The remove, add, and drag controls hide.

On a wide window, a header sits at the top of that column.

- Post and Article sit in a light capsule with a thin border. Article is selected when you open the
  page. Choosing Post changes the header to Save draft and Post and opens the short post composer.
- The status line counts words in the title, the subtitle, and the writing. With at least one word
  it also shows a read time, such as `168 words · 1 min read`. At zero words it shows `0 words`.
- Preview shows an eye beside the word and has no fill of its own. It hides the format pill and
  shows the title, the subtitle, and the writing as they read. The button changes to Edit. Save
  draft and Next stay.
- Save draft has no fill until you point at it. It saves at once every draft you have open in
  Create. The status line shows Saving… while a save is on its way, Saved, with a green dot, while
  what you see is what is stored, and Could not save when a save failed, you are offline, or saving
  stopped.
- Next is a filled button with an arrow after the word. It opens the publish page. Coming back still
  shows what you typed. That page is described in [Publish](publish.md).

Choosing Post hides the status line, Preview, and the format pill. Save draft still saves. Post asks
“Post this?”. Confirming posts and leaves you on Create. Cancel leaves the draft as it is.

On a phone the top bar is Cancel and Next. After you choose Post, that button is Post and asks the
same question. On the publish page that bar is Back and Publish. The mode choice, the word count,
Preview, and Save draft stay on the wide header.

On a wide window, the right side follows the article. That column is wider than the Popular list on
the home page.

- Posting to names the space you picked. Tech through Life also show a member count, such as 289k
  members for Tech. Maths & Science shows the name and no count. Joined sits beside the name and
  does not ask to join. Change opens the same space list as the chip above the title. Until you pick
  a space, that row is empty.
- Tech shows three writing guidelines. Any other space shows “Guidelines for this space will go
  here.”
- Outline lists the headings in the article. A straight line runs beside them. The heading for the
  section you are writing in is marked in that line, and its words are stronger. Clicking a heading
  moves the cursor there and brings that heading into view. With no headings it says “No headings
  yet”.
- Drafts says “No drafts yet”.

Preview, Save draft, and Next stay in the column header.

Your draft saves itself a few seconds after you stop typing, and at least once a minute while you
keep typing. The first save gives the draft its own address: the address bar changes from `/create`
to `/create/` and the draft's id, without reloading, and the cursor stays where it was. That address
opens the draft again later. A title, a subtitle, a tag, or some writing is enough to save; a space
or an option alone is not.

When saving stops, a notice under the header says why: the draft is too long, it was changed
elsewhere, it was deleted or published, or you were signed out. When you were signed out, Sign in
opens a new tab; sign in there, then choose Try again. A published draft's notice links to the post.
On a narrow window the notice also says when a save failed or you are offline.

Leaving Create asks only when something could not be saved: the last save failed, you are offline,
or the draft was refused. Try again saves every open draft and then leaves. Leave anyway leaves
without the unsaved changes. Otherwise you leave at once and the changes are sent as you go. Closing
or reloading the tab asks, with the browser's own question, only when a change might not reach the
server in time. Moving between Create and the publish page keeps the draft and does not ask.

Coming back to a draft within a minute of leaving it with changes still unsent shows it as you left
it, and those changes are saved together with what you type next.

Following the Create link again after a draft was saved starts a new, empty draft. The saved one
stays at its own address.

A saved draft whose text this page can’t read opens to a notice instead of the editor: “Your title
can’t be opened here”, and that nothing has been changed. The page then offers only Cancel, so
nothing you do there can change the draft. Its publish page takes you back to the notice. It shows
no save status and leaving it never asks, since nothing there is saved.

## Decisions

- On a wide window, the mode choice and the actions sit on the edges of the column header. The
  format pill sits just inside those edges and stays under the header while the writing scrolls. The
  writing sits further in.
- Preview is the same column. Edit brings the format pill back. Post hides the pill.
- Next opens the publish page. Post asks first and stays on Create.
- One picture stays in a 4:3 frame. Pictures that follow each other share one square grid of that
  same size. Clicking a square opens that picture. While you are writing, you can remove a picture,
  add more into that group, and drag squares to reorder them. Preview hides those controls.

## Limits

Post does not store the post yet. The cover image is not saved with the draft, and pictures in the
writing are not stored either. If a draft's writing cannot be opened, nothing you change in that
draft is saved. Choosing Post opens the short post composer. This side panel is replaced by the
short post panel on a wide window. The publish page is described in [Publish](publish.md). Drafts
are not listed. On a narrow window the panel is hidden.
