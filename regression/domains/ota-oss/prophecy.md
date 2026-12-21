# ota-oss

热更：站点 `bundle_base` 永不空、永不改成 OSS；OSS 只是加速。  
空 OTA 目录才允许 zip；zip 失败必须仍 `seedStagingFromBundled`。  
禁止皮肤 `unzipEntries` 解热更包。禁止 zip/目录打进开屏 video1–4/6。  
目录热更超时仍是 20s；zip 枝必须另给更长超时。  
`applyOtaDiskStay` 成功仍 `replace: 0`。

闸门：`regression/local/ota-oss.cjs`（已挂 `run.cjs` local）。  
刀 A：站点 `bundle_base` 仍强制覆盖；OSS PUT 失败字段空；zip 不进 files 清单；禁止 video1–4/6 与 zhuokai 进 zip。  
刀 B：`downloadOneWithVerify` 有 `bundle_base_oss` 先 OSS，非成功再站点；空字段只站点。探测同样先 OSS 再站点。
刀 C：空目录 zip；失败仍 seed。探针分步：`ota.pack.dl`（via=oss|site|ftp，pack=zip|files）、`ota.pack.unzip`、`ota.pack.promote`、`ota.pack.seed`（via=apk）、`ota.boot.reveal`（进程到揭屏 ms）。`ota.oss.zip` 仍有汇总。`ota.install.kind` overlay|wipe|same。
