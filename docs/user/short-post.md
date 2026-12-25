# Short post

## Purpose

Write a short post and publish it from Create, or turn it into an article when it needs more room.

## Behavior

On a wide window, choose Post in the header. Save draft and Post stay. The word count and Preview
leave the header. The writing column becomes a card with your name, your picture, a space, and the
post. Without a picture, the avatar shows the first letter of your first name and the first letter
of your last name.

The space control is the same list as on an article. Until you pick one, it reads “Choose a space”.

The post is one paragraph. Pressing Enter starts a new line in that paragraph. You can mark text as
code, add a link, or attach pictures from your computer. You can pick several at once, and you can
add more later, up to 10. Each picture shows on the card and in the feed preview. One picture is
wide. Two, three, or four sit in a grid. Five or more slide sideways, and the next one stays partly
in view. Each one uploads as soon as you pick it, with a bar, then "Processing…". If one fails, it
says why, and offers Retry when trying again can help. You can remove a picture while you are
editing, and that stops its upload. Pictures still uploading count toward the 10.

A ring beside the text counts toward 280. An emoji counts as one. A web address counts in full. Past
280 the ring and the count change color, and Post says how many characters to remove and posts
nothing. Otherwise Post asks “Post this?”. Confirming posts and opens the post. Cancel leaves the
draft as it is.

Under the card, “Going long? Turn this into an article” opens the article editor. Your writing stays
as it is, and the pictures follow it as one grid, in the same order, even one still uploading. The
space stays, and any title, subtitle, or cover you already had stays too. The pictures leave the
post gallery.

On a wide window the right side shows how the post will look in the feed, then Posting to and the
space guidelines. Preview on that panel shows the post as it reads, and the button changes to Edit.
The pictures stay. The image, code, and link controls hide while you are previewing. Posting to and
the guidelines match the article panel.

On a narrow window the right side is hidden. The card stays. The top bar is Cancel and Post.

## Decisions

- Post checks the post first. If it is empty, over 280 characters, or holds more than the one
  paragraph the post shows, it says so under the text and posts nothing. Otherwise it asks “Post
  this?”. Confirming saves what you wrote, posts it, and opens the post. While it posts, Post says
  Publishing… and the text cannot be changed.
- The count is what you see, including a full web address. Past 280, Post says how many characters
  to remove.
- A post holds up to 10 pictures. One is wide, two to four sit in a grid, and five or more slide
  sideways.
- Turning the post into an article keeps the space, the title, the subtitle, and the cover. The
  pictures become one grid in the article.

## Limits

The post's text saves itself as you write, like an article (see
[Article editor](article-editor.md)). Each picture is saved with the draft once it has finished
uploading, and is published with the post; one that is still uploading, or failed, is not. A draft
that was never saved is saved first, then its pictures upload. A post holds at most 10. The post
cannot hold a heading or a code block until you turn it into an article. Switching an article back
to Post shows its first paragraph; changing it keeps the rest of the article, pictures included, but
they stay in the article rather than moving into the gallery. Nothing is dropped, so such a draft
cannot be posted as a post while it holds more than that one paragraph (a heading, a list, a second
paragraph). Post changes nothing and says: “This draft holds more than a post can show: only one
paragraph of it appears here. Switch to Article to publish all of it.” In the article you can also
remove the rest. This is also true of a post you turned into an article and back: its pictures are
now in the writing, not in the gallery, so it cannot be posted as a post until you remove them in
the article. On a narrow window there is no feed preview and no Preview button.
