import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod';
import type { BangumiClient } from '../client.js';
import { toolError, toolSuccess } from '../formatters.js';
import {
  handleGetCharacter,
  handleGetPerson,
  handleGetPersonCharacters,
  handleGetPersonSubjects,
  handleSearchCharacters,
  handleSearchPersons,
} from '../handlers.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const SUBJECT_TYPE = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)])
  .describe('作品类型：1=书籍, 2=动画, 3=音乐, 4=游戏, 6=三次元');

const CAREER_ENUM = z.enum(['producer', 'mangaka', 'artist', 'seiyu', 'writer', 'illustrator', 'actor']);

export function registerPeopleTools(server: McpServer, client: BangumiClient): void {
  server.registerTool(
    'search_persons',
    {
      description: '搜索 Bangumi 现实人物或制作公司/团体。',
      inputSchema: {
        keyword: z.string().min(1).max(300),
        career: z.array(CAREER_ENUM).max(7).optional(),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).max(10000).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleSearchPersons(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_person',
    {
      description: '按 person_id 获取现实人物或制作公司的详细资料。',
      inputSchema: {
        person_id: z.number().int().min(1),
        include: z.array(z.enum(['summary', 'infobox'])).default(['summary']),
        max_summary_chars: z.number().int().min(100).max(10000).default(1500),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetPerson(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_person_subjects',
    {
      description: '获取人物或公司参与制作的作品列表。',
      inputSchema: {
        person_id: z.number().int().min(1),
        subject_type: SUBJECT_TYPE.optional(),
        staff: z.string().max(50).optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetPersonSubjects(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_person_characters',
    {
      description: '获取人物（如声优/演员）配音或出演的角色及对应作品列表。',
      inputSchema: {
        person_id: z.number().int().min(1),
        subject_type: SUBJECT_TYPE.optional(),
        staff: z.string().max(50).optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetPersonCharacters(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'search_characters',
    {
      description: '按关键词搜索 Bangumi 虚构角色（匿名公开模式不包含 NSFW 角色）。',
      inputSchema: {
        keyword: z.string().min(1).max(300),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).max(10000).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleSearchCharacters(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_character',
    {
      description: '按 character_id 获取虚构角色的详细资料。',
      inputSchema: {
        character_id: z.number().int().min(1),
        include: z.array(z.enum(['summary', 'infobox'])).default(['summary']),
        max_summary_chars: z.number().int().min(100).max(10000).default(1500),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetCharacter(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );
}
