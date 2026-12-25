import { startStudioDesign } from '../../api/studioOutputs'
import { studioError } from '../../api/studioSongs'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { useRouter } from '../../router/Router'
import { rememberStudioDesign } from './studioAction'

/**
 * Starts the design of an approved song list, from the list's own page or from the class page. One key per
 * list in both places, so a start that went through is returned by the other one, not made twice.
 */
export function useStudioDesign(classId: string) {
  const t = useT()
  const { navigate } = useRouter()
  const action = useStart()
  const start = (revisionId: string) => {
    void action.start({
      scope: `studio-design.${revisionId}`,
      button: t('studio.designRetry'),
      task: (key, listener) => startStudioDesign(classId, revisionId, key, listener),
      done: (design) => {
        rememberStudioDesign(classId, design.id)
        navigate(`/jobs/${design.id}`)
      },
      describe: studioError,
    })
  }
  return { start, action }
}
