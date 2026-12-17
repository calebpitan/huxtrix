/**
 * Shown in place of the editor when a stored body cannot be opened here: a format this page does
 * not know, or a shape the editor would reject. The draft's other fields load as usual, and nothing
 * is saved over the body.
 */
export function DraftBodyUnreadable() {
  return (
    <section
      data-component="draft-body-unreadable"
      aria-labelledby="draft-body-unreadable-title"
      className="mx-auto flex max-w-[460px] flex-col gap-2 px-6 pt-16 text-center"
    >
      <h2 id="draft-body-unreadable-title" className="text-foreground text-xl font-semibold">
        This draft can&apos;t be opened here
      </h2>
      <p className="text-muted-foreground text-base leading-[1.6]">
        Its text was saved in a form this page can&apos;t read. Nothing has been changed.
      </p>
    </section>
  )
}
