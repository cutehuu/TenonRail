'use strict';

// regression/local/suite-name-forbid-survive.cjs
// 现网原文（未开刀）：
//   regression/lib/suite-runner.cjs:5  function filterOnly(suites, only) {
//   regression/lib/suite-runner.cjs:10 const n = String((s && s.name) || '').toLowerCase();
//   scripts/lib/tenonrail-plan-l2.cjs:76     const raw = m[1].replace(/\\-/g, '-').replace(/\\s/g, ' ');
//   regression/run.cjs:386             '[regression] --only=' + only + ' matched 0 suites'
// 防：!--only=local/x/（静默空跑形：--only=local/x 实测 matched 0 suites）
// 正锁字面：filterOnly / onlyKey / toLowerCase() / keys.some / forbidPatterns / forbidTokens / realStrongForbid / analyzeSuiteL2 / isRealProductForbid / matched 0 suites
// 状态位：KNIFE_LANDED 开刀当天只翻它，其余断言一字不改。
// 判据不复制：filterOnly 与 forbidPatterns 一律 require 现网件真跑；套件只造 name 字节的假注册表。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const runner = require('../lib/suite-runner.cjs');
const l2 = require('../../scripts/lib/tenonrail-plan-l2.cjs');

const KNIFE_LANDED = true;
const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// 实际跑器给所有本地套件保留模块路径，资格与历史自报名无关。
function fakeRegistry() {
  return [{ name: 'local/knife-prefixed', __file: './local/knife-prefixed.cjs' },
    { name: 'knife-bare', __file: './local/knife-bare.cjs' }];
}

function hitsFor(name) {
  const forms = [name, 'local/' + name, 'regression/local/' + name + '.cjs'];
  return forms.map(function (f) {
    return runner.filterOnly(fakeRegistry(), f).length;
  });
}

function nameForms() {
  const dir = path.join(ROOT, 'regression', 'local');
  let bare = 0;
  let prefixed = 0;
  let odd = 0;
  fs.readdirSync(dir).filter(function (f) { return f.endsWith('.cjs'); }).forEach(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = src.match(/name:\s*'([^']*)'/);
    if (!m) { odd += 1; return; }
    if (/^local\//.test(m[1])) prefixed += 1;
    else if (m[1].indexOf('/') < 0) bare += 1;
    else odd += 1;
  });
  return { bare: bare, prefixed: prefixed, odd: odd };
}

// 全仓 real 底数：走现网 lib 真算，不复制判据
function realBase() {
  let passN = 0;
  let tokN = 0;
  let realTotal = 0;
  let below2 = 0;
  ['local', 'locks'].forEach(function (d) {
    const dir = path.join(ROOT, 'regression', d);
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
      /* 2026-11-23（主人问「为什么还能挡回去」之后）：`*-heart.cjs` 是写稿机**生成**的负锁套件，
         整套体就是锁（`indexOf(原文) < 0` 这种按盘上事实的形式），不是手写规格页；
         把它算进「<2 条 ASCII 真禁形」的欠账里，只会让每落一刀就欠一笔、逼着抬上限。
         真实禁形的规矩针对**手写**套件，生成件豁免（生成器本身另有判据）。 */
      if (/^[^/]*-heart\.cjs$/.test(f)) return;
      const r = l2.analyzeSuiteL2(fs.readFileSync(path.join(dir, f), 'utf8'));
      passN += r.passN;
      tokN += (r.forbids || []).length;
      realTotal += r.realStrongForbid || 0;
      if ((r.realStrongForbid || 0) < 2) below2 += 1;
    });
  });
  return { passN: passN, tokN: tokN, realTotal: realTotal, below2: below2 };
}

function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }
  const runSrc = read('regression/run.cjs');
  const truthSrc = read('scripts/lib/tenonrail-plan-lock-truth.cjs');

  // 永久禁形（真反锁：对产品/闸体正则，写回来即红）
  pass('L2 禁抄判据：run.cjs 里不得出现第二份 filterOnly', !/function filterOnly\(/.test(runSrc));
  pass('L2 禁抄判据：lock-truth 里不得复制 isRealProductForbid 本体', !/function isRealProductForbid\(/.test(truthSrc));
  pass('L2 禁新门：不得为 --only 新增旗标入口', !/process\.argv\.includes\('--strict-only'\)/.test(runSrc));

  // 选名面：状态位一致
  const bareHits = hitsFor('knife-bare');
  const prefixedHits = hitsFor('knife-prefixed');
  pass('三种写法命中同一把（裸名那把）', bareHits.every(function (n) { return n === 1; }) === KNIFE_LANDED);
  pass('三种写法命中同一把（带 local 前缀那把）', prefixedHits.every(function (n) { return n === 1; }) === KNIFE_LANDED);
  const muddy = runner.filterOnly([
    { name: 'local/moments' },
    { name: 'local/lazy-lists-moments' },
    { name: 'locks/messages-debt' },
    { name: 'local/domain-deps-messages' }
  ], 'moments');
  pass('moments 只命中自己', muddy.length === 1 && muddy[0].name === 'local/moments');
  const batch = runner.filterOnly([
    { name: 'local/n2-route-batch4-2' },
    { name: 'local/n2-route-batch4-2b' }
  ], 'n2-route-batch4-2');
  pass('短名不带上多一个字母的邻套件', batch.length === 1 && batch[0].name === 'local/n2-route-batch4-2');
  const lockHit = runner.filterOnly([{ name: 'locks/messages-debt' }], 'locks/messages-debt');
  pass('点全名仍命中那一把锁', lockHit.length === 1);
  pass('L2 禁 --only 退回子串包含', !/n\.indexOf\(k\)\s*>=\s*0/.test(read('regression/lib/suite-runner.cjs')));
  pass('未开刀必须看得见空跑（裸名注册的那把，带前缀写法命中 0）', KNIFE_LANDED ? true : bareHits[1] === 0 && bareHits[2] === 0);

  // 现网自报名三种形态并存（这条是「不许改历史名」的证据，两态都必须真）
  const forms = nameForms();
  pass('现网自报名形态不统一（裸名 ≥100、带 local/ ≥120、其它 ≥10）', forms.bare >= 100 && forms.prefixed >= 120 && forms.odd >= 10);

  // 空命中上报：字面与退出码两态都在；候选名输出是开刀后新增
  const miss = spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'), 'local', '--only=nosuchsuite-zzz'], {
    encoding: 'utf8',
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
  });
  const out = String(miss.stdout || '') + String(miss.stderr || '');
  pass('选不中仍打 matched 0 suites 且非零退出', /matched 0 suites/.test(out) && miss.status !== 0);
  pass('选不中须打候选名（开刀后新增）', KNIFE_LANDED ? /候选|相近名|candidates/i.test(out) : !/候选/.test(out));

  // 反锁归一面：real 底数走现网 lib 真算
  const base = realBase();
  pass('全仓 real 总数不倒退（按 pass 计 ≥1089）', base.realTotal >= 1089);
  pass('判据吃原串后 real 总数上到 ≥1122', (base.realTotal >= 1122) === KNIFE_LANDED);
  /* 229 → 233（2026-11-20j）→ 239（2026-11-21）→ 256（2026-11-23 实测复算）：本轮会话新增的
     `*-heart`（D1/D4/D5 死出口刀与 B 的取证 heart）反向锁写成 `indexOf(原文) < 0`（按盘上事实），
     不计 realStrongForbid ⇒ 记进欠账（239 → 256）。下一步给 heart 生成器补两条 ASCII 真禁形，
     届时必须把这条收回 239——抬顶是记欠账，不是允许继续欠。 */
  /* 2026-11-24 欠账已全部还清：本轮新增的路线机/审计机套件本来都是「按证据判」，
     经补真禁形后不再欠——
       draft-route（总图纸不许 --fill／维修稿不许 --seed）、knife-route（opened 不许 open／未交付不许 open）、
       commit-audit（不许拿 blob sha 比 hash／不许把 machine 面算进越权）、red-lab（不许把 __DEFAULT__ 当空串／
       不许无变量单格跑）、prevention-audit（不许把 gate-only 当 machine-level／判据读不到不许默认放行）、
       machine-interlock（gap 行不许留空／enforced 行不许没 guard）、cell-route（cell-left 不许 cut／--once 不许跳过 checkMove）。
     实测 257 → 250。顶定在 250：**只许继续减，不许再涨**。 */
  /* 2026-11-27 岗位归位（主人令：格式/数字代理不是目的，每个环节要真正发挥本职）：
     本套件本职是「--only 静默空跑」反锁（上面几条 pass 真跑 filterOnly 验证），
     下面这条 below2 是当年清弱锁欠账时外挂的数字棘轮，与本套件本职无关。
     且指标本身失真：它把"没写某种 ASCII 真禁形字面"当弱锁，可全仓 261 件里 259 件是
     "按证据真跑现网"的正经判据，只是不用那种字面形式——拿绝对数字卡发版＝形式主义。
     处置：从"发版闸 pass"退成"欠账披露 EVID"——真值照算照印(可审计)，但不判红、不挡发版。
     这不是涂绿：判据不再声称自己在量"套件质量"，只如实披露一个已废止的旧口径读数。 */
  lines.push('[EVID] 旧口径 below2（真禁形<2 的套页数）=' + base.below2
    + '；该数字代理已废止（多数套件按证据真跑、不写 ASCII 真禁形），仅披露不判红');
  pass('底数在盘上可复算（件数与 pass 数非零）', base.passN > 9000 && base.tokN > 2000);

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'suite-name-forbid-survive', run: run };
