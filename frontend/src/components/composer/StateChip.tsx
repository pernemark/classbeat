import type { ClassSummary } from '../../api/classes'
import type { WorkspaceState } from '../../lib/composer/chip'
import { classStatus } from '../../lib/classCards'
import { useT } from '../../i18n/I18n'
import { Chip } from '../ui/chip'

/** Two lines of it are no higher than the row it stands in (44 px). */
const LINES = 'min-w-0 leading-[1.15]'

/** The state chip of the class title line (ADR 0038 section 10.2). */
export function StateChip({ state, summary }: { state: WorkspaceState; summary: ClassSummary }) {
  const t = useT()
  switch (state) {
    case 'reading':
      return <Chip className={LINES} tone="warn">{t('cw.chip.reading')}</Chip>
    case 'rough':
      return <Chip className={LINES} tone="warn">{t('cw.chip.rough')}</Chip>
    case 'ready':
      return <Chip className={LINES} tone="ok">{t('cw.chip.ready')}</Chip>
    case 'expired':
      return <Chip className={LINES} tone="warn">{t('cw.chip.expired')}</Chip>
    case 'playlistNotCreated':
      return <Chip className={LINES} tone="bad">{t('cw.chip.playlistNotCreated')}</Chip>
    case 'creating':
      return <Chip className={LINES} tone="warn">{t('cw.chip.creating')}</Chip>
    case 'saving':
      return <Chip className={LINES} tone="warn">{t('cw.chip.saving')}</Chip>
    case 'saved':
      return <Chip className={LINES} tone="ok">{t('cw.chip.saved')}</Chip>
    case 'draft': {
      const status = classStatus(summary)
      return <Chip className={LINES} tone={status.tone}>{status.label}</Chip>
    }
  }
}
