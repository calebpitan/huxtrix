'use client'

import { Fragment, useCallback } from 'react'

import { usePathname, useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { AppBarPortal, TopBarContent } from '@/compositions/appbar'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { useDraftOpenable } from './DraftBodyUnreadable'
import { DraftsLink } from './DraftsLink'
import { createRouteOf } from './paths'
import { PublishButtonLabel } from './publish/PublishButtonLabel'
import { usePublishRequest } from './publish/request'
import { useDraftPaths } from './use-draft-paths'

/**
 * The create routes' app bar: Cancel or Back, and Next, Post or Publish. A draft the page cannot
 * open gets only Cancel or Back.
 */
export function CreatorAppBar() {
  const router = useRouter()
  const pathname = usePathname()
  const editor = useTextEditor()
  const { publishing, requestPublish } = usePublishRequest()
  // By route kind, so a stored draft's routes are the same steps as the new draft's.
  const route = createRouteOf(pathname)
  const onCreate = route?.step === 'edit'
  const onPublish = route?.step === 'publish'
  const primaryIsPost = onCreate && editor.draft.type === 'post'
  const paths = useDraftPaths()
  const openable = useDraftOpenable()

  const handleLeading = useCallback(() => {
    if (onPublish) {
      router.push(paths.edit)
      return
    }

    // This is an implementation detail of the next-navigation-guard package and is not reliable
    const unstable_StackIndex = (window.history.state as Record<string, number>)
      .__next_navigation_guard_stack_index

    if (window.history.length > 1 && unstable_StackIndex !== 0) {
      // not at the top of the stack, so we can go back
      router.back()
    } else {
      // at the top of the stack, so we can replace the current page
      router.replace('/')
    }
  }, [onPublish, paths.edit, router])

  const handlePrimary = useCallback(() => {
    if (onPublish || editor.draft.type === 'post') {
      requestPublish()
      return
    }

    router.push(paths.publish)
  }, [editor.draft.type, onPublish, paths.publish, requestPublish, router])

  return (
    <Fragment>
      <AppBarPortal slots="topbar">
        <TopBarContent size="sm" name="Create" className="flex items-center justify-between pe-4">
          <Button className="text-base" variant="link" onClick={handleLeading}>
            {onPublish ? 'Back' : 'Cancel'}
          </Button>

          {onCreate && openable && <DraftsLink />}

          {openable && (
            <Button
              className="rounded-full px-5"
              variant="default"
              size="sm"
              disabled={publishing}
              aria-busy={publishing || undefined}
              onClick={handlePrimary}
            >
              <PublishButtonLabel
                publishing={publishing}
                label={onPublish ? 'Publish' : primaryIsPost ? 'Post' : 'Next'}
              />
            </Button>
          )}
        </TopBarContent>
      </AppBarPortal>

      <AppBarPortal slots={['bottombar', 'bottombar-lg']}>{null}</AppBarPortal>
    </Fragment>
  )
}
