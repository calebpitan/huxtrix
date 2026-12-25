import { DraftsAppBar } from '../../drafts/DraftsAppBar'

/**
 * The drafts page's app bar. Without this page the slot would fall back to `default.tsx`, the new
 * draft's app bar with Cancel and Next, for a draft that is not there.
 */
export default function CreateDraftsAppBarPage() {
  return <DraftsAppBar />
}
