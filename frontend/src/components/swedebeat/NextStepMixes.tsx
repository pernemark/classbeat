import { useId } from 'react'
import { getSwedebeatMixes } from '../../api/swedebeatMixes'
import { useRead } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { minutes } from '../../lib/songs'
import { ReadFailed } from '../ReadFailed'
import { Chip } from '../ui/chip'
import { Loading } from '../Loading'

/** "Which mix did you make?" (ADR 0016 section 7): the user's mixes, the likely ones first. */
export function MixPicker({
  candidates,
  value,
  onChange,
}: {
  candidates: string[]
  value: string | null
  onChange: (id: string) => void
}) {
  const t = useT()
  const name = useId()
  const { data, failure, reading, retry } = useRead(async (signal) => (await getSwedebeatMixes(signal)) ?? [])
  const mixes = data
  if (mixes === undefined) {
    return failure === null ? (
      <Loading className="m-0 text-muted">{t('swnext.mixesLoading')}</Loading>
    ) : (
      <ReadFailed failure={failure} reading={reading} onRetry={retry} message={t('swnext.mixesFailed')} />
    )
  }
  if (mixes.length === 0) return null
  const ordered = [...mixes].sort((a, b) => Number(candidates.includes(b.mixId)) - Number(candidates.includes(a.mixId)))
  return (
    <fieldset className="m-0 flex flex-col gap-2 rounded-md border border-line p-3">
      <legend className="px-1 text-[0.9375rem] font-medium text-text">{t('swnext.which')}</legend>
      {ordered.map((mix) => {
        const id = `${name}-${mix.mixId}`
        return (
          <label
            key={mix.mixId}
            htmlFor={id}
            className="flex min-h-11 cursor-pointer items-center gap-3 text-text"
          >
            <input
              id={id}
              type="radio"
              name={name}
              checked={value === mix.mixId}
              onChange={() => {
                onChange(mix.mixId)
              }}
            />
            <span className="break-words">
              {mix.name}
              {mix.durationSeconds !== null ? ` (${minutes(mix.durationSeconds)})` : ''}
            </span>
            {candidates.includes(mix.mixId) ? <Chip tone="ok">{t('swnext.new')}</Chip> : null}
          </label>
        )
      })}
    </fieldset>
  )
}
