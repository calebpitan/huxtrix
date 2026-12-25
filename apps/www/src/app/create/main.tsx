'use client'

import { Fragment } from 'react'

import dynamic from 'next/dynamic'

import { useDeletedDraftExit } from './deleted-draft-exit'

const PostCreator = dynamic(() => import('./creator').then((m) => m.PostCreator), {
  ssr: false,
})

export function CreatorMain() {
  const deleted = useDeletedDraftExit()
  if (deleted) return null

  return (
    <Fragment>
      <PostCreator />
    </Fragment>
  )
}
