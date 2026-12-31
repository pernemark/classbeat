import { useState, type ReactElement } from 'react'
import { useT } from '../../i18n/I18n'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../ui/dialog'

/**
 * A button that takes something away asks first (#1688): `trigger` opens the question, and only its
 * `yes` calls `onYes`. It asks before the write and its guard, which stay as they are. The dialog has
 * a trigger, so closing it puts the keyboard back on that button.
 */
export function ConfirmLoss({
  trigger,
  title,
  warning,
  yes,
  onYes,
}: {
  trigger: ReactElement
  title: string
  warning: string
  yes: string
  onYes: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <div className="notice" data-kind="warning">
          <NoticeIcon kind="warning" />
          <DialogDescription className="m-0 text-text">{warning}</DialogDescription>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="danger"
            onClick={() => {
              setOpen(false)
              onYes()
            }}
          >
            {yes}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setOpen(false)
            }}
          >
            {t('common.cancel')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
