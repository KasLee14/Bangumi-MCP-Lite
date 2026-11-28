# bangumi-mcp-lite

面向所有标准 MCP 客户端（Claude Desktop、Cursor、Antigravity、Gemini CLI、Codex 等）的独立本地只读 Bangumi MCP Server：

- **默认 6 个聚合工具**（`search`、`browse`、`get_details`、`get_relations`、`get_subject_comments`、`get_user_collections`），覆盖全部 17 个 Bangumi 公开查询接口；支持通过 `--mode=full` 或 `BANGUMI_MCP_MODE=full` 切换回 17 工具模式。
- **零依赖单包统一架构**：根目录同时作为标准 npm MCP CLI 包和可移植 DSH 插件包；内联全部依赖的 `server.mjs` 与零绝对路径的 `cordis.patch.yml` 均随仓库分发，支持 `npx` 零依赖秒启与 DSH 贴 GitHub 链接免构建直装。
- **零凭据运行**：无需登录、无需 Access Token（仅访问公开非 NSFW 数据）。
- **零配置自动代理**：优先读取标准 `HTTPS_PROXY`/`HTTP_PROXY` 环境变量；未设置时在 Windows 上自动读取系统代理并遵守 `ProxyOverride` 绕过列表，未开代理时自动直连。

## 在通用 MCP 客户端中使用

支持所有标准 stdio MCP 客户端（Claude Desktop / Cursor / Antigravity 等，需 Node.js >= 22）：

```json
{
  "mcpServers": {
    "bangumi": {
      "command": "npx",
      "args": ["-y", "bangumi-mcp-lite"]
    }
  }
}
```

如需切换为 17 个细粒度工具模式，在 `args` 中追加 `"--mode=full"` 或设置环境变量 `BANGUMI_MCP_MODE=full`。

## 在 DSH 中安装

- **直接从 GitHub / npm 安装**：在 DSH 中直接粘贴仓库链接 `https://github.com/KasLee14/Bangumi-MCP-Lite` 或 npm 包名 `bangumi-mcp-lite` 即可免构建安装（要求运行环境 `PATH` 中有 Node.js >= 22）。
- **重新生成可移植配置**：

```powershell
npm install
npm run setup:dsh          # 默认 package 策略：重新构建 server.mjs 并生成根目录零路径 cordis.patch.yml
```

- **本机绝对路径调试**（例如 GUI 环境找不到 `node` 时）：

```powershell
npm run setup:dsh:appdata  # 复制到 %LOCALAPPDATA%\bangumi-mcp\server.mjs，输出至 .dsh-local/cordis.patch.yml
npm run setup:dsh:local    # 指向当前仓库 server.mjs，输出至 .dsh-local/cordis.patch.yml
```

生成的 `.dsh-local/cordis.patch.yml` 可手动合并进 `~/.dsh/profiles/<profile>/cordis.yml`；也可在命令后追加 `-- --write-root` 临时覆盖根目录 `cordis.patch.yml`（调试完毕后请运行 `npm run setup:dsh` 恢复，切勿提交本机路径）。

## 常用开发命令

```powershell
npm install
npm run typecheck
npm run build         # 编译 dist/ + 打包单文件 server.mjs（版本号自动从 package.json 注入）
npm test              # 构建 + 离线协议/错误契约/自定位测试
npm run verify:live   # 启动单文件 server.mjs，真机实测全部 6 工具/17 路由
```

## 环境变量

- `BANGUMI_MCP_MODE`：`compact`（默认，6 聚合工具）或 `full`（17 细粒度工具）
- `BANGUMI_REQUEST_TIMEOUT_MS`：单次 HTTP 请求超时毫秒数（范围 `1000`–`120000`，默认 `25000`）
- `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY`：手动指定代理（优先级高于 Windows 系统代理）
