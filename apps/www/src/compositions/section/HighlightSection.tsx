'use client'

import { Fragment, HTMLAttributes, useState } from 'react'

import { useSession } from '@hux/auth/react'
import { useTRPC } from '@hux/trpc/react'
import { useQuery } from '@tanstack/react-query'

import { cva } from 'class-variance-authority'
import Image from 'next/image'

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { highlights } from '@/compositions/data/highlight'
import { HighlightPreview } from '@/compositions/highlight/HighlightPreview'
import { cn } from '@/lib/utils'

type Highlight = (typeof highlights)[number]

export interface HighlightSectionProps extends HTMLAttributes<HTMLElement> {
  ContentProps?: HTMLAttributes<HTMLDivElement>
}

const variants = cva('', {
  variants: {
    component: {
      content: 'no-scrollbar flex snap-x snap-mandatory gap-8 overflow-x-auto',
      dialog:
        'max-w-screen! supports-[backdrop-filter]:bg-muted/80 bg-muted/70 backdrop-blur-xs safe-area-6 flex h-screen flex-col items-center justify-center rounded-none border-0 p-6',
      media: 'h-full rounded-lg object-cover',
    },
  },
})

export function HighlightSection({
  className,
  ContentProps = {},
  ...props
}: HighlightSectionProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<Highlight | null>(null)

  const handleSelect = (highlight: Highlight) => {
    setActive(highlight)
    setOpen(true)
  }
  const { className: contentClassName, ...contentProps } = ContentProps

  const { data: session } = useSession({ required: true })

  const trpc = useTRPC()
  const userQuery = useQuery(
    trpc.user.getByID.queryOptions({ id: session?.user.id ?? '' }, { enabled: !!session?.user.id }),
  )

  console.log(userQuery.data)

  return (
    <section
      data-component="highlight-section"
      className={cn('inline-block', className)}
      {...props}
    >
      <div className={cn(variants({ component: 'content' }), contentClassName)} {...contentProps}>
        {highlights.map((h) => (
          <HighlightItem key={h.id} highlight={h} onSelect={handleSelect} />
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTitle className="sr-only">Highlight</DialogTitle>
        <DialogContent className={variants({ component: 'dialog' })}>
          {active && (
            <Fragment>
              {active.type === 'image' ? (
                <Image
                  width={1000}
                  height={3000}
                  src={active.src}
                  alt={active.label}
                  draggable={false}
                  className={variants({
                    component: 'media',
                    className: 'w-[calc((100dvh_-_--spacing(12))_*_0.56219865)]',
                  })}
                />
              ) : (
                <video
                  src={active.src}
                  controls
                  autoPlay
                  className={variants({
                    component: 'media',
                    className: 'w-[calc((100dvh_-_--spacing(12))_*_0.56219865)]',
                  })}
                />
              )}
              {/* <div className="my-2 text-center text-base font-medium">{active.label}</div> */}
            </Fragment>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

interface HighlightItemProps {
  highlight: Highlight
  onSelect: (highlight: Highlight) => void
}

function HighlightItem({ highlight, onSelect }: HighlightItemProps) {
  const handleClick = () => {
    onSelect(highlight)
  }

  return (
    <HighlightPreview
      className="snap-both"
      src={highlight.src}
      type={highlight.type as 'image' | 'video'}
      label={highlight.label}
      onClick={handleClick}
    />
  )
}
