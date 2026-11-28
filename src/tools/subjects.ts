import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod';
import type { BangumiClient } from '../client.js';
import { toolError, toolSuccess } from '../formatters.js';
import {
  handleBrowseSubjects,
  handleGetCalendar,
  handleGetSubject,
  handleGetSubjectCharacters,
  handleGetSubjectComments,
  handleGetSubjectPersons,
  handleGetSubjectRelations,
  handleSearchSubjects,
} from '../handlers.js';

const SUBJECT_TYPE = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)])
  .describe('作品类型：1=书籍, 2=动画, 3=音乐, 4=游戏, 6=三次元');

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerSubjectTools(server: McpServer, client: BangumiClient): void {
  server.registerTool(
    'get_calendar',
    {
      description: '获取 Bangumi 每日放送（当季动画按星期一到星期日分组）。可指定 weekday 只看某一天。',
      inputSchema: {
        weekday: z.number().int().min(1).max(7).optional().describe('可选，只返回星期几（1=周一 … 7=周日）'),
        limit_per_day: z.number().int().min(1).max(50).default(20).describe('每天最多返回条数，默认 20'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetCalendar(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'search_subjects',
    {
      description:
        '按关键词和筛选条件搜索 Bangumi 条目（书籍/动画/音乐/游戏/三次元）。匿名公开模式不包含 NSFW（R18）条目。',
      inputSchema: {
        keyword: z.string().max(300).describe('搜索关键词（可为空字符串以纯筛选搜索，建议配合条件使用）'),
        subject_type: SUBJECT_TYPE.optional(),
        sort: z
          .enum(['match', 'heat', 'rank', 'score'])
          .default('match')
          .describe('排序方式：match(相关度)/heat(收藏热度)/rank(排名)/score(评分)'),
        tags: z.array(z.string().min(1).max(100)).max(10).optional().describe('用户标签筛选（同时满足）'),
        meta_tags: z.array(z.string().min(1).max(100)).max(10).optional().describe('公共元标签筛选（支持 -标签 排除）'),
        rating_min: z.number().min(0).max(10).optional().describe('最低评分（0-10）'),
        rating_max: z.number().min(0).max(10).optional().describe('最高评分（0-10）'),
        rating_count_min: z.number().int().min(0).optional().describe('最少评分人数'),
        rating_count_max: z.number().int().min(0).optional().describe('最多评分人数'),
        rank_min: z.number().int().min(1).optional().describe('排名起始（>=1）'),
        rank_max: z.number().int().min(1).optional().describe('排名上限'),
        air_date_min: z.string().optional().describe('发售/放送起始日期（YYYY-MM-DD）'),
        air_date_max: z.string().optional().describe('发售/放送截止日期（YYYY-MM-DD）'),
        limit: z.number().int().min(1).max(50).default(20).describe('每页返回条数（1-50，默认 20）'),
        offset: z.number().int().min(0).max(10000).default(0).describe('分页偏移量，默认 0'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleSearchSubjects(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'browse_subjects',
    {
      description: '按作品类型、分类、年月、平台与排序浏览 Bangumi 条目列表（适合排行榜、某年某月新番/游戏等无关键词场景）。',
      inputSchema: {
        subject_type: SUBJECT_TYPE,
        cat: z.number().int().optional().describe('细分分类码（可选）'),
        series: z.boolean().optional().describe('仅书籍有效：是否只看系列主条目'),
        platform: z.string().max(50).optional().describe('仅游戏有效：平台筛选（如 PC、Switch、PS5）'),
        sort: z.enum(['date', 'rank']).default('rank').describe('排序：date(日期) 或 rank(排名)'),
        year: z.number().int().min(1800).max(2200).optional().describe('年份'),
        month: z.number().int().min(1).max(12).optional().describe('月份（1-12，需配合 year）'),
        limit: z.number().int().min(1).max(50).default(20).describe('每页条数（1-50，默认 20）'),
        offset: z.number().int().min(0).max(10000).default(0).describe('分页偏移量，默认 0'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleBrowseSubjects(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_subject',
    {
      description: '按 subject_id 获取单个 Bangumi 作品详情。',
      inputSchema: {
        subject_id: z.number().int().min(1).describe('Bangumi 作品 ID'),
        include: z.array(z.enum(['summary', 'infobox', 'tagStats', 'ratingDistribution'])).default(['summary']),
        max_summary_chars: z.number().int().min(100).max(10000).default(1500),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetSubject(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_subject_relations',
    {
      description: '获取作品的关联条目（前传/续集/原作/改编等）。',
      inputSchema: {
        subject_id: z.number().int().min(1),
        relation: z.string().max(50).optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetSubjectRelations(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_subject_characters',
    {
      description: '获取作品的登场角色及声优列表。',
      inputSchema: {
        subject_id: z.number().int().min(1),
        relation: z.string().max(50).optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetSubjectCharacters(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_subject_persons',
    {
      description: '获取作品的制作人员（Staff）及制作公司列表。',
      inputSchema: {
        subject_id: z.number().int().min(1),
        relation: z.string().max(50).optional(),
        limit: z.number().int().min(1).max(100).default(40),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetSubjectPersons(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_subject_comments',
    {
      description: '获取 Bangumi 作品的公开用户吐槽/短评列表（来自 next.bgm.tv/p1）。',
      inputSchema: {
        subject_id: z.number().int().min(1),
        limit: z.number().int().min(1).max(20).default(10),
        offset: z.number().int().min(0).max(10000).default(0),
        max_comment_chars: z.number().int().min(50).max(2000).default(400),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetSubjectComments(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );
}
