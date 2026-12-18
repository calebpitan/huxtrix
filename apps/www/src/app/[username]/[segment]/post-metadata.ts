import { readableText, shortPostTitle } from '@hux/content'

import type { Metadata } from 'next'

import { forbiddenMetadata, notFoundMetadata } from '@/compositions/error/metadata'

import type { PostRoute } from './post-route'

/**
 * The metadata of a post address, from the same outcome the page renders. A refusal gets the
 * metadata of the page that replaces it, and never anything of the post: a short post's title is
 * computed from its text only for a viewer who may read it.
 */
export function postMetadata(route: PostRoute): Metadata {
  switch (route.kind) {
    case 'reserved':
      return notFoundMetadata
    case 'no-author':
      return { title: 'Profile not found — Huxtrix' }
    case 'no-post':
      return { title: 'Post not found — Huxtrix' }
    case 'forbidden':
      return forbiddenMetadata
    case 'post': {
      const { post, canonical } = route
      const title =
        post.type === 'article'
          ? `${post.title} — Huxtrix`
          : shortPostTitle(
              post.author.names.name,
              post.body.status === 'ok' ? readableText(post.body.nodes) : '',
            )
      return {
        title,
        ...(post.excerpt ? { description: post.excerpt } : {}),
        // Relative: there is no `metadataBase`, so Next writes it as the path.
        alternates: { canonical },
      }
    }
  }
}
