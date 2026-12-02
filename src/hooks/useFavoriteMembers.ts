import { useI18n } from '@/app/I18nProvider';
import { useAuth } from '@/hooks/useAuth';
import { env } from '@/lib/env';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { MemberDirectoryEntry } from '@/lib/memberDirectory';
import {
  getFavoriteMemberIds,
  saveFavoriteMemberIds,
} from '@/services/memberFavorites';

const memoryCache = new Map<string, string[]>();

function readInlineFavorites(prefs: Record<string, unknown> | undefined): string[] | null {
  if (!prefs || typeof prefs !== 'object') return null;
  const raw = prefs.favorite_member_ids;
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((item): item is string => typeof item === 'string' && item.length > 0)));
}

export function useFavoriteMembers(userId?: string, members: MemberDirectoryEntry[] = []) {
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
    void getFavoriteMemberIds(userId)
      .then((ids) => {
        if (cancelled) return;
        memoryCache.set(userId, ids);
        favoriteIdsRef.current = ids;
        setFavoriteIds(ids);
      })
      .catch(() => {
        if (!cancelled) toast.error(tRef.current('收藏成员加载失败'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineKey, userId]);

  const resolveIds = useCallback((ids: string[]) => {
    const aliases = new Map(
      members.flatMap((member) => member.accountId
        ? [[member.accountId, member.profile.$id] as const]
        : []),
    );
    return Array.from(new Set(ids.map((id) => aliases.get(id) ?? id)));
  }, [members]);
  const resolvedIds = useMemo(() => resolveIds(favoriteIds), [favoriteIds, resolveIds]);
  const favoriteSet = useMemo(() => new Set(resolvedIds), [resolvedIds]);

  const toggleFavorite = useCallback(
    async (memberId: string) => {
      if (!userId || pendingId) return;

      const previous = favoriteIdsRef.current;
      const current = resolveIds(previous);
      const next = current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [memberId, ...current];

      memoryCache.set(userId, next);
      favoriteIdsRef.current = next;
      setFavoriteIds(next);
      setPendingId(memberId);

      try {
        const saved = await saveFavoriteMemberIds(userId, next);
        memoryCache.set(userId, saved);
        favoriteIdsRef.current = saved;
        setFavoriteIds(saved);
      } catch {
        memoryCache.set(userId, previous);
        favoriteIdsRef.current = previous;
        setFavoriteIds(previous);
        toast.error(t('收藏状态保存失败'));
      } finally {
        setPendingId(null);
      }
    },
    [pendingId, userId, resolveIds, t],
  );

  return {
    favoriteIds: resolvedIds,
    favoriteSet,
    isLoading,
    pendingId,
    toggleFavorite,
  };
}
