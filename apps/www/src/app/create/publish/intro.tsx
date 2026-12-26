'use client'

export function PublishIntro() {
  return (
    <div className="flex flex-col gap-2">
      <h1
        data-component="publish-heading"
        tabIndex={-1}
        className="text-4xl font-extrabold tracking-tight focus:outline-none"
      >
        Ready to publish?
      </h1>
      <p className="text-muted-foreground text-base">
        Choose where it appears and add a few details. You can change these later.
      </p>
    </div>
  )
}
