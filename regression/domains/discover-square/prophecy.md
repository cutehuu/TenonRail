# 域 · 发现广场

**方案：** `docs/鲁班锁-发现广场实施方案.md`  
**已挂发版闸：** `regression/local/discover-square.cjs`  
**空态原文：** `contracts.json`（Q4 对照这份，不准自造一句）  
邻近：`local/tenonrail-social.cjs`（发现钮 hidden 与可见必须同向）、`follow-read-privacy.cjs`、`tenonrail-sab-bar.cjs`

本域测方案里的每一项。文件还没写出来时只锁「现网不得被拆」；文件一旦出现，空文案和鉴权必须绿。

## 预言（合格）

### 刀 A · 发现底栏 / browse

| 函数 / 锁 | 合格 |
|---|---|
| `index.php` `#bottom-nav` `data-tab="discover"` | 与 `tenonrail-social.cjs` 同向：要么都要求 hidden，要么都要求可见 |
| 底栏点发现 | 强制 `showDiscoverBrowse()`，`mode=browse`，不是残留 list |
| `openAuthorList` / `openCategoryList` | list + 记 `discoverFrom`；返回认来源 |
| `#btn-discover-search` | 不存在 |
| 未登录 CSS | 可藏 moments / random，**不藏** discover |
| 左右滑 | 只绑排行 pager；`axis!=='x'` 不 preventDefault；标签少于 2 不绑 |
| 五块 DOM | 排行容器、会员投稿、新作、听单、合集；没有「热门诵读」 |

### 刀 B · 三榜

| 函数 | 合格 |
|---|---|
| `api/discover/ranks.php` | 只读 snap；无 `SUM` / `FIND_IN_SET`；写路 `page_id>1` |
| 计数表 | `sdy_rank_work` / `sdy_rank_author` 有索引；听书/点赞增量 |
| 明细清理 | `cleanup_guests` / `rollup_stale` 只删 `chazuo_behavior`，不碰榜表/snap/meta |
| 回填一次 | `rank_counters_v1==='1'` 先 return；bump 只做 `listen_seconds +=`；不读 `chazuo_behavior_daily` |
| 点作者 | `author.id` = `yp.zid`（否则 zid2）= `zuozhe.id` |
| `n=0` | 标签在，文案 = contracts `rank.*` |

### 刀 C · 新作 / 听单 / 合集

| 函数 | 合格 |
|---|---|
| browse 填块 | `loadDiscoverFeed` 读 `api/discover/feed.php` 的 daily / playlists / collections |
| `sections.hot` | browse JS 不得渲染热门诵读，不得打 `api/content/feed.php` |
| 空数组 | 整块 hidden，不像投稿那样留标题 |

### 刀 D · 关注

| 函数 | 合格 |
|---|---|
| toggle | 不能关注自己；拉黑两向失败；guest 登录框 |
| counts | 未登录可读 `api/follow/counts.php` |
| 名单空 | contracts `follow.*.empty` |
| 名单页 | `#follow-list-overlay` 用 `.profile-overlay-sheet`（已有 `--tenonrail-sab`） |

### 刀 E · 范读进动态

| 函数 | 合格 |
|---|---|
| `openShare` | 「分享到广场」网页/App 都画；微信仍仅 native |
| `moments.php` | `track_id` 必须是 `yp.id`，不是 take |
| 成功 | 动态能点进**范读** |
| 关 sheet | `scheduleReleaseNativePlayerSheet` |

### 刀 F · 申请

| 函数 | 合格 |
|---|---|
| `uq_take` | pending/rejected 再交 UPDATE 同行；approved toast 已经在广场 |
| 无 ready | 无入口 / `缺少录音` |
| `follow-read/delete.php` | 表存在则必须下架 share |

### 刀 G · 申请页

| 函数 | 合格 |
|---|---|
| 管理员 | DOM 只有分享申请，`tabs=1`，不绑滑 |
| 站长 | 两标签 |
| `review.php` | 非站长/管理员 403；通过与插动态同一事务 |
| 拒绝空原因 | 申请人看见「未通过」 |

### 刀 H · 会员投稿 / 公开播

| 函数 | 合格 |
|---|---|
| `square/feed.php` | 只 `approved`；take 已删不进 |
| 空 | 标题 +「还没有会员投稿」 |
| `square/audio.php` | 只 `share_id`；未通过/无 take →「还没有这首投稿」；禁止 `work_id` 听麦 |
| 点卡 | 禁止 `SdyPlayTrackFromMoment` / `playTrack(yp.id)` |
| 动态投稿卡 | `square_share_id` 走 square/audio |
| `follow-read/audio.php` | 他人仍 403「不能看别人的录音」 |

### 刀 I · 相关资料

| 函数 | 合格 |
|---|---|
| `work-extras.php` | 五列含 `sdkshuo`；无「永久会员可见」；不 require `get-doc-export.php` |
| 空哨兵 | 待更新 / `'0'` 当空，不画标签 |
| 全空 | 「这篇没有相关资料」 |
| 正文 | 转义，禁止生 `innerHTML` 塞 yp 列 |
| 关浮层 | `scheduleReleaseNativePlayerSheet`；`--tenonrail-sab` |

### 刀 J · 注销

| 函数 | 合格 |
|---|---|
| `delete-account.php` | 已有 follow-read purge；follow 关系、square 行、`square_share_id>0` 动态一并清 |

## 不要测

- 不把 Q0–Q8 编成脚本勾绿  
- 不把「打开过方案 md」当 L1 合格  
- 不上 Playwright 点底栏  

填充 L1 时改 `local/discover-square.cjs`（或另挂 `discover-square-state.cjs`），不要在本目录再写一套空 `run()`。
