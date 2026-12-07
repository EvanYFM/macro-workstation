# SPEC.md — macro-workstation 产品面规格

> 本文件是产品面真相文档（管线/数据/流/边界），供 AI 会话快速上船与漂移检测。
> 运维权威：docs/data-update-guide.md（数据源总表/异常判读/发布核验）。
> 部署产物在公开仓 macro-workstation-site（只含构建产物）。最后核对：2026-10-03。

## 1. 结构（React 轨道已于 2026-10-03 退役，garden 单轨）

- `garden/index.html` + `404.html`：唯一前端（单文件，零构建依赖）。
- `scripts/`：`update-data.mjs`（数据更新，--scope 分组）· `update-daily-data.mjs` / `update-low-frequency-data.mjs` · `build-static.mjs`（garden 模板注入 `__SNAP__` → dist/pages/）· `publish-pages.mjs` + `publish-guards.mjs`（发布守卫）· `ci-check-pages.mjs` · `fred-api.mjs`（主端点+CSV 回退）· `futu-quote.mjs` · `snapshot-health.mjs` · `data-integrity.mjs` / `investing-fed.mjs`。
- `tests/`：data-integrity / investing-fed / macro-health / futu-quote（node --test，33 项）。
- `config/`：data-sources.json（信源注册）、fed-meetings.json、futu-symbols.json、update-state.json、fred_api_key.txt（已 gitignore）。
- `researchoutput/`：macro-daily / macro-weekly 研究文档。`public/data/`：latest.json + history/ + research-views.json。
- **零 npm 依赖**（package.json 无 dependencies/devDependencies），Node ≥ 22.13。

## 2. 数据结构

- `public/data/latest.json`：最新宏观快照（title/asOf/comparisonDate/confidence/staleCount/regime/mainConflict/summary…）。
- `public/data/history/`：`index.json`（entries[].date 名单）+ `YYYY-MM-DD.json` 归档（**只增不删**，assertHistory 守卫）。
- `research-views.json`：研究视图数据。快照健康由 `snapshot-health.mjs`（assessSnapshot/evaluateRules）评估。

## 3. 数据流

日更 `npm run update:daily`（或 weekly/monthly 分组）→ 数据写入 public/data →
构建 `node scripts/build-static.mjs`（garden 模板 + 快照注入 + deploy.yml/site-check.yml/守门 workflow 模板写入 dist/pages/.github/）→
验证 `npm test`（33 测试 + check:pages）→
发布 `npm run publish`（publish-pages.mjs：assertTarget 远端校验 + assertClean + validatePublicTree 白名单/凭证扫描 + assertHistory 历史保护 → 镜像进公开仓）。
CI（.github/workflows/check.yml）只构建 garden 轨道并跑数据回归。

## 4. 环境变量与密钥

- `FRED_API_KEY`（或 config/fred_api_key.txt，已 gitignore）。
- GitHub PAT（推送公开仓；发布脚本内 git 操作）。
- `PAGES_URL`（构建时 og:image 绝对地址，默认 Pages 域）。
- 无数据库、无后端服务。

## 5. 已知边界（有意为之，勿当 bug 修）

- **React 轨道退役依据**：2026-09-14 接入至 2026-10-03 零次发布、CI 从未覆盖、线上无 react 痕迹。回滚 = revert 退役提交 e9b66eb。
- FOMC 自算值有 Guard C：决策窗口 ±14d 外拒绝自算、官方值优先（e9f95cb）；ZQ 换月错配时自算暂停保留官方值。
- 公开仓出现白名单外文件会阻断下一次发布（publish-guards）+ site 侧 guard-public-tree CI 红灯（2026-10-03 双保险）。
- 本机 github.com:443 被封时发布交云端 agent 沙箱执行，禁止网页端上传旁路。
- 历史保护：保留已发布的 history 日期。观察日标签纠错的条件见 [`assertHistory`](scripts/publish-guards.mjs)。
- manifest 铁律：run-manifest 的 latestDate/snapshotDates/snapshotCount 恒由数据 meta 派生，禁手工编辑。
