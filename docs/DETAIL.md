# Bangumi-MCP-Lite

面向 DSH 的轻量、独立、只读 Bangumi（bgm.tv）查询插件，内置零依赖单文件 MCP 服务端。

## 核心特性

- **6 个正交聚合工具常驻**（低上下文开销，覆盖 17 个底层接口）：
  1. `search`：按关键词与多维条件搜索作品（`subject`）、现实人物/制作公司（`person`）、虚构角色（`character`）
  2. `browse`：查看当季每日放送表（`calendar`）或按类型/分类/年月/平台/排行榜浏览条目（`catalog`）
  3. `get_details`：按 ID 查看作品、人物、角色或单集详细资料（简介、`infobox`、标签统计、1–10 评分分布）
  4. `get_relations`：查询作品的关联作品、登场角色与声优 CV、制作人员 Staff、章节列表，或人物的参与制作作品与配音角色
  5. `get_subject_comments`：读取条目公开吐槽/短评（自动清洗 BBCode），快速了解观众口碑
  6. `get_user_collections`：按公开用户名或数字 UID 查询公开作品收藏
- **零凭据即装即用**：纯公开只读访问，无需配置 Access Token 或登录会话（不含 NSFW/R18 条目与私密收藏）。
- **零配置网络代理**：优先读取 `HTTPS_PROXY`/`HTTP_PROXY`，未设置时在 Windows 上自动识别系统代理（如 Clash），未开代理时自动直连。

## 使用示例

- “帮我查一下《攻壳机动队》1995 剧场版的导演、主要声优和大家在 Bangumi 上的评价”
- “这周六有哪些当季新番在播？”
- “查一下花泽香菜配过哪些高分动画的主角”
- “2024 年 Bangumi 排名最高的前 10 部 TV 动画是什么？”
