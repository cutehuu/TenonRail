# 过程架子 · 回归套件贴标签

**id:** 挂在 `qa-process`，不另开产品域。

未开刀：`regression/run.cjs` 的 `main` 仍直接 `selectShipSuites(MODES.local.concat(loadLockSuites()), …)`，套件对象无标签。

开工后：先 `applySuiteLabels` 再 `selectShipSuites`。标签在 `regression/suite-labels.json`。冻结六套故意不贴，靠没标域仍跑。

网页枝 / App 枝：同一套，路径是 `regression/run.cjs` `main`。不改界面。
