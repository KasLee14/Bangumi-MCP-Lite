import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod';
import type { BangumiClient } from '../client.js';
import { toolError, toolSuccess } from '../formatters.js';
import { handleGetUserCollections } from '../handlers.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const SUBJECT_TYPE = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)])
  .describe('作品类型：1=书籍, 2=动画, 3=音乐, 4=游戏, 6=三次元');

const COLLECTION_TYPE = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
  .describe('收藏状态：1=想看/读/听/玩, 2=看过/读/听/玩, 3=在看/读/听/玩, 4=搁置, 5=抛弃');

export function registerUserTools(server: McpServer, client: BangumiClient): void {
  server.registerTool(
    'get_user_collections',
    {
      description: '查询指定 Bangumi 用户名的公开作品收藏列表（无需登录，仅返回该用户公开可见的收藏，不含私密收藏）。',
      inputSchema: {
        username: z
          .string()
          .max(100)
          .describe('Bangumi 公开用户名（仅字母/数字/下划线）或数字 UID；匿名模式不支持 "-"'),
        subject_type: SUBJECT_TYPE.optional(),
        collection_type: COLLECTION_TYPE.optional(),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).max(10000).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetUserCollections(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );
}
