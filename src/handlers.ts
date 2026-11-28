import type { BangumiClient } from './client.js';
import { BangumiError } from './errors.js';
import {
  asArray,
  asRecord,
  buildPageMeta,
  COLLECTION_TYPE_LABELS,
  formatCharacterDetails,
  formatCharacterSummary,
  formatEpisode,
  formatPersonDetails,
  formatPersonSummary,
  formatSubjectComment,
  formatSubjectDetails,
  formatSubjectSummary,
  SUBJECT_TYPE_LABELS,
  truncateText,
  type JsonRecord,
} from './formatters.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertValidDate(date: string, fieldName: string): void {
  if (!DATE_RE.test(date)) {
    throw new BangumiError('INVALID_INPUT', `${fieldName} 必须为 YYYY-MM-DD 格式。`);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new BangumiError('INVALID_INPUT', `${fieldName} 不是真实存在的日期：${date}。`);
  }
}

export async function handleGetCalendar(
  client: BangumiClient,
  args: { weekday?: number; limit_per_day: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0('/calendar', { signal }));
  const days = raw
    .map((entry) => {
      const row = asRecord(entry);
      const weekday = asRecord(row.weekday);
      const allItems = asArray(row.items);
      const sliced = allItems.slice(0, args.limit_per_day).map((item) => formatSubjectSummary(item));
      return {
        weekday: {
          id: weekday.id ?? null,
          cn: weekday.cn ?? null,
          ja: weekday.ja ?? null,
          en: weekday.en ?? null,
        },
        total: allItems.length,
        returnedCount: sliced.length,
        truncated: allItems.length > sliced.length,
        subjects: sliced,
      };
    })
    .filter((day) => args.weekday === undefined || day.weekday.id === args.weekday);

  return { kind: 'calendar', days };
}

export async function handleSearchSubjects(
  client: BangumiClient,
  args: {
    keyword: string;
    subject_type?: 1 | 2 | 3 | 4 | 6;
    sort: 'match' | 'heat' | 'rank' | 'score';
    tags?: string[];
    meta_tags?: string[];
    rating_min?: number;
    rating_max?: number;
    rating_count_min?: number;
    rating_count_max?: number;
    rank_min?: number;
    rank_max?: number;
    air_date_min?: string;
    air_date_max?: string;
    limit: number;
    offset: number;
  },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  if (args.air_date_min) assertValidDate(args.air_date_min, 'air_date_min');
  if (args.air_date_max) assertValidDate(args.air_date_max, 'air_date_max');
  if (args.rating_min !== undefined && args.rating_max !== undefined && args.rating_min > args.rating_max) {
    throw new BangumiError('INVALID_INPUT', 'rating_min 不能大于 rating_max。');
  }
  if (
    args.rating_count_min !== undefined &&
    args.rating_count_max !== undefined &&
    args.rating_count_min > args.rating_count_max
  ) {
    throw new BangumiError('INVALID_INPUT', 'rating_count_min 不能大于 rating_count_max。');
  }
  if (args.rank_min !== undefined && args.rank_max !== undefined && args.rank_min > args.rank_max) {
    throw new BangumiError('INVALID_INPUT', 'rank_min 不能大于 rank_max。');
  }

  const filter: JsonRecord = { nsfw: false };
  if (args.subject_type !== undefined) filter.type = [args.subject_type];
  if (args.tags?.length) filter.tag = args.tags;
  if (args.meta_tags?.length) filter.meta_tags = args.meta_tags;

  const airDate: string[] = [];
  if (args.air_date_min) airDate.push(`>=${args.air_date_min}`);
  if (args.air_date_max) airDate.push(`<=${args.air_date_max}`);
  if (airDate.length) filter.air_date = airDate;

  const rating: string[] = [];
  if (args.rating_min !== undefined) rating.push(`>=${args.rating_min}`);
  if (args.rating_max !== undefined) rating.push(`<=${args.rating_max}`);
  if (rating.length) filter.rating = rating;

  const ratingCount: string[] = [];
  if (args.rating_count_min !== undefined) ratingCount.push(`>=${args.rating_count_min}`);
  if (args.rating_count_max !== undefined) ratingCount.push(`<=${args.rating_count_max}`);
  if (ratingCount.length) filter.rating_count = ratingCount;

  const rank: string[] = [];
  if (args.rank_min !== undefined) rank.push(`>=${args.rank_min}`);
  if (args.rank_max !== undefined) rank.push(`<=${args.rank_max}`);
  if (rank.length) filter.rank = rank;

  const raw = asRecord(
    await client.v0('/v0/search/subjects', {
      method: 'POST',
      query: { limit: args.limit, offset: args.offset },
      body: { keyword: args.keyword, sort: args.sort, filter },
      signal,
    }),
  );

  const data = asArray(raw.data).map((item) => formatSubjectSummary(item));
  const total = typeof raw.total === 'number' ? raw.total : null;

  return {
    kind: 'subject_search',
    visibility: 'public_sfw',
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'estimated' : 'unknown',
    }),
  };
}

export async function handleBrowseSubjects(
  client: BangumiClient,
  args: {
    subject_type: 1 | 2 | 3 | 4 | 6;
    cat?: number;
    series?: boolean;
    platform?: string;
    sort: 'date' | 'rank';
    year?: number;
    month?: number;
    limit: number;
    offset: number;
  },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  if (args.month !== undefined && args.year === undefined) {
    throw new BangumiError('INVALID_INPUT', '指定 month 时必须同时提供 year。');
  }
  const raw = asRecord(
    await client.v0('/v0/subjects', {
      query: {
        type: args.subject_type,
        cat: args.cat,
        series: args.series,
        platform: args.platform,
        sort: args.sort,
        year: args.year,
        month: args.month,
        limit: args.limit,
        offset: args.offset,
      },
      signal,
    }),
  );

  const data = asArray(raw.data).map((item) => formatSubjectSummary(item));
  const total = typeof raw.total === 'number' ? raw.total : null;

  return {
    kind: 'subject_browse',
    visibility: 'public_sfw',
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'exact' : 'unknown',
    }),
  };
}

export async function handleGetSubject(
  client: BangumiClient,
  args: {
    subject_id: number;
    include: ('summary' | 'infobox' | 'tagStats' | 'ratingDistribution')[];
    max_summary_chars: number;
  },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = await client.v0(`/v0/subjects/${args.subject_id}`, { signal });
  const includeSet = new Set(args.include);
  return {
    kind: 'subject_details',
    included: [...includeSet],
    data: formatSubjectDetails(raw, {
      includeSummary: includeSet.has('summary'),
      includeInfobox: includeSet.has('infobox'),
      includeTagStats: includeSet.has('tagStats'),
      includeRatingDistribution: includeSet.has('ratingDistribution'),
      maxSummaryChars: args.max_summary_chars,
    }),
  };
}

export async function handleGetSubjectRelations(
  client: BangumiClient,
  args: { subject_id: number; relation?: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0(`/v0/subjects/${args.subject_id}/subjects`, { signal }));
  let items = raw.map((item) => formatSubjectSummary(item));
  if (args.relation) {
    const needle = args.relation.trim();
    items = items.filter((item) => typeof item.relation === 'string' && item.relation.includes(needle));
  }
  const total = items.length;
  const pageData = items.slice(args.offset, args.offset + args.limit);
  return {
    kind: 'subject_relations',
    subjectId: args.subject_id,
    data: pageData,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: pageData.length,
      totalKind: 'exact',
    }),
  };
}

export async function handleGetSubjectCharacters(
  client: BangumiClient,
  args: { subject_id: number; relation?: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0(`/v0/subjects/${args.subject_id}/characters`, { signal }));
  let items = raw.map((entry) => {
    const row = asRecord(entry);
    const id = typeof row.id === 'number' ? row.id : null;
    const actors = asArray(row.actors).map((actor) => formatPersonSummary(actor));
    return {
      id,
      name: typeof row.name === 'string' ? row.name : '',
      type: typeof row.type === 'number' ? row.type : null,
      relation: typeof row.relation === 'string' ? row.relation : null,
      actors,
      url: id !== null ? `https://bgm.tv/character/${id}` : null,
    };
  });
  if (args.relation) {
    const needle = args.relation.trim();
    items = items.filter((item) => typeof item.relation === 'string' && item.relation.includes(needle));
  }
  const total = items.length;
  const pageData = items.slice(args.offset, args.offset + args.limit);
  return {
    kind: 'subject_characters',
    subjectId: args.subject_id,
    data: pageData,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: pageData.length,
      totalKind: 'exact',
    }),
  };
}

export async function handleGetSubjectPersons(
  client: BangumiClient,
  args: { subject_id: number; relation?: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0(`/v0/subjects/${args.subject_id}/persons`, { signal }));
  let items: JsonRecord[] = raw.map((entry) => {
    const row = asRecord(entry);
    return {
      ...formatPersonSummary(row),
      ...(typeof row.eps === 'string' && row.eps ? { eps: row.eps } : {}),
    };
  });
  if (args.relation) {
    const needle = args.relation.trim();
    items = items.filter((item) => typeof item.relation === 'string' && item.relation.includes(needle));
  }
  const total = items.length;
  const pageData = items.slice(args.offset, args.offset + args.limit);
  return {
    kind: 'subject_persons',
    subjectId: args.subject_id,
    data: pageData,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: pageData.length,
      totalKind: 'exact',
    }),
  };
}

export async function handleGetSubjectComments(
  client: BangumiClient,
  args: { subject_id: number; limit: number; offset: number; max_comment_chars: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asRecord(
    await client.p1(`/p1/subjects/${args.subject_id}/comments`, {
      query: { limit: args.limit, offset: args.offset },
      signal,
    }),
  );
  const data = asArray(raw.data).map((item) =>
    formatSubjectComment(item, args.subject_id, args.max_comment_chars),
  );
  const total = typeof raw.total === 'number' ? raw.total : null;
  return {
    kind: 'subject_comments',
    source: 'next.bgm.tv/p1',
    subjectId: args.subject_id,
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'exact' : 'unknown',
    }),
  };
}

export async function handleGetEpisodes(
  client: BangumiClient,
  args: { subject_id: number; episode_type?: 0 | 1 | 2 | 3 | 4 | 5 | 6; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asRecord(
    await client.v0('/v0/episodes', {
      query: {
        subject_id: args.subject_id,
        type: args.episode_type,
        limit: args.limit,
        offset: args.offset,
      },
      signal,
    }),
  );
  const data = asArray(raw.data).map((item) => formatEpisode(item));
  const total = typeof raw.total === 'number' ? raw.total : null;
  return {
    kind: 'episodes',
    subjectId: args.subject_id,
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'exact' : 'unknown',
    }),
  };
}

export async function handleGetEpisode(
  client: BangumiClient,
  args: { episode_id: number; include_description: boolean; max_description_chars: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = await client.v0(`/v0/episodes/${args.episode_id}`, { signal });
  return {
    kind: 'episode_details',
    data: formatEpisode(raw, {
      includeDescription: args.include_description,
      maxDescChars: args.max_description_chars,
    }),
  };
}

export async function handleSearchPersons(
  client: BangumiClient,
  args: {
    keyword: string;
    career?: ('producer' | 'mangaka' | 'artist' | 'seiyu' | 'writer' | 'illustrator' | 'actor')[];
    limit: number;
    offset: number;
  },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const body: JsonRecord = {
    keyword: args.keyword,
    ...(args.career?.length ? { filter: { career: args.career } } : {}),
  };
  const raw = asRecord(
    await client.v0('/v0/search/persons', {
      method: 'POST',
      query: { limit: args.limit, offset: args.offset },
      body,
      signal,
    }),
  );
  const data = asArray(raw.data).map((item) => formatPersonSummary(item));
  const total = typeof raw.total === 'number' ? raw.total : null;
  return {
    kind: 'person_search',
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'estimated' : 'unknown',
    }),
  };
}

export async function handleGetPerson(
  client: BangumiClient,
  args: { person_id: number; include: ('summary' | 'infobox')[]; max_summary_chars: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = await client.v0(`/v0/persons/${args.person_id}`, { signal });
  const includeSet = new Set(args.include);
  return {
    kind: 'person_details',
    included: [...includeSet],
    data: formatPersonDetails(raw, {
      includeSummary: includeSet.has('summary'),
      includeInfobox: includeSet.has('infobox'),
      maxSummaryChars: args.max_summary_chars,
    }),
  };
}

export async function handleGetPersonSubjects(
  client: BangumiClient,
  args: { person_id: number; subject_type?: 1 | 2 | 3 | 4 | 6; staff?: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0(`/v0/persons/${args.person_id}/subjects`, { signal }));
  let items = raw.map((entry) => formatSubjectSummary(entry));
  if (args.subject_type !== undefined) {
    items = items.filter((item) => item.type === args.subject_type);
  }
  if (args.staff) {
    const needle = args.staff.trim();
    items = items.filter((item) => typeof item.staff === 'string' && item.staff.includes(needle));
  }
  const total = items.length;
  const pageData = items.slice(args.offset, args.offset + args.limit);
  return {
    kind: 'person_subjects',
    personId: args.person_id,
    data: pageData,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: pageData.length,
      totalKind: 'exact',
    }),
  };
}

export async function handleGetPersonCharacters(
  client: BangumiClient,
  args: { person_id: number; subject_type?: 1 | 2 | 3 | 4 | 6; staff?: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asArray(await client.v0(`/v0/persons/${args.person_id}/characters`, { signal }));
  let items = raw.map((entry) => {
    const row = asRecord(entry);
    const charId = typeof row.id === 'number' ? row.id : null;
    const subjectId = typeof row.subject_id === 'number' ? row.subject_id : null;
    const subjectType = typeof row.subject_type === 'number' ? row.subject_type : null;
    return {
      character: {
        id: charId,
        name: typeof row.name === 'string' ? row.name : '',
        type: typeof row.type === 'number' ? row.type : null,
        url: charId !== null ? `https://bgm.tv/character/${charId}` : null,
      },
      subject: {
        id: subjectId,
        type: subjectType,
        typeLabel: subjectType !== null ? (SUBJECT_TYPE_LABELS[subjectType] ?? null) : null,
        name: typeof row.subject_name === 'string' ? row.subject_name : '',
        nameCn: typeof row.subject_name_cn === 'string' && row.subject_name_cn ? row.subject_name_cn : null,
        url: subjectId !== null ? `https://bgm.tv/subject/${subjectId}` : null,
      },
      staff: typeof row.staff === 'string' && row.staff ? row.staff : null,
    };
  });
  if (args.subject_type !== undefined) {
    items = items.filter((item) => item.subject.type === args.subject_type);
  }
  if (args.staff) {
    const needle = args.staff.trim();
    items = items.filter((item) => typeof item.staff === 'string' && item.staff.includes(needle));
  }
  const total = items.length;
  const pageData = items.slice(args.offset, args.offset + args.limit);
  return {
    kind: 'person_characters',
    personId: args.person_id,
    data: pageData,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: pageData.length,
      totalKind: 'exact',
    }),
  };
}

export async function handleSearchCharacters(
  client: BangumiClient,
  args: { keyword: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = asRecord(
    await client.v0('/v0/search/characters', {
      method: 'POST',
      query: { limit: args.limit, offset: args.offset },
      body: { keyword: args.keyword, filter: { nsfw: false } },
      signal,
    }),
  );
  const data = asArray(raw.data).map((item) => formatCharacterSummary(item));
  const total = typeof raw.total === 'number' ? raw.total : null;
  return {
    kind: 'character_search',
    visibility: 'public_sfw',
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'estimated' : 'unknown',
    }),
  };
}

export async function handleGetCharacter(
  client: BangumiClient,
  args: { character_id: number; include: ('summary' | 'infobox')[]; max_summary_chars: number },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const raw = await client.v0(`/v0/characters/${args.character_id}`, { signal });
  const includeSet = new Set(args.include);
  return {
    kind: 'character_details',
    included: [...includeSet],
    data: formatCharacterDetails(raw, {
      includeSummary: includeSet.has('summary'),
      includeInfobox: includeSet.has('infobox'),
      maxSummaryChars: args.max_summary_chars,
    }),
  };
}

export async function handleGetUserCollections(
  client: BangumiClient,
  args: {
    username: string;
    subject_type?: 1 | 2 | 3 | 4 | 6;
    collection_type?: 1 | 2 | 3 | 4 | 5;
    limit: number;
    offset: number;
  },
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const username = args.username.trim();
  if (!username) {
    throw new BangumiError('INVALID_INPUT', 'username 不能为空。', {
      hint: '请提供具体的 Bangumi 公开用户名（字母、数字或下划线）或数字 UID。',
    });
  }
  if (username === '-') {
    throw new BangumiError(
      'INVALID_INPUT',
      '当前服务为匿名公开模式，不支持 username="-"（当前登录账户缩写）。',
      { hint: '请直接提供具体的 Bangumi 公开用户名或数字 UID。' },
    );
  }
  if (!/^[A-Za-z0-9_]+$/.test(username)) {
    throw new BangumiError('INVALID_INPUT', `无效的 Bangumi 用户名 "${username}"。`, {
      hint: 'Bangumi 用户名仅由英文字母、数字或下划线组成，也可直接传数字 UID。',
    });
  }

  const raw = asRecord(
    await client.v0(`/v0/users/${encodeURIComponent(username)}/collections`, {
      query: {
        subject_type: args.subject_type,
        type: args.collection_type,
        limit: args.limit,
        offset: args.offset,
      },
      signal,
    }),
  );

  const data = asArray(raw.data).map((entry) => {
    const row = asRecord(entry);
    const status = typeof row.type === 'number' ? row.type : null;
    const rating = typeof row.rate === 'number' ? row.rate : null;
    const tags = asArray(row.tags).filter((t): t is string => typeof t === 'string');
    const comment = truncateText(row.comment, 300).text;
    const subjectRaw = asRecord(row.subject);
    const subject =
      Object.keys(subjectRaw).length > 0
        ? formatSubjectSummary(subjectRaw)
        : {
            id: typeof row.subject_id === 'number' ? row.subject_id : null,
            url: typeof row.subject_id === 'number' ? `https://bgm.tv/subject/${row.subject_id}` : null,
          };

    return {
      subjectId: typeof row.subject_id === 'number' ? row.subject_id : subject.id ?? null,
      subject,
      collectionStatus: status,
      collectionStatusLabel: status !== null ? (COLLECTION_TYPE_LABELS[status] ?? null) : null,
      personalRating: rating,
      ...(tags.length > 0 ? { personalTags: tags } : {}),
      ...(comment ? { comment } : {}),
      epStatus: typeof row.ep_status === 'number' ? row.ep_status : null,
      volStatus: typeof row.vol_status === 'number' ? row.vol_status : null,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  });

  const total = typeof raw.total === 'number' ? raw.total : null;
  return {
    kind: 'user_collections',
    visibility: 'public',
    username,
    data,
    page: buildPageMeta({
      total,
      limit: args.limit,
      offset: args.offset,
      returnedCount: data.length,
      totalKind: total !== null ? 'exact' : 'unknown',
    }),
  };
}
