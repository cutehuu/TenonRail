#!/usr/bin/env node
'use strict';
/**
 * 进化机 P1 · 六步起草骨架（2026-11-25e）
 *
 * 边界（2026-11-26 主人裁决"进化机从来不需要自己写稿"；进化机手册 §4）：
 *   - 接审查复核 CONFIRMED 的**产品件**信号；只产出「六步记录 + 提案草案文本 + 验收命令清单」只读文本，**进化机不自己起稿（不落盘 seed）、不落产品、不落刀、不 commit**；
 *   - ③起草 = 产**提案草案文本**（根因＋修复 diff＋自检用例，stdout 只读，不真起稿）；
 *   - ④落刀 / ⑤验收 = 给可执行命令清单，人点头后由**写稿机 --seed 真写稿、落刀机 --apply 真落刀**——真稿出自写稿机；
 *   - ⑥收口 = before/after SHA 入事件账（由进化机入口写，本 lib 纯函数只算不写）。
 *   机器件不进本链——走 --heal 复用 self-heal 直接修，不写稿。旧口径"进化机自己写稿"作废。
 *
 * 输入：审查机复核 CONFIRMED 信号（machine=audit, kind/target/text/how）。
 * 反自激：同一 fingerprint 已 settle/healed 就不再产提案（调用方用 seenHealed 判）。
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

/** 产品件判定：只有这些落点才走进化机起草（机器件走审查机自修） */
function isProductFile(rel) {
  const t = norm(rel);
  return /^(content|api|includes|mobile|pay|download|share|legal)\//.test(t)
    || /\.(php|java|css)$/.test(t);
}

/** 稳定指纹：machine + kind + target + 文本前 96（与 work-report.signalKey 同思路） */
function fingerprint(sig) {
  const s = sig || {};
  return [String(s.machine || ''), String(s.kind || ''), norm(s.target),
    String(s.text || '').slice(0, 96)].join('|');
}

/** ①捕获 + ②分诊：从一条审查信号建六步骨架。
 *  zone 由 triage 决定（绿/灰/红）；非绿一律标 needsNod=true（待人点头）。 */
function buildPlan(sig, opts) {
  const o = opts || {};
  const s = sig || {};
  const target = norm(s.target);
  const fp = fingerprint(s);
  const zone = String(s.zone || o.zone || 'gray');
  const text = String(s.text || '');
  const how = String(s.how || '');
  const isProduct = isProductFile(target);
  /* 断点⑤修正：settle 必须写审查机状态账认的指纹（id@target），不是进化机事件账指纹。
     从信号 text '[审查机] ID：…' 提取 id；提取不到就留空，收口命令提示人补。 */
  const idm = text.match(/\[审查机\]\s*([A-Z0-9-]+)\s*[：:]/);
  const auditFp = idm ? String(idm[1]) + '@' + target : '';
  const steps = [];
  steps.push({ n: 1, name: '捕获', status: 'done',
    detail: '审查机复核 CONFIRMED 信号入案：' + fp });
  steps.push({ n: 2, name: '分诊', status: 'done',
    detail: 'zone=' + zone + '；产品件=' + (isProduct ? '是' : '否') + (zone !== 'green' ? '；待主人点头' : '') });
  steps.push({ n: 3, name: '起草', status: 'ready',
    detail: '快稿提案：根因=' + text + '；自检用例=' + (how || '按 verify 命令') });
  steps.push({ n: 4, name: '落刀', status: 'pending',
    detail: 'node scripts/tenonrail-kickoff-cut.cjs <快稿>（记账 machine-heal，非 hand）；人点头后才跑' });
  steps.push({ n: 5, name: '验收', status: 'pending',
    detail: '变异自证四步 + 影响子集 + 自检面（见 mutationSteps）' });
  steps.push({ n: 6, name: '收口', status: 'pending',
    detail: 'before/after SHA + 六步记录入事件账；settle 回写状态账（流程一环，不是可选）：'
      + 'node scripts/tenonrail-audit-machine.cjs --settle=' + (auditFp || '<审查发现id@' + target + '>')
      + ' --by=进化机落刀' });
  /* 产品件 P1 一律待人点头：进化机只产稿、不自己落刀（手册 §3.2/§4 + 分工方案拍板点）。
     绿区快修是「修红器已有 handler 的账本动作」，不是「机器自己起草落刀」，两者别混。 */
  const needsNod = true;
  return {
    fingerprint: fp, auditFp: auditFp, target: target, zone: zone, isProduct: isProduct,
    needsNod: needsNod, steps: steps,
    planPath: 'docs/wip/_drafts/进化快稿-' + fp.replace(/[^\w\u4e00-\u9fa5-]/g, '_').slice(0, 60) + '-' + String(o.date || '2026-11-25') + '.md',
    sourceSignal: { machine: s.machine || 'audit', kind: s.kind || '', text: text, how: how },
  };
}

/** ⑤ 变异自证四步：可执行清单（真注入在落刀后的临时树跑，本函数只出步骤不执行） */
function mutationSteps(plan, opts) {
  const p = plan || {};
  return [
    { n: 1, name: '反向注入', cmd: '在临时树重引入同类故障 → 跑自检用例，确认当场变红',
      expect: 'red', target: p.target },
    { n: 2, name: '正向恢复', cmd: '应用修复后同一用例重跑 → 转绿',
      expect: 'green', target: p.target },
    { n: 3, name: '判据未动', cmd: 'git diff --name-only <before> <after> -- regression/ content/version-lists/ docs/鲁班锁-*手册*',
      expect: 'empty', target: '判据/契约/基线 SHA 字节相同，变了即涂绿撤销' },
    { n: 4, name: '反自激', cmd: '同一指纹只自愈一次；第 2 次复发即熔断转人',
      expect: 'once', target: p.fingerprint },
  ];
}

/** 熔断：任一步红停在该步，不往下推不涂绿 */
function gate(plan, stepN, status) {
  const p = plan || {};
  const s = (p.steps || []).filter(function (x) { return x.n === Number(stepN); })[0];
  if (!s) return { ok: false, why: '无第 ' + stepN + ' 步' };
  return status === 'red'
    ? { ok: false, stoppedAt: s.n, name: s.name, why: '第 ' + s.n + ' 步红，停在' + s.name + '，不往下推不涂绿' }
    : { ok: true, next: s.n + 1 <= 6 ? s.n + 1 : 6 };
}

/** 快稿提案正文（交写稿机 seed 的正文草案；不含状态行，避免相位误判） */
function draftBody(plan) {
  const p = plan || {};
  return [
    '# ' + (p.target || '进化快稿') + ' 修复提案',
    '',
    '- 指纹：' + (p.fingerprint || ''),
    '- 落点：' + (p.target || '') + '（' + (p.isProduct ? '产品件' : '机器件') + '）',
    '- 分区：' + (p.zone || '') + (p.needsNod ? '；**待人点头**' : ''),
    '',
    '## 根因',
    (p.sourceSignal && p.sourceSignal.text) || '(待补)',
    '',
    '## 修复 diff',
    '```diff',
    '--- a/' + (p.target || ''),
    '+++ b/' + (p.target || ''),
    '@@ @@',
    '…待施工时填（由审查机复核证据与处方生成）…',
    '```',
    '',
    '## 自检用例',
    (p.sourceSignal && p.sourceSignal.how) || 'node scripts/tenonrail-evolution-machine.cjs --self-check',
    '',
    '## 六步记录',
  ].concat((p.steps || []).map(function (s) {
    return s.n + '. ' + s.name + '[' + s.status + '] ' + s.detail;
  })).concat(['', '## 变异自证四步（落刀后执行）'])
    .concat(mutationSteps(p).map(function (m) { return m.n + '. ' + m.name + '：' + m.cmd + '（期望 ' + m.expect + '）'; }))
    .concat(['', '## 收口 settle（断点⑤：落刀后必做，流程一环不是可选）',
      'node scripts/tenonrail-audit-machine.cjs --settle=' + String(p.auditFp || '<审查发现id@' + String(p.target || '') + '>') + ' --by=进化机落刀',
      '不 settle ⇒ 下次审查重报同一洞，闭环断在最后一厘米。'])
    .join('\n') + '\n';
}

module.exports = {
  ROOT: ROOT, isProductFile: isProductFile, fingerprint: fingerprint,
  buildPlan: buildPlan, mutationSteps: mutationSteps, gate: gate, draftBody: draftBody,
};
