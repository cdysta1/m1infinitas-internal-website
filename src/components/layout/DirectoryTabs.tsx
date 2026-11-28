import type { ReactNode } from 'react';
import { useI18n } from '@/app/I18nProvider';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

const tabs = [
  { label: '项目', to: '/', end: true },
  { label: '成员', to: '/members', end: false },
] as const;

export function DirectoryTabs({ action }: { action?: ReactNode } = {}) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('内容浏览')} className="border-b">
      <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-3 px-3.5 sm:px-4">
        <div className="flex h-full items-end gap-7">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  'relative -mx-2 flex h-12 items-center px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  isActive
                    ? 'font-medium text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              {t(tab.label)}
            </NavLink>
          ))}
        </div>
        {action}
      </div>
    </nav>
  );
}
