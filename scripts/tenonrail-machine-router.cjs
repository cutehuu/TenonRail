#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 分流器（2026-11-23）
 *
 * 为什么要它：本会话里我自己把七台机器的入口用错了好几次——把稿路径当位置参数、
 * 拿 `--legacy-apply` 当补账出口、改 `scripts/` 却想套写稿机、直接 `git commit` 绕开落刀机。
 * 每次都用掉十几分钟才发现走错了台。根因不是"记性差"，而是**没有唯一指路处**：
 * 七台机器各自的 usage 只讲自己，没有一处回答"我这个改动该走哪台"。
 *
 * 所以本件只做一件事：**给一个落点，回一条唯一正路**（含禁止事项、退出码含义），
 * 不做任何写入、不调任何机器。它可以被 agent 无脑第一步调用。
 *
 *   node scripts/tenonrail-machine-router.cjs --for=content/js/tenonrailFoo.js
 *   node scripts/tenonrail-machine-router.cjs --for="改一下付费开关的客户端回填"
 *   node scripts/tenonrail-machine-router.cjs --list
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EXIT = require('./lib/tenonrail-exit-codes.cjs');

/** 落点 → 唯一正路。顺序敏感：先匹配更具体的面。 */
const ROUTES = [
  {
    id: 'product',
    title: '产品件（content/ api/ includes/ mobile/ pay/ 下的 js|php|java|css|html）',
    test: /^(content|api|includes|pay|download|share|legal|mobile\/(www|android\/app\/src))\//,
    entry: '写稿机 → 落刀机',
    steps: [
      '① node scripts/tenonrail-draft-machine.cjs --analyze "<一句话改动>"（工种卡）',
      '② --triage → --seed 起稿（快稿=四~六节；产品刀=总图纸/子稿按体裁）',
      '③ --blueprint <稿> 再 --fill --plan=<稿> --claims=<拍板清单>（语义槽不许手填）',
      '④ --deliver <稿>（绿凭据）',
      '⑤ 已获开工授权的稿由中控落刀（tenonrail-kickoff-cut）。监督方在该授权内续修，--supervisor 仍验 ready 及施工范围。',
    ],
    forbid: ['禁止编辑器改产品件（Write/StrReplace）', '禁止 git commit 直接提产品件',
      '--legacy-apply 只用于「他窗遗留、机器无法重放」的补账，须写 --why'],
    guard: '产品刀必须同笔带可执行判据（regression/local/*.cjs）。修红撤单须有在盘修单并说明触发条件如何消除',
  },
  {
    id: 'machine',
    title: '机器/口径件（scripts/ regression/ docs/ AGENTS.md 等）',
    test: /^(scripts|regression)\/|^(docs\/(?!wip\/_drafts\/|02-在途-))|^AGENTS\.md$|^package\.json$/,
    entry: '中控台 → 直写者',
    steps: ['node scripts/tenonrail-console.cjs 改机器件 --exec --path=<机器件> --file=<候选文件> --expect-source=<前像摘要> --why=<改动原因>'],
    forbid: ['禁止套写稿机（产品清单不认 scripts/）', '禁止改断言把红涂绿（要改判据须同时说明口径）'],
    guard: '改闸面件＝改闸；收尾前量一次冲击面（AGENTS §④）',
  },
  {
    id: 'draft',
    title: '稿（docs/wip/_drafts/*.md、docs/02-在途-*.md）',
    test: /^docs\/wip\/_drafts\/|^docs\/02-在途-/,
    entry: '写稿机（只此一台能写稿）',
    steps: [
      '已有稿：node scripts/tenonrail-draft-machine.cjs --blueprint <稿>（先拿机器口径）',
      '补槽：--fill --plan=<稿> [--claims=<拍板清单>]；重钉行号：--renew <稿>',
      '收尾：--deliver <稿>（写作成稿：齐 只由它盖）',
    ],
    forbid: ['禁止 Write/StrReplace 改稿（含逐格）', '禁止把 fill 当收工（填一格≠交稿）'],
    guard: '--deliver 不绿不许声称完成；pre-commit 拦「齐但无绿凭据」',
  },
  {
    id: 'release',
    title: '发版（打 APK / 热更 OTA / 建包上传）',
    test: /发布|发版|打 ?APK|热更|OTA|deploy|ship/,
    entry: '发版机（唯一入口）',
    steps: [
      'node scripts/tenonrail-release-auto.cjs [--preset=ota_fast] [--max=2]  ← 自跑·自判红因·自修·验收交付',
      '进度（秒回）：node scripts/deploy-orchestrator.cjs --status',
      '发版机规格：docs/鲁班锁-发版机技术手册-2026-11-18.md',
    ],
    forbid: ['禁止在对话里同步等发版（长活只后台）', '禁止绕开发版机自己 scp/上传'],
    guard: '红了机器喊人；交付＝绿＋防红判据，机器自己验收并续跑',
  },
  {
    id: 'audit',
    title: '排障 / 看现网 / 找根因',
    test: /排障|看日志|报障|为什么|根因|现网/,
    entry: '排障机',
    steps: ['node scripts/tenonrail-console.cjs 排障 --exec --text="<症状>"（核对项目和原话，按症状查库、查代码、复演，取证与确认根因分开）'],
    forbid: ['不认「改bug」这种口令', '排障机不改产品：根因定了交写稿机起稿'],
    guard: '根因 → 稿 → 落刀，三段不许跳',
  },
  {
    id: 'clean',
    title: '全量体检 / clean / 差集',
    test: /clean|全量|体检|套件红|差集/,
    entry: '清扫机（clean 只有一个入口）',
    steps: [
      'node scripts/tenonrail-ci-clean-smoke.cjs            ← 机器判四态：full/noop/incr',
      '预读这轮会跑几个：node scripts/tenonrail-ci-clean-smoke.cjs --plan',
      '发版链内的 clean 由发版机在快照树跑（账 ci-clean-smoke.snapshot.json）',
    ],
    forbid: ['禁止 --full 当常规手段（只在账不可比时才回退全量）'],
    guard: '差集接线三件（账在主仓/git 打主仓/快照 HEAD 传入）由 chain-red-record 钉住',
  },
];

/* 2026-11-30 主人令「路由器不许硬编码清单，零件和工具都接好」：
   上面 6 条是**落点分类**（产品件/机器件/稿/发版/排障/clean），保留；
   但"加探针→探路者"这类**具体工具意图**原来完全不认——tenonrail-pathfinder.cjs 明明在册、
   triggers/when 都写着"给现网加探针"，分流器却把 content/js 路径误指到写稿机。
   正解：从权威源（零件册 96 件 + 工具册 235 件）派生路由，册变路由自动变。
   派生路由放**前面**——意图命中专用工具时优先于路径分类，不再被 product 规则截走。 */
const registry = require('./lib/tenonrail-router-registry.cjs');
const DERIVED = registry.deriveRoutes();
/* 2026-11-30 止血：2-gram 派生实测会乱指（"重建镜像"→设备映射工具、"起稿"→脏件补救），
   错误指路比指不出更危险。恢复只用 6 条类别路由做**指路**；派生路由只作"候选提示"输出，
   绝不作为唯一正路。认不出一律交人判（exit 3）——宁可停下问，不可指错路。 */
const ALL_ROUTES = ROUTES;

/** 谁在调我：产品件的入边（第三方建议"事前依赖投喂"的落地——不新增第二套判据，复用 contracts）。 */
function whoCallsMe(absOrRel) {
  const rel = String(absOrRel).replace(/\\/g, '/');
  const out = [];
  try {
    const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/domains/path-map.json'), 'utf8'));
    const dom = (map.domains || []).filter(function (d) {
      return (d.paths || []).some(function (p) { return rel.indexOf(String(p).replace(/\/$/, '') + '/') === 0; });
    })[0];
    if (!dom) return out;
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/domains', dom.id, 'contracts.json'), 'utf8'));
    (c.inbound || []).slice(0, 6).forEach(function (e) {
      out.push('← ' + (e.from || e.file || '?') + (e.symbol ? ' · ' + e.symbol : ''));
    });
    if (!out.length) out.push('（该域 contracts.inbound 为空：domains 域外读边未登记进 contracts，看 tenonrail-dep-graph）');
    return out;
  } catch (e) { return out; }
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
    console.log('用法：node scripts/tenonrail-machine-router.cjs --for=<路径|一句话意图>');
    console.log('      node scripts/tenonrail-machine-router.cjs --list');
    console.log('退出码：0=指到一条正路；2=用法错；3=认不出落点（需要人判：这不是机器该猜的）');
    return 0;
  }
  if (argv.indexOf('--list') >= 0) {
    ALL_ROUTES.forEach(function (r) { console.log('- ' + r.id + '：' + r.title); });
    return 0;
  }
  const forArg = String((argv.filter(function (a) { return a.indexOf('--for=') === 0; })[0] || '').slice('--for='.length) || '').trim();
  if (!forArg) { console.error('[router] --for= 不能为空'); return 2; }
  const norm = forArg.replace(/\\/g, '/');
  /* 册派生路由多条同时命中时，按匹配强度排序：命中 id/整词名的优先于只命中泛 gram 的。
     "加探针"同时命中 crash-log-probe 与 pathfinder，但后者的 triggers 直接点名"探路者/绿色通道探针"，
     更贴切——用连中 2 个以上 gram 的优先，再按 id 精确命中加权。 */
  const operation = registry.exactOperation(norm);
  if (operation) {
    console.log('[router] ' + operation.id + ' → ' + operation.partId + '（' + operation.machine + '）\n  ' + operation.guide);
    return 0;
  }
  const isPath = /^(?:scripts|regression|content|api|includes|mobile|pay|download|share|legal|docs)\/[^\s]+$/.test(norm);
  if (!isPath && /不要|不想|禁止|取消|别|先不|暂不|或者|还是|同时|以及|又要/.test(norm)) {
    console.log('[router] 否定或复合要求，请先明确单个操作。');
    return EXIT.CODES.RED_NEEDS_SESSION;
  }
  const scored = ALL_ROUTES.map(function (r) {
    if (!r.test.test(norm)) return null;
    // 类别路由（product/machine/draft/release/audit/clean）是"落点大类"，永远优先于具体零件；
    // 用户说"发版"就是要发版机，不是某个 triggers 里恰好提"发版"的零件。
    let score = (r.id.indexOf('part:') === 0 || r.id.indexOf('tool:') === 0) ? 0 : 100;
    String(r._trigger || '').split(/[\/|，,；;。()（）\s]+/).forEach(function (w) {
      if (w.length >= 2 && norm.indexOf(w) >= 0) score += 3;
    });
    // 意图里的每个 2-gram 命中触发词也加权
    for (let i = 0; i + 2 <= norm.length; i += 1) {
      const g = norm.slice(i, i + 2);
      if (/[\u4e00-\u9fff]/.test(g) && String(r._trigger || '').indexOf(g) >= 0) score += 1;
    }
    return { r: r, score: score };
  }).filter(Boolean).sort(function (a, b) { return b.score - a.score; });
  const hit = scored.length ? scored[0].r : null;
  if (!hit) {
    console.log('[router] 认不出落点：「' + forArg + '」');
    /* 候选提示（非指路）：册派生只给线索，不替人定路——2-gram 会乱指，必须人确认。 */
    const hints = DERIVED.filter(function (r) { return r.test.test(norm); }).slice(0, 3);
    if (hints.length) {
      console.log('  候选（仅参考·未验证，不许直接照做；确认后再用）：');
      hints.forEach(function (h) { console.log('    ? ' + h.title + ' → ' + h.entry); });
    }
    console.log('  这属于「机器不该猜」的情形：先判定它落在哪一类（产品件/机器件/稿/发版/排障/体检），');
    console.log('  再回来跑本件；或直接 node scripts/tenonrail-machine-router.cjs --list 看六条类别路。');
    process.exit(EXIT.emit(EXIT.CODES.RED_NEEDS_SESSION, '落点未定，交会话判'));
  }
  if (hit.id === 'machine') {
    const owner = require('./lib/tenonrail-edit-guard.cjs').whoOwns(norm);
    if (!['machine', 'suite'].includes(owner.owner)) {
      console.log('[router] ' + owner.owner + ' → ' + owner.route);
      return owner.owner === 'unknown' ? EXIT.CODES.RED_NEEDS_SESSION : 0;
    }
  }
  const lines = [];
  lines.push('[router] 落点：' + hit.title + (hit.source ? '（派生自 ' + hit.source + '）' : ''));
  lines.push('[router] 唯一正路：' + hit.entry);
  hit.steps.forEach(function (s) { lines.push('  ' + s); });
  lines.push('[router] 禁止：' + hit.forbid.join('；'));
  lines.push('[router] 防红/收尾：' + hit.guard);
  const inbound = whoCallsMe(norm);
  if (inbound.length) {
    lines.push('[router] 谁在调我（删/改这一件前先看）：');
    inbound.forEach(function (x) { lines.push('  ' + x); });
  }
  lines.push('[router] 退出码：0 绿｜2 用法错｜3 判据类红（机器修不了，喊人）｜7 被制度挡（如撤单缺防红）｜1 真坏');
  process.stdout.write(lines.join('\n') + '\n');
  return 0;
}

if (require.main === module) {
  const rc = main();
  process.exit(rc === 0 ? EXIT.emit(EXIT.CODES.OK) : EXIT.emit(rc === 2 ? EXIT.CODES.USAGE : rc));
}
module.exports = { ROUTES: ROUTES, ALL_ROUTES: ALL_ROUTES, DERIVED: DERIVED, main: main };
