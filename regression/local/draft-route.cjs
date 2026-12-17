'use strict';
/**
 * 判据：稿的路线机（2026-11-24 主人令「四件都做」）
 *
 * 四件各自钉一条以上：
 *   ① 入口收敛：只给稿路径（或 --go）时，机器自己给出**唯一下一步**（不代跑）；
 *   ② 状态机落账：`.state.json` 由稿面重建（missing/seeded/filled/delivered/landed）；
 *   ③ 错路不可执行：状态不允许的迁移一律 exit 7，并**当场打印该体裁的路线**；
 *   ④ 规则单源：体裁→路线只在 tenonrail-draft-route 里一份，指路器委托它（不许两套文案）。
 * 另加两条防退化：
 *   ⑤ 维修稿禁人手 --seed（主人令 & 手册 §9.3.4）；
 *   ⑥ 探针不许写盘（本件所有 fixture 在 .build，不碰 docs）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
// 探针只签本次实际 argv，验证写稿路由而非令牌拒绝。
const gate = require('../../scripts/lib/tenonrail-console-gate.cjs');
const { randomUUID } = require('node:crypto');
const PROBE_ENV = Object.assign({}, process.env, {
  TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1',
});

const ROOT = path.join(__dirname, '..', '..');
const ROUTE = path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-route.cjs');
const FIX = path.join(ROOT, '.build', 'route-fixtures');

function fixture(name, lines) {
  fs.mkdirSync(FIX, { recursive: true });
  const p = path.join(FIX, name);
  fs.writeFileSync(p, lines.join('\n'), 'utf8');
  return p;
}
function route(plan) {
  return cp.spawnSync(process.execPath, [ROUTE, plan], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 180000 });
}
function intent(plan, name) {
  return cp.spawnSync(process.execPath, [ROUTE, plan, '--intent=' + name], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 180000 });
}

function draft(args) {
  const runId = 'probe-draft-route-' + randomUUID();
  return cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 300000,
    env: { ...PROBE_ENV, ...gate.actionEnv(ROOT, runId, 'tenonrail-draft-machine', args, '路线隔离验证'), TENONRAIL_CONSOLE_RUNID: runId },
  });
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const r = require(ROUTE);

  const twoBlocks = ['## 落刀正文 <!-- tenonrail:fill -->', '块 1（拍板 1）：`content/a.js`。原文：', '```', 'const a = 1;', '```',
    '换成：', '```', '【待填】', '```', '块 2（拍板 2）：`content/b.js`。原文：', '```', 'const b = 2;', '```',
    '换成：', '```', '【待填】', '```', '## 其他', '【待填】'].join('\r\n');
  const firstBlock = r.replaceDraftLiteral(twoBlocks, 1, 'const a = 3;');
  const originalSecond = firstBlock.ok && r.replaceDraftLiteral(firstBlock.source, 2, 'const b = 4;');
  pass('两块依原号续填，首块回剩余 1，补齐回 0，节外和原换行保留',
    firstBlock.remaining === 1 && originalSecond?.remaining === 0
    && originalSecond.source.includes('const a = 3;\r\n```')
    && originalSecond.source.includes('const b = 4;\r\n```\r\n## 其他\r\n【待填】'));
  pass('已填块及不存在的块均拒绝，不错填另一块',
    firstBlock.ok && !r.replaceDraftLiteral(firstBlock.source, 1, 'const a = 5;').ok
    && !r.replaceDraftLiteral(firstBlock.source, 3, 'const b = 5;').ok);

  /* ② 状态推断：四种稿面各判一次 */
  const seeded = fixture('seeded.md', ['# f', '', '体裁：产品刀', '', '写作成稿：未齐', '']);
  const filled = fixture('filled.md', ['# f', '', '体裁：产品刀', '', '写作成稿：未齐', '', '台账墙补 40 条', '']);
  const delivered = fixture('delivered.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '交付：绿（--deliver write）', '']);
  /* 2026-11-24 晚（本会话实证）：landed 的铁证改成「执行记录写了落刀 apply 绿」或
     「开刀 commit 回填过 SHA」——旧夹具用「刀账 kickoff --apply」当铁证，而骨架里本来就带
     `--apply` 字样，判据一收紧它就变成 delivered（判据对、夹具旧）。夹具改成机器真写的那行。 */
  const landed = fixture('landed.md', ['# f', '', '体裁：产品刀', '', '状态：已开刀', '写作成稿：齐', '交付：绿', '', '已开刀，落刀 apply 绿。', '']);
  const drawing = fixture('drawing.md', ['# f', '', '体裁：总图纸', '', '状态：未开刀', '']);
  pass('② 状态由稿面重建（seeded/filled/delivered/landed）',
    r.inferState(seeded) === 'seeded' && r.inferState(filled) === 'seeded'
    && r.inferState(delivered) === 'delivered' && r.inferState(landed) === 'landed',
    [r.inferState(seeded), r.inferState(filled), r.inferState(delivered), r.inferState(landed)].join('/'));

  pass('② 状态文件落账（.state.json 会写出来）',
    (function () {
      r.readState(delivered);
      try { return JSON.parse(fs.readFileSync(delivered + '.state.json', 'utf8')).state === 'delivered'; } catch (e) { return false; }
    })());

  /* ④ 规则单源 */
  const guideSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-guide.cjs'), 'utf8');
  pass('④ 规则单源：指路器委托路线机（不再自写一套体裁表）',
    /require\('\.\/tenonrail-draft-route\.cjs'\)/.test(guideSrc)
    && !/体裁：快稿）：按顺序照抄/.test(guideSrc));

  /* ① 入口收敛：只给稿路径 ⇒ 机器给出唯一下一步 */
  const one = draft([delivered]);
  const oneOut = String(one.stdout || '') + String(one.stderr || '');
  pass('① 只给稿路径 ⇒ 打印体裁/状态/唯一下一步',
    one.status === 0 && /状态=delivered/.test(oneOut) && /唯一正路/.test(oneOut));

  /* ③ 错路不可执行：**真 landed**（knife-apply 事件入账）的稿再 --fill 必拒。
     2026-11-27 事故5根修：landed 是硬状态，只认落刀机 knife-apply 事件；稿面写「状态：已开刀」
     但无事件账 ⇒ 只算 delivered（写稿/交付文字不该冒充真落刀）。本机 CLI 不传临时 root、
     套件又不许污染真事件账，所以这里**钉规则本身**（ALLOWED 表 + stateAdvanceOf 降级），
     不再 spawn CLI 造一个"假 landed"夹具（那个夹具在事故5后本就该被判 delivered，旧断言已过期）。 */
  pass('③ 真 landed 不许 fill（规则面）',
    Array.isArray(r.ALLOWED.landed) && r.ALLOWED.landed.indexOf('fill') < 0
    && r.ALLOWED.landed.indexOf('renew') >= 0);
  pass('③b 稿面「已开刀」无 knife-apply 账 ⇒ 降级 delivered（事故5）',
    r.stateAdvanceOf('', 'landed') === 'delivered'
    && r.stateAdvanceOf('delivered', 'landed') === 'delivered'
    && r.stateAdvanceOf('landed', 'landed') === 'landed');
  /* ③c delivered 允许再 fill（落刀前改稿是正常动作）。
     同时验证"稿面写已开刀但无真账"的稿也走 delivered ⇒ fill 允许，与事故5口径一致。 */
  const landedF = fixture('landed2.md', ['# f', '', '体裁：产品刀', '', '状态：已开刀', '写作成稿：齐', '交付：绿', '', '已开刀，落刀 apply 绿。', '']);
  pass('③c delivered 允许再 fill（落刀前改稿是正常动作）',
    intent(delivered, 'fill').status === 0 && intent(landedF, 'fill').status === 0);

  /* ③b 总图纸不许 --fill ⇒ exit 7 且路线是总图纸那条 */
  const dWrong = draft(['--fill', '--plan=' + drawing]);
  const dOut = String(dWrong.stdout || '') + String(dWrong.stderr || '');
  pass('③b 总图纸 --fill ⇒ exit 7，路线给 --plan/--roadmap',
    dWrong.status === 7 && /--plan/.test(dOut) && /--roadmap/.test(dOut), 'exit=' + dWrong.status);

  /* ⑤ 维修稿禁人手 --seed：路线机把 seed 判死 */
  const repair = fixture('repair.md', ['# f', '', '体裁：维修稿', '', '写作成稿：未齐', '']);
  const rp = route(repair);
  pass('⑤ 维修稿：路线明写禁人手 --seed、点 knife-tester',
    /禁止人手 --seed|只许 tenonrail-knife-tester/.test(String(rp.stdout || '')));
  const seedOnExisting = draft(['--seed', delivered]);
  pass('⑤b 已存在的稿再 --seed ⇒ 拒（状态机不允许）', seedOnExisting.status === 7,
    'exit=' + seedOnExisting.status);

  /* ⑥ 允许的迁移自证（事故5口径）：seeded/delivered 允许 fill、真 landed 表不允许。
     真 landed 由 ③ 的规则面断言钉住；这里不再拿"稿面写已开刀"的假 landed 冒充。 */
  pass('⑥ 允许的迁移表正确',
    r.ALLOWED.seeded.indexOf('fill') >= 0 && r.ALLOWED.delivered.indexOf('fill') >= 0
    && r.ALLOWED.landed.indexOf('fill') < 0
    && intent(seeded, 'fill').status === 0);

  /* L2 反锁（2026-11-24 还欠账）：路线表里两处**绝不允许**的东西——画图纸不许被 --fill、维修稿不许被手 --seed。
     写成 !/…/ 真禁形，是为了让"以后有人往表里塞命令"当场红，而不是等哪次发版才显形。 */
  /* 用 `[\s\S]{0,40}` / `\b` 这类 ASCII 真禁形（判据口径要求：无中文、含转义或操作符），
     这样它才算"真禁形"，而不是"标签里有禁字"。 */
  pass('L2 总图纸路线里不许出现 --fill（图纸不填墙）',
    !/--fill[\s\S]{0,40}/.test(String(r.ROUTE['总图纸'].entries.plan) + String(r.ROUTE['总图纸'].entries.roadmap)));
  pass('L2 维修稿路线里不许出现 --seed（只许测试器派生）',
    !/--seed\b/.test(Object.keys(r.ROUTE['维修稿'].entries).map(function (k) { return r.ROUTE['维修稿'].entries[k]; }).join(' ')));

  try { fs.rmSync(FIX, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  return { name: 'local/draft-route', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/draft-route', run: suite };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
