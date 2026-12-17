'use strict';
/**
 * 入库机 · 施工口跳过闸（--skip-verify 须 env 双钥匙）
 */
const SKIP_VERIFY_ENV = 'TENONRAIL_SEAL_SKIP_VERIFY';

function skipVerifyRequested(argv) {
  return (argv || []).indexOf('--skip-verify') >= 0;
}

function skipVerifyEnvOk(env) {
  const e = env || process.env;
  return String(e[SKIP_VERIFY_ENV] || '') === '1';
}

/**
 * @param {string[]} argv
 * @param {object} [env]
 * @returns {{ skip: boolean, reject: boolean, lines: string[] }}
 */
function resolveSkipVerify(argv, env) {
  const lines = [];
  if (!skipVerifyRequested(argv)) {
    return { skip: false, reject: false, lines: lines };
  }
  if (!skipVerifyEnvOk(env)) {
    lines.push('[FAIL] --skip-verify 须环境变量 ' + SKIP_VERIFY_ENV + '=1（禁止裸跳过施工口）');
    return { skip: false, reject: true, lines: lines };
  }
  lines.push('[warn] 已跳过施工口（' + SKIP_VERIFY_ENV + '=1）');
  return { skip: true, reject: false, lines: lines };
}

module.exports = {
  SKIP_VERIFY_ENV: SKIP_VERIFY_ENV,
  skipVerifyRequested: skipVerifyRequested,
  skipVerifyEnvOk: skipVerifyEnvOk,
  resolveSkipVerify: resolveSkipVerify,
};