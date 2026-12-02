import { useMemo } from 'react';
import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { projectsFeedKey, type FeedPage } from '@/hooks/useProjectsFeed';
import { getProject } from '@/services/projects';
import { getProfile } from '@/services/profiles';
import type { Profile, Project } from '@/types/models';

export const projectDetailKey = (id: string) => ['projects', 'detail', id] as const;
export const projectOwnerKey = (id: string) => ['profiles', 'by-id', id] as const;

// Fetch a single project + resolve its owner profile.
// Seeds initialData from any already-loaded gallery feed pages so card -> detail opens instantly.
export function useProjectDetail(projectId: string | undefined) {
  const queryClient = useQueryClient();

  const seeded = useMemo(() => {
    if (!projectId) return { project: undefined as Project | undefined, owner: undefined as Profile | undefined };
    const feedEntries = queryClient.getQueriesData<InfiniteData<FeedPage>>({ queryKey: projectsFeedKey });
    for (const [, data] of feedEntries) {
      if (!data?.pages) continue;
      for (const page of data.pages) {
        const found = page.projects.find((item) => item.$id === projectId);
        if (found) {
          const owner = found.is_anonymous ? undefined : page.owners.get(found.owner_id);
          return { project: found, owner };
        }
      }
    }
    return { project: undefined as Project | undefined, owner: undefined as Profile | undefined };
  }, [projectId, queryClient]);

  const projectQuery = useQuery<Project>({
    queryKey: projectDetailKey(projectId ?? ''),
    enabled: Boolean(projectId),
    queryFn: () => getProject(projectId!),
    initialData: seeded.project,
    initialDataUpdatedAt: seeded.project ? 0 : undefined,
  });

  const ownerId = projectQuery.data?.is_anonymous ? undefined : projectQuery.data?.owner_id;
  const ownerQuery = useQuery<Profile | null>({
    queryKey: projectOwnerKey(ownerId ?? ''),
    enabled: Boolean(ownerId),
    queryFn: () => getProfile(ownerId!),
    initialData: seeded.owner,
    initialDataUpdatedAt: seeded.owner ? 0 : undefined,
  });

  return {
    project: projectQuery.data ?? null,
    owner: ownerQuery.data ?? null,
    isLoading: projectQuery.isLoading && !projectQuery.data,
    error: projectQuery.error ?? ownerQuery.error,
    refetch: () => {
      projectQuery.refetch();
      if (ownerId) ownerQuery.refetch();
    },
  };
}
