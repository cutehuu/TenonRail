# 域 · 会员购买

**id:** `vip-pay`

刀 F：`paint` 上报 `pay.vip-intro` 含 empty；拉架失败 reason=fetch。不改支付通道。网页与 App 同一 JS。

## 免费版剥离（已开刀 · hold-ship / channel-sticky）

域套件：`regression/local/vip-pay-free-strip.cjs`（挂 `regression/run.cjs` local）。

正锁要点：`listingPack` 含 `ship:listing-free` / `ship:listing-paid` / `channel-sticky` / `no-invite` / `no-vip-mark` / `premium-for-all` / `no-forever-feat`；`vm` 跑 `listingLevelPaint`；穷扫 CORE∪PAY；活路 `SdyVipGate` / `vipPayCall`；`DEPLOY_FILES` 含 `tenonrail_listing_free.php` / `listing_refuse.php` / `listing_free.flag`。

死角锁（§4.2-238）：`canExportDoc` 认 `SdyVipGate.current` 缺失；`btn-generate-redeem`/`btn-invitees` 近窗须 `$tenonrailListingFree`；`momentsModule` 等级认闸；日常 orchestrator 禁止自动跑 `ship-listing-mode`。

发版约定：切换一次粘住，直到下次「发免费版/发付费版」。方案：`docs/鲁班锁-免费版剥离付费实施方案.md`。
