'use client'

import { ChangeEvent, ComponentProps, useCallback, useEffect, useRef, useState } from 'react'

import { SUBTITLE_MAX_LENGTH, TITLE_MAX_LENGTH } from '@hux/content'

import { TrailingBlockPlugin, Value } from 'platejs'
import { Plate, TPlateEditor, usePlateEditor } from 'platejs/react'

import { ArticleImageNotes } from '@/components/editor/ArticleImageNotes'
import {
  type PlacedUpload,
  cancelUploadsLeft,
  placedUploadsIn,
  uploadIdsIn,
} from '@/components/editor/image-uploads-in'
import { AutoformatKit } from '@/components/editor/plugins/autoformat-classic-kit'
import { BasicNodesKit } from '@/components/editor/plugins/basic-nodes-kit'
import { BlockPlaceholderKit } from '@/components/editor/plugins/block-placeholder-kit'
import { BlockSelectionKit } from '@/components/editor/plugins/block-selection-kit'
import { CodeBlockKit } from '@/components/editor/plugins/code-block-kit'
import { DndKit } from '@/components/editor/plugins/dnd-kit'
import { ExitBreakKit } from '@/components/editor/plugins/exit-break-kit'
import { ImageKit } from '@/components/editor/plugins/image-kit'
import { ImageSessionPlugin } from '@/components/editor/plugins/image-session-kit'
import { LinkKit } from '@/components/editor/plugins/link-kit'
import { ListKit } from '@/components/editor/plugins/list-classic-kit'
import { MathKit } from '@/components/editor/plugins/math-kit'
import { SlashKit } from '@/components/editor/plugins/slash-kit'
import { SuggestionKit } from '@/components/editor/plugins/suggestion-kit'
import { useImageSession } from '@/components/images/image-session'
import { EditorContainer } from '@/components/ui/editor'
import { useBreakpoint } from '@/hooks/use-breakpoint'
import { cn } from '@/lib/utils'

import { PlainEditor, PlainEditorToolbar } from './PlainEditor'
import { SpaceChip } from './SpaceChip'
import { useDraftEditorId, useDraftReadOnly, useTextEditor } from './TextEditorProvider'
import { TitleEditor } from './TitleEditor'
import { ArticlePreviewHeading } from './article-preview-heading'
import { CoverChip } from './cover-chip'
import { type DraftBody, draftBodyNodes } from './draft-body'
import { useEditorFocusRequests } from './editor-focus'

export interface ArticleEditorProps extends Omit<ComponentProps<'div'>, 'onChange'> {
  /**
   * The editor's value, on a change of the text only (Plate's `onValueChange`): a cursor move or a
   * selection calls nothing. Passed by reference, never serialised here.
   */
  onChange?: (value: Value) => void
}

export type ArticleEditor = TPlateEditor<Value, (typeof ArticleEditorKit)[number]>

const EMPTY_PLATE_VALUE: Value = [{ type: 'p', children: [{ text: '' }] }]

function plateValueFromBody(body: DraftBody): Value {
  const nodes = draftBodyNodes(body)
  if (nodes && nodes.length > 0) return nodes as Value
  return EMPTY_PLATE_VALUE
}

export const ArticleEditorKit = [
  ...BasicNodesKit,
  ...ImageKit,
  ...LinkKit,
  ...ListKit,
  ...CodeBlockKit,
  ...MathKit,
  ...AutoformatKit,
  ...BlockPlaceholderKit,
  ...BlockSelectionKit,
  ...DndKit,
  ...ExitBreakKit,
  ...SlashKit,
  ...SuggestionKit,
  TrailingBlockPlugin,
]

export function ArticleEditor({ className, onChange, ...rest }: ArticleEditorProps) {
  const isXLarge = useBreakpoint('xl')

  const editorContainerRef = useRef<HTMLDivElement>(null)

  const ctx = useTextEditor()
  const previewing = ctx.state.mode === 'preview' && ctx.draft.type === 'article'
  // Published or deleted elsewhere: nothing typed here could be saved.
  const readOnly = useDraftReadOnly()
  const showToolbar = ctx.draft.type === 'article' && ctx.state.mode !== 'preview' && !readOnly
  // Read once, for the editor's first value: later bodies come from the editor itself.
  const [value] = useState<Value>(() => plateValueFromBody(ctx.draft.body))

  const editorId = useDraftEditorId('article')
  const editor: ArticleEditor = usePlateEditor({
    id: editorId,
    value,
    plugins: ArticleEditorKit,
  })
  // The page focuses the editor after a conflict's choice (`requestEditorFocus`).
  useEditorFocusRequests(editor)

  // The editor's transforms (insert, drop, paste) read the draft's images from the plugin.
  const imageSession = useImageSession()
  useEffect(() => {
    editor.setOption(ImageSessionPlugin, 'session', imageSession)
  }, [editor, imageSession])

  // The uploads the document shows: one that leaves it, by any edit, is canceled.
  const shownUploadsRef = useRef<Set<string> | null>(null)
  shownUploadsRef.current ??= uploadIdsIn(value)
  // The same with their places, for the announcer: set only when the uploads shown or their
  // places change, not on every keystroke.
  const [bodyUploads, setBodyUploads] = useState<readonly PlacedUpload[]>(() =>
    placedUploadsIn(value),
  )

  // A change of the value only (a cursor move calls nothing): the walks for the uploads run here,
  // and the body goes to the draft as nodes, by reference.
  const handleValueChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onValueChange']>>(
    ({ value }) => {
      const shown = uploadIdsIn(value)
      if (imageSession.images && shownUploadsRef.current) {
        cancelUploadsLeft(shownUploadsRef.current, shown, imageSession.images)
      }
      const placed = placedUploadsIn(value)
      setBodyUploads((before) => (samePlaces(before, placed) ? before : placed))
      shownUploadsRef.current = shown
      onChange?.(value)
    },
    [imageSession.images, onChange],
  )

  const handleTitleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    ctx.updateDraft({ title: event.target.value.replace(/\n/g, '') })
  }

  const handleSubtitleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    ctx.updateDraft({ subtitle: event.target.value.replace(/\n/g, '') })
  }

  useEffect(() => {
    const undo = () => {
      document.documentElement.style.overflowY = null!
      document.body.style.overflowY = null!
    }

    if (isXLarge) return undo()

    document.documentElement.style.overflowY = 'hidden'
    document.body.style.overflowY = 'hidden'

    return undo
  }, [isXLarge])

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)} {...rest}>
      <Plate
        editor={editor}
        onValueChange={handleValueChange}
        readOnly={previewing || readOnly}
        primary
      >
        {showToolbar ? (
          <div className="bg-background sticky top-0 z-30 w-full shrink-0 px-2 pt-3.5 lg:top-[var(--create-header-height,0px)] lg:px-8">
            <PlainEditorToolbar className="bg-muted/30 w-full justify-between" />
          </div>
        ) : null}
        <EditorContainer
          key={previewing ? 'preview' : 'edit'}
          className="h-auto min-h-0 flex-1 px-2 pt-12 lg:px-0 xl:overflow-y-visible"
          ref={editorContainerRef}
        >
          <div className="flex w-full flex-col gap-6 lg:px-28">
            <div className="flex flex-col gap-6 ps-6 lg:ps-0">
              {previewing ? null : (
                <div className="flex items-center gap-2">
                  <SpaceChip />
                  <CoverChip />
                </div>
              )}
              <div className="flex flex-col gap-2">
                {previewing ? (
                  <ArticlePreviewHeading title={ctx.draft.title} subtitle={ctx.draft.subtitle} />
                ) : (
                  <>
                    <TitleEditor
                      id="title-editor"
                      className="py-2 text-5xl font-extrabold tracking-tighter"
                      placeholder="Title"
                      maxLength={TITLE_MAX_LENGTH}
                      readOnly={readOnly}
                      value={ctx.draft.title}
                      onChange={handleTitleChange}
                    />
                    <TitleEditor
                      id="subtitle-editor"
                      className="text-foreground/70 py-1 text-lg font-medium"
                      placeholder="Subtitle if you like..."
                      maxLength={SUBTITLE_MAX_LENGTH}
                      readOnly={readOnly}
                      value={ctx.draft.subtitle}
                      onChange={handleSubtitleChange}
                    />
                  </>
                )}
              </div>
            </div>

            <PlainEditor
              variant="none"
              className="h-fit pb-72 ps-6 lg:-ms-6 lg:w-[calc(100%+1.5rem)]"
              placeholder={
                previewing ? undefined : 'Type / to insert a heading, image, code block…'
              }
              data-editor-root={true}
            />
            <ArticleImageNotes uploads={bodyUploads} />
          </div>
        </EditorContainer>
      </Plate>
    </div>
  )
}

function samePlaces(a: readonly PlacedUpload[], b: readonly PlacedUpload[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (upload, index) => upload.uploadId === b[index]?.uploadId && upload.place === b[index].place,
    )
  )
}
