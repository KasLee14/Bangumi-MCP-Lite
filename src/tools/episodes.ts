import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod';
import type { BangumiClient } from '../client.js';
import { toolError, toolSuccess } from '../formatters.js';
import { handleGetEpisode, handleGetEpisodes } from '../handlers.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerEpisodeTools(server: McpServer, client: BangumiClient): void {
  server.registerTool(
    'get_episodes',
    {
      description: '获取指定作品的章节/分集列表。',
      inputSchema: {
        subject_id: z.number().int().min(1),
        episode_type: z
          .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)])
          .optional(),
        limit: z.number().int().min(1).max(100).default(50),
        offset: z.number().int().min(0).max(10000).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetEpisodes(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'get_episode',
    {
      description: '按 episode_id 获取单个章节/分集的详细信息。',
      inputSchema: {
        episode_id: z.number().int().min(1),
        include_description: z.boolean().default(true),
        max_description_chars: z.number().int().min(100).max(10000).default(1500),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        return toolSuccess(await handleGetEpisode(client, args, extra.signal));
      } catch (err) {
        return toolError(err);
      }
    },
  );
}
