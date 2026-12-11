import { ID, Permission, Query, Role } from 'appwrite';
import { COLLECTIONS, DATABASE_ID, databases, realtime } from '@/lib/appwrite';
import { PAGE_SIZE, PROJECT_STATUS, type ProjectStatus } from '@/lib/constants';
import type { Project } from '@/types/models';
import { env } from '@/lib/env';
import { deleteProjectCascade } from '@/services/projectInteractions';
import {
  demoCreateProject,
  demoDeleteProject,
  demoGetProject,
  demoListProjects,
  demoListProjectsByOwner,
  demoSubscribeProjects,
  demoTouchProject,
  demoUpdateProject,
  demoUpdateProjectStatus,
} from '@/demo/store';

export interface CreateProjectInput {
  title: string;
  summary: string;
  cover_file_id: string;
  owner_id: string;
  is_anonymous: boolean;
}

export interface ListProjectsResult {
  projects: Project[];
  total: number;
  cursor?: string;
}

export type UpdateProjectInput = Partial<
  Pick<Project, 'title' | 'summary' | 'cover_file_id' | 'status'>
> & { is_anonymous?: false };

// List active projects ordered by updated_at desc, cursor-paginated.
export async function listProjects(opts: {
  status?: ProjectStatus;
  limit?: number;
  cursor?: string;
} = {}): Promise<ListProjectsResult> {
  if (env.demoMode) return demoListProjects(opts);
  const limit = opts.limit ?? PAGE_SIZE;
  const queries: string[] = [
    Query.orderDesc('updated_at'),
    Query.limit(limit),
  ];
  if (opts.status) queries.push(Query.equal('status', opts.status));
  if (opts.cursor) queries.push(Query.cursorAfter(opts.cursor));

  const res = await databases.listDocuments<Project>(
    DATABASE_ID,
    COLLECTIONS.projects,
    queries,
  );
  const last = res.documents[res.documents.length - 1];
  return {
    projects: res.documents,
    total: res.total,
    cursor: res.documents.length === limit && last ? last.$id : undefined,
  };
}

export async function getProject(id: string): Promise<Project> {
  if (env.demoMode) return demoGetProject(id);
  return databases.getDocument<Project>(DATABASE_ID, COLLECTIONS.projects, id);
}

export async function listProjectsByOwner(ownerId: string): Promise<Project[]> {
  if (env.demoMode) return demoListProjectsByOwner(ownerId);
  const all: Project[] = [];
  let cursor: string | undefined;
  do {
    const queries = [Query.equal('owner_id', ownerId), Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const res = await databases.listDocuments<Project>(
      DATABASE_ID,
      COLLECTIONS.projects,
      queries,
    );
    all.push(...res.documents);
    cursor = res.documents.length === 100 ? res.documents.at(-1)?.$id : undefined;
  } while (cursor);
  return all.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

// Fetch all non-anonymous projects so member cards can display accurate public
// project counts without leaking anonymous project ownership.
export async function listAllPublicProjects(): Promise<Project[]> {
  const all: Project[] = [];
  let cursor: string | undefined;
  do {
    const page = await listProjects({ limit: 100, cursor });
    for (const project of page.projects) {
      if (!project.is_anonymous) all.push(project);
    }
    cursor = page.cursor;
  } while (cursor);
  return all;
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  if (env.demoMode) return demoCreateProject(input);
  const now = new Date().toISOString();
  return databases.createDocument<Project>(
    DATABASE_ID,
    COLLECTIONS.projects,
    ID.unique(),
    {
      title: input.title,
      summary: input.summary,
      cover_file_id: input.cover_file_id,
      owner_id: input.owner_id,
      ...(input.is_anonymous && { is_anonymous: true }),
      status: PROJECT_STATUS.ACTIVE,
      updated_at: now,
    },
    [
      Permission.read(Role.users()),
      Permission.update(Role.user(input.owner_id)),
      Permission.delete(Role.user(input.owner_id)),
    ],
  );
}

export async function updateProject(
  id: string,
  input: UpdateProjectInput,
): Promise<Project> {
  if (input.is_anonymous !== undefined && input.is_anonymous !== false) {
    throw new Error('署名后无法再改为匿名');
  }
  if (env.demoMode) return demoUpdateProject(id, input);
  return databases.updateDocument<Project>(
    DATABASE_ID,
    COLLECTIONS.projects,
    id,
    {
      ...input,
      updated_at: new Date().toISOString(),
    },
  );
}

export async function deleteProject(id: string): Promise<void> {
  if (env.demoMode) return demoDeleteProject(id);
  await deleteProjectCascade(id);
}

// Bump updated_at; called after a new update is appended so the gallery reorders.
// Only the project owner has write permission; other callers should skip.
export async function touchProject(id: string): Promise<Project | null> {
  if (env.demoMode) return demoTouchProject(id);
  try {
    return await databases.updateDocument<Project>(
      DATABASE_ID,
      COLLECTIONS.projects,
      id,
      { updated_at: new Date().toISOString() },
    );
  } catch (err) {
    console.warn('[projects] touchProject failed', err, { id });
    return null;
  }
}

export async function updateProjectStatus(
  id: string,
  status: ProjectStatus,
): Promise<Project> {
  if (status !== PROJECT_STATUS.ACTIVE && status !== PROJECT_STATUS.DONE) {
    throw new Error('无效的项目状态');
  }
  if (env.demoMode) return demoUpdateProjectStatus(id, status);
  return databases.updateDocument<Project>(DATABASE_ID, COLLECTIONS.projects, id, {
    status,
    updated_at: new Date().toISOString(),
  });
}

// Realtime subscription on the projects collection. Used to re-sort the
// gallery when someone else creates a project or bumps updated_at.
export function subscribeProjects(onEvent: () => void): () => void {
  if (env.demoMode) return demoSubscribeProjects(onEvent);
  const channel = `databases.${DATABASE_ID}.collections.${COLLECTIONS.projects}.documents`;
  return realtime.subscribe([channel], () => onEvent());
}
