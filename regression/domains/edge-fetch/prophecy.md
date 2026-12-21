# edge-fetch

听时上报的主人是 `content/js/tenonrailAudioAccess.js` 的 `fetchJson`。它必须把 `options.method` 和 `options.body` 交给 `SdyAbortFetch.run`。

`SdyAbortFetch.run` 在 method 缺失时保持 GET。`content/js/content-app.js` 的 `fetchJson(url)` 只服务目录 GET。

`api/report_listen.php` 非 POST 回 405。

合格：关页听满 1 秒发出 POST。失败时秒数加回，extra 能看到 http。不满 1 秒没有这条请求。
