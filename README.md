# Bangumi-MCP-Lite

面向标准 MCP 客户端的独立本地只读 Bangumi MCP Server：

- 默认 17个细粒度 MCP 查询工具以及 6 个聚合工具（`search`、`browse`、`get_details`、`get_relations`、`get_subject_comments` `get_user_collections`），覆盖全部 17 个 Bangumi 公开查询接口。
- **零凭据运行**：无需登录、无需 Access Token（仅访问公开非 NSFW 数据）。
- **零配置自动代理**：优先读取标准 `HTTPS_PROXY`/`HTTP_PROXY` 环境变量；未设置时在 Windows 上自动读取系统代理并遵守 `ProxyOverride` 绕过列表，未开代理时自动直连。



## 使用示例

- “帮我查一下《攻壳机动队》1995 剧场版的导演、主要声优和大家在 Bangumi 上的评价”
- “这周六有哪些当季新番在播？”
- “查一下花泽香菜配过哪些高分动画的主角”
- “2024 年 Bangumi 排名最高的前 10 部 TV 动画是什么？”



## 支持范围

* 支持所有标准 stdio MCP 客户端（Claude Desktop / Cursor / Antigravity 等，需 Node.js >= 22）：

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

* 支持作为 DSH 插件使用

