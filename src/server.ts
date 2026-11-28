import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { BangumiClient } from './client.js';
import { registerCompactTools } from './tools/compact.js';
import { registerEpisodeTools } from './tools/episodes.js';
import { registerPeopleTools } from './tools/people.js';
import { registerSubjectTools } from './tools/subjects.js';
import { registerUserTools } from './tools/users.js';

import { APP_VERSION } from './version.js';

export const SERVER_NAME = 'bangumi-mcp';
export const SERVER_VERSION = APP_VERSION;

export type ServerMode = 'compact' | 'full';

export const COMPACT_INSTRUCTIONS = `Bangumi 公开只读查询服务（6 个聚合工具，无需登录）。速查路由：
- 关键词找作品/人物/角色：search(target="subject"|"person"|"character")
- 当季放送表 / 分类年月排行：browse(mode="calendar"|"catalog")
- 按 ID 看详情：get_details(entity="subject"|"person"|"character"|"episode", id, include?)
- 查关联列表：get_relations(source_type="subject", kind="relations"|"characters"|"persons"|"episodes") 或 get_relations(source_type="person", kind="subjects"|"characters")
- 查口碑吐槽：get_subject_comments(subject_id)；查公开收藏：get_user_collections(username)
规则：
1. 传任何 ID 前必须先通过 search / browse / get_relations 确认，禁止编造。
2. 搜索接口的 page.total 为 estimated（估计值），不可称为全站精确数量；续页请沿 page.nextOffset 调用。
3. 匿名公开模式不含 NSFW（R18）条目与私密收藏；若遇 404，需如实说明可能是 ID 不存在或受匿名 NSFW 限制。
4. get_details 默认仅返 summary；查制作信息/标签统计/评分分布请在 include 显式加 infobox / tagStats / ratingDistribution。
5. 本服务仅支持只读查询，不支持写入或修改收藏。`;

export const FULL_INSTRUCTIONS = `Bangumi 公开只读查询服务（17 个细粒度工具，无需登录）。使用规范：
1. 传 subject_id / person_id / character_id / episode_id 前，必须先通过搜索或浏览工具确认真实 ID，禁止编造。
2. 搜索接口的 page.total 为 estimated（估计值），不可描述为全站精确完整数量；续页沿 page.nextOffset 调用。
3. 匿名公开模式不包含 NSFW（R18）条目与私密收藏；若条目 404，需如实说明可能是 ID 不存在或受匿名 NSFW 限制。
4. get_subject / get_person / get_character 默认仅返回 summary；需更多信息请在 include 显式请求 infobox / tagStats / ratingDistribution。
5. 本服务仅支持只读查询，不支持写入操作。`;

export function resolveServerMode(
  argv: readonly string[] = process.argv.slice(1),
  env: NodeJS.ProcessEnv = process.env,
): ServerMode {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--mode=full') return 'full';
    if (arg === '--mode=compact') return 'compact';
    if (arg === '--mode' && argv[i + 1]) {
      if (argv[i + 1] === 'full') return 'full';
      if (argv[i + 1] === 'compact') return 'compact';
    }
  }
  const envMode = (env.BANGUMI_MCP_MODE ?? '').trim().toLowerCase();
  if (envMode === 'full') return 'full';
  return 'compact';
}

export function createBangumiServer(options?: {
  client?: BangumiClient;
  mode?: ServerMode;
}): {
  server: McpServer;
  client: BangumiClient;
  mode: ServerMode;
} {
  const client = options?.client ?? new BangumiClient();
  const mode = options?.mode ?? resolveServerMode();

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions: mode === 'compact' ? COMPACT_INSTRUCTIONS : FULL_INSTRUCTIONS,
    },
  );

  if (mode === 'compact') {
    registerCompactTools(server, client);
  } else {
    registerSubjectTools(server, client);
    registerEpisodeTools(server, client);
    registerPeopleTools(server, client);
    registerUserTools(server, client);
  }

  return { server, client, mode };
}

export async function startStdioServer(mode: ServerMode = resolveServerMode()): Promise<void> {
  const { server, client } = createBangumiServer({ mode });
  let closing = false;

  const shutdown = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    try {
      await server.close();
      await client.close();
    } finally {
      process.exitCode = 0;
    }
  };

  server.server.onclose = () => {
    void shutdown();
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stdin.once('end', () => {
    void shutdown();
  });
}
