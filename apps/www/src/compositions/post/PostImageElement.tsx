import type { ReadableImage } from '@hux/content'

import Image from 'next/image'
import type { TElement } from 'platejs'
import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import { ImageFrame } from '@/components/images/ImageFrame'
import { PostMediaGallery } from '@/compositions/card/PostMediaGallery'

type ImageNode = TElement & Pick<ReadableImage, 'images'>

function MissingImage() {
  return (
    <ImageFrame
      role="img"
      aria-label="Image unavailable"
      className="text-muted-foreground flex items-center justify-center text-sm"
    >
      Image unavailable
    </ImageFrame>
  )
}

/**
 * One image of a post's body, or a run of adjacent ones drawn as a gallery. Only images the
 * reducer matched to the post's own ready assets carry an address; any other is drawn as a frame
 * that says the image is unavailable, so the gap is explained and the layout does not move.
 */
export function PostImageElement(props: SlateElementProps<ImageNode>) {
  const images = Array.isArray(props.element.images) ? props.element.images : []
  const ready = images.flatMap((image) => (image.status === 'ready' ? [image] : []))
  const missing = images.length - ready.length
  const [single] = ready

  return (
    <SlateElement {...props} className="my-4">
      <div contentEditable={false} className="flex flex-col gap-2">
        {images.length === 1 && single ? (
          <Image
            src={single.url}
            alt=""
            width={single.width}
            height={single.height}
            unoptimized
            className="h-auto w-full rounded-lg"
          />
        ) : (
          <PostMediaGallery urls={ready.map((image) => image.url)} alt="" />
        )}
        {Array.from({ length: missing }, (_, index) => (
          <MissingImage key={index} />
        ))}
      </div>
      {props.children}
    </SlateElement>
  )
}
