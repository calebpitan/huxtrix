'use client'

import { ChangeEvent, ComponentProps, useCallback, useEffect, useMemo, useRef } from 'react'

import { SUBTITLE_MAX_LENGTH, TITLE_MAX_LENGTH } from '@hux/content'

import { KEYS, TrailingBlockPlugin, Value } from 'platejs'
import { Plate, TPlateEditor, usePlateEditor } from 'platejs/react'

import { AutoformatKit } from '@/components/editor/plugins/autoformat-classic-kit'
import { BasicNodesKit } from '@/components/editor/plugins/basic-nodes-kit'
import { BlockPlaceholderKit } from '@/components/editor/plugins/block-placeholder-kit'
import { BlockSelectionKit } from '@/components/editor/plugins/block-selection-kit'
import { CodeBlockKit } from '@/components/editor/plugins/code-block-kit'
import { DndKit } from '@/components/editor/plugins/dnd-kit'
import { ExitBreakKit } from '@/components/editor/plugins/exit-break-kit'
import { ImageKit } from '@/components/editor/plugins/image-kit'
import { LinkKit } from '@/components/editor/plugins/link-kit'
import { ListKit } from '@/components/editor/plugins/list-classic-kit'
import { MathKit } from '@/components/editor/plugins/math-kit'
import { SlashKit } from '@/components/editor/plugins/slash-kit'
import { SuggestionKit } from '@/components/editor/plugins/suggestion-kit'
import { EditorContainer } from '@/components/ui/editor'
import { useBreakpoint } from '@/hooks/use-breakpoint'
import { cn } from '@/lib/utils'

import { PlainEditor, PlainEditorToolbar } from './PlainEditor'
import { SpaceChip } from './SpaceChip'
import { useDraftEditorId, useTextEditor } from './TextEditorProvider'
import { TitleEditor } from './TitleEditor'
import { ArticlePreviewHeading } from './article-preview-heading'
import { CoverChip } from './cover-chip'
import { platePlainText } from './draft-text'

export interface ArticleEditorProps extends Omit<ComponentProps<'div'>, 'onChange'> {
  onChange?: (value: string) => void
}

export type ArticleEditor = TPlateEditor<Value, (typeof ArticleEditorKit)[number]>

const EMPTY_PLATE_VALUE: Value = [{ type: 'p', children: [{ text: '' }] }]

function plateValueFromBody(body: string): Value {
  if (!body) return EMPTY_PLATE_VALUE
  try {
    const parsed: unknown = JSON.parse(body)
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as Value
  } catch {
    return EMPTY_PLATE_VALUE
  }
  return EMPTY_PLATE_VALUE
}

function containsImage(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(containsImage)
  if (typeof node !== 'object' || node === null) return false
  if ('type' in node && node.type === KEYS.img) return true
  if ('children' in node && Array.isArray(node.children)) return containsImage(node.children)
  return false
}

function serializePlateBody(value: Value): string {
  if (platePlainText(value).trim().length === 0 && !containsImage(value)) return ''
  return JSON.stringify(value)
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
  const showToolbar = ctx.draft.type === 'article' && ctx.state.mode !== 'preview'
  const value = useMemo<Value>(() => plateValueFromBody(ctx.draft.body), [ctx.draft.body])

  const editorId = useDraftEditorId('article')
  const editor: ArticleEditor = usePlateEditor({
    id: editorId,
    value,
    plugins: ArticleEditorKit,
  })

  const handleChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onChange']>>(
    ({ value }) => {
      onChange?.(serializePlateBody(value))
    },
    [onChange],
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
      <Plate editor={editor} onChange={handleChange} readOnly={previewing} primary>
        {showToolbar ? (
          <div className="bg-background sticky top-[var(--create-header-height,0px)] z-30 w-full shrink-0 px-2 pt-3.5 lg:px-8">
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
                      value={ctx.draft.title}
                      onChange={handleTitleChange}
                    />
                    <TitleEditor
                      id="subtitle-editor"
                      className="text-foreground/70 py-1 text-lg font-medium"
                      placeholder="Subtitle if you like..."
                      maxLength={SUBTITLE_MAX_LENGTH}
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
          </div>
        </EditorContainer>
      </Plate>
    </div>
  )
}
