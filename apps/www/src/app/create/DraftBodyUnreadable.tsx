'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { isDraftOpenable } from '@/compositions/editor/draft-store'

import { rememberDraftsReturn } from './drafts-return'

/**
 * Whether the scope's draft can be worked on here. A draft whose stored body could not be opened
 * (`bodyIssue` is set) is inert: the page shows {@link DraftBodyUnreadable} and offers only the way
 * out, because every other control (the type switch, Preview, Save draft, Next, Post, Publish, the
 * space chooser, the publish form) could write over a body this page never read. Every create
 * control reads it here, and the store's save paths read the same `isDraftOpenable`, so the rule
 * is decided once.
 */
export function useDraftOpenable() {
  return isDraftOpenable(useTextEditor())
}

export interface DraftBodyUnreadableProps {
  /** The draft's title, to name it by; `''` for an untitled draft. */
  title: string
}

/**
 * Shown in place of the editor, and of everything that acts on the draft, when its stored body
 * cannot be opened here: a format this page does not know, or a shape the editor would reject.
 * Nothing is saved over the body. The heading breaks anywhere when it must, so a title with a long
 * run and no space (a pasted address, one long word) never makes the page wider than the window.
 */
export function DraftBodyUnreadable({ title }: DraftBodyUnreadableProps) {
  const pathname = usePathname()
  const name = title.trim() ? `“${title.trim()}”` : 'This draft'

  // The way out: the drafts page, where this draft can be deleted like any other. Its Back returns
  // here, to this draft's address.
  const handleSeeDrafts = () => rememberDraftsReturn(pathname)

  return (
    <section
      data-component="draft-body-unreadable"
      aria-labelledby="draft-body-unreadable-title"
      className="mx-auto flex w-full min-w-0 max-w-[460px] flex-col gap-2 px-6 pt-16 text-center"
    >
      <h2
        id="draft-body-unreadable-title"
        className="text-foreground text-xl font-semibold [overflow-wrap:anywhere]"
      >
        {name} can’t be opened here
      </h2>
      <p className="text-muted-foreground text-base leading-[1.6]">
        Its text was saved in a form this page can’t read. Nothing has been changed.
      </p>
      <p className="mt-2 text-base">
        <Link
          href="/create/drafts"
          onClick={handleSeeDrafts}
          className="text-foreground underline underline-offset-4"
        >
          See your drafts
        </Link>
      </p>
    </section>
  )
}
