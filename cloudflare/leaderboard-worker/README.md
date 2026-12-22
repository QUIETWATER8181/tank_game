# 《无尽重装》排行榜 Worker（M4 + 每日战报广场）

Cloudflare Workers + D1 + Cron 的全服每日无尽排行榜与每日战报广场后端。**2026-12-22 已真实部署并推送上线**：Worker `steel-journey-leaderboard`、D1 `steel-journey-leaderboard`、Cron `0 16 * * *`、自定义域名 `https://sj-leaderboard.quietwater-ds.xyz`、`ADMIN_TOKEN` secret；真实端点 smoke 已通过。仓库 `index.html` 与 `发布包/index.html` 的端点 meta 已填生产地址并同步，**GitHub Pages 已提交推送并部署成功**，线上页面已切到生产 Worker。

## 接口

全部返回 JSON；`POST` 请求体为 `application/json`。CORS 由 `ALLOWED_ORIGIN` 控制（当前生产为 `https://quietwater8181.github.io`），允许 `content-type` 与 `authorization` 请求头。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/health` | 健康检查，不需要 D1 |
| `GET` | `/api/leaderboard/top?limit=20&day=YYYY-MM-DD` | 当日榜（可查历史日）；`limit` 上限 100；条目含可选 `level` |
| `GET` | `/api/leaderboard/me?playerId=...` | 今日排名/成绩 + 所有未领取奖励 |
| `POST` | `/api/leaderboard/submit` | `{playerId,nickname,score,level?,mode:"endless"}`；同玩家 10s 冷却，只保留当日最高分与对应最高关卡 |
| `POST` | `/api/leaderboard/profile` | `{playerId,nickname}`；改昵称立即生效 |
| `POST` | `/api/leaderboard/claim` | `{playerId,dayKey?}`；原子标记领取，重复领取返回 `claimed`/`none` |
| `GET` | `/api/leaderboard/plaza?day=YYYY-MM-DD&sort=rank\|likes\|new&limit=30&playerId=...` | 每日战报广场：战报卡（分数/关卡/时间/名次/点赞数/评论数/本机是否已赞）、公告、最近 14 个有成绩日期 |
| `GET` | `/api/leaderboard/plaza/comments?day=YYYY-MM-DD&playerId=<战报作者>` | 某张战报的评论（公开只返回未屏蔽、未删除）；`includeHidden=1` + 管理员 Bearer 口令才返回已屏蔽评论 |
| `POST` | `/api/leaderboard/plaza/like` | `{playerId,nickname?,dayKey,targetId,liked:true\|false}`；幂等点赞/取消赞 |
| `POST` | `/api/leaderboard/plaza/comment` | `{playerId,nickname,dayKey,targetId,content}`；1–120 字、5s 冷却、违禁词拒绝 |
| `POST` | `/api/leaderboard/plaza/comment/delete` | `{playerId,commentId}`；仅评论作者可删自己的评论 |
| `POST` | `/api/leaderboard/plaza/admin/verify` | `Authorization: Bearer <ADMIN_TOKEN>`；验证管理员口令 |
| `POST` | `/api/leaderboard/plaza/admin/comment` | 管理员：`{action:"hide"\|"unhide"\|"delete",commentId}` |
| `POST` | `/api/leaderboard/plaza/admin/announcement` | 管理员：`{action:"create",content,pinned?}` 或 `{action:"pin"\|"unpin"\|"delete",id}` |

### 规则与边界

- 北京时间按固定 UTC+8 计算（无夏令时）。排行榜排序：分数降序 → 更新时间早者优先 → `player_id` 字典序；广场 `sort=likes` 按点赞数降序、同赞按名次，`sort=new` 按更新时间降序，`rank` 始终是当日分数名次。
- 基础限制：仅 `endless`、分数 `0..100000000` 的整数、同玩家 10 秒提交冷却、`playerId` 仅 `[A-Za-z0-9_-]{3,64}`、昵称去控制/HTML 字符并截到 12 字。**客户端上报分数与 `level` 仍可伪造，严格校验（服务端回放/种子校验）尚未做。**
- 战报卡沿用现有 `playerId/nickname`，不另建匿名账号。评论 1–120 字，发评论 5 秒冷却；违禁词、空白归一化后的简单匹配为轻量治理，管理员仍可人工屏蔽/恢复/删除。公告最多 500 字，新公告默认置顶，可取消置顶/重新置顶/删除。
- 管理员口令只放在 Worker secret `ADMIN_TOKEN`（本地 `--admin-token`），**不要写进 `wrangler.toml`、前端源码或 `localStorage`**。客户端只把口令放 `sessionStorage`，并通过 `Authorization: Bearer ...` 发送；没有配置 secret 时所有管理接口返回 `503 admin_unconfigured`。
- 每日奖励表与客户端 `ReworkConfig.economy.leaderboard.dailyRewards` 一致；只结算前 1000 名。次日效果只发字段（`shopFullUnlockDate` / `purchaseCards` / `frenzyNextBattleDate`），消费语义仍待用户确认。
- 历史战报直接读取 D1 中保留的 `scores` 日记录；当前没有自动清理/归档策略，数据量增长后需要另定保留期。广场通过 12 秒客户端轮询刷新，没有接 Supabase Realtime/WebSocket。

## 每日结算

- `wrangler.toml` 的 Cron 是 `0 16 * * *`（UTC 16:00 = 北京时间次日 00:00）。
- `scheduled()` 调用 `settlePastDays()`：对每个早于今天且未结算的成绩日，取前 1000 名写 `daily_rewards`，并在 `daily_settlements` 记一行；`INSERT OR IGNORE` 保证重跑幂等。
- `top` / `me` / `claim` / `plaza` 请求也会调用 `settlePastDays()`；Cron 漏跑时由下一次请求补结算。领取用 `UPDATE ... WHERE claimed_at IS NULL` 的 `meta.changes` 防并发重复。
- 迁移：`migrations/0001_init.sql` 建 `players`、`scores`、`daily_settlements`、`daily_rewards`；`migrations/0002_plaza.sql` 给 `scores` 加 `level`，并建 `report_likes`、`report_comments`、`plaza_announcements`。

## 已部署实例（2026-12-22）

- **账号**：`tianniao1a2s3d4f@163.com`（Account `66bf99015438b523a479cc03e7d564dc`）。
- **D1**：`steel-journey-leaderboard`，ID `bf13a2eb-3535-46bc-8b49-88638c9a8928`，区域 APAC；`0001_init.sql` 与 `0002_plaza.sql` 已远程应用，无待执行迁移。
- **Worker**：`steel-journey-leaderboard`；客户端使用自定义域名 **<https://sj-leaderboard.quietwater-ds.xyz>**（`quietwater-ds.xyz` active zone）。账号也已注册 `quietwater8181.workers.dev`，但 `*.workers.dev` 在本机/国内不稳定，不作为客户端端点。
- **Cron**：`0 16 * * *`（UTC 16:00 = 北京时间次日 00:00），部署输出已确认 trigger。
- **管理员**：`ADMIN_TOKEN` 已设置为 256-bit 随机 secret（`npx wrangler secret list` 只返回名称）；同一口令存本机 Windows 凭据管理器 Generic Credential `steel-journey-leaderboard-admin`（用户名 `admin`）。**不要从仓库/文档读取或写入口令；需要重置时运行 `npx wrangler secret put ADMIN_TOKEN`。**
- **CORS/端点**：`wrangler.toml` 的 `ALLOWED_ORIGIN = "https://quietwater8181.github.io"`；`index.html` 与 `发布包/index.html` 的 `steel-leaderboard-endpoint` 均为 `https://sj-leaderboard.quietwater-ds.xyz`。
- **真实端点 smoke**：已通过 `GET /health`、管理员 verify、两个玩家提交（含 `level`）、10s 提交冷却 429、`top` 排序、`plaza` 战报卡、点赞幂等/取消、评论发布/冷却/管理员屏蔽/隐藏读取/恢复/作者删除、公告创建/取消置顶/置顶/公开读取/删除；测试数据已清理，生产 D1 计数归零。**线上只读浏览器 smoke 也已通过**：`https://quietwater8181.github.io/tank_game/index.html` 读取生产 meta、远程模式 `online=true`、广场页签可打开、`consoleErrors=[]`。

## 首次部署命令（复现参考）

```powershell
cd cloudflare/leaderboard-worker
npx wrangler login
npx wrangler d1 create steel-journey-leaderboard
# 把输出里的 database_id 填进 wrangler.toml
npx wrangler d1 migrations apply steel-journey-leaderboard --remote
npx wrangler secret put ADMIN_TOKEN
# 输入一个足够长的管理员口令；不要写进仓库
npx wrangler deploy
```

部署后把 Worker origin（例如 `https://sj-leaderboard.quietwater-ds.xyz`，无尾斜杠）填到仓库根 `index.html` 的
`<meta name="steel-leaderboard-endpoint" content="...">`；也可临时用 `?leaderboardEndpoint=https://...`、`localStorage['xpz-tank-leaderboard-endpoint']` 或 `TankGame.LeaderboardEndpoint` 覆盖。`?leaderboard=mock` 可强制回到本机 mock。

国内网络访问 `*.workers.dev` 可能不稳定，正式上线使用自定义域名并设置 `wrangler.toml` 的 `ALLOWED_ORIGIN` 为实际页面 origin（当前 `https://quietwater8181.github.io`），不要长期用 `*`。本机 DNS 对试过的旧自定义主机名曾有负缓存，当前新主机名 `sj-leaderboard.quietwater-ds.xyz` 已正常解析。

## 本地开发与测试

```powershell
# 真实 Worker 路由 + Node 内置 SQLite 模拟 D1（仅本地；--dev-control 才开放 /__dev/advance 与 /__dev/settle）
npm run leaderboard:local
# 需要管理员功能的本地联调/探针：显式给本地口令
node tools/leaderboard-local-server.js --dev-control --admin-token=probe-admin-secret --port=8787
# 后端集成测试：规则对齐、校验、排序、冷却、Cron 结算、幂等领取、广场点赞/评论/公告/管理员
node --test-force-exit tests/leaderboard-backend.test.mjs
node --test-force-exit tests/plaza-backend.test.mjs
# 客户端纯逻辑/假服务测试
node --test-force-exit tests/rework-leaderboard.test.js
# 浏览器端到端（需先启动带相同管理员口令的本地 Worker）
node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/rework-leaderboard-remote-browser-probe.js "--query=leaderboardEndpoint=http://127.0.0.1:8787&leaderboard=remote" --debugPort=9444 --port=8124 --wait=4500 --out=tools/pseudo3d/shots/rework-leaderboard.png
node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/rework-plaza-browser-probe.js "--query=leaderboardEndpoint=http://127.0.0.1:8787&leaderboard=remote" --debugPort=9445 --port=8125 --wait=4500 --out=tools/pseudo3d/shots/rework-plaza.png
```

`tools/leaderboard-local-server.js` 不替代真实 `wrangler dev`；它只用于无 Cloudflare 凭据时验证同一份 Worker 代码与客户端契约。本地服务会在 `_local_migrations` 记录已执行迁移，重启不会重复执行 `ALTER TABLE`。
