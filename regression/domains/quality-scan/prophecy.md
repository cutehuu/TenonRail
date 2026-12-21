# 域 · 分域质量体检

**已挂发版闸：** `regression/local/quality-scan.cjs`  
邻近：`local/qa-change-gate.cjs`、`local/crash-log-accept-freeze.cjs`

## 预言（合格）

| 函数 | 合格 |
|---|---|
| `tenonrail-quality-scan.cjs --domain=not-a-domain-id` | stdout 含 没有这个质检域 |
| `tenonrail-domain-scaffold.cjs` 无参 | stdout 含 域脚手架缺少 id 或 paths |
| `qa-change-gate` 未入图 | `[FAIL] 未入质检域：` |
| `check-release.cjs` | 调用 `--all --strict` |
| `deploy-orchestrator qa_local` | 先 local 再 `--changed` 再 `--all --strict` |
| path-map 每一 id | `regression/domains/<id>/prophecy.md` 与 `contracts.json`（empty≥3）存在 |
| `tenonrail-fill-domain-shelves.cjs` | 已有 id 不覆盖；护照不算填满 |
| `tenonrail-quality-scan` 棘轮 | 本轮文件行数/最大函数块不得高于 HEAD 基线；新文件不得过 1500/250；降了必须改基线；禁止只把基线数字调高 |
| `code-quality-arch.cjs` | 规则 Q-REG…Q-EMPTY；Chrome 依赖名单不准变长；*Bg 不许依赖 Chrome；show arity / enter reason / hidden 冻结 |
| 上帝类按域整理方案 | `docs/鲁班锁-上帝类按域整理实施方案.md` 有对照标准；`homeShell` 无 `loadDiscoverRanks`；刀 A 后 `function loadDiscoverRanks` 只在 `discoverRank.js`；刀 B 后 `function runSearch` 只在 `searchPage.js`；刀 C 后 `function play(ctx)` 在 `tenonrailRandomStart.js`、content-app 只 `SdyRandomPage.play`、无 `n=100&exclude=`；刀 F 后 `function loadList` 只在 `tenonrailDiscoverWorkList.js`、空态仍「暂无作品」；刀 G 后 `function applyProfileView` 只在 `tenonrailProfileView.js`；刀 H 后 `fillTrackLyrics(w, index)` 只在 `tenonrailPlayWork.js`；刀 I 后 `kind=author&id=` 只在 `tenonrailDiscoverCatalogOpen.js`；刀 J 后 `queueFav` 只在 `tenonrailWorkFavBtn.js`；文首写先做上架体检 |
| 发版质检补强 | `regression/local/ship-spec-lock.cjs` 挂 `run.cjs` local。锁 `$jsFiles` 文件存在且随机/主题/registry 排在 `content-app.js` 之前；本轮新 content JS 必须进表；禁止只改 `mobile/www` 且与 `content/` 不同；`contentApiBase` 不得拼 `/pay/` 或 `/api/discover`；本轮改的 `api|includes|pay` PHP 必须同时在 `DEPLOY_FILES` 与 `web-hotfiles`；`setMode` 三参 force；关层 `enterNativeIfOpen` `resolve(false)`；`NATIVE_MODE_SPEC` 每个 id 在 `BUILTIN_IDS`；`accept` 成功 ok 不入库；gitignore `AccessKey.csv`；gradle/PHP `versionCode` 同号；动 Java 走 `assert-native-apk-version`；`tenonrail-debug-settle --self-test`。上架未开刀项（法务麦、pay/check 白名单）仍走 `listing-health` 日常 PENDING，不在本套转 FAIL |

不要空 `run()` 冒充扫描已通。不要 POST crash-log。
