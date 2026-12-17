# page-live-direct

焦点页 JSON 不进 `MAX=4`。`isLive`：pri≥2 或（pri≥1 且 scope 等于 focus）。发现冷启动不直通。未点开的目录不预取。推荐横条 `then` 串行，idle 无则 `setTimeout`。Direct `abortScope` 不经 `shouldRelease`。`start(signal)` 进 `SdyAbortFetch.run`。点播仍直取。空文案沿用行为表。
