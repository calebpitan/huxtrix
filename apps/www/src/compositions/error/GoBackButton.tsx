'use client'

import { ComponentProps } from 'react'

import { ArrowLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface GoBackButtonProps extends Omit<ComponentProps<typeof Button>, 'asChild' | 'onClick'> {
  /** Where to go when there is no previous page in this tab. */
  fallbackHref?: string
}

export function GoBackButton({
  fallbackHref = '/',
  className,
  children = 'Go back',
  variant = 'outline',
  size = 'lg',
  ...props
}: GoBackButtonProps) {
  const router = useRouter()

  const handleGoBack = () => {
    if (window.history.length > 1) {
      router.back()
    } else {
      router.push(fallbackHref)
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn('rounded-full', className)}
      onClick={handleGoBack}
      {...props}
    >
      <ArrowLeft className="size-[18px]" aria-hidden="true" />
      {children}
    </Button>
  )
}
