import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import { useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTrigger } from '../ui/dialog'
import { DeleteClass } from './DeleteClass'

/**
 * Delete a class from the list of classes (a quiet trash can in the card's top corner, away from the way in). A class whose design failed (a provider or key error)
 * has no version, so no Duplicate and nothing else to open it for: this is the way to remove it
 * without opening it. It is the same confirmation and the same `DELETE /api/classes/{id}` as the
 * class page's menu; the server removes only the signed-in user's own class.
 */
export function DeleteClassFromList({
  summary,
  onDeleted,
  onReload,
}: {
  summary: ClassSummary
  /** The delete went through. */
  onDeleted: (id: string) => void
  /** It was refused, or nobody knows: the list should be read again. */
  onReload: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          className="px-0 text-muted hover:text-text"
          aria-label={t('class.list.delete', { title: summary.title })}
          title={t('class.page.deleteClass')}
        >
          <Trash2 aria-hidden="true" size={18} strokeWidth={2} />
        </Button>
      </DialogTrigger>
      {/* DeleteClass's visible h2 is the dialog's one title; the dialog is named by it. */}
      <DialogContent aria-labelledby="delete-title" className="[&>[role=region]]:border-0 [&>[role=region]]:p-0 [&_h2]:pr-[min(2.5rem,44px)]">
        <DialogDescription className="sr-only">{summary.title}</DialogDescription>
        <DeleteClass
          summary={summary}
          open
          onClose={() => {
            setOpen(false)
          }}
          onDeleted={() => {
            setOpen(false)
            onDeleted(summary.id)
          }}
          onReload={onReload}
        />
      </DialogContent>
    </Dialog>
  )
}
