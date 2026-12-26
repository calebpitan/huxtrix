'use client'

import type { ReactNode } from 'react'

import type { SpaceChoice } from '@/compositions/editor/chosen-space'
import { CONFLICT_COPY, CONFLICT_FIELD_LABELS } from '@/compositions/editor/draft-save-copy'
import type { SavedFieldsWithoutBody } from '@/compositions/editor/saved-fields'
import { useSpaces } from '@/compositions/editor/use-spaces'

import type { ComparedField } from './draft-compare'

type Renderers = {
  [K in ComparedField]?: (value: SavedFieldsWithoutBody[K], spaces: SpaceChoice[]) => ReactNode
}

const none = (text: string) => <span className="text-muted-foreground italic">{text}</span>

/** How each field reads; a field with none shows its value as text. */
const RENDERERS: Renderers = {
  type: (value) => (value === 'article' ? 'Article' : 'Post'),
  title: (value) => (value === '' ? none('No title') : value),
  subtitle: (value) => (value === '' ? none('No subtitle') : value),
  spaceId: (value, spaces) => {
    if (value === null) return none('No space')
    return spaces.find((space) => space.id === value)?.name ?? none('A space this page can’t name')
  },
  tags: (value) =>
    value.length === 0 ? none('No tags') : value.map((tag) => `#${tag}`).join(', '),
  visibility: (value) => (value === 'everyone' ? 'Everyone' : 'Members of the space'),
  rewardsEnabled: (value) => (value ? 'On' : 'Off'),
}

function renderValue<K extends ComparedField>(
  name: K,
  fields: SavedFieldsWithoutBody,
  spaces: SpaceChoice[],
): ReactNode {
  const render = RENDERERS[name]
  const value = fields[name]
  return render ? render(value, spaces) : String(value)
}

export interface ConflictFieldProps {
  name: ComparedField
  device: SavedFieldsWithoutBody
  saved: SavedFieldsWithoutBody
}

/** One field that differs, as a pair: what this device has, and what the saved copy has. */
export function ConflictField({ name, device, saved }: ConflictFieldProps) {
  const { spaces } = useSpaces()

  return (
    <div className="flex flex-col gap-1" data-component="conflict-field" data-field={name}>
      <dt className="text-sm font-medium">{CONFLICT_FIELD_LABELS[name] ?? name}</dt>
      <dd className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        <span className="text-muted-foreground">{CONFLICT_COPY.device}</span>
        <span className="min-w-0 break-words">{renderValue(name, device, spaces)}</span>
        <span className="text-muted-foreground">{CONFLICT_COPY.saved}</span>
        <span className="min-w-0 break-words">{renderValue(name, saved, spaces)}</span>
      </dd>
    </div>
  )
}
