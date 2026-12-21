'use strict';
// 公开版安装所需的断言归属与已验证修法。仅保留规则和方法标识，不携带运行账。
module.exports = {
  "classGuards": {
    "preflight-blockers": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "suite-register-gap": {
      "guard": "regression/local/unregistered-suite-gate.cjs"
    },
    "preflight-old-round": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "virus-clock-lag": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "stale-index-residue": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "heal-loop-exhausted": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "heal-loop-stop": {
      "guard": "regression/local/preflight-blockers.cjs"
    },
    "heart-drift": {
      "guard": "regression/local/heart-drift.cjs"
    },
    "counterproof-callsite-drift": {
      "guard": "regression/counterproof/_int/_quality-artifact-counterproof.cjs"
    },
    "sweep-host-table-drift": {
      "guard": "regression/local/sweep-machine.cjs"
    },
    "probe-env-gate-false-red": {
      "guard": "regression/local/ship-machine.cjs"
    },
    "machine-gate-ratchet-drift": {
      "guard": "regression/local/chain-red-record.cjs"
    },
    "counterproof-env-precondition": {
      "guard": "regression/local/syntax-changed.cjs"
    },
    "red-cause-opaque": {
      "guard": "regression/local/landed-escape.cjs"
    },
    "fix-exhausted": {
      "guard": "regression/local/machine-interlock.cjs"
    },
    "chunk-relocation-stale-order-assert": {
      "guard": "regression/local/ship-spec-lock.cjs"
    },
    "reader-baseline-drift": {
      "guard": "regression/local/n2-route-batch4-2.cjs"
    }
  },
  "byType": {
    "snapshot-untracked-required": {
      "preventKey": "snapshot-untracked-required",
      "methodId": "commit-untracked-required",
      "healOk": true
    },
    "single-writer-e2e": {
      "preventKey": "e2e-git-env-isolate",
      "methodId": "nested-git-env",
      "healOk": true
    }
  }
};
