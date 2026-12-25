import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { Button } from '../ui/button'
import { searchRows, type MusicRow } from './musicSources'

/**
 * "Music ▾": a closed disclosure with a search box over a list of source-labelled rows, so no
 * playlist grid is drawn on first load. Choosing the chosen row again goes back to "classbeat
 * chooses from my request". The destination (where the class is saved) is not a row: the screen
 * shows it on its own line.
 */
export function MusicSourcePicker({
  rows,
  value,
  onChange,
  inRow = false,
}: {
  rows: MusicRow[]
  value: string | null
  onChange: (key: string | null) => void
  /** The button and the panel are items of the caller's wrapping row; the panel takes a whole line. */
  inRow?: boolean
}) {
  const t = useT()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const chosen = rows.find((r) => r.key === value)
  const shown = searchRows(rows, query)
  return (
    <div className={inRow ? 'contents' : 'flex min-w-0 flex-col gap-2'}>
      <Button
        variant="secondary"
        aria-expanded={open}
        aria-controls={id}
        className={inRow ? 'max-w-full' : 'self-start'}
        onClick={() => {
          setOpen((o) => !o)
        }}
      >
        {chosen ? t('start.music.chosen', { name: chosen.title }) : t('start.music.button')}
        <ChevronDown aria-hidden="true" size={16} className={cn('transition-transform', open && 'rotate-180')} />
      </Button>
      <div id={id} hidden={!open} className={cn('flex min-w-0 flex-col gap-2', inRow && 'w-full')}>
        <input
          type="search"
          aria-label={t('start.music.search')}
          placeholder={t('start.music.search')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
          }}
          className="min-h-11 w-full edge-control rounded-md bg-bg px-3 text-base text-text placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
        <div role="radiogroup" aria-label={t('start.music.listLabel')} className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          <MusicOption checked={value === null} title={t('start.music.auto')} source={t('start.music.autoHint')} onSelect={() => { onChange(null) }} />
          {shown.map((row) => (
            <MusicOption
              key={row.key}
              checked={row.key === value}
              title={row.title}
              source={row.source}
              onSelect={() => {
                onChange(row.key)
              }}
            />
          ))}
          {shown.length === 0 ? <p className="m-0 px-3 py-2 text-muted">{t('start.music.noMatch')}</p> : null}
        </div>
      </div>
    </div>
  )
}

function MusicOption({ checked, title, source, onSelect }: { checked: boolean; title: string; source: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        'edge-control flex min-h-11 w-full cursor-pointer flex-col items-start rounded-md px-3 py-2 text-left',
        checked ? 'bg-selected font-semibold text-on-selected' : 'bg-bg text-text hover:bg-raised',
      )}
    >
      <span className="font-medium">{title}</span>
      <span className={cn('text-[0.8125rem]', !checked && 'text-muted')}>{source}</span>
    </button>
  )
}
