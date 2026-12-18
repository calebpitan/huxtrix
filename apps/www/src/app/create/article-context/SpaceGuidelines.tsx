'use client'

import { useChosenSpace } from '@/compositions/editor/use-spaces'

const TECH_GUIDELINES = [
  'Show your work with code, steps or screenshots.',
  'Credit sources and link to the original.',
  'Keep promotion out of the main post.',
]

const SHARED_PLACEHOLDER = 'Guidelines for this space will go here.'

export function SpaceGuidelines() {
  const chosen = useChosenSpace()
  if (chosen.kind !== 'chosen') return null

  // Fixed copy keyed by slug until spaces can be edited.
  const lines = chosen.space.slug === 'tech' ? TECH_GUIDELINES : [SHARED_PLACEHOLDER]

  return (
    <section className="bg-muted/30 rounded-2xl p-5">
      <h2 className="text-sm font-semibold">Space guidelines</h2>
      <ul className="text-muted-foreground mt-3 list-disc space-y-3 pl-4 text-sm leading-snug">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}
