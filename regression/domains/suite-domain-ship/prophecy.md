# 过程架子 · 发版按域过滤套件

**id:** 挂在 `qa-process`，不另开产品域。

未开刀：`regression/run.cjs` 的 `main` 仍 `MODES.local.concat(loadLockSuites())`。`selectShipSuites` 只给套件 vm。

开工后：发版 `qa_local` 把本次改动文件交给 `selectShipSuites`。改动名单空、套件没标域、`always === true` 都留下。没对上的域跳过。

网页枝 / App 枝：同一套，路径是 `regression/run.cjs` `main`。不改界面。
