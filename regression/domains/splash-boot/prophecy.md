# 域 · 开屏冷启动

**id:** `splash-boot`

`docs/鲁班锁-荣耀冷启开屏与播放铁证实施方案.md` 刀 S/H：开屏 `isHomeChromeReady` 认 `homeGridLaidOut` **或** `loadRecommend` 结算；禁止 `recSettled=0` 提前 hide。

空网格人看见「暂无带字幕的作品」。

合格：`regression/local/honor-cold-iron.cjs`。

网页枝 / App 枝：首页 fetch 同一 `homeShell.js`；App 另有壳 `SplashScreen` + `scheduleHideSplashWhenHomeReady`。

本域还没有结算探针 仅指未挂 recSettled 之前；护照不算填满。
