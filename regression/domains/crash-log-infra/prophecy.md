# 域 · 崩溃日志取数基础设施（跨切面单点）

**id:** `crash-log-infra`

合格：

- **单点**：`content/js/tenonrailCrashLog.js` 是本域唯一文件；本域的全部出边都来自它（100%，由 `regression/local/crash-log-infra.cjs` 守）。
- **一扇门**：想回答「谁读 crashLog」，只看这一个域即可，不必再去 `site-speed-supplement` 的几百条边里翻。
- **不藏账**：`crossDomainEdges` 现读 1438（含本域 282 条出边）。收域时显式化 8 条原本被「同域」吞掉的边，已逐条列在 `docs/wip/_int/_k37b-counterproof.cjs`，基线升 1438 记在 `dep-baseline.json` 的 `raiseLog`。
- **不动环**：`maxScc=207`、`sccCount=1` 与本域无关——收域只改标签，不碰依赖结构。
- **取数单一来源**：读方一律走 `TENONRAIL_CFG_BOOT`（`cfg-boot.js`），不再直读 `TENONRAIL_CONTENT_CONFIG`；这条由 K37-a-1 与 `§4.2-735` 守。

未开刀前的样子：它被 `crash-obs` 与 `site-speed-supplement` **两处重复声明**，`domainOf` 后赋值覆盖 ⇒ 实际归后者，`contract-registry` V5 报「reader 属 site-speed-supplement」——那是两处声明靠数组顺序决胜负，不是数据错。

刀（已开，`K37-b-INFRA-DOMAIN`）：新增本域、清两处旧声明、建本域台账（迁入 1 条 `TENONRAIL_CFG_BOOT`、补登 8 条显式化的跨域边）、基线 `crossDomainEdges` 1430→1438。

**空态文案**：`crash-log.empty`／`cfg-boot.missing`／`readers.zero` 三条。
