# 域 · 播放器公共件（跨切面共享件）

**id:** `player-shared`

合格：

- **只装公共件**：`tenonrailPlayerNative.js`（公共状态机）、`nativePlaylistSeek.js`（播放列表 seek）、`player-modes.css`（播放模式样式）。三件都被 ≥2 个业务域读，不属于任何单一域的实现细节；多塞一件即为私货（`regression/local/player-shared.cjs` 守）。
- **只有一个主**：这 3 件在 `path-map.json` 里只有本域精确声明。收域前它们是 `random-page`／`five-tweaks`／`player-web` 靠数组顺序抢来的，`domainOf` 后赋值覆盖决定归属——那是账，不是设计。
- **不藏账**：`crossDomainEdges` 现读 1433。收域本身让 cross **降了 2**（1435→1433），因为归位后两条边变回同域；基线随之下调，记在 `dep-baseline.json` 的 `raiseLog: C2-PLAYER-SHARED`。
- **不改环**：`maxScc=207`、`sccCount=1` 与本域无关——收域只改标签。
- **不承担业务断言**：本域没有同名业务套件该测的东西；它的存在由 K38 台账（`contracts.json`）＋ 依赖图 ＋ 本域这套结构断言守。

**为什么要收**（2026-11-10 01:39 主人裁决 C2）：这 3 件原本各挂在一个业务域名下，导致「读它」在 Q2 判定里被算成跨域裸读。但它们不是某域的实现细节，是公共状态机/公共样式 ⇒ 挂在业务域上本身就是账务错。

**收域的代价（实测，必须一起读）**：`five-tweaks` 因为 `player-shared` 成为它的第二个目标域，裸读集中度 67%→50%，从「组合测试」档掉进「串种」。**收共享域只让归属变诚实，不会让 Q2 分母变小**；原稿写「裸读会自然消失」是错的，已订正。

**空态文案**：`player.none`／`player.shared.miss`／`player.readers.thin` 三条。
