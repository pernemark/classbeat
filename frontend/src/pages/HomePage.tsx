import { useT } from '../i18n/I18n'
import { ClassCard } from '../components/classes/ClassCard'
import { EmptyPicture } from '../components/imagery/EmptyPicture'
import { SetupChecklist } from '../components/home/SetupChecklist'
import { ReadFailed } from '../components/ReadFailed'
import { HomeHero } from '../components/home/HomeHero'
import { Card, CardContent } from '../components/ui/card'
import { PageHeading } from '../components/ui/page-heading'
import { useClassList } from '../hooks/useClassList'
import { DeleteClassFromList } from '../components/classes/DeleteClassFromList'
import { Link } from '../router/Router'
import { Loading } from '../components/Loading'

const RECENT = 6

/** Home for a signed-in user (ADR 0028 section 5): one primary action, recent classes. */
export function HomePage() {
  const t = useT()
  const list = useClassList()
  const classes = list.data
  return (
    <div className="flex flex-col gap-7">
      <PageHeading eyebrow={t('home.eyebrow')} title={t('home.welcome')} intro={t('home.intro')} titleClassName="leading-none" />
      <HomeHero />
      <SetupChecklist />
      <section aria-labelledby="recent-title" className="flex flex-col gap-4">
        <PageHeading
          as="h2"
          size="section"
          titleId="recent-title"
          title={t('home.recent')}
          actions={
            classes !== undefined && classes.length > 0 ? (
              <Link to="/classes">{t('home.seeAll')}</Link>
            ) : undefined
          }
        />
        {classes === undefined && list.failure === null ? <Loading className="m-0 text-muted">{t('home.loading')}</Loading> : null}
        {list.failure !== null ? (
          <ReadFailed
            failure={list.failure}
            reading={list.reading}
            onRetry={list.retry}
            stale={list.went}
            // Over rows that are still shown, it says that they may be old (#1688).
            message={t(classes === undefined ? 'home.loadFailed' : 'class.page.newestFailed')}
          />
        ) : null}
        {classes !== undefined && classes.length === 0 ? (
          <Card>
            <EmptyPicture slot="emptyHome">
              <CardContent>{t('home.empty')}</CardContent>
            </EmptyPicture>
          </Card>
        ) : null}
        {classes !== undefined && classes.length > 0 ? (
          <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-[repeat(auto-fill,minmax(20rem,1fr))]">
            {classes.slice(0, RECENT).map((c) => (
              <ClassCard
                key={c.id}
                cls={c}
                // The confirmation says what stays in MOWL and in Swedebeat: classbeat deletes neither.
                corner={<DeleteClassFromList summary={c} onDeleted={list.deleted} onReload={list.changed} />}
              />
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
