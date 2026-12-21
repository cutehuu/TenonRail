'use strict';
// 同一套件内的框架用例始终执行。仅在原项目契约或显式登记时加载产品实物。
// 目录同名不能决定归属，错误项目名和损坏的登记继续由正式入口拒绝。
function productCases(suite) {
  const policy = require('../../scripts/tenonrail-red-verify.cjs');
  const active = policy.applicableProductInputs();
  if (!active.size && (process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT)) {
    throw Error('冻结产品验收缺登记，拒绝用空仓结果代替');
  }
  return active.has(suite) || policy.productInputs.every(name => active.has(name));
}

module.exports = {productCases};
