'use strict';

/**
 * 鲁班锁 · 交付门（写稿机器 A 层第七零件，2026-11-16o）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §3
 * 「六项全绿，才允许 `--deliver` 把稿交给交付闸」。
 *
 * 分工：本件只放**不 spawn 的判定**；跑 `--check` 的薄层留主件
 * （`scripts/lib/tenonrail-draft-machine.cjs` 的 `checkSix()`），CLI 只做参数与输出。
 * 这样自检能喂假读数做反证，判定不藏在一次 spawn 里。
 *
 * ★ 零新判据：交付门不复制六项任何一条，只读 `--check` 已经给过的读数（§4.2-634）。
 * ★ 独立存在的理由：「绿」只是**必要条件**。六项全绿但凭据取不全
 *   （`planVer`／`head`／`slotsVersion`／六项读数缺任一）照样不许交付，退 3 取证不足。
 *   若不做这一层，下游只能自己看退出码，而退出码正是 `--check` 撞过的坑——
 *   `tenonrail-plan-cut.cjs --check` 对未开刀稿打印 `[用法]` 却退 0（§4.2-749 同族）。
 */

// 交付凭据：缺任一即「绿但不可交」
const REQUIRED_ARTIFACTS = ['plan', 'planVer', 'head', 'slotsVersion'];
const freezeSt = require('./tenonrail-draft-freeze-state.cjs');

/** A-3：有 plan-freeze.lock 时核冻结哈希与 slotsVersion 同属一次派生。 */
function freezeCredentialBlock(check, opts) {
  const o = opts || {};
  const fr = freezeSt.freezeCredentialGate(check, o.freezeCtx);
  if (!fr.ok) {
    return {
      blockedBy: ['冻结凭据：' + fr.reason],
      freeze: fr,
    };
  }
  return { blockedBy: [], freeze: fr };
}

/**
 * 凭据齐不齐（纯函数）。
 * `planVer` 这类字段取不到时，上游写的是 `NA(稿头未写文档版本)`，故 /^NA\(/ 也算缺。
 */
function missingArtifacts(chk) {
  const miss = [];
  const src = chk || {};
  REQUIRED_ARTIFACTS.forEach(function (k) {
    const v = src[k];
    if (typeof v !== 'string' || !v.trim() || /^NA\(/.test(v.trim())) miss.push(k);
  });
  const items = Array.isArray(src.items) ? src.items : [];
  if (!items.length) {
    miss.push('items（六项读数）');
  } else if (items.some(function (i) { return !i || typeof i.exit !== 'number'; })) {
    miss.push('items.exit（有项没给退出码）');
  }
  return miss;
}

/**
 * 交付门（纯函数，自检喂假读数反证）。
 * 优先级：缺读数(3) → 非绿透传（4/3/2/1 照搬）→ 绿但凭据不全(3) → 可交付(0)。
 *
 * ★ 非绿一律透传、不改写成别的码：把「状态槽未满足」写成交付失败，会让人去
 *   改判据放行（手册 §3 退码表末行：4 不属任何机器的红）。
 * ★ `sixGreen !== true` 也算非绿：只给 `exitCode:0` 却不给 `sixGreen` 的精简读数
 *   不许过门——反锁「绿」这个词被下游自行解释。
 */
function deliverGate(check, opts) {
  const o = opts || {};
  const plan = String((check && check.plan) || o.plan || '');

  if (!check || typeof check !== 'object' || !Array.isArray(check.items)) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: ['缺 --check 读数：本门只转调、不自己判六项'], artifacts: [],
    };
  }

  /* 状态槽 4：产品面有未入库改动时，只有**与本刀重合**才停（2026-11-23 主人令：
     别窗占 A 件、本草只动 B 件，不重合就该能交）。 */
  if (check.treeClean === false) {
    const lane = (function () {
      try { return require('../tenonrail-product-lane.cjs').overlapForDraft(plan); } catch (e) { return null; }
    })();
    if (!lane || lane.block || lane.scopeUnknownRisk) {
      return {
        deliverable: false, exitCode: 4, verdict: 'state-hold', plan: plan,
        blockedBy: ['C 层状态槽：产品面有未入库改动' + (lane && lane.overlap.length
          ? '，且与本刀重合：' + lane.overlap.join('、')
          : '；本刀清单未知，无法证明不重合——先写清单或等占用面清空')],
        artifacts: [],
      };
    }
    console.log('[deliver] 产品面有别窗脏件 ' + lane.occupied.length + ' 件，与本刀不重合，继续交付');
  }

  if (check.exitCode !== 0) {
    const blocked = [];
    const structural = String(check.structural || '');
    // 未开刀稿跑 plan-cut 必然打一行 `[用法] 文首不是已开刀`，plan-cut 自身退 0、
    // 行号无漂移、执行漏未红——它不是独立的红，是 not-opened 的伴生症状。
    // 并列写进 blockedBy 会把人骗去查一个全绿的件（§4.2-742 同型：拦是拦住了，理由错）。
    const notOpened = /not-opened/.test(structural);
    if (structural) blocked.push('structural：' + structural);
    (check.gaps || []).forEach(function (g) {
      const cutUsage = notOpened && /^plan-cut：用法红/.test(String(g));
      blocked.push(cutUsage
        ? 'gaps（未开刀稿必然出现，非独立红；plan-cut 本身退 0、行号无漂移、执行漏未红）：' + g
        : 'gaps：' + g);
    });
    if (!blocked.length) blocked.push('verdict：' + (check.verdict || '未知'));
    return {
      deliverable: false, exitCode: Number(check.exitCode) || 1,
      verdict: check.verdict || 'six-red', plan: plan, blockedBy: blocked, artifacts: [],
    };
  }

  // 退出码 0 却说不出「六项绿」＝读数自相矛盾，属取证不足，不属六项红。
  if (check.sixGreen !== true) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: ['读数自相矛盾：退出码 0 但 sixGreen 不为 true，不据此交付'], artifacts: [],
    };
  }

  const miss = missingArtifacts(check);
  if (miss.length) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: miss.map(function (m) { return '凭据缺：' + m + '（六项全绿不等于凭据齐）'; }),
      artifacts: [],
    };
  }

  const fz = freezeCredentialBlock(check, o);
  if (fz.blockedBy.length) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: fz.blockedBy, artifacts: [],
    };
  }

  const arts = artifactsOf(check, plan, fz.freeze);
  return {
    deliverable: true, exitCode: 0, verdict: 'deliverable', plan: plan, blockedBy: [],
    artifacts: arts,
    freezeSha256: fz.freeze && fz.freeze.freezeSha256,
    freezeLock: fz.freeze && fz.freeze.freezeLock,
    freezeBlob: fz.freeze && fz.freeze.freezeBlob,
  };
}

function artifactsOf(check, plan, freezeInfo) {
  const src = check || {};
  const out = [
    { kind: 'draft', path: plan },
    {
      kind: 'readings',
      items: (src.items || []).map(function (i) {
        return { id: i.id, exit: i.exit, failCount: i.failCount };
      }),
    },
    { kind: 'stamp', planVer: src.planVer, slotsVersion: src.slotsVersion, head: src.head },
  ];
  const fr = freezeInfo || {};
  if (fr.freezeSha256) {
    out.push({
      kind: 'freeze',
      sha256: fr.freezeSha256,
      lock: fr.freezeLock || '',
      blob: fr.freezeBlob || '',
      slotsVersionLock: fr.slotsVersionLock || '',
    });
  }
  return out;
}

/**
 * 写完门（2026-11-20 终点强制）。
 *
 * 病：未开刀稿跑 plan-cut 结构性退 4，--deliver 永远不绿，人就跳过它口头说「写好了」。
 * 法：未开刀不走 cut 交付门。写完 = checkWriteDraft.ok（落刀正文可拆步＋清单＋活路标改＋逻辑链）
 *     ＋ 凭据齐 ＋ 树净。绿了才准盖「写作成稿：齐」。已开刀仍走 deliverGate。
 */
function writeCompleteGate(check, draft, opts) {
  const o = opts || {};
  const plan = String((check && check.plan) || '');
  if (!check || typeof check !== 'object' || !Array.isArray(check.items)) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: ['缺 --check 读数：写完门不自己判六项'], artifacts: [], phase: 'write'
    };
  }
  if (check.opened) {
    return {
      deliverable: false, exitCode: 3, verdict: 'not-write-phase', plan: plan,
      blockedBy: ['已开刀走 cut 交付门，不走写完门'], artifacts: [], phase: 'write'
    };
  }
  if (check.treeClean === false) {
    const lane2 = (function () {
      try { return require('../tenonrail-product-lane.cjs').overlapForDraft(plan); } catch (e) { return null; }
    })();
    if (!lane2 || lane2.block || lane2.scopeUnknownRisk) {
      return {
        deliverable: false, exitCode: 4, verdict: 'state-hold', plan: plan,
        blockedBy: ['C 层状态槽：产品面有未入库改动' + (lane2 && lane2.overlap.length
          ? '，且与本刀重合：' + lane2.overlap.join('、')
          : '；本刀清单未知，无法证明不重合——先写清单或等占用面清空')],
        artifacts: [], phase: 'write'
      };
    }
    console.log('[deliver] 产品面有别窗脏件 ' + lane2.occupied.length + ' 件，与本刀不重合，继续');
  }
  const missDraft = (draft && Array.isArray(draft.missing)) ? draft.missing : ['checkWriteDraft 未过'];
  /* 2026-11-23（进化机接手）：取证件不进双门（规范 §4.2-724）——它的「写完整」是四节有料
     （三态表／判据去向／未达终点／现网缺口清单），不是落刀正文／产品清单／活路。
     原来写完门只认 checkWriteDraft，于是两份真取证件（下载通道核查、付费开关）永远停在
     「写未完：小改须有可拆的落刀正文…」——--evidence 已经绿了也交不了，只能人工补。
     这里按档分流：取证件 → deepRoot.checkEvidence；其余照旧。 */
  let evidenceFails = null;
  let intentFailure = '';
  try {
    const fs2 = require('fs');
    const path2 = require('path');
    const root2 = path2.resolve(__dirname, '..', '..');
    const absPlan = path2.isAbsolute(plan) ? plan : path2.join(root2, plan);
    const src = fs2.readFileSync(absPlan, 'utf8');
    if (/^档：取证件/m.test(src) || /^体裁：取证件/m.test(src)) {
      evidenceFails = require('./tenonrail-plan-deep-root.cjs').checkEvidence(src);
    } else if (draft?.ok) {
      // 写完后到签收前稿可能变化。断开正式检查、冒用旧读数均不能得到交付戳。
      const map=require('../tenonrail-intent-map.cjs');
      const current=map.assess(src,undefined,plan);
      if (!current?.ok || !current.checked || !draft.intent?.checked || !draft.intent.ok ||
          current.sha256!==draft.intent.sha256 || current.version!==draft.intent.version)
        intentFailure=current?.missing?.join('、') || '原话对照未执行或稿面已经改变';
    }
  } catch (eEv) {
    if (o.plan || draft?.intent || /^docs\/wip\/_drafts\//.test(plan)) intentFailure='原话对照不可回读 '+eEv.message;
  }
  if (intentFailure) return {deliverable:false,exitCode:1,verdict:'write-incomplete',plan,
    blockedBy:['写未完：'+intentFailure],artifacts:[],phase:'write'};
  if (evidenceFails && evidenceFails.length) {
    return {
      deliverable: false, exitCode: 1, verdict: 'write-incomplete', plan: plan,
      blockedBy: evidenceFails.map(function (m) { return '写未完（取证件）：' + m; }),
      artifacts: [], phase: 'write'
    };
  }
  if (!evidenceFails && (!draft || draft.ok !== true)) {
    return {
      deliverable: false, exitCode: 1, verdict: 'write-incomplete', plan: plan,
      blockedBy: missDraft.map(function (m) { return '写未完：' + m; }),
      artifacts: [], phase: 'write'
    };
  }
  const miss = missingArtifacts(check);
  if (miss.length) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: miss.map(function (m) { return '凭据缺：' + m + '（写完不等于凭据齐）'; }),
      artifacts: [], phase: 'write'
    };
  }
  const fz = freezeCredentialBlock(check, o);
  if (fz.blockedBy.length) {
    return {
      deliverable: false, exitCode: 3, verdict: 'evidence-hold', plan: plan,
      blockedBy: fz.blockedBy, artifacts: [], phase: 'write'
    };
  }
  return {
    deliverable: true, exitCode: 0, verdict: 'write-complete', plan: plan, intent:draft?.intent,
    blockedBy: [], artifacts: artifactsOf(check, plan, fz.freeze), phase: 'write',
    freezeSha256: fz.freeze && fz.freeze.freezeSha256,
    freezeLock: fz.freeze && fz.freeze.freezeLock,
    freezeBlob: fz.freeze && fz.freeze.freezeBlob,
  };
}

module.exports = {
  REQUIRED_ARTIFACTS: REQUIRED_ARTIFACTS,
  missingArtifacts: missingArtifacts,
  deliverGate: deliverGate,
  writeCompleteGate: writeCompleteGate,
  artifactsOf: artifactsOf,
};
