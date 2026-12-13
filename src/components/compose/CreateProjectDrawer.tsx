import { useI18n } from '@/app/I18nProvider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ImagePicker, type PickedImage } from './ImagePicker';
import { useAuth } from '@/hooks/useAuth';
import { useCreateProject } from '@/hooks/useCreateProject';
import { MAX_PROJECT_SUMMARY_LENGTH } from '@/lib/constants';
import {
  createDraftKey,
  deleteProjectDraft,
  hydrateDraftFiles,
  prepareDraftFiles,
  readProjectDraft,
  writeProjectDraft,
  type CreateProjectDraft,
} from '@/lib/draftStore';
import { isImageFile } from '@/lib/media';

interface CreateProjectDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function moveFirstImageToFront(items: PickedImage[]): PickedImage[] {
  const coverIndex = items.findIndex((item) => isImageFile(item.file));
  if (coverIndex <= 0) return items;
  return [items[coverIndex], ...items.filter((_, index) => index !== coverIndex)];
}

function formatDraftClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function CreateProjectDrawer({ open, onOpenChange }: CreateProjectDrawerProps) {
  const { t, errorText } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const createProject = useCreateProject();
  const [anonymous, setAnonymous] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [images, setImages] = useState<PickedImage[]>([]);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [omittedMediaCount, setOmittedMediaCount] = useState(0);

  const imagesRef = useRef<PickedImage[]>([]);
  imagesRef.current = images;
  const draftHydratedRef = useRef(false);
  const latestStateRef = useRef({ anonymous, title, summary, images });
  latestStateRef.current = { anonymous, title, summary, images };
  const draftKey = user?.$id ? createDraftKey(user.$id) : null;

  // Release blob URLs on unmount (keep IndexedDB draft untouched so crash/reload recovers cleanly).
  useEffect(() => () => {
    imagesRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
  }, []);

  // Hydrate offline draft when drawer opens; only release memory URLs when closing.
  useEffect(() => {
    if (!open) {
      draftHydratedRef.current = false;
      setRestoredAt(null);
      setDraftSavedAt(null);
      setOmittedMediaCount(0);
      if (!createProject.isPending) {
        setAnonymous(false);
        setTitle('');
        setSummary('');
        setImages((prev) => {
          prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
          return [];
        });
      }
      return;
    }

    if (!draftKey) {
      draftHydratedRef.current = true;
      return;
    }

    let cancelled = false;
    void readProjectDraft<CreateProjectDraft>(draftKey).then((draft) => {
      if (cancelled) return;
      if (
        draft &&
        (draft.title.trim() || draft.summary.trim() || draft.anonymous || draft.files.length > 0)
      ) {
        const files = hydrateDraftFiles(draft.files);
        const restoredImages = moveFirstImageToFront(
          files.map((file) => ({
            file,
            previewUrl: URL.createObjectURL(file),
          })),
        );
        setTitle(draft.title);
        setSummary(draft.summary);
        setAnonymous(Boolean(draft.anonymous));
        setImages((prev) => {
          prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
          return restoredImages;
        });
        setRestoredAt(draft.updatedAt);
        setDraftSavedAt(draft.updatedAt);
        setOmittedMediaCount(draft.omittedMediaCount ?? 0);
      }
      draftHydratedRef.current = true;
    });

    return () => {
      cancelled = true;
    };
  }, [createProject.isPending, draftKey, open]);

  const persistNow = useCallback(async () => {
    if (!draftKey || !draftHydratedRef.current || createProject.isPending) return;
    const snap = latestStateRef.current;
    const isEmpty =
      !snap.title.trim() &&
      !snap.summary.trim() &&
      !snap.anonymous &&
      snap.images.length === 0;
    if (isEmpty) {
      await deleteProjectDraft(draftKey);
      setDraftSavedAt(null);
      setRestoredAt(null);
      setOmittedMediaCount(0);
      return;
    }
    const { stored, omittedCount } = prepareDraftFiles(snap.images.map((i) => i.file));
    const now = Date.now();
    await writeProjectDraft({
      key: draftKey,
      kind: 'create',
      updatedAt: now,
      title: snap.title,
      summary: snap.summary,
      anonymous: snap.anonymous,
      files: stored,
      omittedMediaCount: omittedCount,
    });
    setDraftSavedAt(now);
    setOmittedMediaCount(omittedCount);
  }, [createProject.isPending, draftKey]);

  // Debounced auto-save on edits (media changes save swiftly too).
  useEffect(() => {
    if (!open || !draftHydratedRef.current || !draftKey || createProject.isPending) return;
    const timer = window.setTimeout(() => {
      void persistNow();
    }, 320);
    return () => window.clearTimeout(timer);
  }, [anonymous, createProject.isPending, draftKey, images, open, persistNow, summary, title]);

  // Flush immediately if user backgrounds the PWA / switches tab / refreshes.
  useEffect(() => {
    if (!open || !draftKey) return;
    const flush = () => {
      void persistNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [draftKey, open, persistNow]);

  const clearDraft = async () => {
    if (draftKey) await deleteProjectDraft(draftKey);
    setAnonymous(false);
    setTitle('');
    setSummary('');
    setImages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setRestoredAt(null);
    setDraftSavedAt(null);
    setOmittedMediaCount(0);
    toast.success(t('已清空本地草稿'));
  };

  const canSubmit =
    title.trim().length > 0 &&
    summary.trim().length > 0 &&
    images.length > 0 &&
    images.some((image) => isImageFile(image.file)) &&
    !createProject.isPending;

  const onSubmit = () => {
    if (!canSubmit) return;
    createProject.mutate(
      {
        anonymous,
        title: title.trim(),
        summary: summary.trim(),
        files: images.map((i) => i.file),
        localPreviewUrls: images.map((i) => i.previewUrl),
      },
      {
        onSuccess: ({ project }) => {
          if (draftKey) void deleteProjectDraft(draftKey);
          setRestoredAt(null);
          setDraftSavedAt(null);
          toast.success(t('已发布'));
          onOpenChange(false);
          navigate(`/projects/${project.$id}`);
        },
        onError: (err) => {
          void persistNow();
          toast.error(errorText(err, '发布失败，请重试'));
        },
      },
    );
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!createProject.isPending) {
          if (!nextOpen) void persistNow();
          onOpenChange(nextOpen);
        }
      }}
    >
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t('发布新项目')}</DrawerTitle>
          <DrawerDescription>{t('选择图片或视频，再写一段项目介绍')}</DrawerDescription>
        </DrawerHeader>

        {(restoredAt || draftSavedAt) && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="truncate">
              {restoredAt
                ? t('已自动恢复本地离线草稿（{time}）', { time: formatDraftClock(restoredAt) })
                : t('草稿已自动保存在本机（{time}）', { time: formatDraftClock(draftSavedAt!) })}
              {omittedMediaCount > 0 ? ` · ${t('超大视频未缓存在本地，请重新选择')}` : ''}
            </span>
            <button
              type="button"
              disabled={createProject.isPending}
              onClick={() => void clearDraft()}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground/80 underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              {t('清空草稿')}
            </button>
          </div>
        )}

        <div className="space-y-4">
          <ImagePicker
            value={images}
            onChange={(next) => setImages(moveFirstImageToFront(next))}
            disabled={createProject.isPending}
            showFirstAsCover={Boolean(images[0] && isImageFile(images[0].file))}
            hint={t('至少 1 张图片作为封面；图片与视频合计最多 9 个')}
          />

          <div className="space-y-2.5">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('项目标题')}
              maxLength={80}
              disabled={createProject.isPending}
              autoFocus
            />
            <Textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t('项目介绍（最多 {count} 字）', { count: MAX_PROJECT_SUMMARY_LENGTH })}
              maxLength={MAX_PROJECT_SUMMARY_LENGTH}
              rows={5}
              disabled={createProject.isPending}
              aria-describedby="project-summary-count"
              className="min-h-[136px]"
            />
            <div
              id="project-summary-count"
              className="text-right font-mono text-[11px] tabular-nums text-muted-foreground/80"
            >
              {summary.length}/{MAX_PROJECT_SUMMARY_LENGTH}
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={anonymous}
            disabled={createProject.isPending}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          {t('匿名发布')}
        </label>
        <p className="text-xs text-muted-foreground">{t('匿名时隐藏昵称、头像和微信。署名后无法再改为匿名。')}</p>
        <DrawerFooter>
          <Button
            size="lg"
            className="w-full rounded-full"
            disabled={!canSubmit}
            onClick={onSubmit}
          >
            {createProject.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />{t('发布中…')}</>
            ) : (
              t('发布')
            )}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
