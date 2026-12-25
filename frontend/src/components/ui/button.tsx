import { Slot } from '@radix-ui/react-slot'
import { TriangleAlert } from 'lucide-react'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '../../lib/cn'

// ADR 0043 section 2: the primary button is ink with ground text; every other button that stands as a
// control has a 2 px edge of ink. Destructive is told by its icon and verb, never by a colour.
const outlined = 'border-edge bg-bg text-text hover:bg-raised'

const variants = {
  primary: 'border-action bg-action text-on-action hover:border-action-hover hover:bg-action-hover',
  secondary: outlined,
  ghost: 'border-transparent bg-transparent text-text hover:bg-raised',
  danger: outlined,
} as const

export type ButtonVariant = keyof typeof variants

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  /** Render the child element (for example a link) with the look of a button. */
  asChild?: boolean
  ref?: Ref<HTMLButtonElement>
}

/** The classes of a button: the header's room for one takes the same, so the two cannot differ in size. */
export function buttonClass(variant: ButtonVariant, className?: string): string {
  return cn(
    'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-solid px-5 text-[0.9375rem] font-semibold no-underline transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.97]',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-muted',
    variants[variant],
    className,
  )
}

export function Button({ variant = 'primary', asChild = false, className, type, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      {...(asChild ? {} : { type: type ?? 'button' })}
      className={buttonClass(variant, className)}
      {...props}
    >
      {variant === 'danger' && !asChild ? (
        <>
          <TriangleAlert aria-hidden="true" size={18} strokeWidth={2.25} className="shrink-0" />
          {children}
        </>
      ) : (
        children
      )}
    </Comp>
  )
}
