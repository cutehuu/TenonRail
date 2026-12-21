# play-probe-sign

出声探针纠偏与未签入口。

方案：`docs/鲁班锁-出声探针纠偏与未签入口实施方案.md`

- 预修改：袋 `{token,trackId,mark}`；settle 先比 `trackId===wantId`（`bagGate`===）
- work settle 读袋 mark，禁残差 firstByte、禁只读 `lastAuth.authMs`、禁 `markTokOnly`
- foryou / search 挂 `tenonrailListAttachSignedPlayUrl`（ok 前）
- 不做 Range / setQueue slot / 分片；保持写旗 sync；预修改零产品 diff
