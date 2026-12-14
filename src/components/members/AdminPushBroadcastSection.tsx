import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  ChevronDown,
  Inbox,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Send,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '@/app/I18nProvider';
import { M1LogoMark } from '@/components/common/M1LogoMark';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  adminBroadcastPush,
  adminGetPushStats,
  adminPushStatsKey,
  type AdminBroadcastPushResult,
} from '@/services/projectInteractions';

const TARGET_URL_OPTIONS = [
  { value: './', labelKey: '画廊首页（默认）', icon: LayoutGrid },
  { value: './#/members', labelKey: '成员名录', icon: Users },
  { value: './#/me?tab=inbox', labelKey: '个人收件箱', icon: Inbox },
] as const;

const MAX_BODY_LENGTH = 200;

export function AdminPushBroadcastSection({ defaultExpanded = false }: { defaultExpanded?: boolean }) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showAllUnsubscribed, setShowAllUnsubscribed] = useState(false);
  const [title, setTitle] = useState('M1 hub');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState<string>('./');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendingMode, setSendingMode] = useState<'self' | 'broadcast' | null>(null);
  const [lastResult, setLastResult] = useState<AdminBroadcastPushResult | null>(null);

  const statsQuery = useQuery({
    queryKey: adminPushStatsKey,
    queryFn: adminGetPushStats,
    enabled: expanded,
    staleTime: 15_000,
  });

  const stats = statsQuery.data;
  const subscribedMembers = stats?.subscribedMembers;
  const unsubscribedMembers = stats?.unsubscribedMembers;
  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  const canSend = trimmedTitle.length > 0 && trimmedBody.length > 0 && sendingMode === null;
  const selectedTarget = TARGET_URL_OPTIONS.find((opt) => opt.value === url) ?? TARGET_URL_OPTIONS[0];
  const nearLimit = body.length >= 180;
  const nameJoiner = language === 'en' ? ', ' : '、';

  const executeSend = async (testOnlySelf: boolean) => {
    if (!canSend) return;
    setSendingMode(testOnlySelf ? 'self' : 'broadcast');
    try {
      const result = await adminBroadcastPush({
        title: trimmedTitle,
        body: trimmedBody,
        url,
        testOnlySelf,
      });
      setLastResult(result);
      void queryClient.invalidateQueries({ queryKey: adminPushStatsKey });

      if (testOnlySelf) {
        if (result.deliveredDevices > 0) {
          toast.success(t('已向你自己的 {count} 台设备发送测试推送', { count: result.deliveredDevices }));
        } else {
          toast.message(t('你当前账号还没有开启桌面消息通知的设备'));
        }
      } else {
        setConfirmOpen(false);
        if (result.deliveredDevices > 0) {
          toast.success(
            t('群发完成：已送达 {devices} 台设备（覆盖 {users} 位成员）', {
              devices: result.deliveredDevices,
              users: result.subscribedUsers,
            }),
          );
          setBody('');
        } else {
          toast.message(t('当前还没有成员开启桌面消息通知，未送达任何设备'));
        }
      }
    } catch {
      toast.error(t('发送推送失败，请稍后重试'));
    } finally {
      setSendingMode(null);
    }
  };

  return (
    <>
      <section className="rounded-2xl border border-amber-200/75 bg-amber-50/35 p-5 sm:p-6">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="group flex w-full items-center justify-between gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus-visible:ring-offset-2"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Bell className="h-4 w-4 shrink-0 text-amber-700" />
            <span className="truncate text-base font-semibold tracking-tight text-foreground">
              {t('管理员 · 系统推送群发')}
            </span>
            {stats && (
              <span className="shrink-0 rounded-full border border-amber-300/75 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-amber-900">
                {t('{users} 人可触达', { users: stats.subscribedUsers })}
              </span>
            )}
          </div>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-amber-700/70 transition-transform duration-200 group-hover:text-amber-900',
              expanded && 'rotate-180',
            )}
          />
        </button>

        {expanded && (
          <div className="mt-4 space-y-5 border-t border-amber-200/70 pt-5">
            {statsQuery.isLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200/60 bg-background px-4 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('正在统计已开启通知的成员…')}
              </div>
            ) : statsQuery.isError ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-background px-4 py-3 text-xs text-destructive">
                <span>{t('获取推送统计失败')}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void statsQuery.refetch()}>
                  {t('重试')}
                </Button>
              </div>
            ) : stats ? (
              <div className="rounded-xl border border-amber-200/65 bg-background px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="inline-flex items-baseline gap-1.5">
                      <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {stats.subscribedUsers}/{stats.totalUsers}
                      </span>
                      <span className="text-xs text-muted-foreground">{t('位成员已开通知')}</span>
                    </span>
                    <span aria-hidden className="text-border">·</span>
                    <span className="inline-flex items-baseline gap-1">
                      <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {stats.totalDevices}
                      </span>
                      <span className="text-xs text-muted-foreground">{t('台设备')}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t('刷新')}
                    title={t('刷新')}
                    disabled={statsQuery.isFetching}
                    onClick={() => void statsQuery.refetch()}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', statsQuery.isFetching && 'animate-spin')} />
                  </button>
                </div>

                {subscribedMembers !== undefined ? (
                  <div className="mt-3 space-y-2.5 border-t border-border/50 pt-3">
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        {t('已开启通知成员（{count}）', { count: subscribedMembers.length })}
                      </p>
                      {subscribedMembers.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {subscribedMembers.map((member) => (
                            <span
                              key={member.userId}
                              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/75 px-2.5 py-0.5 text-xs font-medium text-emerald-950"
                            >
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                aria-hidden
                              />
                              <span>{member.name}</span>
                              {member.isSelf && (
                                <span className="text-[11px] font-normal text-emerald-700">
                                  ({t('我')})
                                </span>
                              )}
                              {member.devices > 1 && (
                                <span className="font-mono text-[10px] tabular-nums text-emerald-700">
                                  ×{member.devices}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {t('目前还没有成员开启桌面通知。')}
                        </p>
                      )}
                    </div>

                    {unsubscribedMembers && unsubscribedMembers.length > 0 && (
                      <div className="text-xs leading-relaxed text-muted-foreground">
                        {unsubscribedMembers.length <= 8 || showAllUnsubscribed ? (
                          <div className="flex flex-wrap items-baseline gap-x-1">
                            <span>
                              {t('暂未开启（{count}）：', { count: unsubscribedMembers.length })}
                            </span>
                            <span className="text-foreground/70">
                              {unsubscribedMembers.map((m) => m.name).join(nameJoiner)}
                            </span>
                            {unsubscribedMembers.length > 8 && (
                              <button
                                type="button"
                                onClick={() => setShowAllUnsubscribed(false)}
                                className="ml-1 text-[11px] text-amber-800 underline underline-offset-4 hover:text-amber-950"
                              >
                                {t('收起')}
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowAllUnsubscribed(true)}
                            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                          >
                            {t('查看暂未开启名单（{count} 人）', { count: unsubscribedMembers.length })}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {stats.unsubscribedUsers > 0
                      ? t('其余 {unsubscribed} 位成员暂未开启桌面通知，不会收到系统弹窗。', {
                          unsubscribed: stats.unsubscribedUsers,
                        })
                      : t('全部注册成员均已开启桌面通知。')}
                  </p>
                )}
              </div>
            ) : null}

            <div className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="admin-push-title"
                  className="block text-xs font-medium tracking-wide text-muted-foreground"
                >
                  {t('推送标题')}
                </label>
                <Input
                  id="admin-push-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={60}
                  placeholder={t('例如：M1 hub · 新企划通知')}
                  disabled={sendingMode !== null}
                  className="bg-background"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="admin-push-body"
                    className="text-xs font-medium tracking-wide text-muted-foreground"
                  >
                    {t('推送内容')}
                  </label>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums transition-colors',
                      nearLimit ? 'text-foreground/80' : 'text-muted-foreground/80',
                    )}
                  >
                    {body.length} / {MAX_BODY_LENGTH}
                  </span>
                </div>
                <Textarea
                  id="admin-push-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={MAX_BODY_LENGTH}
                  rows={3}
                  placeholder={t('输入要推送给成员的通知内容…')}
                  disabled={sendingMode !== null}
                  className="min-h-[96px] bg-background px-3.5 py-3"
                />
              </div>

              <div className="space-y-2">
                <span
                  id="admin-push-url-label"
                  className="block text-xs font-medium tracking-wide text-muted-foreground"
                >
                  {t('点击通知后跳转')}
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby="admin-push-url-label"
                  className="grid grid-cols-1 gap-1 rounded-xl border border-border/85 bg-background p-1 sm:grid-cols-3"
                >
                  {TARGET_URL_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = url === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={sendingMode !== null}
                        onClick={() => setUrl(opt.value)}
                        className={cn(
                          'flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] transition-[background-color,color,box-shadow] duration-150',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                          'disabled:pointer-events-none disabled:opacity-50',
                          active
                            ? 'bg-foreground font-medium text-background shadow-sm'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                        )}
                      >
                        <Icon
                          className={cn('h-3.5 w-3.5 shrink-0', active ? 'opacity-90' : 'opacity-70')}
                          aria-hidden
                        />
                        <span className="truncate">{t(opt.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-amber-200/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">
                {t('建议先自测确认弹窗效果，再群发给全体成员')}
              </p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  className="h-9 border-border/90 bg-background px-4 text-[13px] text-foreground hover:border-foreground/25 hover:bg-background/80 disabled:opacity-45"
                  disabled={!canSend}
                  onClick={() => void executeSend(true)}
                >
                  {sendingMode === 'self' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('先推给我自己测试')}
                </Button>
                <Button
                  type="button"
                  size="md"
                  className="h-9 gap-1.5 px-4 text-[13px] disabled:opacity-40"
                  disabled={!canSend || (stats !== undefined && stats.totalDevices === 0)}
                  onClick={() => setConfirmOpen(true)}
                >
                  {sendingMode === 'broadcast' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {t('群发系统推送')}
                </Button>
              </div>
            </div>

            {lastResult && (
              <p className="rounded-xl border border-amber-200/65 bg-background px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {lastResult.mode === 'self'
                  ? t('上次自测结果：已送达 {delivered} 台设备，失败 {failed} 台。', {
                      delivered: lastResult.deliveredDevices,
                      failed: lastResult.failedDevices,
                    })
                  : t('上次群发结果：已送达 {delivered} 台设备（覆盖 {users} 位已开通知成员），失败 {failed} 台，清理过期订阅 {pruned} 条。', {
                      delivered: lastResult.deliveredDevices,
                      users: lastResult.subscribedUsers,
                      failed: lastResult.failedDevices,
                      pruned: lastResult.prunedDevices,
                    })}
              </p>
            )}
          </div>
        )}
      </section>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && sendingMode === null) setConfirmOpen(false);
        }}
      >
        <DialogContent className="max-w-md rounded-2xl border-border/80 p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>{t('确认群发系统推送')}</DialogTitle>
            <DialogDescription>
              {stats
                ? t('确定向全部已开启通知的 {users} 位成员（{devices} 台设备）发送系统推送吗？发送后无法撤回。', {
                    users: stats.subscribedUsers,
                    devices: stats.totalDevices,
                  })
                : t('确定向所有已开启通知的成员发送这条系统推送吗？发送后无法撤回。')}
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border/75 bg-muted/40 p-3.5">
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background"
              >
                <M1LogoMark className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{trimmedTitle}</p>
                <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-foreground/80">
                  {trimmedBody}
                </p>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {t('点击通知后跳转')} · {t(selectedTarget.labelKey)}
                </p>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={sendingMode !== null}
              onClick={() => setConfirmOpen(false)}
            >
              {t('取消')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 px-4"
              disabled={sendingMode !== null}
              onClick={() => void executeSend(false)}
            >
              {sendingMode === 'broadcast' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {t('确认群发')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
