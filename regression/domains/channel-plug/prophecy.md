# 支付与安装插座

个人分发包仍走蓝兔和自动安装。页面只调用插座。蓝兔坏了只改蓝兔插头，安装坏了只改安装插头。

套件 `regression/local/channel-plug.cjs` 用 `readFileSync` 读购买和安装的活路文件。没有插座时，提交仍是 `form.submit(`，下载仍是 `openExternalUrl(`。有了插座时，必须先问插座，入账文件不准再出现 `ltzf.cn`。

方案：`docs/鲁班锁-支付与安装插座实施方案.md`。
