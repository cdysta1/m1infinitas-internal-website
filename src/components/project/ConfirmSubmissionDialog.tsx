import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '@/app/I18nProvider';
import { useAuth } from '@/hooks/useAuth';
import { useMembersDirectory } from '@/hooks/useMembersDirectory';
import { translateMemberLabel } from '@/i18n/memberLabels';
import { Button } from '@/components/ui/button';
import { buildPreviewUrl } from '@/lib/media';
import { SmartImage } from '@/components/common/SmartImage';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { sendSubmission, submissionsKey, type SubmissionCard } from '@/services/projectInteractions';
import type { Project } from '@/types/models';

export function ConfirmSubmissionDialog({ project, close }: { project: Project; close: () => void }) {
  const { t, language } = useI18n();
  const { user, profile } = useAuth();
  const directory = useMembersDirectory();
  const cache = useQueryClient();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState('');
  const member = directory.data?.find(item => item.accountId === user?.$id);
  const card: SubmissionCard = {
    name: (profile?.name || user?.name || '').trim(),
    wechat: (profile?.wechat || '').trim(),
    bio: member?.meta.description || '',
    tags: member?.meta.tags || [],
    note: note.trim(),
  };
  const directoryReady = directory.isSuccess && !directory.isPlaceholderData;
  const ready = !!user && !!card.name && directoryReady;
  const send = useMutation({
    mutationFn: () => sendSubmission(user!.$id, project.$id, card),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: submissionsKey });
      toast.success(t('已投递'));
      close();
    },
    onError: () => toast.error(t('投递失败，请重试')),
  });

  return (
    <Dialog open onOpenChange={open => { if (!open && !send.isPending) close(); }}>
      <DialogContent
        className="flex max-h-[88dvh] max-w-[29rem] flex-col overflow-hidden rounded-2xl border-0 p-0 shadow-2xl"
        onOpenAutoFocus={event => { event.preventDefault(); headingRef.current?.focus(); }}
      >
        <header className="flex shrink-0 items-center gap-4 border-b bg-muted/50 px-5 py-5 pr-12 sm:px-6 sm:pr-12">
          <SmartImage
            src={project.cover_file_id ? buildPreviewUrl(project.cover_file_id, 'thumb') : undefined}
            alt=""
            wrapperClassName="h-16 w-14 shrink-0 rounded-lg"
            imgClassName="object-cover"
          />
          <div className="min-w-0">
            <p className="mb-1 text-xs text-muted-foreground">{t('投递至项目')}</p>
            <DialogTitle
              ref={headingRef}
              tabIndex={-1}
              className="break-words text-xl font-semibold leading-tight tracking-tight outline-none"
            >
              {project.title}
            </DialogTitle>
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <div>
            <DialogDescription className="mb-2 text-xs font-medium">{t('负责人将收到以下资料')}</DialogDescription>
            {ready ? (
              <div className="rounded-xl bg-muted/60 p-4">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground font-serif text-lg text-background">
                    {Array.from(card.name)[0]}
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold leading-tight">{card.name}</p>
                    {card.wechat && <p className="mt-1 break-all text-xs text-muted-foreground">{t('微信号')} · {card.wechat}</p>}
                  </div>
                </div>
                {card.bio && <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed">{card.bio}</p>}
                {card.tags.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {card.tags.map(tag => (
                      <li key={tag} className="rounded-full border bg-background px-2 py-0.5 text-[11px]">
                        {translateMemberLabel(language, tag)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 py-3 text-sm">
                <p>{directory.isError || (directoryReady && !card.name) ? t('资料加载失败，请重试') : t('正在加载资料')}</p>
                {directory.isError && <Button type="button" variant="outline" size="sm" onClick={() => void directory.refetch()}>{t('刷新')}</Button>}
              </div>
            )}
          </div>
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <label htmlFor="submission-message" className="text-sm font-medium">{t('留言（选填）')}</label>
              <span className="text-xs tabular-nums text-muted-foreground">{note.length}/500</span>
            </div>
            <Textarea
              id="submission-message"
              rows={3}
              value={note}
              maxLength={500}
              disabled={send.isPending}
              placeholder={t('说说你想怎样参与这个项目…')}
              className="min-h-[88px]"
              onChange={e => setNote(e.target.value)}
            />
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><LockKeyhole className="h-3.5 w-3.5" />{t('投递后无法撤回')}</p>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={close} disabled={send.isPending}>{t('取消')}</Button>
            <Button size="sm" className="gap-1.5 rounded-full px-4" disabled={!ready || send.isPending} onClick={() => send.mutate()}>
              {t('确认投递')}<ArrowUpRight className="h-4 w-4" />
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
