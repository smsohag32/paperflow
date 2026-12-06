import * as React from 'react'
import { cn } from '@/lib/utils/cn'

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-10 w-full min-w-0 rounded-[10px] border border-input bg-card px-3.5 py-1 text-sm shadow-xs transition-[color,box-shadow,border-color] duration-150 outline-none hover:border-[color-mix(in_oklch,var(--input),var(--foreground)_12%)] focus-visible:border-primary/60 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  )
}

export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex min-h-20 w-full rounded-[10px] border border-input bg-card px-3.5 py-2.5 text-sm leading-relaxed shadow-xs transition-[color,box-shadow,border-color] duration-150 outline-none focus-visible:border-primary/60 placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      className={cn('flex items-center gap-2 text-[13px] leading-none font-medium select-none peer-disabled:opacity-50', className)}
      {...props}
    />
  )
}
