import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '@/app/I18nProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  adminBroadcastPush,
  adminGetPushStats,
  adminPushStatsKey,
  type AdminBroadcastPushResult,
} from '@/services/projectInteractions';

const TARGET_URL_OPTIONS = [
  { value: './', labelKey: '画廊首页（默认）' },
  { value: './#/members', labelKey: '成员名录' },
  { value: './#/me?tab=inbox', labelKey: '个人收件箱' },
] as const;

export function AdminPushBroadcastSection() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState('M1 hub');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState<string>('./');
  const [sendingMode, setSendingMode] = useState<'self' | 'broadcast' | null>(null);
  const [lastResult, setLastResult] = useState<AdminBroadcastPushResult | null>(null);

  const statsQuery = useQuery({
    queryKey: adminPushStatsKey,
    queryFn: adminGetPushStats,
    enabled: expanded,
    staleTime: 15_000,
  });

  const stats = statsQuery.data;
  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  const canSend = trimmedTitle.length > 0 && trimmedBody.length > 0 && sendingMode === null;

  const triggerSend = async (testOnlySelf: boolean) => {
    if (!canSend) return;
    if (!testOnlySelf) {
      const targetText = stats
        ? t('确定向全部已开启通知的 {users} 位成员（{devices} 台设备）发送系统推送吗？发送后无法撤回。', {
            users: stats.subscribedUsers,
            devices: stats.totalDevices,
          })
        : t('确定向所有已开启通知的成员发送这条系统推送吗？发送后无法撤回。');
      if (!window.confirm(targetText)) return;
    }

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
    <section className="rounded-2xl bg-muted/40 p-5 sm:p-6">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-foreground" />
          <span className="text-base font-semibold">{t('管理员 · 系统推送群发')}</span>
          {stats && (
            <span className="rounded-full bg-background px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {t('{users} 人可触达', { users: stats.subscribedUsers })}
            </span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {expanded && (
        <div className="mt-4 space-y-4 border-t border-border/60 pt-4">
          {statsQuery.isLoading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('正在统计已开启通知的成员…')}
            </div>
          ) : statsQuery.isError ? (
            <div className="flex items-center justify-between gap-3 text-xs text-destructive">
              <span>{t('获取推送统计失败')}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void statsQuery.refetch()}>
                {t('重试')}
              </Button>
            </div>
          ) : stats ? (
            <p className="rounded-xl bg-background px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
              {t('当前共有 {total} 位注册成员，其中 {subscribed} 人（{devices} 台设备）已开启系统消息通知；其余 {unsubscribed} 人暂未开启，不会收到系统弹窗。', {
                total: stats.totalUsers,
                subscribed: stats.subscribedUsers,
                devices: stats.totalDevices,
                unsubscribed: stats.unsubscribedUsers,
              })}
            </p>
          ) : null}

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-push-title">{t('推送标题')}</Label>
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

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="admin-push-body">{t('推送内容')}</Label>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground/80">
                  {body.length}/200
                </span>
              </div>
              <Textarea
                id="admin-push-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={200}
                rows={3}
                placeholder={t('输入要推送给成员的通知内容…')}
                disabled={sendingMode !== null}
                className="min-h-[92px] bg-background"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-push-url">{t('点击通知后跳转')}</Label>
              <select
                id="admin-push-url"
                value={url}
                disabled={sendingMode !== null}
                onChange={(e) => setUrl(e.target.value)}
                className="h-10 w-full rounded-xl border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {TARGET_URL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 rounded-full px-4"
              disabled={!canSend}
              onClick={() => void triggerSend(true)}
            >
              {sendingMode === 'self' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t('先推给我自己测试')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-10 gap-1.5 rounded-full px-5"
              disabled={!canSend || (stats !== undefined && stats.totalDevices === 0)}
              onClick={() => void triggerSend(false)}
            >
              {sendingMode === 'broadcast' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {t('群发系统推送')}
            </Button>
          </div>

          {lastResult && (
            <p className="rounded-xl border border-border/70 bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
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
  );
}
