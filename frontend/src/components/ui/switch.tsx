import * as SwitchPrimitive from '@radix-ui/react-switch'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn'

/** Name it with a label (htmlFor) or aria-label. The pseudo-element makes the target 44 px. */
export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-solid border-edge bg-bg p-0.5 transition-colors duration-150 before:absolute before:-inset-2 before:content-[""]',
        'data-[state=checked]:border-selected data-[state=checked]:bg-selected disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {/* Placed by its two edges, so they can move one after the other (motion-app.css). */}
      <SwitchPrimitive.Thumb className="switch-thumb absolute top-0.5 right-[1.375rem] bottom-0.5 left-0.5 block rounded-full bg-text data-[state=checked]:right-0.5 data-[state=checked]:left-[1.375rem] data-[state=checked]:bg-on-selected" />
    </SwitchPrimitive.Root>
  )
}
