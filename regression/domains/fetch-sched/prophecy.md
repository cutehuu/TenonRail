# fetch-sched

全站一个准入器，在飞最多 4。`start` 在准入后才调用。`release(scope)` 只取消该 scope 的优先级 0。动态 `list` 不再每行三条相关子查询。

未开刀。产品仍是 `tenonrailFetchLane.js` 的 `dropUnsent`。套件 `regression/local/fetch-sched.cjs` 现在只锁方案原文，刀 A 再把 `fetch-lane.cjs` 改成禁止 `dropUnsent`。
