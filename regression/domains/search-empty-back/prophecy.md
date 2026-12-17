# search-empty-back

搜索返回钮被 `back.hidden = true` 并且左槽整段 `display: none`。落地失败、空的随便听听、空分类用藏起代替空文案。原文队列读的是作品 `state.items`。点目录 `switchTab('home')` 后 `discard` 不跑 `leaveSearchPage`。上一请求还在飞时直接返回，不写字。

两端同一套 `searchPage.js`。右槽夜间和消息铃仍藏。

空文案：搜索失败：网络错误。没有作品。没有找到相关结果。

未开刀。套件先锁目标赋值，并确认现网旧赋值还在。
