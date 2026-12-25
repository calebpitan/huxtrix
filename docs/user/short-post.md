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
in view. You can remove a picture while you are editing. Reloading the page clears them. They are
not uploaded.

A ring beside the text counts toward 280. An emoji counts as one. A web address counts in full. Past
280 the ring and the count change color, and Post says how many characters to remove and posts
nothing. Otherwise Post asks “Post this?”. Confirming posts and opens the post. Cancel leaves the
draft as it is.

Under the card, “Going long? Turn this into an article” opens the article editor. The post is the
first paragraph, and the pictures follow it in the writing as one grid. The space stays, and any
title, subtitle, or cover you already had stays too. The pictures leave the post gallery.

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
[Article editor](article-editor.md)). The pictures are not saved with the draft, so a published post
has no pictures yet, and a post of pictures with no text cannot be published. A post holds at
most 10. The post cannot hold a heading or a code block until you turn it into an article. A draft
switched from Article to Post cannot be posted while it holds more than the one paragraph the post
shows (a heading, a list, a second paragraph): Post says so and changes nothing. Switching back to
Article publishes all of it. Switching back to Post and changing the text drops the pictures that
moved into the article. On a narrow window there is no feed preview and no Preview button.
