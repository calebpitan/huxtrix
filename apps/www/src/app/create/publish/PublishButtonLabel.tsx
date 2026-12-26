interface PublishButtonLabelProps {
  publishing: boolean
  /** What the button says when no publish is in progress: Publish, Post or Next */
  label: string
}

/** A publish button's words: "Publishing…" while the draft is being published from this tab. */
export function PublishButtonLabel({ publishing, label }: PublishButtonLabelProps) {
  return <>{publishing ? 'Publishing…' : label}</>
}
