import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, Copy, Link2, Loader2, Mail, ShieldCheck, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '@/app/I18nProvider';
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
import { Select } from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';
import { membersDirectoryKey, type MemberDirectoryEntry } from '@/hooks/useMembersDirectory';
import { findMatchingUnboundMembers } from '@/lib/memberDirectory';
import { cn } from '@/lib/utils';
import {
  adminBindingsKey,
  adminListMemberBindings,
  adminSetMemberBinding,
  claimMemberCard,
} from '@/services/projectInteractions';
import { translateMemberLabel } from '@/i18n/memberLabels';

interface MemberSelfClaimCardProps {
  members: MemberDirectoryEntry[];
  adminWechat: string;
  adminEmail: string;
}

export function MemberSelfClaimCard({
  members,
  adminWechat,
  adminEmail,
}: MemberSelfClaimCardProps) {
  const { t, language } = useI18n();
  const { user, profile } = useAuth();
  const { copy } = useCopyToClipboard();
  const queryClient = useQueryClient();
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const matches = useMemo(
    () =>
      user
        ? findMatchingUnboundMembers(members, {
            email: user.email,
            names: [profile?.name, user.name],
          })
        : [],
    [members, profile?.name, user],
  );

  const handleClaim = async (member: MemberDirectoryEntry) => {
    if (!user || claimingId) return;
    setClaimingId(member.profile.$id);
    try {
      await claimMemberCard(member.profile.$id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membersDirectoryKey }),
        queryClient.invalidateQueries({ queryKey: adminBindingsKey }),
      ]);
      toast.success(t('已认领成员名片「{name}」', { name: member.profile.name }));
    } catch (err) {
      const code = (err as { serverError?: string })?.serverError;
      if (code === 'card_already_claimed') {
        toast.error(t('该名片已被其他账号认领，请联系管理员核对'));
        void queryClient.invalidateQueries({ queryKey: membersDirectoryKey });
      } else if (code === 'already_bound') {
        toast.message(t('你的账号已绑定成员名片'));
        void queryClient.invalidateQueries({ queryKey: membersDirectoryKey });
      } else if (code === 'match_required') {
        toast.error(t('需邮箱或昵称与名册一致才可一键认领'));
      } else {
        toast.error(t('认领失败，请稍后重试或联系管理员'));
      }
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <section className="rounded-2xl bg-muted/40 p-5 sm:p-6">
      <h2 className="text-base font-semibold tracking-tight">{t('匹配成员名片')}</h2>

      {matches.length > 0 ? (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t('系统已根据你的注册邮箱或昵称匹配到以下未绑定名片，点击即可一键认领；认领后原有项目和记录全部保留，并自动归入名片下。')}
          </p>
          {matches.map(({ member, reason }) => {
            const busy = claimingId === member.profile.$id;
            return (
              <div
                key={member.profile.$id}
                className="rounded-xl border border-foreground/15 bg-background p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {member.profile.name}
                      </p>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {reason === 'email' ? t('邮箱匹配') : t('姓名 / 别名匹配')}
                      </span>
                    </div>
                    {member.meta.focus && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {translateMemberLabel(language, member.meta.focus)}
                      </p>
                    )}
                  </div>
                </div>
                {member.meta.description && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {member.meta.description}
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="mt-3 h-9 w-full gap-1.5 rounded-full text-[13px]"
                  disabled={claimingId !== null}
                  onClick={() => void handleClaim(member)}
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {t('认领中…')}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('一键认领我的名片')}
                    </>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t('暂未检测到邮箱或昵称与成员名册一致的未绑定名片。可先在左侧把「昵称」改成名册中的姓名或常用名并保存，系统将自动开启一键认领；或联系管理员在站内直接帮你匹配。')}
        </p>
      )}

      {(adminWechat || adminEmail) && (
        <div className="mt-4 space-y-2 border-t border-border/60 pt-4">
          <p className="text-[11px] text-muted-foreground">
            {t('如名册中没有你的信息或匹配有误，可联系管理员协助：')}
          </p>
          {adminWechat && (
            <button
              type="button"
              onClick={() => void copy(adminWechat, t('已复制张思维微信号'))}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/60 bg-background px-4 py-2.5 text-left transition-colors hover:border-foreground/20 hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0">
                <span className="block text-[11px] text-muted-foreground">
                  {t('点击复制张思维微信号')}
                </span>
                <span className="mt-0.5 block truncate text-sm font-medium text-foreground">
                  {adminWechat}
                </span>
              </span>
              <Copy className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          )}

          {adminEmail && (
            <button
              type="button"
              onClick={() => void copy(adminEmail, t('已复制张思维邮箱'))}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/60 bg-background px-4 py-2.5 text-left transition-colors hover:border-foreground/20 hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-[11px] text-muted-foreground">
                    {t('点击复制张思维邮箱')}
                  </span>
                  <span className="mt-0.5 block truncate text-sm font-medium text-foreground">
                    {adminEmail}
                  </span>
                </span>
              </span>
              <Copy className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminMemberBindingsSection({ defaultExpanded = false }: { defaultExpanded?: boolean }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [search, setSearch] = useState('');
  const [selectedCardByUser, setSelectedCardByUser] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [unbindTarget, setUnbindTarget] = useState<{ id: string; name: string } | null>(null);

  const bindingsQuery = useQuery({
    queryKey: adminBindingsKey,
    queryFn: adminListMemberBindings,
    enabled: expanded,
    staleTime: 15_000,
  });

  const users = useMemo(() => bindingsQuery.data?.users ?? [], [bindingsQuery.data?.users]);
  const members = useMemo(() => bindingsQuery.data?.members ?? [], [bindingsQuery.data?.members]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const boundMemberByUserId = useMemo(() => {
    const map = new Map<string, (typeof members)[number]>();
    for (const m of members) {
      if (m.boundUserId) map.set(m.boundUserId, m);
    }
    return map;
  }, [members]);

  const unboundUsers = useMemo(
    () => users.filter((u) => !boundMemberByUserId.has(u.id)),
    [boundMemberByUserId, users],
  );
  const unboundMembers = useMemo(
    () => members.filter((m) => !m.boundUserId),
    [members],
  );
  const boundMembers = useMemo(
    () => members.filter((m) => Boolean(m.boundUserId)),
    [members],
  );

  const q = search.trim().toLowerCase();
  const filteredBound = useMemo(() => {
    if (!q) return boundMembers;
    return boundMembers.filter((m) => {
      const u = m.boundUserId ? userById.get(m.boundUserId) : undefined;
      return (
        m.name.toLowerCase().includes(q) ||
        m.aliases.some((a) => a.toLowerCase().includes(q)) ||
        (u?.name.toLowerCase().includes(q) ?? false) ||
        (u?.email.toLowerCase().includes(q) ?? false)
      );
    });
  }, [boundMembers, q, userById]);

  const handleBind = async (userId: string, memberId: string) => {
    if (!memberId || busyKey) return;
    setBusyKey(`bind:${userId}`);
    try {
      await adminSetMemberBinding(memberId, userId);
      setSelectedCardByUser((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminBindingsKey }),
        queryClient.invalidateQueries({ queryKey: membersDirectoryKey }),
      ]);
      toast.success(t('已完成成员名片匹配'));
    } catch {
      toast.error(t('匹配失败，请重试'));
    } finally {
      setBusyKey(null);
    }
  };

  const confirmUnbind = async () => {
    if (!unbindTarget || busyKey) return;
    setBusyKey(`unbind:${unbindTarget.id}`);
    try {
      await adminSetMemberBinding(unbindTarget.id, null);
      setUnbindTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminBindingsKey }),
        queryClient.invalidateQueries({ queryKey: membersDirectoryKey }),
      ]);
      toast.success(t('已解除名片绑定'));
    } catch {
      toast.error(t('解绑失败，请重试'));
    } finally {
      setBusyKey(null);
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
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span className="truncate text-base font-semibold tracking-tight text-foreground">
              {t('管理员 · 成员名片匹配')}
            </span>
            {bindingsQuery.data && (
              <span className="shrink-0 rounded-full border border-amber-300/75 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-amber-900">
                {boundMembers.length}/{members.length}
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
            {bindingsQuery.isLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-background px-4 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('加载成员绑定列表…')}
              </div>
            ) : bindingsQuery.isError ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-background px-4 py-3 text-xs text-destructive">
                <span>{t('加载成员绑定列表失败')}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void bindingsQuery.refetch()}>
                  {t('重试')}
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground">
                      {t('待匹配账号（{count}）', { count: unboundUsers.length })}
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {t('剩余未绑定名片 {count} 张', { count: unboundMembers.length })}
                    </span>
                  </div>

                  {unboundUsers.length === 0 ? (
                    <p className="rounded-xl border border-border/60 bg-background px-4 py-3 text-xs text-muted-foreground">
                      {t('所有已注册账号均已匹配名片。')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {unboundUsers.map((u) => {
                        const chosen = selectedCardByUser[u.id] ?? '';
                        const isBusy = busyKey === `bind:${u.id}`;
                        return (
                          <div
                            key={u.id}
                            className="flex flex-col gap-2.5 rounded-xl border border-border/60 bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">{u.name}</p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {u.email}
                                {u.wechat ? ` · ${u.wechat}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 sm:shrink-0">
                              <Select
                                size="sm"
                                wrapperClassName="w-full sm:w-44"
                                aria-label={t('为 {name} 选择名片', { name: u.name })}
                                value={chosen}
                                disabled={busyKey !== null || unboundMembers.length === 0}
                                onChange={(e) =>
                                  setSelectedCardByUser((prev) => ({ ...prev, [u.id]: e.target.value }))
                                }
                              >
                                <option value="">{t('选择要绑定的名片…')}</option>
                                {unboundMembers.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name}
                                  </option>
                                ))}
                              </Select>
                              <Button
                                type="button"
                                size="md"
                                className="h-9 shrink-0 gap-1.5 px-3.5 text-[13px]"
                                disabled={!chosen || busyKey !== null}
                                onClick={() => void handleBind(u.id, chosen)}
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Link2 className="h-3.5 w-3.5" />
                                )}
                                {t('绑定')}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground">
                      {t('已匹配名片（{count}）', { count: boundMembers.length })}
                    </h3>
                    <Input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t('搜索已绑定成员或邮箱')}
                      className="h-9 bg-background py-1.5 text-[13px] md:h-9 md:text-[13px] sm:w-56"
                    />
                  </div>

                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                    {filteredBound.map((m) => {
                      const u = m.boundUserId ? userById.get(m.boundUserId) : undefined;
                      const isBusy = busyKey === `unbind:${m.id}`;
                      return (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background px-4 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {m.name}
                              {u && u.name !== m.name && (
                                <span className="ml-1.5 font-normal text-muted-foreground">
                                  → {u.name}
                                </span>
                              )}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {u ? u.email : m.boundUserId}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => setUnbindTarget({ id: m.id, name: m.name })}
                            className="h-8 shrink-0 gap-1 rounded-full px-2.5 text-xs text-muted-foreground hover:text-destructive"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Unlink className="h-3 w-3" />
                            )}
                            {t('解绑')}
                          </Button>
                        </div>
                      );
                    })}
                    {filteredBound.length === 0 && (
                      <p className="py-2 text-xs text-muted-foreground">{t('没有找到匹配的已绑定记录')}</p>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <Dialog
        open={unbindTarget !== null}
        onOpenChange={(open) => {
          if (!open && busyKey === null) setUnbindTarget(null);
        }}
      >
        <DialogContent className="max-w-md rounded-2xl border-border/80 p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>{t('确认解除名片绑定')}</DialogTitle>
            <DialogDescription>
              {unbindTarget
                ? t('确定解除「{name}」与当前账号的绑定吗？解除后可重新匹配，项目记录不会丢失。', {
                    name: unbindTarget.name,
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busyKey !== null}
              onClick={() => setUnbindTarget(null)}
            >
              {t('取消')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="gap-1.5 px-4"
              disabled={busyKey !== null}
              onClick={() => void confirmUnbind()}
            >
              {busyKey?.startsWith('unbind:') && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('确认解绑')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
