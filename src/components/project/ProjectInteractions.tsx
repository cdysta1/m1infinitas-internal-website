import { type CSSProperties, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Check, Copy, Heart, Inbox, Send } from 'lucide-react';
import { useI18n } from '@/app/I18nProvider';
import { useAuth } from '@/hooks/useAuth';
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';
import { translateMemberLabel } from '@/i18n/memberLabels';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  countsKey,
  getFavoriteCounts,
  getInboxLastSeenAt,
  INBOX_SEEN_EVENT,
  isSubmissionUnread,
  listSubmissions,
  markInboxSeen,
  submissionsKey,
  type Submission,
} from '@/services/projectInteractions';
import type { Project } from '@/types/models';
import type { ProjectStatus } from '@/lib/constants';

const ConfirmSubmissionDialog = lazy(() =>
  import('./ConfirmSubmissionDialog').then((m) => ({ default: m.ConfirmSubmissionDialog })),
);

export function useProjectFavoriteCounts(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...countsKey, user?.$id],
    queryFn: getFavoriteCounts,
    enabled: !!user && enabled,
    staleTime: 60000,
  });
}

export function useSentSubmissions(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...submissionsKey, 'sent', user?.$id],
    queryFn: () => listSubmissions(user!.$id, 'sender_id'),
    enabled: !!user && enabled,
    staleTime: 60_000,
  });
}

export function useReceivedSubmissions(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...submissionsKey, 'received', user?.$id],
    queryFn: () => listSubmissions(user!.$id, 'recipient_id'),
    enabled: !!user && enabled,
    staleTime: 45_000,
    refetchInterval: 90_000,
  });
}

export function useInboxLastSeen() {
  const { user } = useAuth();
  const userId = user?.$id;
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(() => (
    userId ? getInboxLastSeenAt(userId) : null
  ));

  useEffect(() => {
    setLastSeenAt(userId ? getInboxLastSeenAt(userId) : null);
    if (!userId) return;
    const sync = () => setLastSeenAt(getInboxLastSeenAt(userId));
    window.addEventListener(INBOX_SEEN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(INBOX_SEEN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);

  return lastSeenAt;
}

export function useUnreadSubmissionsCount() {
  const received = useReceivedSubmissions();
  const lastSeenAt = useInboxLastSeen();
  const unreadCount = useMemo(() => {
    const items = received.data ?? [];
    return items.filter((item) => isSubmissionUnread(item, lastSeenAt)).length;
  }, [lastSeenAt, received.data]);
  return { unreadCount, received };
}

export function ProjectStatusBadge({
  status,
  size = 'sm',
  className,
}: {
  status: ProjectStatus;
  size?: 'xs' | 'sm';
  className?: string;
}) {
  const { t } = useI18n();
  const active = status === 'active';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 font-mono uppercase tracking-wider',
        size === 'xs' ? 'text-[10px]' : 'text-[11px]',
        active ? 'text-foreground' : 'text-muted-foreground',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'rounded-full',
          size === 'xs' ? 'h-1.5 w-1.5' : 'h-1.5 w-1.5',
          active ? 'bg-emerald-500' : 'bg-muted-foreground/50',
        )}
      />
      {active ? t('进行中') : t('已结束')}
    </span>
  );
}

const FAVORITE_BURST_OFFSETS = [
  [0, -18], [13, -13], [18, 0], [13, 13],
  [0, 18], [-13, 13], [-18, 0], [-13, -13],
] as const;

export function FavoriteCountButton({
  favorite,
  count,
  showCount = false,
  onToggle,
  disabled,
  size = 'sm',
  appearance = 'pill',
  className,
  ...rest
}: {
  favorite: boolean;
  count?: number;
  showCount?: boolean;
  onToggle?: () => void;
  disabled?: boolean;
  size?: 'sm' | 'lg';
  appearance?: 'minimal' | 'pill';
  className?: string;
  'aria-label'?: string;
  title?: string;
  'data-onboarding'?: string;
}) {
  const sequence = useRef(0);
  const [feedback, setFeedback] = useState<{ id: number; kind: 'like' | 'unlike' } | null>(null);

  useEffect(() => {
    if (!feedback) return;
    if (favorite !== (feedback.kind === 'like')) {
      setFeedback(null);
      return;
    }
    const timer = window.setTimeout(() => setFeedback(null), 650);
    return () => window.clearTimeout(timer);
  }, [feedback, favorite]);

  const displayCount = count !== undefined ? count : '—';
  const minimal = appearance === 'minimal';

  return (
    <button
      type="button"
      data-favorite-button
      data-favorite-feedback={feedback?.kind}
      aria-pressed={favorite}
      disabled={disabled || !onToggle}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (disabled || !onToggle || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        setFeedback({ id: ++sequence.current, kind: favorite ? 'unlike' : 'like' });
        onToggle();
      }}
      className={cn(
        'relative isolate inline-flex shrink-0 items-center justify-center tabular-nums transition-[color,border-color,background-color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90 disabled:cursor-wait motion-reduce:transition-none motion-reduce:active:scale-100',
        !showCount
          ? cn(
              'rounded-full',
              size === 'lg' ? 'h-10 w-10' : 'h-8 w-8 sm:h-9 sm:w-9',
              favorite
                ? 'bg-rose-500/10 text-rose-500 hover:bg-rose-500/15'
                : 'bg-muted/60 text-foreground/65 hover:bg-muted hover:text-foreground',
            )
          : minimal
            ? cn(
                'min-h-8 gap-1.5 rounded-full px-2.5 text-xs font-medium sm:min-h-7',
                favorite
                  ? 'bg-rose-500/10 text-rose-600'
                  : 'bg-muted/60 text-foreground/70 hover:bg-muted hover:text-foreground',
              )
            : cn(
                'rounded-full font-medium',
                size === 'lg' ? 'h-10 gap-2 px-4 text-sm' : 'h-8 gap-1.5 px-3 text-xs',
                favorite
                  ? 'bg-rose-500/12 text-rose-600 hover:bg-rose-500/18'
                  : 'bg-muted/60 text-foreground/80 hover:bg-muted hover:text-foreground',
              ),
        disabled && !feedback && 'opacity-50',
        className,
      )}
      {...rest}
    >
      <span className="relative inline-flex items-center justify-center">
        <span
          key={feedback?.id ?? 'idle'}
          aria-hidden="true"
          className={cn(
            'pointer-events-none relative z-10 inline-flex items-center justify-center',
            feedback?.kind === 'like' && 'favorite-heart-like',
            feedback?.kind === 'unlike' && 'favorite-heart-unlike',
          )}
        >
          <Heart
            strokeWidth={1.85}
            className={cn(
              !showCount
                ? size === 'lg'
                  ? 'h-[19px] w-[19px]'
                  : 'h-[16px] w-[16px] sm:h-[18px] sm:w-[18px]'
                : size === 'lg'
                  ? 'h-[18px] w-[18px]'
                  : 'h-[15px] w-[15px]',
              favorite && 'fill-current',
            )}
          />
        </span>
        {feedback?.kind === 'like' && (
          <span key={`burst-${feedback.id}`} aria-hidden="true" className="favorite-burst pointer-events-none absolute inset-0">
            <span className="favorite-ring" />
            {FAVORITE_BURST_OFFSETS.map(([x, y], index) => (
              <span
                key={index}
                className="favorite-particle"
                style={{ '--favorite-x': `${x}px`, '--favorite-y': `${y}px` } as CSSProperties}
              />
            ))}
          </span>
        )}
      </span>
      {showCount && <span>{displayCount}</span>}
    </button>
  );
}

export function ApplyButton({
  project,
  variant = 'minimal',
  className,
  'data-onboarding': onboarding,
}: {
  project: Project;
  variant?: 'minimal' | 'primary';
  className?: string;
  'data-onboarding'?: string;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const own = project.owner_id === user?.$id;
  const active = project.status === 'active';
  const sent = useSentSubmissions(!!user && !own);
  const alreadySent = sent.data?.some(item => item.project_id === project.$id);

  if (!user || own || !active) return null;

  if (variant === 'minimal') {
    return (
      <>
        <button
          type="button"
          data-onboarding={onboarding ?? 'apply-project'}
          disabled={!!alreadySent || sent.isLoading}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }}
          className={cn(
            '-my-1 inline-flex min-h-8 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full pl-1.5 pr-0.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:-my-0.5 sm:min-h-7 sm:gap-1 sm:pl-2 sm:pr-0.5 sm:text-xs',
            alreadySent
              ? 'cursor-default text-muted-foreground/70'
              : 'font-medium text-foreground/75 hover:text-foreground hover:underline underline-offset-4',
            className,
          )}
        >
          {alreadySent ? <Check className="h-3 w-3 shrink-0" /> : <ArrowUpRight className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />}
          <span>{alreadySent ? t('已投递') : t('投递')}</span>
        </button>
        {open && (
          <Suspense fallback={null}>
            <ConfirmSubmissionDialog project={project} close={() => setOpen(false)} />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <>
      <Button
        type="button"
        data-onboarding={onboarding}
        size="md"
        variant={alreadySent ? 'subtle' : 'default'}
        className={cn(
          'h-10 flex-1 gap-2 rounded-full px-5 text-sm font-medium',
          className,
        )}
        disabled={!!alreadySent || sent.isLoading}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {alreadySent ? <Check className="h-4 w-4" /> : <Send className="h-3.5 w-3.5" />}
        {alreadySent ? t('已投递') : t('投递')}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <ConfirmSubmissionDialog project={project} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

export function ProjectInteractions({ project }: { project: Project }) {
  const { t } = useI18n();
  const counts = useProjectFavoriteCounts();
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs tabular-nums text-muted-foreground">
        {t('{count} 人收藏', { count: counts.data ? counts.data[project.$id] || 0 : '—' })}
      </span>
      <ApplyButton project={project} variant="minimal" />
    </div>
  );
}

function formatSubmissionTime(created: string, locale: string): string {
  if (!created) return '';
  const date = new Date(created);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale);
}

function SubmissionItemRow({
  item,
  kind,
  unread = false,
}: {
  item: Submission;
  kind: 'received' | 'sent';
  unread?: boolean;
}) {
  const { t, language, locale } = useI18n();
  const { copy } = useCopyToClipboard();
  const timeText = formatSubmissionTime(item.created, locale);

  return (
    <article
      className={cn(
        'rounded-2xl p-4 transition-colors sm:p-5',
        unread ? 'bg-muted/65' : 'bg-muted/35 hover:bg-muted/50',
      )}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {unread && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" aria-label={t('新')} />
          )}
          <Link
            to={`/projects/${item.project_id}`}
            className="truncate text-sm font-medium text-foreground underline-offset-4 hover:underline"
          >
            {item.project_title || t('未命名项目')}
          </Link>
        </div>
        {timeText && (
          <time dateTime={item.created} className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {timeText}
          </time>
        )}
      </header>

      <div className="mt-2.5 space-y-2.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-sm">
            <span className="font-semibold text-foreground">
              {kind === 'sent' ? t('投递资料：{name}', { name: item.card.name }) : item.card.name}
            </span>
            {item.card.wechat && (
              <span className="text-xs text-muted-foreground">
                {t('微信号')} · {item.card.wechat}
              </span>
            )}
          </div>

          {kind === 'received' && item.card.wechat && (
            <button
              type="button"
              onClick={() => void copy(item.card.wechat, t('微信号已复制'))}
              className="inline-flex items-center gap-1 rounded-full bg-background/80 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <Copy className="h-3 w-3" />
              {t('复制微信')}
            </button>
          )}
        </div>

        {item.card.bio && (
          <p className="whitespace-pre-line break-words text-[13px] leading-6 text-foreground/80">
            {item.card.bio}
          </p>
        )}

        {item.card.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {item.card.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-background/85 px-2.5 py-0.5 text-[11px] text-foreground/75"
              >
                {translateMemberLabel(language, tag)}
              </span>
            ))}
          </div>
        )}

        {item.card.note && (
          <blockquote className="rounded-xl bg-background/80 px-3.5 py-2.5 text-[13px] leading-6 text-foreground/90">
            <p className="whitespace-pre-line break-words">{item.card.note}</p>
          </blockquote>
        )}
      </div>
    </article>
  );
}

export function SubmissionInbox({
  projectFilterId = null,
  onProjectFilterChange,
  defaultBox = 'received',
  autoMarkSeen = true,
  compactHeader = false,
}: {
  projectFilterId?: string | null;
  onProjectFilterChange?: (projectId: string | null) => void;
  defaultBox?: 'received' | 'sent';
  autoMarkSeen?: boolean;
  compactHeader?: boolean;
} = {}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [box, setBox] = useState<'received' | 'sent'>(defaultBox);
  const [internalFilter, setInternalFilter] = useState<string | null>(null);
  const activeFilter = onProjectFilterChange ? projectFilterId : internalFilter;
  const setFilter = onProjectFilterChange ?? setInternalFilter;

  const received = useReceivedSubmissions();
  const sent = useSentSubmissions();

  const initialSeenRef = useRef<string | null | undefined>(undefined);
  if (initialSeenRef.current === undefined && user?.$id) {
    initialSeenRef.current = getInboxLastSeenAt(user.$id);
  }

  useEffect(() => {
    if (projectFilterId) setBox('received');
  }, [projectFilterId]);

  useEffect(() => {
    if (!autoMarkSeen || box !== 'received' || !user?.$id || !received.isSuccess) return;
    const latest = received.data[0]?.created;
    markInboxSeen(user.$id, latest);
  }, [autoMarkSeen, box, received.data, received.isSuccess, user?.$id]);

  const receivedItems = received.data ?? [];
  const sentItems = sent.data ?? [];

  const projectFilters = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const item of receivedItems) {
      const existing = map.get(item.project_id);
      if (existing) existing.count += 1;
      else map.set(item.project_id, { id: item.project_id, title: item.project_title || t('未命名项目'), count: 1 });
    }
    return Array.from(map.values());
  }, [receivedItems, t]);

  const visibleReceived = activeFilter
    ? receivedItems.filter((item) => item.project_id === activeFilter)
    : receivedItems;

  return (
    <section className={compactHeader ? 'space-y-4' : 'mt-10 border-t pt-6 space-y-4'}>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('投递收件箱')}
          className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center"
        >
          <button
            type="button"
            role="tab"
            aria-selected={box === 'received'}
            onClick={() => setBox('received')}
            className={cn(
              'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9',
              box === 'received'
                ? 'bg-foreground font-medium text-background'
                : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <span>{t('收到的投递')}</span>
            {receivedItems.length > 0 && (
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{receivedItems.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={box === 'sent'}
            onClick={() => setBox('sent')}
            className={cn(
              'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9',
              box === 'sent'
                ? 'bg-foreground font-medium text-background'
                : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <span>{t('我发出的投递')}</span>
            {sentItems.length > 0 && (
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{sentItems.length}</span>
            )}
          </button>
        </div>

        {box === 'received' && (projectFilters.length > 1 || activeFilter) && (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto text-xs">
            <button
              type="button"
              onClick={() => setFilter(null)}
              className={cn(
                'inline-flex min-h-8 shrink-0 items-center rounded-full px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                !activeFilter
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
              )}
            >
              {t('全部')}
            </button>
            {projectFilters.map((proj) => (
              <button
                key={proj.id}
                type="button"
                onClick={() => setFilter(activeFilter === proj.id ? null : proj.id)}
                className={cn(
                  'inline-flex min-h-8 max-w-[12rem] shrink-0 items-center truncate rounded-full px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeFilter === proj.id
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                <span className="truncate">{proj.title} ({proj.count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div key={`${box}:${activeFilter ?? 'all'}`} className="panel-enter">
      {box === 'received' ? (
        received.isError ? (
          <div className="rounded-2xl bg-muted/35 px-6 py-12 text-center text-sm text-muted-foreground">
            <p>{t('收件箱加载失败，请重试')}</p>
            <button
              type="button"
              onClick={() => void received.refetch()}
              className="mt-2 text-xs text-foreground underline underline-offset-4"
            >
              {t('刷新')}
            </button>
          </div>
        ) : received.isLoading ? (
          <p className="rounded-2xl bg-muted/35 py-12 text-center text-sm text-muted-foreground">{t('加载中…')}</p>
        ) : visibleReceived.length === 0 ? (
          <div className="rounded-2xl bg-muted/35 px-6 py-14 text-center">
            <Inbox className="mx-auto mb-2.5 h-6 w-6 text-muted-foreground/45" aria-hidden />
            <p className="text-sm font-medium text-foreground/80">
              {activeFilter ? t('该项目还没有收到投递') : t('还没有收到投递')}
            </p>
            {!activeFilter && (
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                {t('成员向你负责的项目发起投递后，会在这里看到对方的名片与留言。')}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleReceived.map((item) => (
              <SubmissionItemRow
                key={JSON.stringify([item.sender_id, item.project_id])}
                item={item}
                kind="received"
                unread={isSubmissionUnread(item, initialSeenRef.current ?? null)}
              />
            ))}
          </div>
        )
      ) : sent.isError ? (
        <div className="rounded-2xl bg-muted/35 px-6 py-12 text-center text-sm text-muted-foreground">
          <p>{t('收件箱加载失败，请重试')}</p>
          <button
            type="button"
            onClick={() => void sent.refetch()}
            className="mt-2 text-xs text-foreground underline underline-offset-4"
          >
            {t('刷新')}
          </button>
        </div>
      ) : sent.isLoading ? (
        <p className="rounded-2xl bg-muted/35 py-12 text-center text-sm text-muted-foreground">{t('加载中…')}</p>
      ) : sentItems.length === 0 ? (
        <div className="rounded-2xl bg-muted/35 px-6 py-14 text-center">
          <Send className="mx-auto mb-2.5 h-6 w-6 text-muted-foreground/45" aria-hidden />
          <p className="text-sm font-medium text-foreground/80">{t('还没有发出投递')}</p>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {t('在画廊或项目详情页遇到感兴趣且进行中的项目，可以点击「投递」参与合作。')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sentItems.map((item) => (
            <SubmissionItemRow
              key={JSON.stringify([item.sender_id, item.project_id])}
              item={item}
              kind="sent"
            />
          ))}
        </div>
      )}
      </div>
    </section>
  );
}
