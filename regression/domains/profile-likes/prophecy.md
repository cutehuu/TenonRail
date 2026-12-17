# 域架子 · 设置播放喜欢池

**产品域 id:** `profile`（path-map）  
**本目录:** 方案质检，不是第 29 个产品域。

合格：

- 刀 A 后：`#btn-settings-playback` 在 `#btn-settings-notify` 下一行；点开 `#profile-playback-overlay` 标题「播放」；内有「我的喜欢」。
- 刀 C：体裁与古籍同名只留体裁（诗经）。
- 刀 C：作者/合集与体裁同名也只留体裁。
- 刀 C：我的喜欢仅站长管理员可见。
- 类型（首页类型栏）写入 `dim=type`：`yp.REC*` 对 `tuijian.zhiding`，键 `t:{id}` 或对不上时 `r:{名}`。不是 `cid`（体裁），不是 `sid`（合集）。
- 未登录 / 空池：人看见「还没有喜欢数据」。REC 空不加类型行。
- PHP 已在 `DEPLOY_FILES`，remote 冒烟不是 nginx HTML 404。
