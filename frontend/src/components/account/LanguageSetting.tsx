import { useId, useState } from 'react'
import { setAccountLocale } from '../../api/locale'
import { NoAnswerError } from '../../api/deadline'
import { useSession } from '../../auth/SessionContext'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { languageName, offeredLanguages, useChooseLanguage } from '../LanguagePicker'
import { WriteUnknown } from '../WriteUnknown'

const FOLLOW = ''

/** The Account page's language: saved on the account; "Follow this browser" saves nothing. */
export function LanguageSetting() {
  const { session, refresh } = useSession()
  const offered = session?.locales ?? []
  const chooseLanguage = useChooseLanguage(offered)
  const t = useT()
  const action = useCheckedWrite({
    read: async () => {
      const seen = await refresh()
      if (seen === null) throw new NoAnswerError()
      return seen
    },
  })
  const id = useId()
  const codes = offeredLanguages(offered)
  const [chosen, setChosen] = useState<string | null>()
  const saved = chosen !== undefined ? chosen : (session?.user?.locale ?? null)
  if (codes.length < 2) return null

  const choose = (value: string) => {
    const next = value === FOLLOW ? null : value
    void action.send((listener) => setAccountLocale(next, listener), {
      went: (seen) => (seen.user?.locale ?? null) === next && seen.user !== null,
      done: async () => {
        chooseLanguage(next)
        setChosen(next)
        // With no answer the session still says the old language: the saved choice is shown meanwhile.
        if ((await refresh()) !== null) setChosen(undefined)
      },
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-muted">{t('language.help')}</p>
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      <WriteUnknown write={action} />
      <label htmlFor={id} className="font-medium">
        {t('language.label')}
      </label>
      <select
        id={id}
        value={saved !== null && codes.includes(saved) ? saved : FOLLOW}
        disabled={action.busy}
        onChange={(event) => {
          choose(event.target.value)
        }}
        className="min-h-11 max-w-xs rounded-md border border-line bg-raised px-3 text-[0.9375rem] text-text"
      >
        <option value={FOLLOW}>{t('language.follow')}</option>
        {codes.map((code) => (
          <option key={code} value={code}>
            {languageName(code)}
          </option>
        ))}
      </select>
    </div>
  )
}
