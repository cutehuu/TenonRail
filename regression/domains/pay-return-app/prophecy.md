# 随机页上移与支付回 App

网页随机页唱片高度是 `--fp-vinyl`，字幕可折行。App `pinVinyl` 仍把唱片盒子写成边长再加上下各 40dp，字幕 `maxLines="4"`。

App 内支付的 `return_url` 是公开站 `pay/pay-return.php`。App 发起时要带 `?back=app`，回跳页打开 `tenonrail://vip`，落到会员购买页。浏览器支付仍回个人中心网页。

空态原文见 `contracts.json`。
