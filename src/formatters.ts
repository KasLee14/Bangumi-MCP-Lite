import { toErrorPayload } from './errors.js';

export type JsonRecord = Record<string, unknown>;

export const SUBJECT_TYPE_LABELS: Record<number, string> = {
  1: '书籍',
  2: '动画',
  3: '音乐',
  4: '游戏',
  6: '三次元',
};

export const EPISODE_TYPE_LABELS: Record<number, string> = {
  0: '正片',
  1: 'SP',
  2: 'OP',
  3: 'ED',
  4: '预告/宣传/广告',
  5: 'MAD',
  6: '其他',
};

export const COLLECTION_TYPE_LABELS: Record<number, string> = {
  1: '想看/想读/想听/想玩',
  2: '看过/读过/听过/玩过',
  3: '在看/在读/在听/在玩',
  4: '搁置',
  5: '抛弃',
};

export const PERSON_TYPE_LABELS: Record<number, string> = {
  1: '个人',
  2: '公司',
  3: '组合',
};

export const CHARACTER_TYPE_LABELS: Record<number, string> = {
  1: '角色',
  2: '机体',
  3: '舰船',
  4: '组织',
};

export function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function truncateText(
  value: unknown,
  maxChars: number,
): { text: string | null; truncated?: boolean; totalChars?: number } {
  if (typeof value !== 'string') return { text: null };
  const trimmed = value.replace(/\r\n?/g, '\n').trim();
  if (!trimmed) return { text: null };
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) {
    return { text: trimmed };
  }
  return {
    text: `${chars.slice(0, maxChars).join('')}…`,
    truncated: true,
    totalChars: chars.length,
  };
}

export function cleanBbcode(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n');
  return normalized
    .split(/(\[code(?:=[^\]]*)?\][\s\S]*?\[\/code\])/gi)
    .map((part) => {
      if (/^\[code(?:=[^\]]*)?\]/i.test(part)) {
        return part.replace(/^\[code(?:=[^\]]*)?\]/i, '代码：\n').replace(/\[\/code\]$/i, '\n');
      }
      return part
        .replace(/\[url=([^\]\r\n]+)\]([\s\S]*?)\[\/url\]/gi, '$2 ($1)')
        .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, '$1')
        .replace(/\[img(?:=[^\]]*)?\]([\s\S]*?)\[\/img\]/gi, '[图片: $1]')
        .replace(/\[quote(?:=([^\]]*))?\]/gi, (_m, by: string | undefined) => `\n引用${by ? `(${by})` : ''}:\n`)
        .replace(/\[\/quote\]/gi, '\n')
        .replace(/\[\/?list(?:=[^\]]*)?\]/gi, '\n')
        .replace(/\[\*\]/g, '\n- ')
        .replace(/\[\/?(?:b|i|u|s|size|color|font|align|center|left|right|mask|collapse)(?:=[^\]]*)?\]/gi, '');
    })
    .join('')
    .trim();
}

export function unixSecondsToIso(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return new Date(value * 1000).toISOString();
  }
  return null;
}

export function normalizeInfobox(
  raw: unknown,
  maxItems = 40,
  maxValueChars = 300,
): { items: Array<{ key: string; value: string | Array<{ k?: string; v: string }> }>; truncated?: boolean } {
  const list = asArray(raw);
  const items: Array<{ key: string; value: string | Array<{ k?: string; v: string }> }> = [];

  for (const entry of list.slice(0, maxItems)) {
    const row = asRecord(entry);
    const key = asString(row.key);
    if (!key) continue;

    if (typeof row.value === 'string') {
      const cut = truncateText(row.value, maxValueChars);
      if (cut.text !== null) items.push({ key, value: cut.text });
    } else if (Array.isArray(row.value)) {
      const pairs: Array<{ k?: string; v: string }> = [];
      for (const sub of row.value.slice(0, 30)) {
        const pair = asRecord(sub);
        const v = truncateText(pair.v, maxValueChars).text;
        if (v === null) continue;
        const k = asString(pair.k);
        pairs.push(k ? { k, v } : { v });
      }
      if (pairs.length > 0) items.push({ key, value: pairs });
    }
  }

  return list.length > maxItems ? { items, truncated: true } : { items };
}

export interface PageMeta {
  total: number | null;
  limit: number;
  offset: number;
  returnedCount: number;
  nextOffset: number | null;
  hasMore: boolean;
  complete: boolean;
  totalKind?: 'exact' | 'estimated' | 'unknown';
}

export function buildPageMeta(input: {
  total: number | null;
  limit: number;
  offset: number;
  returnedCount: number;
  totalKind?: 'exact' | 'estimated' | 'unknown';
}): PageMeta {
  const { total, limit, offset, returnedCount, totalKind } = input;
  const hasMore =
    total !== null
      ? offset + returnedCount < total && returnedCount > 0
      : returnedCount >= limit && returnedCount > 0;
  const nextOffset = hasMore ? offset + returnedCount : null;
  const complete = total !== null ? offset === 0 && returnedCount >= total : !hasMore && offset === 0;

  return {
    total,
    limit,
    offset,
    returnedCount,
    nextOffset,
    hasMore,
    complete,
    ...(totalKind ? { totalKind } : {}),
  };
}

export function formatSubjectSummary(rawInput: unknown): JsonRecord {
  const raw = asRecord(rawInput);
  const id = asNumber(raw.id);
  const type = asNumber(raw.type);
  const rating = asRecord(raw.rating);

  const score = asNumber(rating.score) ?? asNumber(raw.score);
  const rank = asNumber(rating.rank) ?? asNumber(raw.rank);
  const ratingCount = asNumber(rating.total);

  const rawTags = asArray(raw.tags);
  const tags = rawTags
    .slice(0, 12)
    .map((item) => {
      if (typeof item === 'string') return item;
      return asString(asRecord(item).name);
    })
    .filter((item): item is string => item !== null);

  const metaTags = asArray(raw.meta_tags).filter((item): item is string => typeof item === 'string');
  const date = asString(raw.date) ?? asString(raw.air_date);

  const result: JsonRecord = {
    id,
    type,
    typeLabel: type !== null ? (SUBJECT_TYPE_LABELS[type] ?? null) : null,
    name: asString(raw.name) ?? '',
    nameCn: asString(raw.name_cn),
    date,
    platform: asString(raw.platform),
    score: score !== null && score > 0 ? score : null,
    rank: rank !== null && rank > 0 ? rank : null,
    ratingCount,
    totalEpisodes: asNumber(raw.total_episodes) ?? asNumber(raw.eps),
    totalVolumes: asNumber(raw.volumes),
    ...(tags.length > 0 ? { tags } : {}),
    ...(metaTags.length > 0 ? { metaTags } : {}),
    url: id !== null ? `https://bgm.tv/subject/${id}` : null,
  };

  if (typeof raw.relation === 'string' && raw.relation) {
    result.relation = raw.relation;
  }
  if (typeof raw.staff === 'string' && raw.staff) {
    result.staff = raw.staff;
  }

  return result;
}

export function formatSubjectDetails(
  rawInput: unknown,
  options: {
    includeSummary: boolean;
    includeInfobox: boolean;
    includeTagStats: boolean;
    includeRatingDistribution: boolean;
    maxSummaryChars?: number;
  },
): JsonRecord {
  const raw = asRecord(rawInput);
  const base = formatSubjectSummary(raw);
  const rating = asRecord(raw.rating);
  const collection = asRecord(raw.collection);

  const result: JsonRecord = {
    ...base,
    series: typeof raw.series === 'boolean' ? raw.series : null,
    nsfw: typeof raw.nsfw === 'boolean' ? raw.nsfw : null,
    collectionStats:
      Object.keys(collection).length > 0
        ? {
            wish: asNumber(collection.wish),
            collect: asNumber(collection.collect),
            doing: asNumber(collection.doing),
            onHold: asNumber(collection.on_hold),
            dropped: asNumber(collection.dropped),
          }
        : null,
  };

  if (options.includeSummary) {
    const cut = truncateText(raw.summary, options.maxSummaryChars ?? 1500);
    result.summary = cut.text;
    if (cut.truncated) {
      result.summaryTruncated = true;
      result.summaryTotalChars = cut.totalChars;
    }
  }

  if (options.includeInfobox) {
    const box = normalizeInfobox(raw.infobox);
    result.infobox = box.items;
    if (box.truncated) result.infoboxTruncated = true;
  }

  if (options.includeTagStats) {
    result.tagStats = asArray(raw.tags)
      .slice(0, 30)
      .map((item) => {
        const t = asRecord(item);
        return {
          name: asString(t.name) ?? '',
          count: asNumber(t.count),
        };
      })
      .filter((t) => t.name.length > 0);
  }

  if (options.includeRatingDistribution) {
    const count = asRecord(rating.count);
    result.ratingDistribution = Object.keys(count).length > 0 ? count : null;
  }

  return result;
}

export function formatEpisode(
  rawInput: unknown,
  options?: { includeDescription?: boolean; maxDescChars?: number },
): JsonRecord {
  const raw = asRecord(rawInput);
  const id = asNumber(raw.id);
  const episodeType = asNumber(raw.type);
  const result: JsonRecord = {
    id,
    subjectId: asNumber(raw.subject_id),
    episodeType,
    episodeTypeLabel: episodeType !== null ? (EPISODE_TYPE_LABELS[episodeType] ?? null) : null,
    sort: asNumber(raw.sort),
    ep: asNumber(raw.ep),
    name: asString(raw.name) ?? '',
    nameCn: asString(raw.name_cn),
    airDate: asString(raw.airdate),
    duration: asString(raw.duration),
    durationSeconds: asNumber(raw.duration_seconds),
    disc: asNumber(raw.disc),
    commentCount: asNumber(raw.comment),
    url: id !== null ? `https://bgm.tv/ep/${id}` : null,
  };

  if (options?.includeDescription) {
    const cut = truncateText(raw.desc, options.maxDescChars ?? 1500);
    result.description = cut.text;
    if (cut.truncated) {
      result.descriptionTruncated = true;
      result.descriptionTotalChars = cut.totalChars;
    }
  }

  return result;
}

export function formatPersonSummary(rawInput: unknown): JsonRecord {
  const raw = asRecord(rawInput);
  const id = asNumber(raw.id);
  const type = asNumber(raw.type);
  const career = asArray(raw.career).filter((c): c is string => typeof c === 'string');
  return {
    id,
    name: asString(raw.name) ?? '',
    type,
    typeLabel: type !== null ? (PERSON_TYPE_LABELS[type] ?? null) : null,
    ...(career.length > 0 ? { career } : {}),
    ...(typeof raw.relation === 'string' && raw.relation ? { relation: raw.relation } : {}),
    url: id !== null ? `https://bgm.tv/person/${id}` : null,
  };
}

export function formatPersonDetails(
  rawInput: unknown,
  options: { includeSummary: boolean; includeInfobox: boolean; maxSummaryChars?: number },
): JsonRecord {
  const raw = asRecord(rawInput);
  const stat = asRecord(raw.stat);
  const result: JsonRecord = {
    ...formatPersonSummary(raw),
    bio: {
      gender: asString(raw.gender),
      bloodType: asNumber(raw.blood_type),
      birthYear: asNumber(raw.birth_year),
      birthMonth: asNumber(raw.birth_mon),
      birthDay: asNumber(raw.birth_day),
    },
    stats:
      Object.keys(stat).length > 0
        ? { comments: asNumber(stat.comments), collects: asNumber(stat.collects) }
        : null,
  };

  if (options.includeSummary) {
    const cut = truncateText(raw.summary, options.maxSummaryChars ?? 1500);
    result.summary = cut.text;
    if (cut.truncated) {
      result.summaryTruncated = true;
      result.summaryTotalChars = cut.totalChars;
    }
  }

  if (options.includeInfobox) {
    const box = normalizeInfobox(raw.infobox);
    result.infobox = box.items;
    if (box.truncated) result.infoboxTruncated = true;
  }

  return result;
}

export function formatCharacterSummary(rawInput: unknown): JsonRecord {
  const raw = asRecord(rawInput);
  const id = asNumber(raw.id);
  const type = asNumber(raw.type);
  return {
    id,
    name: asString(raw.name) ?? '',
    type,
    typeLabel: type !== null ? (CHARACTER_TYPE_LABELS[type] ?? null) : null,
    ...(typeof raw.relation === 'string' && raw.relation ? { relation: raw.relation } : {}),
    url: id !== null ? `https://bgm.tv/character/${id}` : null,
  };
}

export function formatCharacterDetails(
  rawInput: unknown,
  options: { includeSummary: boolean; includeInfobox: boolean; maxSummaryChars?: number },
): JsonRecord {
  const raw = asRecord(rawInput);
  const stat = asRecord(raw.stat);
  const result: JsonRecord = {
    ...formatCharacterSummary(raw),
    bio: {
      gender: asString(raw.gender),
      bloodType: asNumber(raw.blood_type),
      birthYear: asNumber(raw.birth_year),
      birthMonth: asNumber(raw.birth_mon),
      birthDay: asNumber(raw.birth_day),
    },
    stats:
      Object.keys(stat).length > 0
        ? { comments: asNumber(stat.comments), collects: asNumber(stat.collects) }
        : null,
  };

  if (options.includeSummary) {
    const cut = truncateText(raw.summary, options.maxSummaryChars ?? 1500);
    result.summary = cut.text;
    if (cut.truncated) {
      result.summaryTruncated = true;
      result.summaryTotalChars = cut.totalChars;
    }
  }

  if (options.includeInfobox) {
    const box = normalizeInfobox(raw.infobox);
    result.infobox = box.items;
    if (box.truncated) result.infoboxTruncated = true;
  }

  return result;
}

export function formatSubjectComment(rawInput: unknown, subjectId: number, maxCommentChars = 500): JsonRecord {
  const raw = asRecord(rawInput);
  const user = asRecord(raw.user);
  const collectionStatus = asNumber(raw.type);
  const rawComment = typeof raw.comment === 'string' ? cleanBbcode(raw.comment) : null;
  const cut = truncateText(rawComment, maxCommentChars);

  return {
    id: asNumber(raw.id),
    subjectId,
    author: {
      id: asNumber(user.id),
      username: asString(user.username),
      nickname: asString(user.nickname),
    },
    rating: asNumber(raw.rate),
    collectionStatus,
    collectionStatusLabel:
      collectionStatus !== null ? (COLLECTION_TYPE_LABELS[collectionStatus] ?? null) : null,
    updatedAt: unixSecondsToIso(raw.updatedAt),
    comment: cut.text,
    ...(cut.truncated ? { commentTruncated: true, commentTotalChars: cut.totalChars } : {}),
    url: `https://bgm.tv/subject/${subjectId}/comments`,
  };
}

export function toolSuccess(payload: JsonRecord) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

export function toolError(err: unknown) {
  const payload = toErrorPayload(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    structuredContent: payload as unknown as JsonRecord,
  };
}
