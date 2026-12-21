/* 旧入口兼容。唯一实现在 scripts/tenonrail-takeover.cjs。 */
'use strict';
const takeover = require('../tenonrail-takeover.cjs');
if (require.main === module) takeover.main();
module.exports = takeover;
