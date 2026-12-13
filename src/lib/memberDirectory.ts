import { MEMBER_ROSTER } from '@/data/memberRoster';
import type { Profile, Project } from '@/types/models';
import { translateMemberLabel } from '@/i18n/memberLabels';

export interface MemberContact {
  kind: 'email' | 'website' | 'social';
  label: string;
  value: string;
  url?: string;
}

export interface MemberMeta {
  focus: string;
  description: string;
  tags: string[];
  areas: string[];
  contacts: MemberContact[];
}

export interface MemberRosterRecord extends MemberMeta {
  id: string;
  name: string;
  aliases: string[];
  priority?: number;
}

export type MemberDirectoryProfile = Pick<Profile, '$id' | 'name' | 'wechat' | 'avatar_file_id'>;

export interface MemberDirectoryEntry {
  profile: MemberDirectoryProfile;
  meta: MemberMeta;
  aliases: string[];
  projects: Project[];
  accountId?: string;
  priority?: number;
}

export const MEMBER_AREAS = [
  '全部', '音乐', '声音艺术', '剧场', '视觉', '空间', '数字媒体', '研究', '运营', '其他',
] as const;

const memberNameCollator = new Intl.Collator('zh-CN-u-co-pinyin');

export function buildMembersDirectory(): MemberDirectoryEntry[] {
  // Keep stable roster IDs for search, categories and favorites.
  const members: MemberDirectoryEntry[] = MEMBER_ROSTER.map((record) => ({
    profile: {
      $id: record.id,
      name: record.name,
      wechat: '',
      avatar_file_id: undefined,
    },
    meta: record,
    aliases: record.aliases,
    projects: [],
    accountId: undefined,
    priority: record.priority,
  }));

  return members;
}

export const MEMBER_BIO_LIMIT = 400;
export const MEMBER_TAG_OPTIONS = [...new Set(MEMBER_ROSTER.flatMap(member => member.tags))]
  .sort(memberNameCollator.compare);
const allowedTags = new Set(MEMBER_TAG_OPTIONS);

export function applyMemberBindings(
  members: MemberDirectoryEntry[],
  bindings: Map<string, string>,
  profiles: Map<string, Profile>,
  projectsByOwner?: Map<string, Project[]>,
): MemberDirectoryEntry[] {
  return members.map((member) => {
    const accountId = bindings.get(member.profile.$id);
    if (!accountId) return member;
    const profile = profiles.get(accountId);
    const ownedPublicProjects = projectsByOwner?.get(accountId);
    return {
      ...member,
      accountId,
      projects: ownedPublicProjects ?? member.projects,
      meta: {
        ...member.meta,
        description: profile?.member_bio ?? member.meta.description,
        tags: profile?.member_tags == null ? member.meta.tags
          : [...new Set(profile.member_tags.filter(tag => allowedTags.has(tag)))],
      },
      aliases: [...member.aliases, member.profile.name],
      profile: {
        ...member.profile,
        name: profile?.name || member.profile.name,
        avatar_file_id: profile?.avatar_file_id || member.profile.avatar_file_id,
      },
    };
  });
}

export function sortMembers(members: MemberDirectoryEntry[]): MemberDirectoryEntry[] {
  return [...members].sort((a, b) =>
    (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER) ||
    memberNameCollator.compare(a.profile.name, b.profile.name),
  );
}

export function getMemberTags(members: MemberDirectoryEntry[]): string[] {
  const counts = new Map<string, number>();
  members.forEach(({ meta }) => {
    meta.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1));
  });
  return [...counts.keys()].sort((a, b) =>
    (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || memberNameCollator.compare(a, b),
  );
}

function normalizeMemberSearch(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

function matchesSearchField(value: string, search: string): boolean {
  const normalized = normalizeMemberSearch(value);
  const needsWordStart = /^[a-z0-9]/.test(search);
  let index = normalized.indexOf(search);
  while (index !== -1) {
    // Latin terms can start a word, but "dia" must not match the end of "media".
    if (!needsWordStart || index === 0 || !/[a-z0-9]/.test(normalized[index - 1])) return true;
    index = normalized.indexOf(search, index + 1);
  }
  return false;
}

function memberQueryRank(member: MemberDirectoryEntry, search: string): number {
  if (!search) return 0;
  const names = [member.profile.name, ...member.aliases].map(normalizeMemberSearch);
  if (names.some((name) => name === search)) return 0;
  if (names.some((name) => name.startsWith(search))) return 1;
  if (names.some((name) => name.includes(search))) return 2;

  return [
    member.profile.wechat,
    member.meta.focus,
    member.meta.description,
    ...member.meta.tags,
    ...member.meta.areas,
    ...member.meta.contacts.flatMap(({ label, value }) => [label, value]),
    ...[member.meta.focus, ...member.meta.tags, ...member.meta.areas].map((value) => translateMemberLabel('en', value)),
  ].some((value) => matchesSearchField(value, search)) ? 3 : -1;
}

export function matchesMemberQuery(member: MemberDirectoryEntry, query: string): boolean {
  return memberQueryRank(member, normalizeMemberSearch(query)) >= 0;
}

export function searchMembers(members: MemberDirectoryEntry[], query: string): MemberDirectoryEntry[] {
  const search = normalizeMemberSearch(query);
  if (!search) return [...members];
  return members
    .map((member) => ({ member, rank: memberQueryRank(member, search) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map(({ member }) => member);
}

function normalizeClaimToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s_·•-]+/g, '')
    .trim();
}

export interface MemberClaimMatch {
  member: MemberDirectoryEntry;
  reason: 'email' | 'name';
}

export function findMatchingUnboundMembers(
  members: MemberDirectoryEntry[],
  identity: { email?: string | null; names: Array<string | null | undefined> },
): MemberClaimMatch[] {
  const normEmail = (identity.email || '').trim().toLowerCase();
  const candidateTokens = new Set<string>();
  for (const raw of identity.names) {
    if (!raw) continue;
    const token = normalizeClaimToken(raw);
    if (token.length >= 2) candidateTokens.add(token);
  }

  const matches: MemberClaimMatch[] = [];
  for (const member of members) {
    if (member.accountId) continue;

    if (
      normEmail &&
      member.meta.contacts.some(
        (contact) => contact.kind === 'email' && contact.value.trim().toLowerCase() === normEmail,
      )
    ) {
      matches.push({ member, reason: 'email' });
      continue;
    }

    const cardTokens = new Set<string>();
    const addToken = (raw: string) => {
      const token = normalizeClaimToken(raw);
      if (token.length >= 2) cardTokens.add(token);
    };
    addToken(member.profile.name);
    for (const part of member.profile.name.split(/\s+/)) {
      addToken(part);
    }
    for (const alias of member.aliases) {
      addToken(alias);
    }

    const matchedByName = Array.from(candidateTokens).some((t) => cardTokens.has(t));
    if (matchedByName) {
      matches.push({ member, reason: 'name' });
    }
  }
  return matches;
}
