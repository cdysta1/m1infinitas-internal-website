import { useQueryClient } from '@tanstack/react-query';
import { countsKey } from '@/services/projectInteractions';
import { useI18n } from '@/app/I18nProvider';
import { useAuth } from '@/hooks/useAuth';
import { env } from '@/lib/env';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  getFavoriteProjectIds,
  saveFavoriteProjectIds,
} from '@/services/projectFavorites';

const memoryCache = new Map<string, string[]>();

function readInlineFavorites(prefs: Record<string, unknown> | undefined): string[] | null {
  if (!prefs || typeof prefs !== 'object') return null;
  const raw = prefs.favorite_project_ids;
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((item): item is string => typeof item === 'string' && item.length > 0)));
}

export function useFavoriteProjects(userId?: string) {
  const cache = useQueryClient();
  const { t } = useI18n();
  const { user } = useAuth();
  const inlineIds = !env.demoMode && user?.$id === userId ? readInlineFavorites(user?.prefs) : null;
  const inlineKey = inlineIds ? inlineIds.join(',') : null;
  const seeded = userId ? (memoryCache.get(userId) ?? inlineIds) : null;

  const [favoriteIds, setFavoriteIds] = useState<string[]>(seeded ?? []);
  const [isLoading, setIsLoading] = useState(Boolean(userId) && seeded === null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const favoriteIdsRef = useRef<string[]>(seeded ?? []);
  const lastInlineKeyRef = useRef<string | null>(inlineKey);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    let cancelled = false;

    if (!userId) {
      memoryCache.clear();
      favoriteIdsRef.current = [];
      lastInlineKeyRef.current = null;
      setFavoriteIds([]);
      setIsLoading(false);
      return undefined;
    }

    if (inlineIds !== null) {
      const inlineChanged = lastInlineKeyRef.current !== inlineKey;
      lastInlineKeyRef.current = inlineKey;
      const next = inlineChanged ? inlineIds : (memoryCache.get(userId) ?? inlineIds);
      memoryCache.set(userId, next);
      favoriteIdsRef.current = next;
      setFavoriteIds(next);
      setIsLoading(false);
      return undefined;
    }

    const cached = memoryCache.get(userId);
    if (cached) {
      favoriteIdsRef.current = cached;
      setFavoriteIds(cached);
      setIsLoading(false);
      return undefined;
    }

    setIsLoading(true);
    void getFavoriteProjectIds(userId)
      .then((ids) => {
        if (cancelled) return;
        memoryCache.set(userId, ids);
        favoriteIdsRef.current = ids;
        setFavoriteIds(ids);
      })
      .catch(() => {
        if (!cancelled) toast.error(tRef.current('收藏项目加载失败'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineKey, userId]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const toggleFavorite = useCallback(
    async (projectId: string) => {
      if (!userId || pendingId) return;

      const previous = favoriteIdsRef.current;
      const next = previous.includes(projectId)
        ? previous.filter((id) => id !== projectId)
        : [projectId, ...previous];

      memoryCache.set(userId, next);
      favoriteIdsRef.current = next;
      setFavoriteIds(next);
      setPendingId(projectId);

      try {
        const saved = await saveFavoriteProjectIds(userId, next);
        memoryCache.set(userId, saved);
        favoriteIdsRef.current = saved;
        setFavoriteIds(saved);
        void cache.invalidateQueries({ queryKey: countsKey });
      } catch {
        memoryCache.set(userId, previous);
        favoriteIdsRef.current = previous;
        setFavoriteIds(previous);
        toast.error(t('项目收藏状态保存失败'));
      } finally {
        setPendingId(null);
      }
    },
    [cache, pendingId, userId, t],
  );

  return {
    favoriteIds,
    favoriteSet,
    isLoading,
    pendingId,
    toggleFavorite,
  };
}
