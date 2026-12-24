'use strict';
/**
 * 鲁班锁零件总册（机器读）：谁提供什么能力、入口命令、挂在哪台机器。
 * 防重造：改需求前先 `node scripts/tenonrail-part-catalog.cjs --match="…"`。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(ROOT, 'regression', 'manifests', 'arch-parts.json');

/** 静态登记 + 可扫描扩展 */
const CORE = [
  { id:'rule-sources',name:'规则来源盘点',kind:'part',machine:'audit',provides:'六类行为规则来源与思考提示精简凭据',entry:'scripts/lib/tenonrail-rule-sources.cjs',triggers:'哪些东西在决定我的行为，规则来源盘点，审查 --rules，改机器件 --rule-report',deps:['tenonrail-review-findings.cjs','tenonrail-machine-edit.cjs'] },
  { id: 'island-build', kind: 'part', machine: 'knife-line', provides: 'Vue 岛 tools→content 构建', entry: 'node scripts/tenonrail-island-build.cjs', triggers: 'plan-cut apply 后稿含 rebuild island', deps: ['tenonrail-island-onboard.cjs'] },
  { id: 'seal-commit', kind: 'part', machine: 'orchestrator', provides: '收口提交门面', entry: 'node scripts/tenonrail-seal-commit.cjs', triggers: 'intent=ship|cut|write', deps: ['tenonrail-commit.cjs', 'tenonrail-release-commit.cjs'] },
  { id: 'ship-snapshot', kind: 'part', machine: 'deploy', provides: '发版窗 startHead 判鲜', entry: 'scripts/lib/tenonrail-ship-snapshot.cjs', triggers: 'deploy-preflight 首步', deps: ['tenonrail-deploy-state.cjs'] },
  { id: 'arch-stop-repair', kind: 'part', machine: 'all', provides: '停—修—再起收工账', entry: 'scripts/lib/tenonrail-arch-stop-repair.cjs', triggers: '写稿/落刀失败尾（发版不适用：11-29 废止停修令，走收齐红→构建前统一修→从头再跑）', deps: ['tenonrail-evolution-machine.cjs'] },
  { id: 'work-report', kind: 'part', machine: 'all', provides: '收工信号分诊', entry: 'scripts/lib/tenonrail-work-report.cjs', triggers: 'kickoff/knife/draft/deploy 结束', deps: [] },
  { id: 'edit-tail', kind: 'part', machine: 'all', provides: '灰区改件尾调度（指路→自证→提交）', entry: 'node scripts/tenonrail-edit-tail.cjs', triggers: '编辑器写入/写者命令成功', deps: ['tenonrail-machine-commit.cjs', 'tenonrail-edit-guard.cjs'] },
  { id: 'island-onboard', kind: 'part', machine: 'ship', provides: '岛六处台账', entry: 'node scripts/tenonrail-island-onboard.cjs', triggers: 'preflight / 建岛后', deps: [] },
  { id: 'island-census', kind: 'part', machine: 'draft', provides: '全站岛数摸底', entry: 'node scripts/tenonrail-island-census.cjs', triggers: '手动', deps: [] },
  { id: 'part-catalog', kind: 'part', machine: 'all', provides: '零件查询防重造', entry: 'node scripts/tenonrail-part-catalog.cjs', triggers: '写稿/落刀/续修前 --match', deps: [] },
  { id: 'post-cut-islands', kind: 'part', machine: 'knife-line', provides: '落刀后建岛钩', entry: 'scripts/lib/tenonrail-post-cut-islands.cjs', triggers: 'tenonrail-plan-cut --apply', deps: ['island-build'] },
  { id: 'knife-tester', kind: 'part', machine: 'kickoff-cut', provides: '落刀末步真跑模拟器+结案台账', entry: 'node scripts/tenonrail-knife-tester.cjs', triggers: 'kickoff-cut 第12步 knife-test', deps: ['tenonrail-emu-gate.cjs', 'tenonrail-repair-draft.cjs'] },
  { id: 'repair-draft', kind: 'part', machine: 'draft', provides: '测试红派生维修稿体裁', entry: 'scripts/lib/tenonrail-repair-draft.cjs', triggers: 'knife-tester spawnRepair', deps: ['tenonrail-draft-machine.cjs'] },
  { id: 'emu-gate', kind: 'part', machine: 'knife-tester', provides: '模拟器回执与设备侧读数', entry: 'node scripts/tenonrail-emu-gate.cjs', triggers: 'knife-test / 稿 金路径', deps: [] },
  { id: 'repair-lane', kind: 'part', machine: 'draft', provides: '体裁维修稿写稿/方案闸专用通道', entry: 'scripts/lib/tenonrail-plan-repair-lane.cjs', triggers: 'checkWriteDraft / plan-gate --check', deps: ['tenonrail-plan-deep-root.cjs'] },
  { id: 'reads-clear', kind: 'part', machine: 'suite', provides: '读集清账机：补实不可证 reads、宽读者标线、失效路径清理', entry: 'node scripts/tenonrail-reads-clear.cjs', triggers: '读集预览走脚本；写回走中控 账本馆 reads-clear --fills|--lines|--stale --apply --exec，前两种须带本项目录制文件和 SHA-256', deps: ['tenonrail-suite-reads.cjs'] },
];

function loadRegistry() {
  const byId = {};
  CORE.forEach(function (p) { byId[p.id] = p; });
  try {
    (JSON.parse(fs.readFileSync(REGISTRY, 'utf8')).parts || []).forEach(function (p) {
      if (p.id==='reads-clear' && p.triggers==='全量 clean 报不可证 / 读集腐化 → --fills|--lines|--stale --apply') {
        p.triggers=byId[p.id].triggers;
      }
      byId[p.id] = p;
    });
  } catch (e) { /* 无册则仅 CORE */ }
  return Object.keys(byId).map(function (k) { return byId[k]; });
}

function mergeScan() {
  const byId = {};
  loadRegistry().forEach(function (p) { byId[p.id] = p; });
  /* 2026-12-03：已登记项 name 若含拉丁字母（判据⑦红），从源码头注重算合规中文名。
     根因：mergeScan 原样保留 loadRegistry 的 name，头注改了也不生效——产生端修，不手改账册。 */
  const parts = Object.keys(byId).map(function (k) {
    const p = byId[k];
    // 旧册把当时的中文品牌存在展示字段里。保留登记的路径、标识和能力说明。
    for (const key of ['name', 'provides']) {
      if (typeof p[key] === 'string') {
        p[key] = p[key].replace(/架构机(?=独立记忆|自己安排|接管状态机)/g, '鲁班锁');
      }
    }
    if (p && p.name && (/[a-zA-Z]/.test(p.name) || p.name === '机器零件') && p.entry) {
      try {
        const meta = require('./tenonrail-part-auto-register.cjs').deriveMeta(p.entry);
        if (meta.ok && meta.name && !/[a-zA-Z]/.test(meta.name)) p.name = meta.name;
      } catch (e) { /* 重算失败保留原名，判据仍会红但原因可见 */ }
    }
    return p;
  });
  // 整机入口通过登记处生成，不能让扫描将孤儿当成已登记或填入无依据的占位行。
  const registry=require('./tenonrail-part-registry.cjs');
  for(const name of fs.readdirSync(path.join(ROOT,'scripts'))){
    const file='scripts/'+name;
    if(registry.classify(file).id!=='machine-entry')continue;
    if(parts.some(part=>registry.entryPaths(part).includes(file)))continue;
    if(registry.claimed(file))continue; // 已由其他册认领的旧工具保留原归属。
    const check=registry.registrationIdentity(file,null,parts);
    if(!check.ok)throw Error(check.why);
    throw Error('未登记的整机入口 '+file+'，请按真实职责经零件登记处登记后再扫描');
  }
  return parts;
}

function matchQuery(text) {
  const q = String(text || '').toLowerCase();
  /* 2026-11-26：原用 mergeScan()（CORE 15 + machine 壳），arch-parts 里大量 lib 零件
     （audit-depth / draft-plan / wrong-path-report …）查不到 —— "agent 不知道有零件"的直接根因。
     改读 arch-parts.json 全量真相源（loadRegistry = CORE ∪ 册），与登记处同源。 */
  const parts = loadRegistry();
  return parts.filter(function (p) {
    const blob = [p.name, p.id, p.provides, p.entry, p.machine, (p.triggers || ''), (p.deps || []).join(' ')].join(' ').toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    return words.some(function (w) { return blob.indexOf(w) >= 0; });
  });
}

/**
 * 写新零件前的判重决策（第一方针第二层：写之前就先判，别等登记时才发现重复）。
 * 输入要写什么，输出结论：extend（扩原零件）/ new（可新建）/ ambiguous（要人看）。
 * 判据全是可复算的覆盖率，不猜语义：命中词覆盖率 = 命中词数 / 查询词数。
 */
function decideNewPart(text) {
  const q = String(text || '').toLowerCase();
  /* 中文没有空格分词：按空白切会把"需求落地判据逐项验实物"当一词、永远匹配不到。
     改成 2-gram 滑窗（"需求/求落/落地/地判/判据/..."），英文/短语仍按空白切。 */
  const raw = q.split(/\s+/).filter(Boolean);
  const words = [];
  raw.forEach(function (w) {
    if (/[\u4e00-\u9fff]/.test(w)) {
      for (let i = 0; i + 2 <= w.length; i += 1) words.push(w.slice(i, i + 2));
    } else words.push(w);
  });
  if (!words.length) return { verdict: 'ambiguous', why: '查询词不足（每词≥2字）', candidates: [] };
  /* 不能用 matchQuery 先筛——它对中文按整串匹配，候选会先被清空（自己踩自己的取数面）。
     直接扫全册算 2-gram 覆盖率。 */
  const cands = loadRegistry().map(function (p) {
    const blob = [p.name, p.id, p.provides, p.triggers || ''].join(' ').toLowerCase();
    const hit = words.filter(function (w) { return blob.indexOf(w) >= 0; });
    return { id: p.id, name: p.name, entry: p.entry, provides: p.provides,
      hitWords: hit, coverage: Math.round(hit.length / words.length * 100) / 100 };
  }).filter(function (c) { return c.coverage > 0; })
    .sort(function (a, b) { return b.coverage - a.coverage; });
  const top = cands[0];
  if (top && top.coverage >= 0.6) {
    return { verdict: 'extend', why: '已有零件命中 ' + Math.round(top.coverage * 100) + '% 关键词，优先扩它而非新建', candidates: cands.slice(0, 5) };
  }
  if (top && top.coverage >= 0.35) {
    return { verdict: 'ambiguous', why: '有部分重合（' + Math.round(top.coverage * 100) + '%），请人工判断是否扩原零件', candidates: cands.slice(0, 5) };
  }
  return { verdict: 'new', why: '现有零件无高覆盖命中，可新建；写时从文件头注带真实描述', candidates: cands.slice(0, 5) };
}

module.exports = {
  REGISTRY: REGISTRY,
  CORE: CORE,
  loadRegistry: loadRegistry,
  mergeScan: mergeScan,
  matchQuery: matchQuery,
  decideNewPart: decideNewPart,
};
