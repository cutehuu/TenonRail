# 域 · 质检排障观测桌

**已挂发版闸：** `regression/local/obs-desk.cjs`  
邻近：`local/crash-log-accept-freeze.cjs`、`locks/` 新事故锁

## 预言（合格）

| 函数 | 合格 |
|---|---|
| `sdy_crash_log_send_home_html` | 同时接收 probes 与 faults |
| `sdy_crash_log_probe_desk` | 读 `accept-node-probes.json` 目录并扫近 7 日 accept |
| `sdy_crash_log_issue_desk` | 7 日、指纹状态表 |
| `sdy_crash_log_should_skip_sample` / `sdy_crash_log_accept_ident` | 6 小时内同 message+reason+key+branch 才跳过 |
| `attachCrumb` / `sdy_crash_log_row_open` | extra.open + extra.seq；无新表、无录像 |
| `sdy_crash_log_accept_level` / `acceptLevel` | accept 噪音 reason 入库 warn；失败 error；探针名不变 |
| `sdy_crash_log_issue_desk(..., $includeNoise)` | 默认滤 accept warn/noise；`noise=1` 显示成功验收 |
| `query-crash-logs.cjs` | `--ota=` `--apk=` 与时间窗 AND；无 LIMIT；窗 0 行「这个时间窗没有崩溃日志」 |
| `access.deny` | extra.reason=denied；打在游客动态改 `name=home` 之前（刀 B） |
| `query-silent-probes.cjs` + `silent-mainline.json` | 发版抽查只认主链清单，禁止 373 条全目录 `--fail`（刀 D） |
| `api/follow-read/probe.php` | 仍 `sdy_crash_log_insert`；URL 不合并进 `crash-log.php`（刀 E） |
| 排障桌 `?apk=` / `input name="apk"` | 与 `query-crash-logs --apk` 同壳号；query `--ota` 脚本侧（刀 E） |
| `tenonrail-low-level-gates.cjs` | 列表/封面/sheet 域各自挂闸；无 sheet 不准跑 `assertSheetKinds`（刀 C） |
| 排障 extra 只复述 empty/ok | 不算确定原因；当轮该链一次性加足层字段（`crash-log-first` / `no-guess-without-probe`） |
| `tenonrail-debug-settle.cjs` | 查完必跑；无铁证且未补满 exit 2 不准回人；铁证当轮改 |
| `tenonrail-probe-catalog.cjs` | 目录唯一点分名；层字段在该次 accept 附近；新探针必须登记在改的那一文件 |
| `capability-items.json` | 项≠域；改到该项先补 settlements；排障报告必须 `闸：` verdict |

邻近方案：`docs/鲁班锁-质检对标成熟实施方案.md`（刀 D 已开主链沉默清单）。

不要在本目录另写空 `run()`。
