'use strict';
/**
 * 写稿机指路（不拦、只指路）：每一步「怎么填」写在机器输出里，不靠猜、不靠闸红反推槽位。
 * 规格：主人 2026-11-23 — 提高效率，流程顺畅。
 */
const fs = require('fs');
const path = require('path');

const LAND_BLOCK_EXAMPLE = [
  '块 1：`api/example.php`。原文：',
  '',
  '```',
  '（从仓库 Read 该文件，粘贴将被替换的连续片段，须与落刀时现网一致）',
  '```',
  '',
  '换成：',
  '',
  '```',
  '（唯一目标字面；禁止与原文围栏完全相同）',
  '```',
].join('\n');

const CLAIMS_FILE_SHAPE = [
  '# 拍板清单文件名建议 docs/wip/_claims-<主题>-<日期>.md',
  '',
  '## 已拍板（机器只认编号行：1. … / 1、… / | 1 | … |，勿内联传给 --claims）',
  '',
  '1. 主人拍板短句（可含 `路径:行号` 锚，语义槽靠锚填）',
  '2. …',
  '（一行一拍板＝一个文件：同一文件的多刀合并写进同一行；写成一行一模会被填槽器判「无唯一现网锚」）',
  '（旧行不会自动删：要以本次清单重写整表，加 --replace-all）',
  '',
  '## 落刀正文',
  '',
  LAND_BLOCK_EXAMPLE,
].join('\n');

/** 2026-11-29 主人令（最高总纲往前推）：9999 的质量靠产出那一刻、甚至思考那一刻就对；
    闸/断言只兜底保万一。这是「动手之前」的正路清单——从思考阶段就走对，不是造完再查。 */
function routeDeclarationFromEnv() {
  try {
    const value = JSON.parse(String(process.env.TENONRAIL_MACHINE_ROUTE || ''));
    if (!value || !value.intentId || !value.machine || !value.targetPath) return null;
    return { intentId: String(value.intentId), intentTitle: String(value.intentTitle || value.intentId),
      machine: String(value.machine), targetPath: String(value.targetPath) };
  } catch (e) { return null; }
}
function thinkFirstGuide(depth = process.env.TENONRAIL_IMPLEMENTATION_REVIEW) {
  const route = routeDeclarationFromEnv();
  const review = [];
  if (depth === 'light') {
    review.push('②a 轻量复核：先读真实调用流和现有实现，记一条采用依据。无合适复用时再查标准库、平台原生能力、已有依赖，最后才加必要的新代码。');
  } else if (depth !== 'off') {
    review.push('②a 选择最小完整改法：先读真实调用流和现有实现，再查标准库、平台原生能力，再看已有依赖，最后才写必要的新代码。');
    if (depth === 'challenge') {
      review.push('②a 加强复核：列出能满足需求的较小改法，举一个会让它失败的实际输入或调用方，并用同一用例核对取舍。直写时在 --why 中以「；反例：」标明。');
    }
  }
  return [
    '开工前正路（思考那一刻就按对的来，闸和断言只兜底）：',
    '① 先问「这件事正确的产出应该长什么样」——按规范/模具/已有正路想清楚，再动手；不要先动手再靠检查兜。',
    '② 召零件先查册（tenonrail-part-registry --recall），优先复用已有正路，别造重复件；新件走模具 mold() 产出即合规。',
    ...review,
    '②b 只改当前需求所需的范围。核对调用方、兼容、失败路径、安全要求和必要测试。保护信任边界与数据，适用时核可访问性。新增内容要有可验证用途，直写时在 --why 中以「；缺口：」标明。',
    '②c 起全量体检/发版前先查工作树并发护栏：node scripts/lib/tenonrail-worktree-guard.cjs --self-check；最近90秒有外部写入就等对方停手（或 --allow-concurrent 明示自担），别读半截工作树得出假红假绿。事后也要 touchedSince 核结果可不可信。',
    '②d 实际收到宿主后台完成通知后，用通知中的运行号、通道和原摘要签收。node scripts/lib/tenonrail-host-notify.cjs --receipt=<runId> --host=<原宿主> --channel=<原通道> --digest=<通知原摘要> --by=agent-on-task-notification。只见运行账或没有摘要不能代签。',
    '③ 从源头对：产出动作本身改对（让错误没有产生条件），不要靠事后拦、不要靠改数字放行。',
    '④ 跨功能区的产出按 domainHygiene 规范（认旧债、不欠新债），思考时就决定放在哪个区、复用什么。',
    '⑤ 直写者/写稿机 alike：先看 guide 再写；产物一次成型，闸只是万一的兜底，不是工序的主角。',
    route ? '本次中控已分流：' + route.intentTitle + ' → ' + route.machine + ' → ' + route.targetPath : '⑥ 动手前先问分流器：node scripts/tenonrail-machine-router.cjs --for=<路径|一句话意图>，先看机器把这件事判去哪台，再动手；含糊就收窄或给缺证，不自己 guess 落点。',
]; }

function fillRoad() {
  return [
    '已有稿正路（一步一条，勿跳步）：',
    '0. ★拍板清单机器内部已生成（_claims-auto-* / _claims-rootcause-*），无需你从外面写。',
    '   落刀正文是语义决策：机器推不出目标字面时哨兵化成【待agent填目标字面】写进稿，',
    '   你在稿里那个哨兵处补真字面即可——不要从外面写 _claims-*.md 再 --claims 喂（那是重做机器的活、会绕正路）。',
    '1. node scripts/tenonrail-draft-machine.cjs --blueprint <稿相对路径>',
    '   → 读 slots[].fillBy、writeRoad、landSyntax、claimsSyntax；看稿里哨兵在哪。',
    '2. 在稿里哨兵处补落刀正文（真原文→真目标字面，一条拍板一个唯一 file:line 锚）。',
    '   → 锚铁律：一条拍板＝一个唯一 file:line；两条拍板用同一个 file:line 会被判「无唯一现网锚」退 3。',
    '3. 补完哨兵后：node scripts/tenonrail-draft-machine.cjs --fill --plan=<稿>（不给 --claims，机器读稿内已补字面）',
    '   → 独立稿只给 --plan，不填格 id：--fill 的格 id 只在没给 --plan 时才去格位表查（fillCell: if (!rel && cell)）；',
    '     给 --plan 还硬塞格 id 只会撞「--plan 与格位表不一致」——这是最大的跳路岔口。',
    '4. 退出码 3：看 JSON 的 landGuide[]、slotGuide[]、landProblems[]；按提示补锚或改字面，不即兴编论证',
    '5. node scripts/tenonrail-draft-machine.cjs --deliver <稿> — 只有 deliverable:true 才算写完',
    '6. 快稿小改：node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>（不等「开工」）',
    '7. 只看语法：node scripts/lib/tenonrail-draft-guide.cjs',
  ];
}

/** 读稿的体裁（`体裁：X`）与档（`档：X`）；读不到返回空 */
function metaOfDraft(planPath) {
  const p = String(planPath || '');
  let src = '';
  try { src = fs.readFileSync(path.resolve(process.cwd(), p), 'utf8'); } catch (e) { return { exists: false, genre: '', kind: '' }; }
  const head = src.split(/\r?\n/).slice(0, 30).join('\n');
  const g = /体裁：\s*([^\s|]+)/.exec(head);
  const k = /档：\s*([^\s|]+)/.exec(head);
  return { exists: true, genre: g ? g[1].trim() : '', kind: k ? k[1].trim() : '' };
}

/** 唯一正路：给一条稿的路径，产出这条稿专属、可直接照抄的命令序列。
 *  2026-11-24（主人令：指路器要完善）：**按体裁分叉**、**没有稿时给起稿路线**、维修稿单独一条。
 *  claims 未给时按现网配对件命名猜一个，并明写「这是我猜的，主人可改」。 */
function roadFor(planPath, claimsPath) {
  /* 2026-11-24: single source of truth is scripts/lib/tenonrail-draft-route.cjs.
     The genre->steps table lives ONLY there; this function just delegates. */
  const plan = String(planPath || '<draft path>');
  try {
    const route = require('./tenonrail-draft-route.cjs');
    return route.roadFor(plan, claimsPath);
  } catch (eRoute) {
    return ['[guide] route machine unavailable: ' + String((eRoute && eRoute.message) || eRoute),
      '  -> node scripts/lib/tenonrail-draft-route.cjs ' + plan];
  }
}

/** 2026-11-29 主人令：认旧债、不欠新债——产出端规范，直接造对的东西。
    旧债（已有的跨区引用）不动、不硬拦；新的从产出就按这条造，不产生新的缠绕。
    这不是事后检查报告，是告诉产出端"该造什么"（同 landSyntax 的口径）。 */
function domainHygieneGuide() { return [
    '跨功能区规范（认旧债、不欠新债；产出即合规，不做事后返工）：',
    '① 新零件（scripts/lib 或 content/js）产出于某个功能区时，只引用本功能区内的文件。',
    '② 确需引用别的功能区：先把共用能力提成独立零件并归到对应区，或让产出落在调用方所在区——不直接跨域引用。',
    '③ 已有跨区引用是旧债（比如 1538 条），不动、不硬拦、不逐个返工；遇到能拆就拆、拆不动保留。',
    '④ 这条规范由产出端自己执行（写稿/直写时按它造），不做事后报告、不让人逐次决定。',
]; }

function landSyntaxGuide() {  return [
    '落刀正文施工语言（拍板 ## 落刀正文 与稿内 ## 落刀正文 同形）：',
    '① **唯一正形**（2026-11-24 实测修正）：块标题与「原文：」**同一行**——「块 N：`路径`。原文：」+ 空行 + 围栏 +「换成：」+ 围栏',
    '   反例（本会话踩过两次）：块标题单独一行、下面空一行再写「原文：」——fill 会把这行头丢掉，落刀机认不出块属于哪个文件，',
    '   于是 apply 报「补原文」/「对不上唯一行」，看着像机器坏，其实是稿形不对。',
    '② 禁止：块前散文「第一步…」「拍板 N：…」；禁止连续多条单行「把 X 换成：」连写（会 fence 错位，见 landProblems 里的「错位吃掉」）',
    '③ 拍板必须有现网锚（2026-11-28 实测）：§已拍板 每条都要给 `路径:行号` + 反引号原文（可在现网 Read 到的那段）。',
    '   纯描述性中文拍板（如「修法：在 blank 分支补兜底」）没有锚 ⇒ fill 填不出产品清单/套件，deliver=1 卡「小改须有可解析的产品文件清单」「须点名一把 regression/local 套件」。',
    '   正路：补锚重起稿（--ask），不要手改稿正文；机器 slotGuide 会逐条指路。',
    '④ 拍板引文不许含竖线 `||`（2026-11-28 实测）：拍板进 §已拍板 表格后 `||` 被转义成 `\\|\\|`，落刀机按字面读引文 ⇒ apply 报「对不上唯一行」。',
    '   引文改用不含竖线的短锚（只留 `路径:行号` + 一个不含 `||` 的标识符），完整代码放落刀正文围栏里，不放拍板表。',
    '⑤ 自检落刀：node scripts/lib/tenonrail-draft-fill-claims.cjs（含 landParseOk 正反例）',
    '⑥ 更多错例：node scripts/lib/tenonrail-knife-machine.cjs（selfCheck 含错位指路）',
    '模板：',
    LAND_BLOCK_EXAMPLE,
  ];
}

function claimsFileShape() {
  return CLAIMS_FILE_SHAPE.split('\n');
}

function diagnoseLandText(landText) {
  let km;
  try { km = require('./tenonrail-knife-machine.cjs'); } catch (e) {
    return { ok: false, steps: 0, problems: ['落刀解析器读不到'], guide: landSyntaxGuide() };
  }
  const body = String(landText || '').replace(/^\s+|\s+$/g, '');
  const probe = '# t\n## 落刀正文\n\n' + body + '\n';
  const r = km.parseLand(probe, []);
  const guide = [];
  if (body && r.steps.length >= 1 && !r.problems.length) {
    return {
      ok: true, steps: r.steps.length, problems: [],
      guide: ['落刀正文可拆 ' + r.steps.length + ' 步，可抄进稿并 apply'],
    };
  }
  if (!body) {
    guide.push('拍板清单缺 ## 落刀正文，或该节内容为空');
    guide.push.apply(guide, claimsFileShape().slice(0, 4));
    guide.push.apply(guide, landSyntaxGuide());
    return { ok: false, steps: 0, problems: [], guide: guide };
  }
  guide.push('落刀正文 parseLand 未过：不会抄进稿、不能 kickoff apply');
  (r.problems || []).forEach(function (p) { guide.push('• ' + p); });
  if (!(r.problems || []).some(function (p) { return /错位/.test(p); })) {
    guide.push('若提示「机器还不认识」：改用「块 N + 原文/换成」成对围栏，或删掉首个指令行前的散文小标题');
    guide.push.apply(guide, landSyntaxGuide());
  } else {
    guide.push('错位时按 landProblems 里的两句正解改拍板，勿手改产品树');
  }
  return { ok: false, steps: (r.steps || []).length, problems: r.problems || [], guide: guide };
}

function guideForUnfillable(items) {
  const guide = [];
  (items || []).forEach(function (item) {
    const s = String(item || '');
    if (/无唯一现网锚/.test(s)) {
      guide.push(s + ' → 在 §已拍板 该行补可 Read 的 `路径:行号` + 反引号原文；或改成机械短句由 --fill 抄');
    } else if (/拍板空|§已拍板空/.test(s)) {
      guide.push(s + ' → 写 _claims-*.md，`--claims=` 传文件路径（不是内联文本）');
    } else if (/落刀|施工/.test(s)) {
      guide.push(s + ' → 见 landSyntax；自检 node scripts/lib/tenonrail-draft-fill-claims.cjs');
    } else {
      guide.push(s + ' → 先 --blueprint 找同名 slot 的 fillBy；语义槽须 Read 现网，禁止对话即兴填论证');
    }
  });
  if (!guide.length) return ['无 unfillable 项'];
  return guide;
}

function enrichBlueprint(bp) {
  bp = bp || {};
  bp.thinkFirst = thinkFirstGuide();
  bp.writeRoad = fillRoad();
  bp.landSyntax = landSyntaxGuide();
  /* 2026-11-29：产出端规范——认旧债、不欠新债，产出即合规 */
  bp.domainHygiene = domainHygieneGuide();
  bp.claimsSyntax = claimsFileShape();
  /* 有稿路径就给这条稿的专属唯一正路（deriver 会把 plan 传进来）。 */
  if (bp.plan) bp.road = roadFor(bp.plan);
  return bp;
}

function attachFillGuides(res, opts) {
  res = res || {};
  opts = opts || {};
  res.fillRoad = fillRoad();
  if (!res.landGuide && (res.landReason || '').indexOf('parseLand') >= 0) {
    let land = '';
    if (opts.claimsPath && fs.existsSync(opts.claimsPath)) {
      try {
        const claimsLib = require('./tenonrail-draft-fill-claims.cjs');
        land = claimsLib.extractLand(fs.readFileSync(opts.claimsPath, 'utf8'));
        land = claimsLib.stripLeadingProse(land);
      } catch (e) { /* 读不到就下面通用指路 */ }
    }
    const diag = diagnoseLandText(land);
    res.landGuide = diag.guide;
    res.landProblems = diag.problems;
  }
  if (!res.landGuide && res.landReason && /没有 ## 落刀正文/.test(res.landReason)) {
    res.landGuide = claimsFileShape().concat(['', '---', '落刀节模板：']).concat(landSyntaxGuide());
  }
  if (!res.landCopied && !res.landGuide && res.landProblems && res.landProblems.length) {
    res.landGuide = guideForUnfillable(res.landProblems.map(function (p) { return '落刀：' + p; }));
  }
  const unf = []
    .concat(res.unfillable || [])
    .concat(res.heartUnfillable || []);
  if (unf.length) res.slotGuide = guideForUnfillable(unf);
  if ((res.claimsReason || '').indexOf('不是内联文本') >= 0) {
    res.claimsGuide = claimsFileShape();
  }
  return res;
}

function printFillGuideHuman(res) {
  if (!res || (res.exitCode !== 3 && res.exitCode !== 1 && res.exitCode !== 2)) return;
  const blocks = [];
  if (res.reason) blocks.push('[写稿] ' + res.reason);
  if (res.claimsReason && /内联|取不到拍板/.test(res.claimsReason)) {
    blocks.push('[拍板] ' + res.claimsReason);
  }
  if (res.landReason) blocks.push('[落刀] ' + res.landReason);
  if (Array.isArray(res.landGuide) && res.landGuide.length) {
    blocks.push('—— 落刀指路 ——', res.landGuide.join('\n'));
  }
  if (Array.isArray(res.slotGuide) && res.slotGuide.length) {
    blocks.push('—— 语义槽指路 ——', res.slotGuide.join('\n'));
  }
  if (Array.isArray(res.claimsGuide) && res.claimsGuide.length) {
    blocks.push('—— 拍板文件形态 ——', res.claimsGuide.join('\n'));
  }
  if (blocks.length) process.stderr.write(blocks.join('\n\n') + '\n');
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const bad = diagnoseLandText('块1：散文开头\n第一步改 api\n\n原文：\n\n```\nx\n```\n');
  t('散文落刀报指路', !bad.ok && bad.guide.length >= 3);
  const good = diagnoseLandText([
    '块 1：`content/a.js`。',
    '原文：', '```', 'var n=1;', '```',
    '换成：', '```', 'var n=2;', '```',
  ].join('\n'));
  t('标准块可拆步', good.ok && good.steps >= 1);
  t('fillRoad 非空', fillRoad().length >= 5);
  t('fillRoad 独立稿不填格id', fillRoad().some(function (l) { return /--fill --plan=/.test(l); })
    && !fillRoad().some(function (l) { return /--fill <格id>/.test(l); }));
  /* 2026-12-09 主人令：提示口径必须与门口一致——机器内部已生成清单，agent 在稿里补哨兵，
     不许从外面写 _claims-*.md 再 --claims 喂（那会重做机器的活、绕开黑箱）。 */
  const fr = fillRoad().join('\n');
  t('fillRoad 明说清单机器内部生成、稿内补哨兵、不从外面写claims',
    /机器内部已生成/.test(fr) && /哨兵/.test(fr)
    && /不要从外面写/.test(fr)
    && !/^\s*2\. 写拍板文件/m.test(fr)
    && !/作废/.test(fr));
  /* 变异自证：抹掉新口径那步，断言必须翻假（证明断言真读内容、不写死） */
  const frMutant = fr.replace(/0\. ★拍板清单机器内部已生成[^\n]*\n[^\n]*\n[^\n]*\n/, '');
  t('变异自证：删掉内部生成口径后断言翻假',
    /机器内部已生成/.test(fr) && !/机器内部已生成/.test(frMutant));
  t('roadFor 给专属命令序列', /--blueprint .+\.md/.test(roadFor('docs/鲁班锁-写稿机技术手册-2026-11-16.md').join('\n'))
    && /--fill --plan=docs\/鲁班锁-写稿机技术手册-2026-11-16\.md/.test(roadFor('docs/鲁班锁-写稿机技术手册-2026-11-16.md').join('\n'))
    && /--deliver docs\/鲁班锁-写稿机技术手册-2026-11-16\.md/.test(roadFor('docs/鲁班锁-写稿机技术手册-2026-11-16.md').join('\n')));
  /* 2026-11-24：新增两类断言——无稿给起稿路线；维修稿禁人手 --seed 且点 knife-tester。 */
  t('roadFor 无稿给起稿路线', /--analyze/.test(roadFor('.build/__no_such_draft__.md').join('\n'))
    && /--seed /.test(roadFor('.build/__no_such_draft__.md').join('\n')));
  t('enrichBlueprint 带三路', enrichBlueprint({}).writeRoad && enrichBlueprint({}).landSyntax);
  t('思考阶段正路清单在引导里（总纲往前推）', Array.isArray(thinkFirstGuide()) && /思考那一刻/.test(thinkFirstGuide().join('')) && !!enrichBlueprint({}).thinkFirst);
  t('产出端规范带在引导里（认旧债不欠新债）', Array.isArray(domainHygieneGuide()) && /不欠新债/.test(domainHygieneGuide().join('')) && !!enrichBlueprint({}).domainHygiene);
  const depths = ['light', 'normal', 'challenge', 'off'].map(depth => thinkFirstGuide(depth));
  t('轻量、默认、加强、关闭各有不同复核输出', new Set(depths.map(lines => lines.join('\n'))).size === 4);
  t('所有强度保留兼容、失败、安全和必要测试',
    depths.every(lines => lines.some(line => line.includes('兼容、失败路径、安全要求和必要测试'))));
  t('所有强度保留信任边界、数据与可访问性',depths.every(lines=>lines.some(line=>line.includes('信任边界与数据，适用时核可访问性'))));
  for (const [name,ok] of require('./tenonrail-change-mold.cjs').reviewChecks()) t(name,ok);
  t('关闭只省略最小实现提示，异常设置仍走默认顺序',
    !depths[3].some(line => line.startsWith('②a')) && thinkFirstGuide('invalid').join('\n') === depths[1].join('\n'));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  thinkFirstGuide: thinkFirstGuide,
  fillRoad: fillRoad,
  roadFor: roadFor,
  landSyntaxGuide: landSyntaxGuide,
  domainHygieneGuide: domainHygieneGuide,
  claimsFileShape: claimsFileShape,
  diagnoseLandText: diagnoseLandText,
  guideForUnfillable: guideForUnfillable,
  enrichBlueprint: enrichBlueprint,
  attachFillGuides: attachFillGuides,
  printFillGuideHuman: printFillGuideHuman,
  LAND_BLOCK_EXAMPLE: LAND_BLOCK_EXAMPLE,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
  if (!r.ok) process.exit(1);
  process.stdout.write('\n' + fillRoad().join('\n') + '\n\n');
  process.stdout.write(landSyntaxGuide().join('\n') + '\n');
  process.exit(0);
}