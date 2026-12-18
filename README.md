# iridyne/flomo-mcp

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 22.23.4](https://img.shields.io/badge/Node.js-%E2%89%A522.23.4-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP Tools: 22](https://img.shields.io/badge/MCP_Tools-22-6e40c9)](https://modelcontextprotocol.io/)
[![Release](https://img.shields.io/github/v/release/iridyne/flomo-mcp?label=release)](https://github.com/iridyne/flomo-mcp/releases)

**浮墨笔记（flomo）本地 `stdio` MCP Server** — 支持 **v2 `refresh_token` 30 天滑动自动续期**、**全库本地持久化增量缓存（`memos.json`）** 与 **离线/过期缓存降级读取**，共 22 个完整读写、检索、标签与 AI 洞察工具。无需安装 flomo 桌面客户端，无需 PRO/MAX 会员。

> *Local `stdio` MCP Server for flomo (浮墨笔记) with v2 `refresh_token` 30-day sliding auto-renewal, persistent incremental cache (`memos.json`), and offline fallback — 22 tools, no desktop app or PRO/MAX subscription required.*
>
> **上游致谢**：本项目基于 [dulk-dev/flomo-mcp](https://github.com/dulk-dev/flomo-mcp)（MIT License，Copyright (c) 2026 Chaochun）二次开发与维护，完整保留上游 MIT 协议与版权声明。

---

## 为什么做这个分支？

2026 年 12 月 16 日（Web `5.26.122`），flomo 升级了鉴权体系：旧版 `/api/v1/user/login_by_email` 停用、新版账密登录要求图形验证码，且网页 `me.access_token` 缩短为 **30 分钟短效 JWT**。导致依赖账密直登或单一 `access_token` 的老牌开源工具频繁 401 失效。

| 维度 | 传统 Webhook MCP | 老版 Web API / 账密 MCP | 官方远程 MCP | **iridyne/flomo-mcp** |
| :--- | :---: | :---: | :---: | :---: |
| 读取/全库搜索笔记 | ❌ 仅写入 | ✅ | ✅ | ✅（本地增量缓存，毫秒检索） |
| 适配 2026-12 v2 鉴权 | — | ❌ 30 分钟过期 / 账密被验证码拦截 | ✅ | ✅（`refresh_token` 30 天滑动续期） |
| 离线/Token 过期仍可读历史 | ❌ | ❌ 直接报错 | ❌ | ✅（自动降级读本地 `memos.json`） |
| 无需安装桌面客户端 | ✅ | ✅ | ✅ | ✅（跨平台 macOS / Win / Linux） |
| 免费账户可用 | ❌ 需 PRO | ✅ | ❌ 需 PRO/MAX | ✅ |

---

## 本分支新增与修复（v0.2.0）

针对 flomo 在 2026-12-16（Web `5.26.122`）升级鉴权体系（短效 30 分钟 `at+jwt` + `refresh_token` + 账密登录图形验证码）后的兼容修复：

1. **适配 flomo v2 `refresh_token` 自动滑动续期**
   * 新增 `FLOMO_AUTH_JSON`（整段贴入网页端 `localStorage.flomo_auth`）与 `FLOMO_REFRESH_TOKEN` 环境变量，支持自动剥离 `Bearer ` 前缀。
   * 解析 JWT `exp` 字段：在 30 分钟 `access_token` 到期前 30 秒，或接口返回 HTTP 401/403 / 业务码 `-10` / `-11` 时，自动去重调用 `POST https://flomoapp.com/api/v2/auth/refresh` 换新 token 并自动重试原请求。
   * 实测 `/api/v2/auth/refresh` 不顶掉浏览器登录态且支持 **30 天滑动续期**，30 天内至少刷新过一次即可长期无感续期。
2. **离线与鉴权失败时的本地缓存降级**
   * 非强制刷新（未传 `refresh: true`）遇到网络波动或鉴权失效时，若本地 `memos.json` 已有缓存，读工具（`flomo_memos`、`flomo_search`、`flomo_tags`、`flomo_random`、`flomo_daily` 等）自动回退读取本地缓存，不中断离线检索。
   * 临时网络错误不会误删本地 `token.json`。

---

## 环境要求

* **Node.js ≥ 22.23.4**（本项目采用原生 `fetch` 与 ESM）
* 一个已登录的 [flomo 网页版](https://v.flomoapp.com) 会话（免费账户即可）

---

## 安装与构建

```bash
git clone git@github.com:iridyne/flomo-mcp.git
cd flomo-mcp
npm install
npm run build
```

---

## 获取登录态（`flomo_auth`）

1. 在浏览器登录 [https://v.flomoapp.com](https://v.flomoapp.com)。
2. 打开开发者工具（macOS: `Cmd + Option + I` / Windows: `F12`），切到 **Console（控制台）**。
3. 执行以下命令，自动把 `flomo_auth`（含 `access_token` 与长效 `refresh_token`）复制到剪贴板：

```js
copy(localStorage.getItem('flomo_auth'))
```

> 请勿把 `FLOMO_AUTH_JSON`、`token.json` 或 `memos.json` 提交到 Git 仓库或分享给他人；建议缓存目录权限设为 `700`，配置文件与缓存文件设为 `600`。

---

## 接入 AI 客户端

> 提示：如果使用 `fnm` / `nvm` 管理 Node.js，图形客户端可能找不到 shell `PATH`，建议在 `command` 中直接写 `node` 的绝对路径（通过 `which node` 获取）。`FLOMO_DATA_DIR` 必须为绝对路径（进程使用 `path.resolve`，不会展开 `~`）。

### Antigravity（`agy`）

```bash
mkdir -p ~/.cache/flomo-mcp && chmod 700 ~/.cache/flomo-mcp
agy mcp add --type stdio \
  --env 'FLOMO_AUTH_JSON=<粘贴 flomo_auth JSON>' \
  --env "FLOMO_DATA_DIR=$HOME/.cache/flomo-mcp" \
  flomo "$(which node)" "/绝对路径/flomo-mcp/dist/index.js"
```

### Cursor / Claude Desktop / `omp`

在对应配置文件（`~/.cursor/mcp.json`、`~/.omp/agent/mcp.json`、`claude_desktop_config.json`）的 `mcpServers` 中加入：

```json
{
  "mcpServers": {
    "flomo": {
      "type": "stdio",
      "command": "/绝对路径/to/node",
      "args": ["/绝对路径/flomo-mcp/dist/index.js"],
      "env": {
        "FLOMO_AUTH_JSON": "<粘贴 flomo_auth JSON>",
        "FLOMO_DATA_DIR": "/Users/you/.cache/flomo-mcp"
      }
    }
  }
}
```

---

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `FLOMO_AUTH_JSON` | **推荐**。`localStorage.getItem('flomo_auth')` 的整段 JSON（自动解析 `access_token`、`refresh_token` 及过期时间）。 |
| `FLOMO_REFRESH_TOKEN` | 可选。单独提供 `refresh_token`，启动时自动走 `/api/v2/auth/refresh` 换取 `access_token`。 |
| `FLOMO_ACCESS_TOKEN` | 可选。单独提供短效 `access_token`（30 分钟有效，过期后无法自动续期）。 |
| `FLOMO_DATA_DIR` | 持久化缓存目录（存放 `token.json` 与 `memos.json`），请使用绝对路径。 |
| `FLOMO_SYNC_INTERVAL_MS` | 定时增量同步间隔（毫秒），默认 `900000`（15 分钟）；设 `0` 或 `off` 关闭定时器。 |

---

## 同步与缓存机制

* 进程启动时后台触发一轮增量同步（每轮最多 8 页 × 200 条，断点续传，仅当 `/memo/updated/` 返回空数组或游标不再推进才标记 `complete = true`）。
* 15 分钟新鲜窗口内，只读工具直接检索本地 `memos.json`（毫秒级、零网络请求）。
* 当同步遇网络或鉴权失败时，未指定 `refresh: true` 的只读调用会自动回退使用本地已有缓存。

---

## 22 个 MCP 工具一览

| 分类 | 工具名 | 说明 |
| --- | --- | --- |
| 账号与统计 | `flomo_whoami`、`flomo_stats` | 身份/洞察剩余额度、全库笔记与标签统计 |
| 检索与阅读 | `flomo_memos`、`flomo_search`、`flomo_get`、`flomo_daily`、`flomo_random`、`flomo_related`、`flomo_revisions` | 列表、多词 AND 全文搜、单条详情、每日回顾、随机漫步、相关笔记、历史修订 |
| 写入与整理 | `flomo_new`、`flomo_edit`、`flomo_delete`、`flomo_restore`、`flomo_trash`、`flomo_pin`、`flomo_unpin`、`flomo_upload` | 新建、编辑、软删、恢复、回收站、置顶、附件上传 |
| 标签管理 | `flomo_tags`、`flomo_tag_pin`、`flomo_tag_unpin`、`flomo_tag_rename` | 标签树统计、标签置顶/取消、服务端原子重命名 |
| AI 洞察 | `flomo_insight` | 调用 flomo SSE 流式 AI 洞察 |

---

## 开发与测试

```bash
npm run typecheck   # TypeScript 静态检查
npm test            # 运行全部 Vitest 单元测试
npm run build       # 编译到 dist/
```

---

## 风险与声明

* 本项目依赖 flomo Web 内部私有接口（`/api/v1`、`/api/v2/auth/refresh`），非 flomo 官方服务；接口或风控变更可能导致部分功能失效。
* 仅限个人合法访问自己的 flomo 数据，请勿用于高频抓取或违反 flomo 服务条款的用途。

## License

[MIT](./LICENSE) — 上游版权归 Chaochun（[dulk-dev/flomo-mcp](https://github.com/dulk-dev/flomo-mcp)），本仓库修改部分沿用 MIT 协议开源。
