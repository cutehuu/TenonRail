# 域 · 崩溃日志排障台

**id:** `crash-obs`

合格（四层拆分落地后）：

- 质检：`regression/run.cjs` local 不查 `sdy_crash_logs`。
- 排障：报错才 `query-crash-logs.cjs` → `tenonrail-debug-settle.cjs`。
- 观测：`tenonrailCrashLog.js` `persist` 可关；关时人仍能播。
- 崩溃表：`sdy_crash_log_insert` 不收 `source=accept`。
- 验收事件：失败枝进 `sdy_accept_events`（刀 D 后）；空表文案「验收事件表还没有行」。
- 维修单 2026-09-23 晚：`docs/鲁班锁-维修单20260923晚实施方案.md`。雾公式相关不入库、维修单标不是故障。合格加 `local/repair-dan-20260923-eve.cjs`。

未开刀前：架子 + 现网仍是 accept 与崩溃一张表。护照不算填满。
刀 A（已开）：`qa-change-gate` 缺挂钩不红；`query-crash-logs` 默认不 spawn settle（`--debug` / `TENONRAIL_SETTLE=1` 才跑）。
刀 B（已开）：`persist`/`flush` 读 `crash-log.php?view=obs_gate`；空/失败当开；关则 return 不 throw。Java `source=android` 不经本开关。
刀 C（已开）：`acceptIsFailReason`；ok/`tick` 不 persist；空 reason 仍 `'fail'`。
刀 D（已开）：`sdy_accept_events`；`probe.php` 换 insert；崩溃查询无 `[accept]`；空表「验收事件表还没有行」。

网页枝 / App 枝：`content/js/tenonrailCrashLog.js` 同一套；Java `source=android` 仅 App。
邻近过程：`obs-desk/`。方案：`docs/鲁班锁-质检观测四层拆分实施方案.md`。
日志其余故障（未开刀）：`docs/鲁班锁-日志其余故障修复实施方案.md`；套件 `regression/local/log-rest-fix.cjs`。开刀前只锁挂钩仍在与方案合同，不准把未开工的 noise 名单当已落地。
