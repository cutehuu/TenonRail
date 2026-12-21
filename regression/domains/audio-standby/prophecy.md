# 双引擎 standby

未开刀。迷你条在播时随机曲进第二只静音引擎；同一条队列的下一首仍是正在播那只的 addNext。

套件 `regression/local/audio-standby.cjs` 现在锁决策函数和现网「在播就 return」。开工当轮再把现网锁改成 warmOther。
