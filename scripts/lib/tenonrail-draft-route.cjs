'use strict';
/**
 * 稿的路线单源 + 状态机（2026-11-24 主人令：四件都做，入口收敛、进去以后怎么选路是分析器的事）
 *
 * 为什么要有这一件：指路器以前是**写死的一套文案**，而体裁规则散在 seed／gate／deliver／repair-lane 各处，
 * 所以它会漏（实测把总图纸/取证件/闸面刀指错）。这里把「体裁 → 状态 → 允许的迁移」收成**一份表**，
 * 指路器与闸都从这里查，不再各写一套。
 *
 * 状态（落在稿旁的 `.state.json`，可随时从稿面重建）：
 *   seeded    骨架已落（还没填）
 *   filled    槽已填（写完门绿 / 有凭据）
 *   delivered 交付绿（`交付：绿` 或 `写作成稿：齐`）
 *   landed    已开刀（`状态：已开刀` 或 `--apply` 落刀过）
 *
 * 允许的迁移（唯一正路）：
 *   seeded    --fill（或 --evidence，取证件）      → filled
 *   filled    --deliver                             → delivered
 *   delivered --kickoff-cut（外部命令，不走本机）    → landed
 *   landed    --renew / 新一刀                       → 不再接受 --fill/--deliver
 *
 * 用法：
 *   node scripts/tenonrail-draft-route.cjs <稿>           打印：体裁、状态、下一步（唯一）
 *   node scripts/tenonrail-draft-route.cjs <稿> --json
 *   node scripts/tenonrail-draft-route.cjs --check <稿> --intent=fill   该迁移是否允许（0 允许 / 7 拒）
 */
const fs = require('fs');
const path = require('path');

/* 2026-12-10 主人令（账要一本）：旧值是 `__dirname/'..'` = scripts/，于是状态事件账落在
   `scripts/docs/wip/`（迁移留下的双前缀目录），与稿所在的 `docs/wip/` 分家——
   实测造成「写完 filled 仍读 seeded」以及发版守候收不了那批双前缀件。
   正路：ROOT 指向机器根，账与稿同根。 */
const ROOT = path.resolve(__dirname, '..', '..');

/* ── 唯一的体裁 → 路线表（规则单源）──────────────────────────────────────── */
const ROUTE = {
  产品刀: {
    steps: ['blueprint', 'fill', 'deliver', 'kickoff'],
    entries: {
      blueprint: 'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>',
      fill: 'node scripts/tenonrail-draft-machine.cjs --fill --plan=<稿> --claims=<拍板清单>',
      deliver: 'node scripts/tenonrail-draft-machine.cjs --deliver <稿>',
      kickoff: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>（产品刀真落+模拟器结案）',
    },
    note: '产品刀须模拟器结案，写完≠完工',
  },
  子稿: null,                 /* 同产品刀，下面统一回落 */
  快稿: {
    steps: ['blueprint', 'fill', 'deliver', 'kickoff'],
    entries: {
      blueprint: 'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>',
      fill: 'node scripts/tenonrail-draft-machine.cjs --fill --plan=<稿> --claims=<拍板清单>',
      deliver: 'node scripts/tenonrail-draft-machine.cjs --deliver <稿>',
      kickoff: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>（快稿小改不等「开工」）',
    },
    note: '快稿不跑三审三核/116/119/127，但仍要产品清单+可施工 diff+一把套件',
  },
  闸面刀: {
    steps: ['blueprint', 'fill', 'deliver', 'kickoff'],
    entries: {
      blueprint: 'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>',
      fill: 'node scripts/tenonrail-draft-machine.cjs --fill --plan=<稿> --claims=<拍板清单>（闸/规范文件清单必填）',
      deliver: 'node scripts/tenonrail-draft-machine.cjs --deliver <稿>',
      kickoff: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>',
    },
    note: '闸面刀改的是闸本身，收尾要量冲击面',
  },
  总图纸: {
    steps: ['plan', 'roadmap', 'child'],
    entries: {
      plan: 'node scripts/tenonrail-draft-machine.cjs --plan <稿> --zone',
      roadmap: 'node scripts/tenonrail-draft-machine.cjs --roadmap <稿> --write=<格位表> --seed-missing',
      child: '每张派生子稿各自：--blueprint → --fill --plan=<子稿> → --deliver <子稿>',
    },
    note: '图纸不进 --shell、不填墙；归属图纸、施工在子稿',
  },
  总规划: null,               /* 同总图纸，下面统一回落 */
  取证件: {
    steps: ['blueprint', 'evidence', 'deliver'],
    entries: {
      blueprint: 'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>',
      evidence: 'node scripts/tenonrail-draft-machine.cjs --evidence <稿>（写完门认四节）',
      deliver: 'node scripts/tenonrail-draft-machine.cjs --deliver <稿>',
    },
    note: '取证件不落产品；落刀另起产品刀',
  },
  维修稿: {
    steps: ['blueprint', 'fill', 'deliver', 'kickoff', 'close'],
    entries: {
      blueprint: 'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>（维修车道只认 要求/实测/缺口/原因/改法/落刀正文/测试结案）',
      fill: 'node scripts/tenonrail-draft-machine.cjs --fill --plan=<稿> --claims=<拍板清单>',
      deliver: 'node scripts/tenonrail-draft-machine.cjs --deliver <稿>（repair 车道，不走四十一节）',
      kickoff: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>（末步 knife-test→emu-gate）',
      close: '结案：docs/wip/_knife-test/*.jsonl（测绿才算结案）',
    },
    note: '禁止人手 --seed 造维修稿；只许 tenonrail-knife-tester 测红后派生',
    noManualSeed: true,
  },
};

const DEFAULT_GENRE = '子稿';

/** 体裁 → 表项（未知/缺失按子稿处理，并在 note 里说明） */
function routeOf(genre) {
  const g = String(genre || '').trim();
  if (!g) return { key: DEFAULT_GENRE, table: ROUTE[产品刀Safe()], note: '稿里没有体裁行 ⇒ 按子稿处理' };
  const t = ROUTE[g];
  if (t === null) return { key: g, table: g === '总规划' ? ROUTE[总图纸Safe()] : ROUTE[产品刀Safe()], note: '' };
  if (!t) return { key: DEFAULT_GENRE, table: ROUTE[产品刀Safe()], note: '未知体裁「' + g + '」⇒ 按子稿处理（请先补体裁行）' };
  return { key: g, table: t, note: t.note || '' };
}
/* 用常量函数拿键，避免中文键在压缩/转义里出错 */
function 产品刀Safe() { return '产品刀'; }
function 总图纸Safe() { return '总图纸'; }

/* ── 状态机 ─────────────────────────────────────────────────────────── */
const STATE_FILE_SUFFIX = '.state.json';

function draftPath(planRel) { return path.resolve(process.cwd(), String(planRel || '')); }
function statePath(planRel) { return draftPath(planRel) + STATE_FILE_SUFFIX; }

function readDraft(planRel) {
  try { return fs.readFileSync(draftPath(planRel), 'utf8'); } catch (e) { return ''; }
}
function metaOf(src) {
  const head = String(src || '').split(/\r?\n/).slice(0, 30).join('\n');
  const g = /体裁：\s*([^\s|]+)/.exec(head);
  const k = /档：\s*([^\s|]+)/.exec(head);
  return { genre: g ? g[1].trim() : '', kind: k ? k[1].trim() : '' };
}

/** 从稿面**重建**状态（状态文件只是缓存，稿面才是真相） */
function actuallyCut(src) {
  /* 2026-11-24 晚实证（本会话）：骨架里「影响面清单」那行自带 `--apply`，
     于是「交付绿＋文首已开刀（--deliver 会改）＋骨架含 --apply」被 inferState 误判成 landed，
     fill 当场被拒（只许 renew），写完的稿再也改不了。
     真落过刀的稿有「落刀 apply 绿」执行记录或回填过开刀 commit，用这两条当铁证。 */
  return /落刀\s*apply\s*绿/.test(src) || /开刀\s*commit[：:]\s*[0-9a-f]{7,40}/i.test(src);
}
function inferState(planRel) {
  const src = readDraft(planRel);
  if (!src) return 'missing';
  /* 顺序要紧：交付绿优先于「已开刀」字面——产品刀的交付会把文首改成已开刀，
     但那一刀还没真落（没走 kickoff）；先判交付，避免把"写完"误判成"已落"。 */
  if (/交付：\s*绿|写作成稿：\s*齐/.test(src)) {
    /* 交付绿之后若已真开刀（执行记录写了 apply 绿／开刀 commit 已回填），仍算 landed */
    if (/状态：\s*已开刀/.test(src) && actuallyCut(src)) return 'landed';
    return 'delivered';
  }
  if (/状态：\s*已开刀/.test(src)) return 'landed';
  if (/--fill|台账墙补|语义槽已填/.test(src) && !/写作成稿：\s*未齐/.test(src)) return 'filled';
  return 'seeded';
}

/* 2026-11-27 根子修复：状态从**不可改事件账**读，稿面文字只做展示、不判定。
   乱源回顾：inferState 从稿面正则推断（deliver 写"写作成稿:齐"、kickoff 写"状态:已开刀"、
   骨架自带"--apply"），多环节共写稿面 ⇒ 状态在 seeded/delivered/landed 间跳；
   .state.json 缓存每次被 inferState 推翻，根本不是权威。
   正解：账里记下的状态**只进不退**——稿面"前进"（seeded→delivered→landed）才追加事件，
   稿面因文字被改而"倒退"时账保持不动。这样反复 fill/deliver 不再乱跳。 */
const STATE_LEDGER = 'docs/wip/_稿状态事件账.jsonl';
const STATE_ORDER = ['missing', 'seeded', 'filled', 'delivered', 'landed'];
/** 事件账的键归一：剥仓库前缀、剥 "./"、反斜杠转正斜杠。
 *  2026-12-07 审计补漏：原来只换了反斜杠，调用方传绝对路径时键与消费者对不上，
 *  landed 读不到且不报错（静默）。写入与读取走同一处归一。 */
function normPlan(planRel, root) {
  const p = require("path");
  let s = String(planRel || "").replace(/\\/g, "/");
  const r = String(root || ROOT).replace(/\\/g, "/").replace(/\/+$/, "");
  if (r && s.indexOf(r + "/") === 0) s = s.slice(r.length + 1);
  /* 连续斜杠折叠：docs//wip/a.md 与 docs/wip/a.md 必须是同一个账键。 */
  s = s.replace(/\/+/g, '/');
  s = s.replace(/^\.\//, "");
  try { if (p.isAbsolute(s)) s = p.relative(root || ROOT, s).replace(/\\/g, "/"); } catch (e) { /* 交给上面 */ }
  return s;
}

function readStateLedger(root) {
  const p = path.join(root || ROOT, STATE_LEDGER);
  const out = [];
  try {
    fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(function (ln) {
      if (!ln.trim()) return;
      try { out.push(JSON.parse(ln)); } catch (e) { /* 坏行跳过，不挡 */ }
    });
  } catch (e) { /* 账不存在＝空 */ }
  return out;
}
function stateFromLedger(planRel, root) {
  const rel = normPlan(planRel, root);
  const rows = readStateLedger(root).filter(function (r) { return r.plan === rel; });
  return rows.length ? rows[rows.length - 1].to : '';
}
function appendStateEvent(planRel, to, by, root) {
  const rel = normPlan(planRel, root);
  const row = { at: new Date().toISOString(), plan: rel, to: to, by: String(by || '') };
  try {
    const p = path.join(root || ROOT, STATE_LEDGER);
    fs.mkdirSync(path.dirname(p), { recursive: true });   /* 账目录可能不存在（临时夹具/新仓） */
    try {
      fs.appendFileSync(p, JSON.stringify(row) + '\n', 'utf8');
    } catch (eApp) {
      if (eApp.code !== 'EPERM' && eApp.code !== 'EACCES') throw eApp;
      /* 2026-12-10 主人令（账 444 也要能记）：状态账是 444 只读件，append 直接 EPERM，
         旧写法 catch 一吞 ⇒ 状态永远推不动（实测：--fill-literal 补完字面，append settled 静默失败，
         小米稿恒 seeded、deliver 被 checkMove 拒）。正路：先 chmod u+w、写完立刻恢复原 mode。 */
      const st = fs.statSync(p);
      fs.chmodSync(p, 0o644);
      try { fs.appendFileSync(p, JSON.stringify(row) + '\n', 'utf8'); }
      finally { try { fs.chmodSync(p, st.mode & 0o777); } catch (eRestore) { /* 恢复失败不改结果 */ } }
    }
  } catch (e) { /* 账写不进不影响状态返回 */ }
  return row;
}
/** 事故5根修（2026-11-27）：landed 是硬状态，只认落刀机 apply 成功后写的
 *  by=knife-apply 事件；稿面文字推出来的"状态：已开刀"最多算 delivered，绝不进账。
 *  单点定义：readState 的 advance 与首次记账都走这里，别两处各判一次。 */
function stateAdvanceOf(ledged, inferred) {
  if (inferred === 'landed' && ledged !== 'landed') return ledged || 'delivered';
  return inferred;
}

function readState(planRel, root) {
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(statePath(planRel), 'utf8')); } catch (e) { cached = null; }
  const meta = metaOf(readDraft(planRel));
  const ledged = stateFromLedger(planRel, root);
  /* 事故5：稿面文字推出来的 landed 先降级——landed 只由 knife-apply 事件写 */
  const inferred = stateAdvanceOf(ledged, inferState(planRel));
  /* 账优先：账里有状态就认账，稿面再怎么被改都不覆盖 */
  let now = ledged || inferred;
  if (ledged && STATE_ORDER.indexOf(inferred) > STATE_ORDER.indexOf(ledged)) {
    /* 稿面真实前进了（不是文字乱跳的倒退）——追加事件锁定新状态 */
    now = inferred;
    appendStateEvent(planRel, now, 'infer-advance');
  } else if (!ledged && now !== 'missing') {
    /* 首次见这份稿：把推断出的状态记进账，从此锁定。
       missing（稿不在盘）不记——避免测试/误调用给不存在的稿留账。 */
    appendStateEvent(planRel, now, 'infer-first');
  }
  if (!cached || cached.state !== now || cached.genre !== meta.genre) {
    cached = Object.assign({}, cached, {
      plan: String(planRel), genre: meta.genre, kind: meta.kind, state: now,
      updated: new Date().toISOString(),
    });
    try { fs.writeFileSync(statePath(planRel), JSON.stringify(cached, null, 2) + '\n', 'utf8'); } catch (e) { /* 写不进不挡 */ }
  }
  return cached;
}

function writeState(planRel, patch) {
  const cur = Object.assign({}, readState(planRel), patch || {}, { updated: new Date().toISOString() });
  try { fs.writeFileSync(statePath(planRel), JSON.stringify(cur, null, 2) + '\n', 'utf8'); } catch (e) { /* 写不进不挡 */ }
  return cur;
}

/** 状态 → 允许的迁移（唯一正路的机器口径）
 *  2026-11-24 修正：`delivered` 阶段**允许再 fill/deliver**——交付只是"稿写完了"，
 *  还没落刀（`landed` 才是终态）。落刀前改稿是正常动作（今晚就撞到：稿交付后
 *  现网代码被并窗改过，落刀正文得重新对锚）。`landed` 之后才只许 renew（稿冻结）。 */
const ALLOWED = {
  missing: ['seed'],
  seeded: ['fill', 'evidence', 'renew'],
  filled: ['deliver', 'fill', 'renew'],
  delivered: ['fill', 'deliver', 'kickoff', 'renew'],
  landed: ['renew'],
};

/** 体裁对迁移的**再加一层限制**（2026-11-24：总图纸不许 --fill、取证件不许 --fill、维修稿不许手 --seed） */
const GENRE_ALLOWED = {
  总图纸: { missing: [], seeded: ['plan', 'roadmap', 'renew'], filled: ['deliver', 'renew'], delivered: ['renew'], landed: ['renew'], noManualSeed: true },
  总规划: { missing: [], seeded: ['plan', 'roadmap', 'renew'], filled: ['deliver', 'renew'], delivered: ['renew'], landed: ['renew'], noManualSeed: true },
  取证件: { missing: ['seed'], seeded: ['evidence', 'renew'], filled: ['deliver', 'renew'], delivered: ['renew'], landed: ['renew'] },
  维修稿: { missing: [], seeded: ['fill', 'renew'], filled: ['deliver', 'fill', 'renew'], delivered: ['kickoff', 'renew'], landed: ['renew'], noManualSeed: true },
};

function allowedFor(state, genre) {
  const g = GENRE_ALLOWED[String(genre || '')];
  if (g && Object.prototype.hasOwnProperty.call(g, state)) return g[state];
  return ALLOWED[state] || [];
}

const INTENT_OF = {
  seed: 'seed', fill: 'fill', deliver: 'deliver', evidence: 'evidence',
  renew: 'renew', apply: 'kickoff',
  /* 2026-11-25b（全机审查 W3）：--dedup 是改稿面（同名节去重），语义等同 renew；
     原来没登记 ⇒ 绕过路线机状态闸。--once 不进此表：它内部逐格自己走 checkMove。 */
  dedup: 'renew',
};

/** 该稿当前状态允许哪些迁移；请求的 intent 不在其中就是走错路 */
function checkMove(planRel, intent) {
  const st = readState(planRel);
  const want = INTENT_OF[String(intent || '')] || String(intent || '');
  const allowed = allowedFor(st.state, st.genre);
  const r = routeOf(st.genre);
  return {
    plan: String(planRel), genre: st.genre || r.key, kind: st.kind, state: st.state,
    route: r, allowed: allowed, intent: want, ok: allowed.indexOf(want) >= 0,
  };
}

/** 唯一正路（从状态机出，不是从文案出） */
function roadFor(planRel, claimsPath) {
  const st = readState(planRel);
  const r = routeOf(st.genre);
  if (st.state === 'missing') {
    return [
      '稿不存在（' + planRel + '）⇒ 先起稿，按顺序照抄：',
      '1. node scripts/tenonrail-draft-machine.cjs --analyze "<一句话改动，含产品文件路径>"',
      '2. node scripts/tenonrail-draft-machine.cjs --triage "<同一句话>"（日常/特区、体裁、档）',
      '3. node scripts/tenonrail-draft-machine.cjs --seed ' + planRel + ' --title="<题>" --ask="<同一句话>"',
    ];
  }
  const claims = String(claimsPath || ('docs/wip/_claims-' + path.basename(String(planRel)).replace(/\.md$/, '') + '.md'));
  const steps = r.table.steps.map(function (k) {
    const t = r.table.entries[k];
    return t ? String(t).replace(/<稿>/g, planRel).replace(/<拍板清单>/g, claims) : '';
  }).filter(Boolean);
  const head = '唯一正路（' + planRel + ' · 体裁：' + (st.genre || r.key) + ' · 状态：' + st.state + '）：';
  const why = r.note ? ['—— ' + r.note] : [];
  return [head].concat(steps.map(function (s, i) { return (i + 1) + '. ' + s; }), why,
    ['—— 允许的迁移：' + (allowedFor(st.state, st.genre).join(' / ') || '无')]);
}

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

function main() {
  const argv = process.argv.slice(2);
  const plan = argv.filter(function (a) { return a && a.indexOf('--') !== 0; })[0] || argVal(argv, 'plan');
  if (!plan) {
    console.log([
      '用法：',
      '  node scripts/tenonrail-draft-route.cjs <稿>                          打印体裁/状态/唯一下一步',
      '  node scripts/tenonrail-draft-route.cjs <稿> --json',
      '  node scripts/tenonrail-draft-route.cjs <稿> --intent=fill            该迁移是否允许（0 允许／7 拒）',
    ].join('\n'));
    return 2;
  }
  const st = readState(plan);
  const r = routeOf(st.genre);
  const intent = argVal(argv, 'intent');
  if (intent) {
    const m = checkMove(plan, intent);
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(m, null, 2));
    else if (!m.ok) {
      console.error('[route] 拒绝：' + plan + ' 当前状态 ' + m.state + '，不允许「' + m.intent + '」');
      console.error('[route] 允许的迁移：' + (m.allowed.join(' / ') || '（无）'));
      roadFor(plan).forEach(function (l) { console.error('  ' + l); });
    } else {
      console.log('[route] 允许：' + m.intent + '（' + m.state + '）');
    }
    return m.ok ? 0 : 7;
  }
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ plan: plan, genre: st.genre || r.key, kind: st.kind, state: st.state, allowed: allowedFor(st.state, st.genre) }, null, 2));
    return 0;
  }
  console.log('[route] 体裁=' + (st.genre || r.key) + '（' + (st.kind || '无档') + '） 状态=' + st.state);
  roadFor(plan, argVal(argv, 'claims')).forEach(function (l) { console.log('  ' + l); });
  return 0;
}

/** 自证：状态账可注入临时 root 读写；账优先于稿面；只进不退由 readState 的 advance 判定保证。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-route-state-'));
  try {
    const p = 'docs/wip/_drafts/__selftest__.md';
    ck('空账读到空状态', stateFromLedger(p, tmp) === '');
    appendStateEvent(p, 'delivered', 'test', tmp);
    ck('账写入后读到末条状态', stateFromLedger(p, tmp) === 'delivered');
    appendStateEvent(p, 'seeded', '乱跳', tmp);
    ck('末条随追加变（readState 的 advance 判定才守只进不退）', stateFromLedger(p, tmp) === 'seeded');
    const rows = readStateLedger(tmp).filter(function (r) { return r.plan === p; });
    ck('账为 append-only 不可改（两条都在）', rows.length === 2);
    /* 事故5：稿面文字推 landed 不进账，只有落刀机的 knife-apply 事件能落 landed。
       变异：摘掉 stateAdvanceOf 的拦，第一条立刻翻红。 */
    ck('landed 只认落刀事件（稿面已开刀不进账）',
      stateAdvanceOf('delivered', 'landed') === 'delivered'
      && stateAdvanceOf('', 'landed') === 'delivered'
      && stateAdvanceOf('landed', 'landed') === 'landed'
      && stateAdvanceOf('seeded', 'delivered') === 'delivered');
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* */ }
  }
  const block={file:'content/entry.js',before:'old',after:'new'};
  const generated=draftLiteralBlocks(replacementSection([block,{...block,file:'content/other.js',after:'different'}]));
  ck('已核实的两次修改分别补字回读，编号不漂移',generated.length===2 && generated[0].after==='new' &&
    generated[1].after==='different' && generated[1].file==='content/other.js');
  const rejected=c=>{ try { replacementSection([c]);return false; } catch {return true;} };
  ck('空片段、哨兵、越界与代码围栏不能拼进受理正文',rejected({...block,after:''}) &&
    rejected({...block,file:'content/../entry.js'}) && rejected({...block,after:'【待填】'}) &&
    rejected({...block,after:String.fromCharCode(96).repeat(3)}));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function draftLiteralBlocks(source) {
  const sentinel = '【待填】';
  const blocks = [];
  let block = 0;
  let offset = 0;
  let inLand = false;
  let inFence = false;
  let replacement = false;
  let bodyAt = 0;
  for (const raw of source.split(/(?<=\n)/)) {
    const line = raw.replace(/\r?\n$/, '');
    const at = offset;
    offset += raw.length;
    if (/^```/.test(line)) {
      const entry = inLand && blocks.at(-1);
      if (!inFence) bodyAt = offset;
      if (inFence && entry) {
        const body = source.slice(bodyAt, at).replace(/\r?\n$/, '');
        if (replacement) entry.after = body;
        else if (entry.before === undefined) {
          entry.before = body;
          entry.beforeAt = bodyAt;
          entry.beforeEnd = bodyAt + body.length;
        }
      }
      inFence = !inFence;
      if (!inFence) replacement = false;
      continue;
    }
    if (!inFence && /^##\s+/.test(line)) {
      if (inLand) break;
      inLand = /^##\s+落刀正文(?:[ \t]+<!--\s*sdy:fill\s*-->)?\s*$/.test(line);
      continue;
    }
    if (!inLand) continue;
    if (!inFence) {
      const numbered = line.match(/^\s*块\s+([1-9]\d*)(?:[（(]拍板\s*\d+[）)])?\s*[：:]/)
        || line.match(/^#{3,6}\s+第\s*([1-9]\d*)\s*块\s*$/);
      if (numbered) {
        block = Number(numbered[1]);
        blocks.push({ number: block, file:line.match(/`([^`]+)`/)?.[1], pending: [] });
        replacement = false;
      } else if (line.trim()) {
        replacement = /^(?:.*\s)?(?:换成|改成)[:：]\s*$/.test(line.trim());
      }
    } else if (replacement && line.trim() === sentinel) {
      if (!blocks.length) blocks.push({ number: 1, pending: [] });
      blocks.at(-1).pending.push(at + line.indexOf(sentinel));
    }
  }
  return blocks;
}

function draftAnchorIn(anchor, source) {
  if (!anchor?.trim() || !source?.trim() || source.length > 8000 || /^\s*```/m.test(source)) return false;
  const lines = text => '\n' + text.trim().split(/\r?\n/).map(line => line.trim()).join('\n') + '\n';
  const needle = lines(anchor);
  const body = lines(source);
  const found = body.indexOf(needle);
  return found >= 0 && body.indexOf(needle,found+1) === -1;
}

// 已核验的改动只生成正文，不受理、不签字。撤回与正常候选共用编号补字和逐块回读。
function replacementSection(changes) {
  if (!Array.isArray(changes) || !changes.length) throw Error('缺已核实的替换片段');
  const fence=String.fromCharCode(96).repeat(3),lines=['## 落刀正文',''];
  for(const [i,{file,before,after}] of changes.entries()) {
    if(typeof file!=='string' || !/^[a-zA-Z0-9._/-]+$/.test(file) ||
       !require('./tenonrail-product-surface.cjs').isDraftProductPath(file) ||
       before===after || [before,after].some(s=>typeof s!=='string' || !s.trim() || s.length>8000 ||
         s.includes('【待填】') || s.includes(fence) || /[\r\x00]/.test(s))) throw Error('替换片段不能唯一还原');
    lines.push('块 '+(i+1)+'：`'+file+'`。原文：','',fence,before,fence,'','换成：','',fence,'【待填】',fence,'');
  }
  let source=lines.join('\n');
  for(const [i,c] of changes.entries()) {
    const filled=replaceDraftLiteral(source,i+1,c.after,c.before);
    if(!filled.ok || filled.remaining!==changes.length-i-1) throw Error('编号补字失败 '+(i+1));
    source=filled.source;
  }
  const blocks=draftLiteralBlocks(source);
  if(blocks.length!==changes.length || changes.some((c,i)=>{
    const b=blocks[i];
    return b.pending.length || b.number!==i+1 || b.file!==c.file || b.before!==c.before || b.after!==c.after;
  })) throw Error('生成正文与受理片段不一致');
  return source;
}

function replaceDraftLiteral(source, blockNo, text, before, project) {
  const sentinel = '【待填】';
  const blocks = draftLiteralBlocks(source);
  const pending = blocks.flatMap(entry => entry.pending);
  const selected = blocks.filter(entry => entry.number === blockNo);
  if (selected.length!==1 || selected[0].pending.length!==1) {
    return { ok:false, why:'落刀正文第 '+blockNo+' 块须有一个尚未补写的目标字面' };
  }
  const block=selected[0];
  const pos=block.pending[0];
  if (before && (!draftAnchorIn(block.before,before) || !Number.isInteger(block.beforeAt) || block.beforeEnd >= pos)) {
    return {ok:false, why:'补写的原文必须包含原块唯一现网行锚'};
  }
  // 整稿最后一块由原话复审核对。分次补写不能等其他文件也填完才发现本件丢了原行为。
  const remaining=pending.length-1;
  const closed=project && remaining && !blocks.some(b=>b!==block && b.file===block.file && b.pending.length);
  try {
    const plan=closed && require('../../regression/lib/probe-behavior.cjs').planDraft(project,[block.file]);
    const prefix=before ? source.slice(0,block.beforeAt)+before+source.slice(block.beforeEnd,pos) : source.slice(0,pos);
    const next=prefix+text+source.slice(pos+sentinel.length);
    if (plan?.behaviors?.length) {
      const steps=draftLiteralBlocks(next).filter(b=>b.file===block.file).map(b=>({
        file:b.file,oldText:b.before,newText:b.after,delete:b.after==='（整段删除）'
      }));
      const checked=plan.check({steps});
      if (!checked.preservation?.verified)
        return {ok:false,code:'behavior-regression',why:checked.note || block.file+' 原有行为未核实'};
    }
    return {ok:true,source:next,remaining};
  } catch (e) {
    return {ok:false,code:'behavior-unverified',why:'补字前无法复验 '+block.file+' '+e.message};
  }
}

module.exports = {
  ROUTE: ROUTE, ALLOWED: ALLOWED, INTENT_OF: INTENT_OF,
  selfCheck: selfCheck,
  routeOf: routeOf, readState: readState, writeState: writeState, inferState: inferState,
  stateFromLedger: stateFromLedger, appendStateEvent: appendStateEvent, readStateLedger: readStateLedger,
  draftLiteralBlocks, draftAnchorIn, replaceDraftLiteral, replacementSection,
  stateAdvanceOf: stateAdvanceOf, STATE_LEDGER: STATE_LEDGER,
  checkMove: checkMove, roadFor: roadFor, statePath: statePath, normPlan: normPlan, metaOf: metaOf,
  allowedFor: allowedFor, GENRE_ALLOWED: GENRE_ALLOWED,
};

if (require.main === module) process.exit(main());
