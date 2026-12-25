import { useRef } from 'react'
import { usePublishHeight } from '../../hooks/usePublishHeight'
import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Router'
import { NEW, TAB_ITEMS, isActive, type NavItem } from './navItems'

function Tab({ item, pathname }: { item: NavItem; pathname: string }) {
  const t = useT()
  const Icon = item.icon
  const active = isActive(item, pathname)
  const primary = item === NEW
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      aria-label={primary ? t(item.label) : undefined}
      className={cn(
        'inline-flex items-center no-underline transition-colors duration-150',
        // Large text must not push a tab off the bar: the tabs share the width, the labels stop
        // growing with it, and the + keeps its size in px.
        primary
          ? '-mt-6 size-[min(3.5rem,56px)] shrink-0 justify-center rounded-lg border-4 border-solid border-bg bg-action text-on-action'
          : cn('min-h-[max(2.75rem,44px)] min-w-0 flex-1 flex-col justify-center gap-0.5 text-[min(0.6875rem,3.4vw)]', active ? 'font-semibold text-tab-text shadow-[inset_0_3px_0_var(--cb-selected)]' : 'text-muted'),
      )}
    >
      <Icon aria-hidden="true" size={primary ? 28 : 22} strokeWidth={2} />
      {primary ? null : <span className="whitespace-nowrap">{t(item.label)}</span>}
    </Link>
  )
}

/**
 * The phone's bottom tab bar; the + is an ink square (ADR 0043 section 2). It publishes its
 * height (`--cb-tabbar-h`) so the cookie notice sits right above it (app.css). A page with a
 * bottom bar of its own takes its place (bottomBar.ts).
 */
export function TabBar({ pathname }: { pathname: string }) {
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  usePublishHeight(ref, '--cb-tabbar-h')
  return (
    <nav
      ref={ref}
      data-tab-bar=""
      aria-label={t('shell.nav.main')}
      className="fixed inset-x-0 bottom-0 z-30 flex items-end border-t-2 border-text bg-surface px-[4px] pb-[min(0.5rem,8px)]"
    >
      {TAB_ITEMS.map((item) => (
        <Tab key={item.to} item={item} pathname={pathname} />
      ))}
    </nav>
  )
}
