import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { createContext, forwardRef, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type Ref } from 'react'
import { SlowWrite } from '../Loading'
import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { keepTabInside, lockPageBehind } from '../../lib/modalLock'

interface Openers {
  /** The dialog's own `DialogTrigger`. */
  trigger: React.RefObject<HTMLElement | null>
  /** What had the focus when the dialog opened: for one opened by state, which has no trigger. */
  opener: React.RefObject<Element | null>
}

const OpenersContext = createContext<Openers | null>(null)

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

/**
 * A modal dialog that works under `style-src 'self'` (ADR 0013 section 9). Radix's modal mode
 * locks the page scroll with an injected `<style>`, which the policy refuses (a console error
 * per open, and no lock). So Radix runs non-modal here, and the modal behaviour is ours and
 * class-based: `lockPageBehind` (scroll lock and `inert`), our own overlay (a click on it
 * closes), a Tab loop, and a taller-than-the-window dialog scrolls inside itself.
 */
export function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  const trigger = useRef<HTMLElement | null>(null)
  const opener = useRef<Element | null>(null)
  const [openers] = useState<Openers>(() => ({ trigger, opener }))
  // Before the content mounts, so before anything in it can take the focus.
  useLayoutEffect(() => {
    if (props.open === true) opener.current = document.activeElement
  }, [props.open])
  return (
    <OpenersContext.Provider value={openers}>
      <DialogPrimitive.Root {...props} modal={false} />
    </OpenersContext.Provider>
  )
}

export const DialogTrigger = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof DialogPrimitive.Trigger>
>(function DialogTrigger(props, forwardedRef) {
  const openers = useContext(OpenersContext)
  return (
    <DialogPrimitive.Trigger
      {...props}
      ref={(node) => {
        if (openers) openers.trigger.current = node
        assignRef(forwardedRef, node)
      }}
    />
  )
})
export const DialogClose = DialogPrimitive.Close

/** The dialog is behind another layer (a guard prompt made it `inert`). */
function behind(node: HTMLElement | null): boolean {
  return node?.closest('[inert]') != null
}

export function DialogContent({
  className,
  children,
  onKeyDown,
  onCloseAutoFocus,
  onFocusOutside,
  onPointerDownOutside,
  onEscapeKeyDown,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  const t = useT()
  const openers = useContext(OpenersContext)
  // The portal renders after the first commit, so the element arrives through state.
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  useEffect(() => (node ? lockPageBehind(node) : undefined), [node])
  return (
    <DialogPrimitive.Portal>
      <div aria-hidden="true" className="fixed inset-0 z-40 bg-scrim" />
      <DialogPrimitive.Content
        ref={setNode}
        aria-modal="true"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-2rem)] w-[min(28rem,calc(100%-min(2rem,24px)))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto edge-control rounded-lg bg-surface p-[min(1.25rem,6.5vw)] text-text',
          className,
        )}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (node && !event.defaultPrevented) keepTabInside(event, node)
        }}
        // Non-modal Radix skips trigger focus after an outside dismiss; restore it ourselves. A dialog
        // opened by state goes back to what opened it, else to the main region: never to nowhere.
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          if (event.defaultPrevented) return
          const trigger = openers?.trigger.current
          const opener = openers?.opener.current
          const back =
            trigger ??
            (opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : opener && document.getElementById('main-content'))
          if (back) {
            back.focus({ preventScroll: back !== trigger })
            event.preventDefault()
          }
        }}
        // Focus is kept inside by the Tab loop; a pointer-down on another dialog (a prompt on
        // top of this one) is not a click away.
        onFocusOutside={(event) => {
          onFocusOutside?.(event)
          event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          onPointerDownOutside?.(event)
          if (behind(node) || (event.target instanceof Element && event.target.closest('[role="dialog"]')))
            event.preventDefault()
        }}
        // Under a guard prompt (this dialog is `inert` then), Escape and clicks belong to the prompt.
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event)
          if (behind(node)) event.preventDefault()
        }}
        {...props}
      >
        {children}
        <SlowWrite className="mt-3" />
        <DialogPrimitive.Close
          aria-label={t('dialog.close')}
          className="absolute top-3 right-[min(0.75rem,8px)] inline-flex size-[min(2.75rem,48px)] cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-text hover:bg-raised"
        >
          <X aria-hidden="true" size={20} strokeWidth={2} />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('m-0 mb-2 pr-[min(2.5rem,44px)] font-display text-xl font-bold', className)} {...props} />
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('m-0 mb-4 text-[0.9375rem] text-muted', className)} {...props} />
}
