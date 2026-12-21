/**
 * 接管机兼容入口（2026-12-20 单接管机合一）。
 * 唯一实现在 scripts/tenonrail-takeover.cjs：查询、接管、取消、发布包流程命令全在那台。
 * 本件只做转发，不再维护第二套状态机逻辑。
 */
'use strict';
const takeover = require('../tenonrail-takeover.cjs');
if (require.main === module) takeover.main();
module.exports = takeover;
