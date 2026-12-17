'use strict';
/**
 * 入库机 · 指路（只读 JSON，不 git、不 apply）
 */
const path = require('path');
const SEAL_HANDBOOK = 'docs/鲁班锁-入库机技术手册-2026-11-24.md';

function sealRoadLines() {
  return [
    '正路：先 node scripts/tenonrail-seal-machine.cjs --status（idle 且无 index.lock）',
    '第二拍：--plan 或 --scan 看清桶（block-deliver / 产品件须 --file= 点名）',
    '预演：--apply --dry-run（零批 exit 2，含「无可 apply 批次」）',
    '临窗台账/手册：tenonrail-seal-commit --intent=explicit --apply --file=…（勿 --text=入库 背锅整套）',
    '仅台账+文档：--apply --only=ledger,machine-doc（跳过 machine-code verify）',
    '拆笔：未改 seal-machine-plan/入口脚本时勿把它塞进同一笔（含它 verify≈4 分钟）',
    '暂存面：混了别窗 git add → 预检秒红；git restore --staged . 或 --reuse-staged 集合逐字一致',
    '脏件多：tenonrail-git-hygiene --fix-phantom；全量慢时用 --plan --scope=staged 或 --file= 短路径',
    '收工自动提交（主力）：--close-work --file=<本轮你改的件> [--file=...] [--message=标题] --apply——显式点名才准 apply；未点名只出候选、不提交。人喊「提交」只作兜底',
    '全量自动桶：--text=入库　或　--apply [--only=ledger,machine-doc,machine-code]',
    '点名实入（快）：node scripts/tenonrail-seal-commit.cjs --intent=explicit --apply --file=…',
    '半成功续跑：看 stdout「半成功」与 --only= 续跑；死循环 exit 7 → loop-guard --reset',
    '发版收口：--intent=ship [--apply]（发版在跑时全量 auto 拒，可 --concurrent 或点名）',
  ];
}

function usageArray() {
  return [
    'node scripts/tenonrail-seal-machine.cjs --guide [--help] [--topic=all|road|scene]',
    'node scripts/tenonrail-seal-machine.cjs --status',
    'node scripts/tenonrail-seal-machine.cjs --scan | --plan [--json] [--scope=staged]',
    'node scripts/tenonrail-seal-machine.cjs --text=入库（对话「入库」召唤）',
    'node scripts/tenonrail-seal-machine.cjs --close-work --file=<件> [--file=...] [--since=<ISO>] [--message=<标题>] [--apply]  收工自动提交：显式点名才准 apply；未点名+--since 只出候选',
    'node scripts/tenonrail-seal-machine.cjs --apply [--dry-run] [--only=…] [--max-batches=N] [--concurrent] [--skip-verify]',
    'node scripts/tenonrail-seal-machine.cjs --file=路径 --apply [--allow-doc] [--reuse-staged]',
    'node scripts/tenonrail-seal-machine.cjs --intent=ship|cut|write [--plan=稿] [--apply|--dry-run]',
    'node scripts/tenonrail-seal-commit.cjs --intent=explicit --apply --file=…（点名内核，推荐 Agent 单笔）',
    'node scripts/tenonrail-seal-machine.cjs --self-check',
  ];
}

function sceneTable() {
  return [
    { id: 'auto', trigger: '入库 / 都提交 / --text=入库', cmd: 'tenonrail-seal-machine --text=入库', note: 'ledger→doc→code 分批；非 auto 桶不 silent 跳过' },
    { id: 'explicit', trigger: '--file= + --apply', cmd: 'tenonrail-seal-machine 或 tenonrail-seal-commit', note: '暂存面已有点名件时加 --reuse-staged' },
    { id: 'ship', trigger: '发版收口', cmd: '--intent=ship', note: '内核 tenonrail-release-commit' },
    { id: 'cut-write', trigger: '落刀/写稿交付', cmd: '--intent=cut|write --plan=稿', note: '权威在 tenonrail-plan-commit' },
  ];
}

function buildGuidePayload(topic) {
  const t = String(topic || 'all');
  const payload = {
    title: '鲁班锁 · 入库机',
    handbook: SEAL_HANDBOOK,
    command: '--guide',
    topic: t,
    verdict: 'usage-guide',
    road: sealRoadLines(),
    usage: usageArray(),
    scenes: sceneTable(),
    notice: '无参不 apply；召唤用 --text=入库。AGENTS.md / .cursor/rules 走 edit-tail --flush，不能 explicit --file=（block-unknown）。auto 实入前暂存面须空或走 seal-commit --reuse-staged。',
  };
  if (t === 'road') delete payload.scenes;
  if (t === 'scene') {
    delete payload.road;
    delete payload.usage;
  }
  return payload;
}

module.exports = {
  sealRoadLines: sealRoadLines,
  usageArray: usageArray,
  buildGuidePayload: buildGuidePayload,
};