import * as TabsPrimitive from '@radix-ui/react-tabs'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn'

export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('edge-control inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-bg p-1', className)} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'min-h-11 cursor-pointer rounded-sm border-0 bg-transparent px-4 text-[0.9375rem] font-medium whitespace-nowrap text-text',
        'data-[state=inactive]:hover:bg-raised data-[state=active]:bg-selected data-[state=active]:font-semibold data-[state=active]:text-on-selected',
        'focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-focus data-[state=active]:focus-visible:outline-on-selected',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('pt-4', className)} {...props} />
}
