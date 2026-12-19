'use strict';
/**
 * 代理窗宿主适配器。会话加载、技能目录和原会话回读在 scripts/lib/tenonrail-grok-build.cjs。
 */
const api = require('../scripts/lib/tenonrail-grok-build.cjs');
if (require.main === module) api.main();
module.exports = api;
