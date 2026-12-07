'use client'

import { PlateController } from 'platejs/react'

interface CreatePlateControllerProps {
  children: React.ReactNode
}

export function CreatePlateController({ children }: CreatePlateControllerProps) {
  return <PlateController>{children}</PlateController>
}
