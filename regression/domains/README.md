# 质检域目录

本目录**不进** `regression/run.cjs`，发版闸仍用 `local/` 与 `locks/`。  
不要在这里放永远绿或永远红的空 `run()`。填满预言后再把套件挂进 local。

**完整名单（第 6 条只认这个）：** `regression/domains/path-map.json`  
一条路径可以落多个域。`content/js/vendor/`、`content/js/three/` 不入域。  
`content/index.php` 归 **app-shell**（多面板写在同一文件）；首页推荐查询等仍归 **home**。

新事故锁只写 `regression/locks/<域>.cjs`。巨石 `crash-log-accept.cjs` 停增；**改到 path-map 里的域时**才把巨石里对得上该域路径的 `check(` 迁到 `locks/`（验收第 6 条，人写「开」才做迁移动作）。

过程架子（不算第 30 个产品域）：`fetch-sched/` 全站拉取准入。方案 `docs/鲁班锁-全站拉取调度实施方案.md`。发版套件 `local/fetch-sched.cjs`。未开刀时只锁方案原文。

过程架子：`open-queue/` 连点播放页的模式队列。方案 `docs/鲁班锁-连点播放页排队实施方案.md`。发版套件 `local/open-queue.cjs`。未开刀时只锁方案原文。

过程架子：`mode-open-speed/` 纯色开页与古风黑屏。方案 `docs/鲁班锁-纯色与古风开页速度实施方案.md`。发版套件 `local/mode-open-speed.cjs`。未开刀时只锁方案原文。  
过程架子：`lyric-heiti/` 纯色黑体只找一次。方案 `docs/鲁班锁-纯色黑体只找一次实施方案.md`。发版套件 `local/lyric-heiti.cjs`。未开刀时只锁方案原文。
过程架子：`five-tweaks/` 五处微调（闪顶/古籍居中/学习钉/体裁链/keep 图标）。方案 `docs/鲁班锁-五处微调实施方案.md`。发版套件 `local/five-tweaks.cjs`。未开刀时只锁方案原文。

过程架子：`act-feedback-home/` 点赞跟手/评论热更/调度首页。方案 `docs/鲁班锁-点赞跟手评论热更调度首页实施方案.md`。发版套件 `local/act-feedback-home.cjs`。未开刀时只锁方案原文与空文案。

过程架子：`player-cut-window/` 切曲真无缝补强 + 播放列表邻窗居中。方案 `docs/鲁班锁-切曲无缝与列表窗实施方案.md`。发版套件 `local/player-cut-window.cjs`。未开刀时只锁方案原文与空文案。

过程架子：`player-ahead-buffer/` 切曲前方缓冲（播当前时前方就绪，点下一首立刻出声）。方案 `docs/鲁班锁-切曲前方缓冲实施方案.md`。发版套件 `local/player-ahead-buffer.cjs`。未开刀时只锁方案原文与空文案。

过程架子：`profile-login-dead/` 个人中心设置钮与三页底部登录层。方案已吸收，在 `docs/历史方案/鲁班锁-个人中心按钮与登录层维修实施方案.md`（套件仍写 `docs/` 路径，由 `tenonrail-docs-read` 回落）。套件 `local/profile-login-dead.cjs`。锁方案原文与空文案「登录层未打开」。

过程架子：`playlist-list-warm/` 迷你播放列表 JSON 提前缓冲、换曲不清整表。方案 `docs/鲁班锁-播放列表提前缓冲实施方案.md`。套件 `local/playlist-list-warm.cjs`。未开刀只锁方案原文与空文案。

过程架子：`home-list-timeout/` 首页列表超时与私信本地行。方案 `docs/wip/鲁班锁-首页慢与私信超时维修实施方案.md`。套件 `local/home-list-timeout.cjs`。未开刀只锁负锁与空文案「网络连接失败」。
过程架子：`catalog-open-hang/` 点推荐类型/合集一直转圈：`catalogGet` 无超时。方案 `docs/鲁班锁-推荐类型合集转圈打不开维修实施方案.md`。套件 `local/catalog-open-hang.cjs`。未开刀只锁现网负锁与空文案「详情加载失败」。

过程架子：`play-hear-fast/` 过期签不再第二次 seek，现签前放开会话，幻灯片同样签发。方案已吸收，在 `docs/历史方案/鲁班锁-点作品出声慢与过期报错维修实施方案.md`。套件 `local/play-hear-fast.cjs`。锁现网赋值与空文案「这首暂时播不了」。

过程架子：`full-health-fix/` 全量健康补齐（出声双 resolve、403 换签、flush 再推、seekRatio pending、abort 误报、死搜索绑、体裁 no-id、earlySkip、登录空错误行）。方案 `docs/鲁班锁-全量健康补齐实施方案.md`。套件 `local/full-health-fix.cjs`。未开刀只锁现网负锁与空文案「请输入账号和密码」。
过程架子：`cut-abort-align/` 切曲鉴权 abort 后旧引擎 id 与探针误报。方案 `docs/鲁班锁-切曲鉴权失败与探针误报维修实施方案.md`。套件 `local/cut-abort-align.cjs`。未开刀只锁现网负锁与空文案「无法获取音频」。

过程架子：`slide-cut-lag/` 点过幻灯片再点其它作品时切窗 bump、idle pump 让路、有声按下先 bump。方案 `docs/鲁班锁-幻灯片后切曲卡顿维修实施方案.md`。套件 `local/slide-cut-lag.cjs`。未开刀只锁现网负锁与空文案「无字幕，请手动滚屏」。
过程架子：`slide-press-miss/` 点幻灯后再点其它仍响旧曲：waitHit 无飞早退、切窗内按下那首未 start。方案 `docs/鲁班锁-幻灯后再点仍响旧曲维修实施方案.md`。套件 `local/slide-press-miss.cjs`。未开刀只锁现网负锁与空文案「无法获取音频」。

过程架子：`lyric-hint/` 字幕空等与无字幕提示。方案 `docs/鲁班锁-字幕空等与无字幕提示维修实施方案.md`。套件 `local/lyric-hint-settle.cjs`。未开刀只锁方案原文与空文案「无字幕，请手动滚屏」。

过程架子：`screen-one-id/` 当前作品 id 唯一真相源。方案 `docs/鲁班锁-当前作品唯一真相源实施方案.md`。套件 `local/screen-one-id.cjs`。未开刀只锁方案原文与空文案「字还是上一首」。

过程架子：`lyric-click-order/` 切曲字幕仍按旧点击出现。方案 `docs/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md`。套件 `local/lyric-click-order.cjs`。未开刀只锁方案原文与空文案「字幕还是上一首」。旧套件冻结：`local/old-suite-freeze.cjs` + `old-suite-freeze.json`（同笔禁绑新方案、哈希钉死、打架红方案）。

过程架子：`lyric-engine-owner/` 窗关后字幕跟引擎曲。方案 `docs/wip/_drafts/播放状态交回原生收口-B-CLOSE-2026-11-05.md`。套件 `local/lyric-engine-owner.cjs`。未开刀只锁现网负锁与空文案「字幕还是刚点的那首」。

过程架子：`lyric-no-title-first/` 无正文不得先出标题行。方案 `docs/鲁班锁-先出标题后出正文维修实施方案.md`。套件 `local/lyric-no-title-first.cjs`。未开刀锁现网仍先出一行。空文案「字幕列还是先出一行标题」。

过程架子：`cut-beyond-1003/` 切曲超越 10-03 手感（切窗认 `_loadWantId`、`retryWant` 不等引擎；不拆冻结 A 闸 onTrackChange）。方案 `docs/鲁班锁-切曲超越1003手感实施方案.md`。套件 `local/cut-beyond-1003.cjs`。未开刀只锁方案原文与空文案「连点仍顿」。

过程架子：`lyric-display-slim/` 原生字幕展示收束（换曲清槽、晚到比 `_loadWantId`、预取不进展示）。方案 `docs/鲁班锁-原生字幕展示收束实施方案.md`。套件 `local/lyric-display-slim.cjs`。未开刀只锁方案原文与空文案「无关作品字幕」。

过程架子：`poetry-lyric-break/` 诗体字幕分行（乙项目检测迁入、序言左对齐、五七言标点分行）。方案 `docs/鲁班锁-诗体字幕分行实施方案.md`。套件 `local/poetry-lyric-break.cjs`。未开刀负锁现网一律 center；空文案「序言还在居中」。

过程架子：`lyric-release-flush/` 对齐后字幕补冲（切窗丢包记旗、`release` 后 `flushAfterAlign`）。方案 `docs/鲁班锁-对齐后字幕补冲维修实施方案.md`。套件 `local/lyric-release-flush.cjs`。未开刀锁方案原文与空文案「对齐后字幕空」。

过程架子：`player-cut-ahead-repair/` 切曲前方缓冲维修（prefetch 假 added、seek-wait 清队、cut 缺 aheadHit）。方案 `docs/鲁班锁-切曲前方缓冲维修实施方案.md`。发版套件 `local/player-cut-ahead-repair.cjs`。未开刀时只锁方案原文与空文案。

过程架子：`qa-gate-upgrade/` 质检闸升级（方法认活路、禁止列、点名结案、线程检查、按壳号回头）。方案 `docs/鲁班锁-质检闸升级实施方案.md`。套件 `local/qa-gate-upgrade.cjs`。未开刀只锁方案原文与空文案。

过程架子：`suite-domain-ship/` 发版按改动域过滤套件（不算新产品域，路径挂在 `qa-process`）。方案 `docs/鲁班锁-回归按域发版实施方案.md`。套件 `local/suite-domain-ship.cjs`。未开刀时 `main` 仍整包，套件只锁 `selectShipSuites`。

过程架子：`suite-domain-label/` 套件贴标签（不算新产品域，路径挂在 `qa-process`）。方案 `docs/鲁班锁-回归套件贴标签实施方案.md`。套件 `local/suite-domain-label.cjs`。标签真相源 `regression/suite-labels.json`。
频道切换病毒库：`local/listing-switch-gate.cjs` + `scripts/lib/tenonrail-listing-switch-virus.cjs`（§4.2-356）。口令切换须过全套 `regression:local`。

过程架子：`standby-main-looper/` 点播放闪退（备用播放器绑主线程）。方案 `docs/鲁班锁-点播放闪退维修实施方案.md`。套件 `local/standby-main-looper.cjs`。未开刀只锁方案原文与空文案。

过程架子：`player-seq-prefetch/` 随机顺序切曲预拉（名单 10；窗深两端同号）。方案 `docs/鲁班锁-随机顺序播切曲预拉实施方案.md`。套件 `local/player-seq-prefetch.cjs`。未开刀只锁方案原文与空文案。

过程架子：`play-full-speed/` 出声全面加速（画完预取、下一格缓冲、已有时间轴不再拉字幕）。方案 `docs/鲁班锁-出声全面加速实施方案.md`。套件 `local/play-full-speed.cjs`。开刀后锁活路 `insertAfter`/`paintPrefetch`/`keepSource`/`pageKeep`/`ownerTimed`/`fillTrackLyrics`/`tenonrailListAttachSignedPlayUrl`（§4.2-359）。

过程架子：`hour-log-repair/` 近窗日志验收维修（私信 toast 待验、红点/点赞/VIP 探针误报）。方案 `docs/wip/鲁班锁-近窗日志验收维修实施方案.md`（未开刀稿，不进 docs 根以免挡发版）。套件 `local/hour-log-repair.cjs`。未开刀只锁方案原文与空文案「用户信息错误」。
过程架子：`play-slow-repair/` 出声变慢维修（画完禁止灌第二只、空闲不每卡 prepare、字幕进车道）。方案 `docs/鲁班锁-出声变慢维修实施方案.md`。套件 `local/play-slow-repair.cjs`。开刀后不得再有 `warm(item,'standby')`。

过程架子：`home-paint-two/` 首页格子画完预签前两格（仍 armEngine 0）。方案 `docs/鲁班锁-列表预取前两格实施方案-2026-10-29.md`。套件 `local/home-paint-two.cjs`。未开刀锁「1500 毫秒只签一格」仍在；开工同轮把套件 `OPENED` 改成 true。

过程架子：`home-click-owner/` 首页推荐换序点击归属（按住哪一格就播哪一格）。方案 `docs/历史方案/鲁班锁-首页推荐换序点击归属修复实施方案.md`。套件 `local/home-click-owner.cjs`。已开刀锁按下 id + 12px 位移 + `home.rec.click-owner`。

过程架子：`bridge-code/` 插件失败收成稳定 code，播放超时文案不动。方案 `docs/鲁班锁-桥接错误码实施方案-2026-10-29.md`。套件 `local/bridge-code.cjs`。未开刀锁超时 reject 仍无 code。

过程架子：`play-speed-exhaust/` 加速出声/字幕错漏穷举（§4.2-360/361）。套件 `local/play-speed-exhaust.cjs`：`PITS`+`VALUES` 封闭集；挂进 `regression/run.cjs` local。

过程架子：`play-arm-sync/` 按下 prepare 写回 JS 就绪旗。方案 `docs/鲁班锁-按下准备写回就绪旗实施方案.md`。套件 `local/play-arm-sync.cjs`。未开刀只锁方案原文与空文案「按下已 prepare 仍整首重开」。

过程架子：`play-probe-sign/` 出声探针纠偏与未签入口（近 3h 否 Range/slot；刀 P 读 `_lastLoadMark`；刀 A foryou/search 签）。方案 `docs/鲁班锁-出声探针纠偏与未签入口实施方案.md`。套件 `local/play-probe-sign.cjs`。未开刀只锁方案原文与空文案「探针 authMs 恒为 0」。

过程架子：`lyric-next-burst/` 连点下一首字幕（只留当前和下一首、旧句清屏、看不见再显示）。方案 `docs/鲁班锁-连点下一首字幕实施方案.md`。套件 `local/lyric-next-burst.cjs`。未开刀只锁方案原文与空文案。

过程架子：`lyric-cut-regress/` 连点字幕回归（第 22 篇空/串上一首；预取去字幕后下一首补拉；方案闸覆盖已有优化）。方案 `docs/鲁班锁-连点字幕回归维修实施方案.md`。套件 `local/lyric-cut-regress.cjs`。已开刀锁 `tenonrailLyricNextPrefetch`、`still-prev` 再推、`javaCueN`、预取仍零 `include_lyrics`。

过程架子：`cut-lyric-stack/` 切曲字幕 A 闸叠 10-03 防串（对齐再推 + 清旧/丢晚到/包对引擎/holdWantPack/车道不抢；不做 B 单轨、不做秒开）。方案 `docs/鲁班锁-切曲字幕A闸叠10-03防串实施方案.md`。套件 `local/cut-lyric-stack.cjs`。**已开刀**（0 产品：套件真 L2 + 行为表合同；执行记录 `docs/plan-exec/切曲字幕A闸叠10-03防串.md`）。

过程架子：`player-cut-land/` 切曲字幕/波形仍上一首维修（引擎超前 emptyRepush、page-stale 跳过再推、packLanded=0、波形跟旧 cue；不放宽 A/10-03）。方案 `docs/鲁班锁-切曲字幕波形仍上一首维修实施方案.md`。套件 `local/cut-lyric-land.cjs`。未开刀。

过程架子：`cut-want-window/` 点播窗对上正在点的那首（第 40 篇初次空字、第 48 篇串第 46 篇、第 50 篇音频漂移）。方案 `docs/鲁班锁-点播窗对上正在点的那首维修实施方案.md`。套件 `local/cut-want-window.cjs`。已开刀。

过程架子：`play-first-global/` 当前曲优先于全站预取（第 7 篇初次没字、第 9 篇串第 7 篇、音频缓出；10 格窗挤网）。方案 `docs/鲁班锁-当前曲优先于全站预取维修实施方案.md`。套件 `local/play-first-global.cjs`。已开刀。

过程架子：`standby-thread/` 迷你条点随机闪退、随机页不自动播、重开后每页极慢。方案 `docs/鲁班锁-随机闪退与车道实施方案.md`。套件 `local/standby-thread.cjs`。未开刀只锁方案原文与空文案。

过程架子：`random-ahead-result/` 随机预拉只要结果（备好才出声、下一首用已有、十首进引擎、关掉后标题是打开前那首）。方案 `docs/鲁班锁-随机预拉结果实施方案.md`。套件 `local/random-ahead-result.cjs`。窗深闸已是两端同号。未开刀仍锁当场看 ready 和没备好就 playAt。

过程架子：`hear-now/` 首页与随机出声、点赞数字、网页听单钮。方案 `docs/鲁班锁-出声与点赞数字维修实施方案.md`。套件 `local/hear-now.cjs`。未开刀只锁方案原文与空文案。

过程架子：`search-alias-repair/` 搜索别名、搜索点击、网页随机只展开一次。方案 `docs/鲁班锁-搜索别名与点击维修实施方案.md`。套件 `local/search-alias-repair.cjs`。未开刀只锁三句目标赋值。不进 path-map 29 产品域（过程架子）。

过程架子：`behavior-table-sync/` 改到行为表点名行时，同一次提交要更新行为表，改完再对那一行。方案同上。套件 `local/behavior-table-sync.cjs`。不进 path-map 29 产品域（过程架子）。

过程架子：`random-like-white/` 随机页已赞改成白。方案 `docs/鲁班锁-随机页点赞保持白实施方案.md`。套件 `local/random-like-white.cjs`。未开刀。不进 path-map 29 产品域（过程架子）。

过程架子：`search-empty-back/` 搜索返回、空结果、原文队列、在飞状态字。方案 `docs/鲁班锁-搜索空结果与返回实施方案.md`。套件 `local/search-empty-back.cjs`。未开刀。不进 path-map 29 产品域（过程架子）。

过程架子：`hear-leave-chain/` 出声四条链环节耗时 + 关随机页不自动播、不唤起播放页。方案 `docs/鲁班锁-出声与关页维修实施方案.md`。套件 `local/hear-leave-chain.cjs`。未开刀。不进 path-map 29 产品域（过程架子）。
过程架子：`mini-paint-now/` 迷你条先画钮、切曲不先停、体裁后拉。方案 `docs/鲁班锁-迷你条先画钮实施方案.md`。套件 `local/mini-paint-now.cjs`。已开刀。

过程架子：`yin-dui-yi-share/` 客栈与云共用拆句文件 + `sdy_lyric_split`。方案 `docs/鲁班锁-客栈共用拆句缓存实施方案.md`。套件 `local/yin-dui-yi-share.cjs`。未开刀锁方案 §6.1 hit 画法 + 现网拆句活路；已开刀锁转调/加载序/禁止半截搬家；本机有 `<PROJECT_HOME>\ypb.php` 时锁两页旧正则清除。展示层 ruby/sentence-block 不进共用文件。不进 path-map 29 产品域（过程架子）。

过程架子：`yin-local-first/` 客栈音对译先本机出壳再 GET 校正。方案 `docs/鲁班锁-音对译先本机出壳实施方案.md`。套件 `local/yin-local-first.cjs`。未开刀锁现网仍先 fetch；已开刀锁 local+paint 在 GET 前、`tenonrailKzSplitTextsEq`、miss 不重算。云 prefetch 本轮不改。不进 path-map 29 产品域（过程架子）。

过程架子：`fog-lock-lyrics-repair/` 云雾横屏锁屏字幕与工单维修。方案 `docs/鲁班锁-云雾横屏锁屏字幕与工单维修实施方案.md`。发版套件 `local/fog-lock-lyrics-repair.cjs`。未开刀时只锁方案原文与空文案。

过程架子：`player-lyric-yin-hint/` 播放页字幕维修（无字幕误提示、lite 空画、取色拖字幕）。方案：`docs/鲁班锁-播放页字幕维修实施方案.md`。套件 `local/player-lyric-yin-hint.cjs`。已开刀 L2。不进 path-map 29 产品域（过程架子）。

过程架子：`player-lyric-stuck/` 播放页字幕卡住维修（lite 空 cues、拆句 miss extra、原生槽空、鉴权挂死）。方案：`docs/鲁班锁-播放页字幕卡住维修实施方案.md`。套件 `local/player-lyric-stuck.cjs` L2。已开刀。

过程架子：`player-lyric-scroll/` 进页立刻跟进度滚动（fill 不得等 playAt；拆句 GET 不得挡本机时间轴）。方案：`docs/鲁班锁-进页立刻跟进度滚动实施方案.md`。套件 `local/player-lyric-scroll.cjs`。未开刀。

过程架子：`player-lyric-five/` 播放页字幕五象（无时间轴挡住上下句、切歌页与声音不符、长篇干等、403 先提示、封面下旧标题）。方案：`docs/鲁班锁-播放页字幕五象维修实施方案.md`。套件 `local/player-lyric-five.cjs`。未开刀。
过程架子：`player-cut-page-stale/` 切曲页仍上一首（B 在播页仍 A）。方案：`docs/鲁班锁-切曲页仍上一首实施方案.md`。套件 `local/player-cut-page-stale.cjs`。已开刀半截；续修见 `player-cut-cue-stale`。

过程架子：`player-cut-cue-stale/` 切曲错字幕粘住（点 B 出 A、didRepush 仍空、coverOnly 留旧表）。方案：`docs/鲁班锁-切曲错字幕粘住维修实施方案.md`。套件 `local/player-cut-cue-stale.cjs`。已开刀。

过程架子：`player-cut-pack-land/` 连点错字幕与音频超时（包非空槽仍 0、错篇未记屏上那首、25 秒「音频加载超时」）。方案：`docs/鲁班锁-连点错字幕与音频超时维修实施方案.md`。套件 `local/player-cut-pack-land.cjs`。未开刀。

过程架子：`player-cut-repush-empty/` 切曲字幕推空与出声慢（假 pushCueN、afterNatEmpty=1、eng-lag）。方案：`docs/鲁班锁-切曲字幕推空与出声慢维修实施方案.md`。套件 `local/player-cut-repush-empty.cjs`。已开刀 A+B。

过程架子：`lyric-pack-owner/` 字幕包只许 `cuesFromTrack` 写时间轴。方案：`docs/鲁班锁-字幕包单一主人实施方案.md`。套件 `local/lyric-pack-owner.cjs`。已开刀。

过程架子：`lyric-parse-owner/` 解析器只留 `parseSrt`，`nativeParseSrt` 转调。方案：`docs/鲁班锁-字幕解析器单一主人实施方案.md`。套件 `local/lyric-parse-owner.cjs`。未开刀。

过程架子：`lyric-fork-close/` skip / srtReady 只认 `timed`，删第二次 parse 与 `lyric.parse.fork`。方案：`docs/鲁班锁-字幕fork双读收尾实施方案.md`。套件 `local/lyric-fork-close.cjs`。已开刀。

过程架子：`bg-table-lookup/` `SdyPlayerBg.of` 按 `bgId` 查 `ALL`。方案：`docs/鲁班锁-背景按表查件实施方案.md`。套件 `local/bg-table-lookup.cjs`。未开刀。

过程架子：`player-audio-export/` 学习层下载音频、分享音频从 `fullPlayerView` 剪到 `tenonrailPlayerAudioExport.js`。方案：`docs/鲁班锁-播放页音频导出剪出实施方案.md`。套件 `local/player-audio-export.cjs`。已开刀。

过程架子：`player-share-sheet/` 播放页分享层从 `fullPlayerView` 剪到 `tenonrailPlayerShareSheet.js`。方案：`docs/鲁班锁-播放页分享层剪出实施方案.md`。套件 `local/player-share-sheet.cjs`。已开刀。

过程架子：`player-study-sheet/` 播放页学习层打开和藏层从 `fullPlayerView` 剪到 `tenonrailPlayerStudySheet.js`。方案：`docs/鲁班锁-播放页学习层剪出实施方案.md`。套件 `local/player-study-sheet.cjs`。已开刀。

过程架子：`player-follow-save/` 播放页跟读保存层询问和保存从 `fullPlayerView` 剪出。方案：`docs/鲁班锁-播放页跟读保存层剪出实施方案.md`。套件 `local/player-follow-save.cjs`。已开刀。

过程架子：`player-follow-rec/` 播放页跟读授权层询问和开层从 `fullPlayerView` 剪出。方案：`docs/鲁班锁-播放页跟读授权层剪出实施方案.md`。套件 `local/player-follow-rec.cjs`。已开刀。

过程架子：`player-search-drop/` 播放页右上角搜索打开、关闭、拉结果从 `fullPlayerView` 剪出。方案：`docs/鲁班锁-播放页搜索剪出实施方案.md`。套件 `local/player-search-drop.cjs`。已开刀。

过程架子：`player-playlist-sheet/` 播放页列表键打开迷你队列从 `fullPlayerView` 剪出。方案：`docs/鲁班锁-播放页播放列表剪出实施方案.md`。套件 `local/player-playlist-sheet.cjs`。已开刀。

过程架子：`player-doc-export-open/` 学习层下载文档开门从 `fullPlayerView` 剪进 `playerDocExport`。方案：`docs/鲁班锁-播放页文档导出打开剪出实施方案.md`。套件 `local/player-doc-export-open.cjs`。已开刀。
过程架子：`player-follow-mode/` 跟读进入/退出/点关闭从 `fullPlayerView` 剪进 `tenonrailPlayerFollowMode`。方案：`docs/鲁班锁-播放页跟读进退剪出实施方案.md`。套件 `local/player-follow-mode.cjs`。已开刀。

过程架子：`player-follow-chrome/` 跟读提示条、关闭跟读显隐与睡眠互换、倒计时从 `fullPlayerView` 剪进 `tenonrailPlayerFollowChrome`。方案：`docs/鲁班锁-播放页跟读退出chrome剪出实施方案.md`。套件 `local/player-follow-chrome.cjs`。已开刀。

过程架子：`player-read-aloud/` 朗读进入/退出/开始录/停止录从 `fullPlayerView` 剪进 `tenonrailPlayerReadAloud`。方案：`docs/鲁班锁-播放页朗读进退剪出实施方案.md`。套件 `local/player-read-aloud.cjs`。已开刀。

过程架子：`player-my-read/` 我的跟读切源/锁态/sourceOn 从 `fullPlayerView` 剪进 `tenonrailPlayerMyRead`。方案：`docs/鲁班锁-播放页我的跟读剪出实施方案.md`。套件 `local/player-my-read.cjs`。已开刀。

过程架子：`player-overlay-settle/` 浮层开层后 `fillOverlayChrome` / `settlePlayerOverlay` 从 `fullPlayerView` 剪进 `tenonrailPlayerOverlaySettle`。方案：`docs/鲁班锁-播放页浮层settle剪出实施方案.md`。套件 `local/player-overlay-settle.cjs`。已开刀。
过程架子：`player-open-close/` 整页 `open` / `close` / `finishClose` / `settleClose` 从 `fullPlayerView` 剪进 `tenonrailPlayerOpenClose`。方案：`docs/鲁班锁-播放页open-close剪出实施方案.md`。套件 `local/player-open-close.cjs`。已开刀。
过程架子：`player-bind-extras/` 额外事件绑定 `bindExtras` 从 `fullPlayerView` 剪进 `tenonrailPlayerBindExtras`。方案：`docs/鲁班锁-播放页bindExtras剪出实施方案.md`。套件 `local/player-bind-extras.cjs`。已开刀。
过程架子：`player-bind/` 核心事件绑定 `bind` 从 `fullPlayerView` 剪进 `tenonrailPlayerBind`。方案：`docs/鲁班锁-播放页bind剪出实施方案.md`。套件 `local/player-bind.cjs`。已开刀。
过程架子：`player-follow-arm/` 跟读开麦武装 `beginFollowOrAloud`/`armFollowRecMic`/`settleAloudNoSheet` 从 `fullPlayerView` 剪进 `tenonrailPlayerFollowArm`。方案：`docs/鲁班锁-播放页跟读开麦武装剪出实施方案.md`。套件 `local/player-follow-arm.cjs`。已开刀。
过程架子：`player-sync-ui/` 播放页 `syncUi`/`applyViewMode`/`toggleViewMode` 从 `fullPlayerView` 剪进 `tenonrailPlayerSyncUi`。方案：`docs/鲁班锁-播放页syncUi剪出实施方案.md`。套件 `local/player-sync-ui.cjs`。已开刀。
过程架子：`player-play-gain/` 播放增益 `setPlayGain` 从 `fullPlayerView` 剪进 `tenonrailPlayerPlayGain`。方案：`docs/鲁班锁-播放页播放增益剪出实施方案.md`。套件 `local/player-play-gain.cjs`。已开刀。
过程架子：`player-my-read-fab/` 我的跟读钮显隐 `syncMyReadFab` 从 `fullPlayerView` 剪进 `tenonrailPlayerMyReadFab`。方案：`docs/鲁班锁-播放页跟读钮显隐剪出实施方案.md`。套件 `local/player-my-read-fab.cjs`。已开刀。
过程架子：`player-dim/` 播放页遮罩 `setDim` 从 `fullPlayerView` 剪进 `tenonrailPlayerDim`。方案：`docs/鲁班锁-播放页遮罩剪出实施方案.md`。套件 `local/player-dim.cjs`。已开刀。
过程架子：`player-lyric-pref/` 长短偏好 `readLyricModePref`/`writeLyricModePref` 从 `fullPlayerView` 剪进 `tenonrailPlayerLyricPref`。方案：`docs/鲁班锁-播放页长短偏好剪出实施方案.md`。套件 `local/player-lyric-pref.cjs`。已开刀。
过程架子：`player-fake-land/` 假横屏判断 `isFakeLandscape` 从 `fullPlayerView` 剪进 `tenonrailPlayerFakeLand`。方案：`docs/鲁班锁-播放页假横屏判断剪出实施方案.md`。套件 `local/player-fake-land.cjs`。已开刀。
过程架子：`player-viewport/` 宽大于高 `isLandscapeViewport` 从 `fullPlayerView` 剪进 `tenonrailPlayerViewport`。方案：`docs/鲁班锁-播放页宽大于高剪出实施方案.md`。套件 `local/player-viewport.cjs`。已开刀。
过程架子：`player-sync-lyrics/` 进页字幕同步 `syncLyrics` 从 `fullPlayerView` 剪进 `tenonrailPlayerSyncLyrics`。方案：`docs/鲁班锁-播放页进页字幕同步剪出实施方案.md`。套件 `local/player-sync-lyrics.cjs`。已开刀。
过程架子：`player-immersive/` 沉浸判断 `isImmersiveMode` 从 `fullPlayerView` 剪进 `tenonrailPlayerImmersive`。方案：`docs/鲁班锁-播放页沉浸判断剪出实施方案.md`。套件 `local/player-immersive.cjs`。已开刀。
过程架子：`player-follow-timed/` 有无时间轴 `hasFollowTimed` 从 `fullPlayerView` 剪进 `tenonrailPlayerFollowTimed`。方案：`docs/鲁班锁-播放页有无时间轴剪出实施方案.md`。套件 `local/player-follow-timed.cjs`。已开刀。
过程架子：`player-sync-cover/` 封面同步 `syncCover` 从 `fullPlayerView` 剪进 `tenonrailPlayerSyncCover`。方案：`docs/鲁班锁-播放页封面同步剪出实施方案.md`。套件 `local/player-sync-cover.cjs`。已开刀。
过程架子：`cover-instant/` 点作品封面秒出。方案：`docs/鲁班锁-点作品封面秒出实施方案.md`。套件 `local/cover-instant.cjs`。已开刀。
过程架子：`player-three-rounds/` 三轮剪出上一句、评论层、拉数。方案：`docs/鲁班锁-播放页三轮剪出实施方案.md`。套件 `local/player-three-rounds.cjs`。三轮已开刀。  
过程架子：`shell-splash-ota/` 壳开屏与热更落盘并一轮。方案：`docs/鲁班锁-壳开屏热更剪出实施方案.md`。套件 `local/shell-splash-ota.cjs`。已开刀。  
过程架子：`home-recommend-moments/` 首页推荐与动态列表并一轮。方案：`docs/鲁班锁-首页推荐动态剪出实施方案.md`。套件 `local/home-recommend-moments.cjs`。已开刀。
过程架子：`divine-peel/` 神光套用、光晕、字色、解锁并一轮。方案：`docs/鲁班锁-神光剪出实施方案.md`。套件 `local/divine-peel.cjs`。已开刀。
过程架子：`profile-peel/` 个人中心兑换、改密、改号、申请并一轮。方案：`docs/鲁班锁-个人中心剪出实施方案.md`。套件 `local/profile-peel.cjs`。已开刀。
过程架子：`message-peel/` 消息列表、输入、拉黑、轮询并一轮。方案：`docs/鲁班锁-消息剪出实施方案.md`。套件 `local/message-peel.cjs`。已开刀。
过程架子：`personal-home-peel/` 个人主页头像、关注、动态、行为并一轮。方案：`docs/鲁班锁-个人主页剪出实施方案.md`。套件 `local/personal-home-peel.cjs`。已开刀。
过程架子：`enter-close-www/` 进页纯色、关页监听、www 孪生并一轮。方案：`docs/鲁班锁-进页与原生关页实施方案.md`。套件 `local/enter-close-www.cjs`。已开刀。
过程架子：`player-open-study/` 打开学习 `openStudy` 从 `fullPlayerView` 剪进 `tenonrailPlayerOpenStudy`。方案：`docs/鲁班锁-播放页打开学习剪出实施方案.md`。套件 `local/player-open-study.cjs`。已开刀。
过程架子：`player-share-act/` 分享动作 `shareWorkToSquare`/`copyShare` 从 `fullPlayerView` 剪进 `tenonrailPlayerShareAct`。方案：`docs/鲁班锁-播放页分享动作剪出实施方案.md`。套件 `local/player-share-act.cjs`。已开刀。
过程架子：`player-follow-probe/` 跟读探针 `probeEnter`/`probeFollowTap`/`acceptFollowAsk`/`followRecPlug` 从 `fullPlayerView` 剪进 `tenonrailPlayerFollowProbe`。方案：`docs/鲁班锁-播放页跟读探针剪出实施方案.md`。套件 `local/player-follow-probe.cjs`。已开刀。
过程架子：`player-no-srt-hint/` 无字幕提示 `syncNoSrtHint`/`syncLyricToolbar` 从 `fullPlayerView` 剪进 `tenonrailPlayerNoSrtHint`。方案：`docs/鲁班锁-播放页无字幕提示剪出实施方案.md`。套件 `local/player-no-srt-hint.cjs`。已开刀。
过程架子：`player-study-gate/` 学习门禁 `canStudy`/`syncStudyFab`/`syncStudySheetButtons` 从 `fullPlayerView` 剪进 `tenonrailPlayerStudyGate`。方案：`docs/鲁班锁-播放页学习门禁剪出实施方案.md`。套件 `local/player-study-gate.cjs`。已开刀。
过程架子：`player-keep-play/` 开页续播 `keepWorkPlaying`/`settleKeepPlayAccept`/`setSheetSettled` 从 `fullPlayerView` 剪进 `tenonrailPlayerKeepPlay`。方案：`docs/鲁班锁-播放页开页续播剪出实施方案.md`。套件 `local/player-keep-play.cjs`。已开刀。
过程架子：`player-main-play/` 主播放键 `paintMainPlayBtn`/`toggleWorkPlay` 从 `fullPlayerView` 剪进 `tenonrailPlayerMainPlay`。方案：`docs/鲁班锁-播放页主播放键剪出实施方案.md`。套件 `local/player-main-play.cjs`。已开刀。
过程架子：`player-follow-rearm/` 跟读重装备战 `rearmFollowPass`/`armAtZero`/`followRace` 从 `fullPlayerView` 剪进 `tenonrailPlayerFollowRearm`。方案：`docs/鲁班锁-播放页跟读重装备战剪出实施方案.md`。套件 `local/player-follow-rearm.cjs`。已开刀。

过程架子：`lyric-split-short/` 短篇一次出齐、长篇先 20、第一帧不等揭页、GET 在本机后。方案：`docs/鲁班锁-短篇拆句一次实施方案.md`。套件 `local/lyric-split-short.cjs`。已开刀。

过程架子：`lane-page-fair/` 全站车道列表与点播互不互杀。说明 `docs/鲁班锁-全站车道说明.md`。套件 `local/lane-page-fair.cjs`。

过程闸：`local/plan-l2-hardening.cjs` — 2026-09-24f+ 已开刀方案禁止 L1 接线锁冒充 L2；半截须点名后续方案。

## 完整域名单（29）

刀 A：每个产品 id 都有 `domains/<id>/prophecy.md` + `contracts.json`。这是架子，**护照锁仍不算五件套填满**。

| id | 中文 | domains/ 预言架子 | 发版上已有套件/锁（若有） |
|---|---|---|---|
| app-shell | 壳与底栏 | `app-shell/` | `tenonrail-sab-bar` `web-app-two-paths` `chrome-button-sets` `app-shell-debt` `app-shell-settlement` |
| home | 首页 | `home/` | `home-*-rec` `home-heji-type-rec` `home-recommend-srt` `home-debt` `home-settlement` `home-low-level` |
| search | 搜索 | `search/` | `search-passport` `search-debt` `search-settlement` |
| moments | 动态 | `moments/` | `locks/share-moments` `moments-debt` `moments-settlement` `moments-low-level` |
| discover | 发现广场 | `discover/` + `discover-square/` | `discover-square` + 两个 discover lock + `discover-settlement` `discover-low-level` |
| random-pick | 发现三榜与随机自选 | `random-pick/` | `local/random-pick.cjs` |
| home-sched | 首页加载与随机开页 | `home-sched/` | `local/home-sched.cjs` |
| random-open-shell | 随机页先开壳 | `random-open-shell/` | `local/random-open-shell.cjs` |
| random-cut-sync | 随机切曲当帧铺雾 | `random-cut-sync/` | `local/random-cut-sync.cjs` |
| play-slots | 双歌槽 | `play-slots/` | `local/play-slots.cjs` |
| audio-standby | 双引擎 standby | `audio-standby/` | `local/audio-standby.cjs` |
| random-halo-open | 随机开页与光圈 | `random-halo-open/` | `local/random-halo-open.cjs` |
| random-page-open | 随机页打开 | `random-page-open/` | `local/random-page-open.cjs` |
| work-comment-page | 全屏评论页共用 | `work-comment-page/` | `local/work-comment-page.cjs` |
| library | 听单 | `library/` | `locks/study-sheet-grid` `library-debt` `library-settlement` `library-low-level` |
| profile | 我的/个人中心 | `profile/` + `profile-likes/` | `apk-check-prompt` `user-stats-range` `profile-debt` `profile-settlement` `profile-likes` |
| personal-home | 个人主页 | `personal-home/` | `personal-home-hero` `personal-home-debt` `personal-home-settlement` |
| player-web | 网页播放页 | `player-web/` | `divine-lyric-scope` `immersive-mode-switch` `player-web-low-level` `player-web-debt` `player-web-settlement`；译文维修 `local/player-yiwen-repair`（`docs/鲁班锁-播放页译文维修实施方案.md`） |
| player-yiwen | 播放页译文 | `player-yiwen/` | `player-yiwen-repair` |
| follow-read | 跟读 | `follow-read/` | follow-read 四个 local + takes + `follow-read-low-level` `follow-read-debt` `follow-read-settlement` |
| player-native | 原生播放/通知栏 | `player-native/` + `play-lock-end/` + `play-open-cues/`（过程架子，不进 29 产品 id） | `player-native-low-level` `player-native-debt` `player-native-settlement` `native-page-opt` `native-page-refine` `native-page-close` `native-page-feel` `native-page-no-gap` `native-page-peel` `native-page-arch` `native-page-excellence` `native-page-home` `native-page-compose` `player-native-perf` `player-native-parity` `play-lock-end` `play-open-cues` |
| video | 视频页 | `video/` | `video-passport` `video-debt` `video-settlement` |
| messages | 私信 | `messages/` | `messages-passport` `messages-debt` `messages-settlement` `messages-low-level` |
| notifications | 通知 | `notifications/` | `notifications-passport` `notifications-debt` `notifications-settlement` |
| vip-pay | 会员购买 | `vip-pay/` | `vip-pay-passport` `vip-pay-debt` `vip-pay-settlement`；免费剥离 `local/vip-pay-free-strip`（§4.2-238 channel-sticky）；频道切换病毒库 `local/listing-switch-gate`（§4.2-356） |
| auth-login | 登录注册 | `auth-login/` | `login-api-shape` `login-client-shape` `auth-login-debt` `auth-login-settlement` |
| social-follow | 关注拉黑 | `social-follow/` | `tenonrail-social` `social-follow-debt` `social-follow-settlement` |
| square | 乙项目广场投稿 | `square/` | `square-passport` `square-settlement` |
| user-works | 用户作品 | `user-works/` | `user-works-passport` `user-works-low-level` `user-works-settlement` |
| sync-offline | 同步与缓存 | `sync-offline/` | `sync-offline-passport` `sync-offline-debt` `sync-offline-settlement` |
| skin-theme | 皮肤主题商店 | `skin-theme/` | `player-skin-store` `native-skin-spec` `store-listing-gates` `native-skin-zip` `skin-theme-debt` `skin-theme-settlement`；维修单 2026-09-23 去看看/进度 `docs/鲁班锁-维修单20260923实施方案.md`；皮肤原生下 zip `docs/鲁班锁-皮肤原生下zip实施方案.md` |
| splash-boot | 开屏冷启动 | `splash-boot/` + `splash-hide/` | `boot-entry` `honor-cold-iron` + splash locks `splash-boot-debt` `splash-boot-settlement` |
| ota-hotupdate | 热更OTA | `ota-hotupdate/` + `ota-oss/` `ota-url/` | `hotupdate-guards` `ota-oss` `release-channel` `ota-hotupdate-debt` `ota-hotupdate-settlement` |
| crash-obs | 崩溃日志排障台 | `crash-obs/` + `obs-desk/` | `obs-desk` `crash-obs-split` `crash-obs-debt` `crash-obs-settlement` `log-rest-fix` `repair-dan-20260922` `repair-dan-20260923` `repair-dan-20260923-eve` + crash-log-accept 巨石；四层拆分 `docs/鲁班锁-质检观测四层拆分实施方案.md`；日志其余故障 `docs/鲁班锁-日志其余故障修复实施方案.md`；维修单 2026-09-22 `docs/鲁班锁-维修单20260922实施方案.md`；维修单 2026-09-23 `docs/鲁班锁-维修单20260923实施方案.md`；维修单 2026-09-23 晚 `docs/鲁班锁-维修单20260923晚实施方案.md` |
| growth | 邀请推广兑换 | `growth/` | `growth-passport` `growth-debt` `growth-settlement`；维修单兑换缺列见 `docs/鲁班锁-维修单20260922实施方案.md` |
| legal-web | 站点下载与条款 | `legal-web/` | `legal-web-passport` `legal-web-debt` `legal-web-settlement` `listing-health` `store-listing-gates`；上架体检 `docs/鲁班锁-上架体检实施方案.md` |
| qa-process | 质检过程闸 | `qa-process/` + `qa-gate-peel/`（过程架子，不进 29 产品 id） | `accept-req-gate` `plan-gate` `syntax-changed` `qa-process-debt` `qa-gate-peel` |
| random-host-peel | 只摘随机宿主（`docs/鲁班锁-摘随机宿主实施方案.md`） | `random-host-peel/` | `random-host-peel` |
| random-page | 随机简页 + 换人错落（`docs/鲁班锁-随机播放换人错落实施方案.md`）+ 荣耀三星铁证（`docs/鲁班锁-荣耀三星播放铁证实施方案.md`）+ 维修单播放钮宽（`docs/鲁班锁-维修单20260922实施方案.md`） | `random-page/` | `locks/random-page-scaffold` `random-page` `play-iron-fix` `repair-dan-20260922` |
| mini-hear | 迷你条出声与关随机（`docs/鲁班锁-迷你条出声与关随机维修方案.md`） | `mini-hear/` | `mini-hear` |
| platform-infra | 库连接与站点基础设施 | `platform-infra/` | `db-connect-paths` `includes-security` `app-users` `platform-infra-debt` `platform-infra-settlement` |

上表 29 个 id 与 `path-map.json` 的 `domains[].id` 一一对应。网页和 App 同一 JS 的归同一产品域；仅 Java 的进 `player-native` / `splash-boot` / `ota-hotupdate` / `video` / `crash-obs`。

刀 H：巨石 `crash-log-accept.cjs` 的 `check(` 已迁空（`MAX_CHECK=0`）。新闸只进 `locks/`。禁止 `--all`。

过程架子（**不是**第 29 个产品域）：`catalog-works-scroll/` — 目录作品列表分段加载 `docs/鲁班锁-目录作品列表分段加载实施方案.md`，套件 `local/catalog-works-scroll.cjs`。过程架子（**不是**第 29 个产品域）：`player-cut-seamless/` — 切曲无缝 `docs/鲁班锁-切曲无缝实施方案.md`，套件 `local/player-cut-seamless.cjs`。`home-rest-probe/` — 首页预热与其余报错探针 `docs/鲁班锁-首页预热与其余报错探针实施方案.md`，套件 `local/home-rest-probe.cjs`。`player-open-paint/` — 播放页打开底色维修 `docs/鲁班锁-播放页打开底色维修实施方案.md`，套件 `local/player-open-paint.cjs`。`fetch-lane/` — 拉取调度分层 `docs/鲁班锁-拉取调度分层实施方案.md`，套件 `local/fetch-lane.cjs`。`fetch-abort/` — 取消不当失败 `docs/鲁班锁-取消请求不当失败实施方案.md`，套件 `local/fetch-abort.cjs`。`play-stale-lane/` — 连点取消刚点过的 play `docs/鲁班锁-连点取消过期点播实施方案.md`，套件 `local/play-stale-lane.cjs`。`lane-three-kind/` — 三类车道收口 `docs/鲁班锁-三类车道收口实施方案.md`，套件 `local/lane-three-kind.cjs`。`lane-play-direct/` — 点播直取与列表车道 `docs/鲁班锁-点播直取与列表车道实施方案.md`，套件 `local/lane-play-direct.cjs`。`page-live-direct/` — 当前页直通与空闲预取 `docs/鲁班锁-当前页直通与空闲预取实施方案.md`，套件 `local/page-live-direct.cjs`。过程架子：`halfhour-repair/` — 半小时报障 `docs/鲁班锁-半小时报障维修实施方案.md`，套件 `local/halfhour-repair.cjs`。过程架子：`play-same-chain/` — 一条链一个主人 `docs/鲁班锁-一条链一个主人实施方案.md`，套件 `local/play-same-chain.cjs`。过程架子：`play-bind-lane-clog/` — 点播串历史与车道占满 `docs/鲁班锁-点播串历史与车道占满维修实施方案.md`，套件 `local/play-bind-lane-clog.cjs`。`home-idle-ahead/` — 首页预装与随机点速 `docs/鲁班锁-首页预装与随机点速实施方案.md`，套件 `local/home-idle-ahead.cjs`。过程架子：`random-open-pick-next/` — 随机页开页自选下一首 `docs/鲁班锁-随机页开页自选下一首实施方案.md`，套件 `local/random-open-pick-next.cjs`。过程架子：`play-bind-track/` — 声音标题字幕同一作品 id，套件 `local/play-bind-track.cjs`。过程架子：`bind-catalog-index/` — 字声绑定漏口与清单本地增量 `docs/鲁班锁-字声绑定与清单本地增量实施方案.md`，套件 `local/bind-catalog-index.cjs`。`channel-plug/` — 支付与安装插座 `docs/鲁班锁-支付与安装插座实施方案.md`，套件 `local/channel-plug.cjs`。`pay-return-app/` — 随机页上移与支付回 App `docs/鲁班锁-随机页上移与支付回App实施方案.md`，套件 `local/pay-return-app.cjs`。`random-open-delay/` — 随机页打开延迟维修 `docs/鲁班锁-随机页打开延迟维修实施方案.md`，套件 `local/random-open-delay.cjs`。`edge-fetch/` — 请求静默丢参体检 `docs/鲁班锁-请求静默丢参体检实施方案.md`，套件 `local/edge-fetch.cjs`。`quality-scan/` — 分域质量体检方案 `docs/鲁班锁-分域质量体检实施方案.md`，套件 `local/quality-scan.cjs`；发版质检补强 `local/ship-spec-lock.cjs`（规范 §4.2 赋值精度）；代码健康态 `local/code-quality-arch.cjs`（规则 `.cursor/rules/tenonrail-code-quality.mdc`）；上帝类按域整理 `docs/鲁班锁-上帝类按域整理实施方案.md`。过程架子：`god-peel/` — 存量上帝类一波拆完 `docs/鲁班锁-存量上帝类一波拆完实施方案.md`，套件 `local/god-peel.cjs`。过程架子：`like-pool/` — 喜欢池与推荐构成 `docs/鲁班锁-喜欢池与推荐构成实施方案.md`，套件 `local/like-pool.cjs`。过程架子：`act-open/` — 点赞尺寸、擦洞、最终态提交与随机秒开 `docs/鲁班锁-点赞尺寸擦洞提交与随机秒开实施方案.md`，套件 `local/act-open.cjs`。过程架子：`play-hit-now/` — seek 命中立刻出声 `docs/鲁班锁-出声对齐1003实施方案.md`，套件 `local/play-hit-now.cjs`。

过程架子：`peel-inject/` 拆分裸标识纠偏（私信注入 + js-04 实现先于封装；不改 vipIntro 先于 hero、不删「方案未开刀」）。方案 `docs/鲁班锁-拆分裸标识纠偏实施方案.md`。套件 `local/peel-inject.cjs`。空文案「请更新 App」「用户信息错误」。

过程架子：`eight-hour-repair/` 近八小时日志维修（回列表红点 persist、短进度未量误报、showToast 待验）。方案 `docs/鲁班锁-近窗八小时维修实施方案.md`。套件 `local/eight-hour-repair.cjs`。空文案「用户信息错误」「服务器响应异常」「暂无消息」。
过程架子：`near48-fault-repair/` 近 48h 现网故障（catalog abort 误报 get-fail、横条屏外 ui-miss、listing-health 刀 D）。方案 `docs/鲁班锁-近窗48小时现网故障维修实施方案.md`。套件 `local/near48-fault-repair.cjs`。
过程架子：`halfhour-fault-repair/` 近半小时现网故障（cut miss/tid-mis、rebuf、横条 ui-miss、yi 合同、login-required、被切 work-fail）。方案 `docs/鲁班锁-近半小时现网故障维修实施方案.md`。套件 `local/halfhour-fault-repair.cjs`。空文案「请先登录后再播放」「无法获取音频」。
过程架子：`load-alloc-repair/` 全站加载资源调配（切页不掐可见 JSON、点播不等死袋、新壳不进旧 OTA 目录）。方案 `docs/鲁班锁-全站加载资源调配维修实施方案.md`。套件 `local/load-alloc-repair.cjs`。空文案「首页推荐刷不出来」「发现页很慢」「动态页很慢」「个人统计很慢」「点作品很慢」。
过程架子：`site-speed-opt/` 全站速度优化（按下 cardLane 直取、离开首页不掐可见 JSON、下一首同一条 next）。方案 `docs/鲁班锁-全站速度优化实施方案.md`。套件 `local/site-speed-opt.cjs`。空文案「首页推荐刷不出来」「发现页很慢」「动态页很慢」「个人统计很慢」「点作品很慢」。

过程架子：`voice-lyric-lift/` 出声字幕提升三期（迷你加载态、正文包命中、令牌锁；二期 promote；三期 MediaSession）。方案 `docs/鲁班锁-出声字幕提升三期实施方案.md`。套件 `local/voice-lyric-lift.cjs`。空文案「迷你假播放」「对齐空窗长」「令牌回退」。

过程架子：`security-hardening/` — 安全修复批 A+B（缓存目录出 webroot、UA 后门删除、私信越权、XSS 簇、支付与部署链加固）。方案 `docs/鲁班锁-安全修复实施方案.md`。套件 `local/security-cache-lockout.cjs`、`local/security-idor-msg.cjs`、`local/security-xss-esc.cjs`、`local/security-pay-redeem.cjs`、`local/security-avatar-deploy.cjs`、`local/security-proxy-cors.cjs`。空文案「尝试过多，请稍后再试」「请先登录」「兑换码已被使用」。

过程架子：`hot-path-pool/` 热接口去掉请求里的改表、访问计数、逐条偏好和未读 OR，发现榜重建改单飞。方案 `docs/鲁班锁-热接口不再占满工人池实施方案.md`。套件 `local/hot-path-pool.cjs`。空文案「请先登录」。

过程架子：`conversation-list-once/` 会话列表主查询一次带上 id 和两边未读。方案 `docs/鲁班锁-会话列表一次查出实施方案.md`。套件 `local/conversation-list-once.cjs`。套件顶上只有一个状态位 `OPENED`：未开刀锁「错走法仍在＋主查询没带五列」，开刀当天只翻它，断言一字不改；两态都锁 SQL 字面 `?` 恒 6（新增列带 `?` 会打乱绑定，列表直接空）与不写库不删表。空文案「请先登录」。
