/* 旧入口兼容。正式入口使用 TenonRail。 */
'use strict';
const takeover = require('./tenonrail-takeover.cjs');
if (require.main === module) takeover.main();
module.exports = takeover;
