# 域 · 站点下载与条款

**id:** `legal-web`

**已挂发版闸：** `regression/local/listing-health.cjs`（日常 PENDING；刀闭环 `listing-health.cjs A|B|C|D|E` 不许 PENDING）  
邻近：`local/store-listing-gates.cjs`、`locks/legal-web-passport.cjs`、`locks/legal-web-debt.cjs`、`locks/legal-web-settlement.cjs`

## 预言（合格）

| 函数 / 页 | 合格 |
|---|---|
| `legal/privacy.html` | Manifest 有 `RECORD_AUDIO` 时正文写跟读麦克风用途，**不得**出现「不使用麦克风」 |
| `legal/collect.html` | 与隐私同一套：跟读麦克风一行；**不得**「不采集麦克风」 |
| `store-listing-gates.cjs` knife1 | `RECORD_AUDIO` 不得把「不使用麦克风」当成已披露（门禁把「不使用麦克风」当成已披露） |
| `legal/terms.html` | 跟读会申请麦克风；不得「不使用麦克风」 |
| `listing-health.cjs A` | **已落地** 绿；privacy/collect/terms 写跟读麦；knife1 否定句 fail |
| `listing-health.cjs B` | **已落地** Manifest `microphone required=false`；`sdy_perm_mic`；刀 8 材料仅跟读；不删 RECORD_AUDIO |
| `listing-health.cjs C` | `.gitignore` 含 `AccessKey.csv`（**已落地**）；删掉 ignore 才 PENDING「密钥文件未忽略」 |
| `listing-health.cjs D` | **已落地** `DEPLOY_FILES` 与 `web-hotfiles.cjs` 含 `pay/check.php`；remote `/pay/check.php` JSON `paid` 不是 HTML |
| `listing-health.cjs E` | **已落地** 隐私/协议/下载页有 `冀ICP备2025133062`；debt `check` 必须出现 |
| `listing-health.cjs F` | **已落地** 商店粘贴稿 + 隐私/协议页：听读/14+/注销/无商店内购/仅跟读；软著认 000556723；认证号 2026SA0148951 |
| `listing-health.cjs G` | **已落地** `required_code`=`version_code`；`sdy_remote_url` 客厅 `example.invalid/` |
| `listing-health.cjs H` | **已落地** 两端 `lyric.clock` 且 `randomSkip`（Clock/SdyLyricClockAccept + lyricsPanel）；禁止只扫 yinduiyi 的 `nCue` |
| `listing-health.cjs I` | **已落地** catalog OSS pack 宿主、fetch 不剥 query、`enterOwner` 失败不得 `return true`、`setMode(id, false, true)`、`javaMode!==want` 不得 painted |
| `download/index.html` `legalAccept` | 探针名 `legal.web.download`；本域还没有结算探针 仅指法务页本身无 click 三站 |
| `docs/鲁班锁-上架体检实施方案.md` | 文首/§17 写先本方案，后上帝类 A–C；禁止先搬发现榜 |

网页枝：`profileCenterModule.openLegalDoc` 打开同一套 `legal/*.html`。  
App 枝：同一套 HTML；麦权限只走 `SdyFollowReadPlugin.requestMic`（非枝特性）。
