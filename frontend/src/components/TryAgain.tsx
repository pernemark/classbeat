import { useRef } from 'react'
import { useFocusParentOnLeave } from '../hooks/useFocusParentOnLeave'
import { useT } from '../i18n/I18n'
import { UnknownNotice } from './UnknownNotice'
import { Button } from './ui/button'

/**
 * Something the page sent by itself got no answer, and the server makes a repeat harmless: what may have happened
 * (`children`), and "Try again". While that is on its way (`sending`) the box and the button stay, so the focus does.
 */
export function TryAgain({ children, sending, onRetry }: { children: string; sending: boolean; onRetry: () => void }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  useFocusParentOnLeave(box)
  return (
    <div ref={box}>
      <UnknownNotice
        checking={sending}
        actions={
          <Button
            variant="secondary"
            aria-disabled={sending}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!sending) onRetry()
            }}
          >
            {t('common.tryAgain')}
          </Button>
        }
      >
        {[sending ? t('common.loading') : children]}
      </UnknownNotice>
    </div>
  )
}
