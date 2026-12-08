import { Fragment } from 'react'

interface ProfileLayoutProps {
  readonly children: React.ReactNode
}

export default function ProfileLayout({ children }: ProfileLayoutProps) {
  return <Fragment>{children}</Fragment>
}
