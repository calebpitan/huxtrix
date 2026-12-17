import { ErrorPageLayout, PageNotFoundState } from '@/compositions/error'
import { notFoundMetadata } from '@/compositions/error/metadata'

export const metadata = notFoundMetadata

export default function NotFound() {
  return (
    <ErrorPageLayout>
      <PageNotFoundState />
    </ErrorPageLayout>
  )
}
