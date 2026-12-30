import { useId, useRef, useState, type FormEvent } from 'react'
import { getRevision } from '../../api/classes'
import { SupersededError } from '../../api/deadline'
import { TITLE_MAX, copyTitle, duplicateClass, duplicateReasonText } from '../../api/classDuplicate'
import { EndedStartError } from '../../api/keyedStart'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { contentHash } from '../../lib/canonical'
import { useRouter } from '../../router/Router'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../ui/dialog'

/**
 * Duplicate a class (ADR 0007 amendment of 2026-11-03, part D): a new class of the user's own with
 * one version copied as its version 1, under a name they can edit. The copy has no saved workout,
 * no approved songs and no conversation; nothing is sent to MOWL, Spotify or a model. It counts as
 * one class of the month. On success the page opens the new class.
 */
export function DuplicateClass({
  classId,
  title,
  revisionId,
  versionNumber,
  label,
  onClosed,
}: {
  classId: string
  title: string
  /** The version to copy; `null` when the class has none yet (the action is then not offered). */
  revisionId: string | null
  versionNumber: number | null
  label?: string
  /** Opened from a menu: no button of its own, the dialog is open, and this says that it closed. */
  onClosed?: () => void
}) {
  const t = useT()
  const { navigate } = useRouter()
  const [open, setOpen] = useState(onClosed !== undefined)
  const [name, setName] = useState(copyTitle(title))
  const start = useStart()
  /** Closed after no answer: a copy that then turns out to be made does not take the user away. */
  const closed = useRef(false)
  const nameId = useId()
  const shown = label ?? t('class.duplicate.label')
  if (revisionId === null) return null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const copyName = name.trim()
    void start.start({
      // One key until a copy is known to be made: the same press again is told of that copy, and one with
      // another name or version is refused, instead of making a second class (and taking a second credit).
      scope: `duplicate.${classId}`,
      button: t('class.duplicate.label'),
      ended: 'class.duplicate.ended',
      about: revisionId,
      // The hash of the content the server holds for this version: the copy goes through only
      // if the version is the one named (as Use this version does).
      prepare: async () => contentHash((await getRevision(classId, revisionId)).raw),
      task: async (key, listener, hash) => {
        // Closed meanwhile: nobody sees what is said here, so the key is kept and the next press is told.
        const made = await duplicateClass(classId, revisionId, hash, copyName, key, listener).catch((error: unknown) => {
          if (closed.current && error instanceof EndedStartError) throw new SupersededError()
          throw error
        })
        if (closed.current) throw new SupersededError()
        return made
      },
      done: (made) => {
        setOpen(false)
        navigate(`/classes/${made.classId}`)
      },
      describe: duplicateReasonText,
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // While the answer is awaited the dialog stays open (Escape, a click outside and the close
        // button do nothing), so that what became of the press is said here.
        if (!next && start.busy) return
        closed.current = !next
        setOpen(next)
        // After a press with no answer the name is kept: the same one is told of the copy that was made.
        if (next && !start.unknown) {
          setName(copyTitle(title))
          start.clear()
        }
      }}
    >
      {onClosed !== undefined ? null : (
        <DialogTrigger asChild>
          <Button variant="secondary" aria-label={t('class.duplicate.trigger', { label: shown, title })}>
            {shown}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        // With no button of its own, the menu that opened it takes the focus back once it is gone.
        onCloseAutoFocus={(event) => {
          if (onClosed === undefined) return
          event.preventDefault()
          onClosed()
        }}
      >
        <DialogTitle>{t('class.duplicate.title')}</DialogTitle>
        <DialogDescription>
          {versionNumber !== null
            ? t('class.duplicate.descriptionVersion', { number: versionNumber })
            : t('class.duplicate.descriptionThis')}
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('class.duplicate.title')}>
          <div className="field">
            <label htmlFor={nameId}>{t('class.duplicate.name')}</label>
            <input
              id={nameId}
              value={name}
              maxLength={TITLE_MAX}
              required
              onChange={(event) => {
                setName(event.target.value)
              }}
            />
          </div>
          <StartNotice start={start} />
          <p className="m-0">
            <Button type="submit" disabled={start.busy || name.trim() === ''}>
              {start.busy ? t('class.duplicate.sending') : t('class.duplicate.label')}
            </Button>
          </p>
        </form>
      </DialogContent>
    </Dialog>
  )
}
