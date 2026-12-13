import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { readCachedFeed, writeCachedFeed } from '@/lib/localCache';
import { listProjects, subscribeProjects } from '@/services/projects';
import { getProfilesByIds } from '@/services/profiles';
import type { Profile, Project } from '@/types/models';
import { PAGE_SIZE, PROJECT_STATUS } from '@/lib/constants';

export type ProjectStatusFilter = 'active' | 'done' | 'all';

export interface FeedPage {
  projects: Project[];
  owners: Map<string, Profile>;
  cursor?: string;
  total: number;
}

export const projectsFeedKey = ['projects', 'feed'] as const;
export const projectsFeedFilterKey = (filter: ProjectStatusFilter) =>
  [...projectsFeedKey, filter] as const;

// Infinite feed of projects ordered by updated_at desc.
// Hydrates page 1 immediately from local SWR cache and revalidates in the background.
export function useProjectsFeed(
  statusFilter: ProjectStatusFilter = PROJECT_STATUS.ACTIVE,
  enabled = true,
) {
  const { user } = useAuth();
  const userId = user?.$id;
  const queryKey = projectsFeedFilterKey(statusFilter);

  const initialData = useMemo<InfiniteData<FeedPage, string | undefined> | undefined>(() => {
    if (!userId) return undefined;
    const cached = readCachedFeed(userId, statusFilter);
    if (!cached) return undefined;
    return {
      pages: [{
        projects: cached.projects,
        owners: new Map(cached.owners),
        cursor: cached.cursor,
        total: cached.total,
      }],
      pageParams: [undefined],
    };
  }, [statusFilter, userId]);

  const query = useInfiniteQuery<
    FeedPage,
    Error,
    InfiniteData<FeedPage>,
    ReturnType<typeof projectsFeedFilterKey>,
    string | undefined
  >({
    queryKey,
    enabled,
    initialData,
    initialDataUpdatedAt: initialData ? 0 : undefined,
    initialPageParam: undefined,
    getNextPageParam: (last) => last.cursor,
    queryFn: async ({ pageParam }) => {
      const res = await listProjects({
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: PAGE_SIZE,
        cursor: pageParam,
      });
      const owners = await getProfilesByIds(res.projects.filter(p => !p.is_anonymous).map(p => p.owner_id));
      const page: FeedPage = {
        projects: res.projects,
        owners,
        cursor: res.cursor,
        total: res.total,
      };
      if (!pageParam && userId) {
        writeCachedFeed(userId, statusFilter, {
          projects: page.projects,
          owners: Array.from(page.owners.entries()),
          cursor: page.cursor,
          total: page.total,
        });
      }
      return page;
    },
  });

  // Flatten pages for consumers.
  const projects = query.data?.pages.flatMap((p) => p.projects) ?? [];
  const owners = mergeOwners(query.data?.pages);

  return {
    projects,
    owners,
    total: query.data?.pages[0]?.total ?? 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetchingNextPage: query.isFetchingNextPage,
    hasNextPage: query.hasNextPage ?? false,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
    error: query.error,
  };
}

// Invalidate the feed after creating a project.
export function useInvalidateProjectsFeed() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: projectsFeedKey });
}

function mergeOwners(pages: FeedPage[] | undefined): Map<string, Profile> {
  const merged = new Map<string, Profile>();
  if (!pages) return merged;
  for (const p of pages) {
    for (const [k, v] of p.owners) merged.set(k, v);
  }
  return merged;
}

// Subscribe to realtime project updates so the gallery re-sorts without refresh.
export function useProjectsRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    const unsub = subscribeProjects(() => {
      qc.invalidateQueries({ queryKey: projectsFeedKey });
    });
    return unsub;
  }, [qc]);
}
