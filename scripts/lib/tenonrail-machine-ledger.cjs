'use strict';
/**
 * 鲁班锁 · 机器写账（机器唯一写入者的物证）
 *
 * 主人 2026-11-16 令：「让落刀和写稿，必须走机器，堵死手动写稿、手动改稿和手动落刀。」
 * 口径件拦不住手，所以这里给「机器写过」留物证：机器每次写盘（seed/fill/renew/apply）
 * 记一行 `路径 + 内容哈希`；提交时由 pre-commit 比对，哈希不符或查无记录即判红。
 *
 * 三段判据：
 *   A 手写稿  —— `docs/wip/_drafts/**.md` 新增（A）但账里查无记录
 *   B 手改稿  —— 该稿当前内容哈希 ≠ 账里最后一次机器写入的哈希
 *   C 手落刀  —— 产品面代码（content/api/includes/mobile/tools）改动，账里查无 apply 记录
 *
 * 边界：本件只判「有没有机器物证」，不判稿好不好、不判刀对不对——那些归六项/双门/postflight。
 *       `scripts/` 与 `docs/`（除 _drafts）不算落刀面：机器自我进化与口径件不走 knife-line。
 *       紧急放行仍是 git 原生 `--no-verify`，本件不另开例外口子。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const LEDGER_REL = 'docs/wip/_机器写账.jsonl';

/* 落刀面：手改这些＝绕过 knife-line --apply */
const KNIFE_FACE = [
  'content/', 'api/', 'includes/', 'mobile/', 'tools/', 'pay/', 'download/', 'share/', 'legal/',
  'index.php', 'player.php', 'manifest.php', 'sw.js'
];
/* 稿面：写与改必须来自 draft-machine。_drafts 是施工夹；未开刀在途子稿在 docs 根上。
   体裁拦截（2026-11-18）：文首写明总规划／总图纸／子稿／快稿的 md，不限路径。无体裁行不认。 */
const DRAFT_FACE_RE = /^(docs\/wip\/_drafts\/[^/]+\.md|docs\/02-在途-[^/]+\.md)$/;
const identity = require('./tenonrail-plan-deep-root.cjs');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

/* 总账例外（2026-11-19）：`docs/02-在途-*` 里既有落刀子稿，也有总规划／总图纸。
   总账的正文（目录行、变更日志、分格表旁的说明）由人核，机器只从 `## 分格表` 派生格位表；
   写稿机没有任何命令能写它们的散文——`--fill` 只按格填槽、`--renew` 只重钉行号。
   照旧当稿面判，结果是「每改一行变更日志就得 --no-verify 才能提交」，那不叫物证，叫把物证关掉。
   所以：体裁是总规划／总图纸的不进稿面；子稿／快稿／无体裁照旧（那才是台账墙会丢的那类）。
   不是放宽：总图纸被手改后，`## 分格表` 与格位表 json 的一致性仍由 `--roadmap` 现读现核。 */
function bodyOf(n, src) {
  if (src != null) return src;
  try {
    const f = path.join(ROOT, n.split('/').join(path.sep));
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  } catch (e) { return ''; }
}

function isLedgerDoc(n, body) {
  if (n.indexOf('docs/') !== 0) return false;
  const id = identity.parseIdentity(body);
  return id.kind === identity.KIND_PLAN || id.kind === identity.KIND_DRAWING;
}

function isDraftPath(p, src) {
  const n = norm(p);
  if (isLedgerDoc(n, bodyOf(n, src))) return false;
  return DRAFT_FACE_RE.test(n);
}

function isDraftFace(rel, src) {
  const n = norm(rel);
  const body = bodyOf(n, src);
  /* 总账先判：见上面「总账例外」。放在体裁兜底之前，否则同一份总图纸会从
     mustMachineGenre 那条支路又回到稿面（2026-11-19 实测踩过这一脚）。 */
  if (isLedgerDoc(n, body)) return false;
  if (isDraftPath(n, body)) return true;
  if (!/\.md$/i.test(n) || n.indexOf('docs/') !== 0) return false;
  return identity.mustMachineGenre(body);
}

function isKnifeFace(p) {
  const n = norm(p);
  if (n.indexOf('docs/') === 0) return false;
  if (n.indexOf('scripts/') === 0) return false;
  return KNIFE_FACE.some(function (pre) {
    return pre.slice(-1) === '/' ? n.indexOf(pre) === 0 : n === pre;
  });
}

/** 机器件归属（2026-11-29）："唯一对外暴露的修改只能是直写者"——所以这里的机器件是
 *  可执行/可判的**代码**：scripts/** 与 regression/local/**（判据套件）。
 *  ✗ 不含 regression/manifests/** 与 regression/domains/**：那是机器写出来的**数据账**
 *    （工具册/域基线/发版读数），各有自己的 --write / --sync 产出通道，走 edit-tail 的 ledger 归属；
 *    把它们当"机器件"会逼工具册走直写者（荒唐），且发版链每轮自动写册会被判成裸改。
 *  与直写者 tenonrail-machine-edit.cjs 同源核对：tail 判它是不是灰区机器件，再收窄到代码边界。 */
function isMachineFace(p) {
  const n = norm(p);
  if (isDraftFace(n) || isKnifeFace(n)) return false;   // 稿/产品件走各自的 A/C 判定
  if (!/^(scripts\/|regression\/local\/)/.test(n)) return false;  // 数据账不是机器件
  try {
    return require('./tenonrail-edit-tail.cjs').filterTailPaths([n]).length > 0;
  } catch (e) { return false; }                          // 零件不在时向后兼容（不误伤）
}

/* 内容哈希走 sha256 前 16 位：够防撞，又短到人眼可核 */
function hashOfText(text) {
  return crypto.createHash('sha256').update(Buffer.isBuffer(text) ? text : String(text), 'utf8').digest('hex').slice(0, 16);
}

function hashOfFile(root, rel) {
  const p = path.join(root || ROOT, norm(rel));
  if (!fs.existsSync(p)) return null;
  const st = fs.statSync(p);
  if (!st.isFile()) return null;
  return hashOfText(fs.readFileSync(p));
}

/** 暂存面（index）的内容哈希：判「提交进去的是什么」，不是「工作树现在是什么」。
 *  取不到（git 失败、路径不在 index）返回 null，由调用方 fail-closed。 */
function hashOfIndex(root, rel, opts) {
  try {
    const buf = cp.execFileSync('git', ['show', ':' + norm(rel)], {
      cwd: root || ROOT, maxBuffer: 64 * 1024 * 1024,
    });
    if (!opts || (!opts.crlf && !opts.lf) || buf.includes(0)) return hashOfText(buf);
    let text = buf.toString('utf8');
    if (!Buffer.from(text,'utf8').equals(buf)) return hashOfText(buf);
    /* index 里是 LF（core.autocrlf=true），工作树可能是 CRLF；账本记的是工作树。
       这两种行尾差异不算「手改」，判据仍看内容。 */
    if (opts && opts.crlf) text = text.replace(/\r?\n/g, '\r\n');
    if (opts && opts.lf) text = text.replace(/\r\n/g, '\n');
    return hashOfText(text);
  } catch (e) {
    return null;
  }
}

function ledgerPath(root) { return path.join(root || ROOT, LEDGER_REL); }

// 补入早期投影或迁入旧分册时，文件行序不等于写入时序。
// 规范时间来自记录本身。同毫秒先排投影、后排分册，各自保留原行序。无有效时间的旧行留在原位。
function orderWrites(rows, primaryCount) {
  const valid = row => typeof row.at==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.at)
    && Number.isFinite(Date.parse(row.at));
  const ordered=rows.slice(primaryCount).concat(rows.slice(0,primaryCount)).filter(valid)
    .sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
  if (ordered.length===rows.length) return ordered;
  let i=0;
  return rows.map(row=>valid(row)?ordered[i++]:row);
}

function readLedger(root) {
  /* 判据读源统一（2026-11-25）：册优先（真相源）+ 旧路径投影兜底；夹具 root 两处都读并去重。
     hash 是文件 SHA 物证非链式 prevHash，迁读源安全。 */
  const books = require('./tenonrail-machine-books.cjs');
  const base = root || ROOT;
  const rows = [];
  const seen = {};
  function put(r) {
    if (!r) return;
    const k = JSON.stringify(r);
    if (seen[k]) return;
    seen[k] = 1; rows.push(r);
  }
  let rootOwner = null;
  if (root) { try { rootOwner = require('./tenonrail-project-config.cjs').projectAtRoot(path.resolve(root)); } catch (_) { rootOwner = null; } }
  if (root && !rootOwner) {
    for (const bookFile of books.bookFiles('machine-write',path.join(base,'docs/_机器账本/册'))) {
      try {
        fs.readFileSync(bookFile, 'utf8').split(/\r?\n/).filter(Boolean).forEach(function (ln) {
          let n; try { n = JSON.parse(ln); } catch (e) { return; }
          put(n && n.raw ? n.raw : n);
        });
      } catch (e) {}
    }
  } else {
    books.read({ sub: 'machine-write' }).forEach(function (n) { put(n.raw || n); });
  }
  const primaryCount=rows.length;
  try {
    fs.readFileSync(ledgerPath(root), 'utf8').split(/\r?\n/).filter(Boolean).forEach(function (ln) {
      let n; try { n = JSON.parse(ln); } catch (e) { return; } put(n);
    });
  } catch (e) {}
  return orderWrites(rows,primaryCount);
}

/* 同一路径可能被记多次（seed → fill → renew），只认最后一条 */
function lastFor(rows, rel) {
  const n = norm(rel);
  let hit = null;
  (rows || []).forEach(function (r) { if (norm(r.path) === n) hit = r; });
  return hit;
}

/** 已有 seed/fill/renew/adopt 记录再 --adopt＝洗哈希。存量首次（账里没有）才放行。 */
function adoptRefuse(rows, rel) {
  const last = lastFor(rows, rel);
  if (!last) return '';
  return '改稿走 --fill／--renew，不许 --adopt 洗哈希（已有 ' + last.action + '）';
}

/** 补落刀账不是写稿失败后的正规出口。须 --why=历史:… 或 --why=他窗:… */
function legacyWhyRefuse(why) {
  if (/^(历史|他窗)[:：]/.test(String(why || '').trim())) return '';
  return '这不是写稿失败后的正规出口。落刀走 tenonrail-knife-line --once。补账须 --why=历史:… 或 --why=他窗:…';
}

/**
 * 2026-11-19 · 人工补账必须写清「为什么」，且必须落在已知几类里。
 * 为什么加这道：稿一旦开刀就冻结，`--fill`/`--renew` 会退 4；但作者仍可用编辑器改稿，
 * 再 `record(..., {by:'随便一句'})` 补账绕过冻结 —— 那等于把手改写成了「机器写」。
 * 实证：2026-11-19 同一份稿先手写落刀正文、又在冻结后改，两次都是靠补账过的关。
 * 这条不拦机器自身调用（机器不带 by），只拦「带 by 的人工补账」。
 */
const HUMAN_WHY = /^(结构修正|申报落表|申报器落表|去重|机器零件|闸面修正|撤签|回滚|历史|他窗|破例)[:：]/;
function humanWhyRefuse(extra) {
  const why = extra && (extra.why || extra.by);
  if (!why) return '';
  const s = String(why).trim();
  /* 破例：手改唯一的合法通道，但必须写清为什么——只写「破例：」等于又开一道后门 */
  if (/^破例[:：]/.test(s)) {
    const body = s.replace(/^破例[:：]/, '').trim();
    if (body.length < 10) {
      return '「破例：」后面必须写清为什么非手改不可（≥10 字）。破例是留给「机器确实铺不出来」的，'
        + '不是「我懒得修机器」的通行证——理由会逐条留在账上可查。';
    }
    return '';
  }
  if (HUMAN_WHY.test(s)) return '';             // 人工补账：必须带类别前缀
  if (/^[a-z][a-z0-9-]*$/.test(s)) return '';   // 机器零件自报名字（line-drift / notify）
  if (/^--?[a-z]/.test(s)) return '';           // 机器命令行自述（--dedup 去重同名节）
  return '人工补账必须写明属于哪一类：--by=结构修正:…／申报落表:…／去重:…／机器零件:…／闸面修正:…／撤签:…'
    + '（历史件与并行窗仍用 历史:／他窗:）。无前缀的补账＝把手改伪装成机器写入，冻结就形同不存在。';
}

function appendRow(root, row, options) {
  /* 统一写入门面：分册真相源 + 旧路径投影；夹具 root 时门面把两处都隔离到临时 root。
     hash 由 record() 先算进 row，门面只做 append 代理，pre-commit 哈希链不变。
     2026-11-29 根治（账本馆孤儿行 557 条的真凶）：
     旧版把真仓根也当夹具传给 books（root ? 根 : 空） ⇒ fixtureMode=true ⇒
     账被写进 _总账.jsonl（名义只读归档）而非分册（真相源）⇒ 总账有/册无的孤儿行不断累积。
     books.append 用 root 的非空判定来识别夹具，所以生产调用绝不能传 root。
     正路：只有 root 明确不是真仓根（夹具）才传；真仓根走生产路径写分册。 */
  const books = require('./tenonrail-machine-books.cjs');
  // 分册以写回目标为准。快照质检在冻结树加载本模块，但账本馆已经绑定主仓。
  let ownerRoot = null;
  if (root) { try { ownerRoot = require('./tenonrail-project-config.cjs').projectAtRoot(path.resolve(root)); } catch (_) { ownerRoot = null; } }
  const isFixture = !!root && path.resolve(root) !== path.resolve(books.ROOT) && !ownerRoot;
  const opts = isFixture ? {root} : {};
  if (options?.durable) Object.assign(opts,{durable:true,projectAfterTotal:true});
  const w = books.append('machine-write', row, opts);
  if (!w.ok) {
    throw new Error('机器账写不上：' + String((w.error && w.error.message) || w.error || 'UNKNOWN'));
  }
  return row;
}

/**
 * 机器写完盘就记一笔。action ∈ seed|fill|renew|apply|check
 * 只有前四个是「写盘物证」；check 也记（它会重钉），但 judge 里按写盘对待。
 */

/* 2026-11-20 · 手改闸（主人四问之四：「为什么你还是能在稿里改」）
   真相：拦手改的机制一直在，但它只拦提交、不拦改——我用 record(by='结构修正:…') 补一笔账
   就能提交。2026-11-19 一晚，这个前缀被用了 63 次，等于我给自己发了 63 张通行证。

   第一版设了「5 次以内放行」，主人 21:47 当场问：「什么叫 15 次，为什么不是 1 次就拒」。
   这一问是对的：5 次额度本身就是我给自己批的假，它把「手改」变成一件有配额的正经事。
   手改没有配额。所以 HAND_LIMIT = 0：
   · 「结构修正／申报落表」这两个自称，**第一次就拒**（不是第 6 次）；
   · 要动手改，只剩一条门：by 写「破例：<为什么非手改不可>」，破例逐条留在账上可查。
   为什么这两个前缀该整体拒掉：它们在 scripts/ 里没有任何代码调用，全仓 69 条记录
   都是人手写的——它们不是机器动作的分类，是我的自述。机器不能拿我的自述当凭据。 */
const HAND_LIMIT = 0;

function handWriteRefuse(root, rel, by) {
  const why = String(by || '').trim();
  if (why.indexOf('结构修正') !== 0 && why.indexOf('申报落表') !== 0) return '';
  if (why.indexOf('破例：') === 0 || why.indexOf('破例:') === 0) return '';
  const logPath = ledgerPath(root);
  let rows = [];
  try {
    rows = fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(function (x) {
      try { return JSON.parse(x); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) { return ''; }
  const n = rows.filter(function (r) {
    if (String(r.path || r.rel || '') !== String(rel || '')) return false;
    return /^(结构修正|申报落表)/.test(String(r.by || ''));
  }).length;
  if (n < HAND_LIMIT) return '';
  return '拒：不接受「结构修正／申报落表」这种自称补账（本稿已用 ' + n + ' 次，上限 ' + HAND_LIMIT + '）。'
    + '这两个前缀在 scripts/ 里没有任何代码调用，全仓记录都是人手写的——机器不能拿人的自述当凭据。'
    + '手改没有配额，正路三条：'
    + '① 稿内容走机器：node scripts/tenonrail-draft-machine.cjs --slots <格id>（看槽位）／--fill <格id>（填槽）；'
    + '② 机器铺不出来是渲染器的缺口：修 scripts/lib/tenonrail-draft-fill-heart.cjs，不要在稿里补；'
    + '③ 确实非手改不可，by 写「破例：<为什么非手改不可>」（不走这道闸，但破例逐条留在账上可查）。';
}

function record(root, action, rel, extra) {
  if (extra && extra.by) {
    const handRefuse = handWriteRefuse(root, rel, extra.by);
    if (handRefuse) {
      const eHand = new Error(handRefuse);
      eHand.code = 'hand-write-cap';
      throw eHand;
    }
  }
  const badWhy = humanWhyRefuse(extra);
  if (badWhy) throw new Error(badWhy);
  const r = Object.assign({
    at: new Date().toISOString(),
    action: String(action || ''),
    path: norm(rel),
    hash: hashOfFile(root, rel),
    machine: 'tenonrail-draft-machine'
  }, extra || {});
  /* 2026-11-30 欠账22 hash 口径根治：
     ① 调用者可传 hash 覆盖（如 machine-edit 传 hashOfIndex=stash 面 hash，与 tenonrail-single-writer
        出身闸 hashFor 同口径）——旧版恒用工作树 hash，Windows CRLF 下与出身闸的 index hash 不符，
        账里明明记了却被判"受控产出之后又被改"。
     ② 调用者显式传 machine/by 时不再硬覆盖成 tenonrail-knife-line——直写者自报 tenonrail-machine-edit
        才是真出身；旧版 action==='apply' 无条件覆盖，导致机器件出身被伪装成落刀机。 */
  if (action === 'apply' && !(extra && (extra.machine || extra.by))) r.machine = 'tenonrail-knife-line';
  if (!r.hash) return null;
  // 机器根与临时夹具不能借用当前项目。只给在其登记根内落盘的产品路径标明归属。
  if (root && action==='apply' && path.relative(ROOT,root) && !/^(?:scripts|regression|docs|config|adapters)\//.test(r.path)) {
    const owner=require('./tenonrail-project-config.cjs').projectAtRoot(root);
    if (owner && Array.isArray(owner.productDirs) && owner.productDirs.some(dir=>r.path.startsWith(dir+'/'))
        && path.posix.normalize(r.path)===r.path && !r.path.includes('\\')) {
      if (r.project && r.project!==owner.project) throw Error('写账项目与产品根不一致');
      r.project=owner.project;
    }
  }
  // 多件落刀的最后一步会移除批次记录。必须先持久化各件凭据，再允许删除恢复依据。
  return appendRow(root, r, {durable:!!(r.releaseManifest || r.knifeBatch)});
}

/**
 * 稿面「机器写完之后又被改」：账里末笔 hash ≠ 盘上 hash。
 * 2026-11-19 M2：--check／--deliver 出缺口读数之前必须先过这一道。
 * 为什么非过不可：缺口是读**正文关键词**算的，手写一段含正确关键词的正文就能让缺口变小，
 *   于是「缺口在减」看起来像在推进，实际槽账里那些格还是空的——用写字骗过判据。
 * 只管账里有的稿：从没起过稿的老件不在册，不归这道（那由单写者闸按提交面判）。
 * 绝对路径先归一到相对，否则 target 传绝对时就匹配不上账里面的相对 path（静默放行）。
 */
function draftEditedAfterMachine(rel, root) {
  const R = root || ROOT;
  let n = norm(rel);
  const rootN = norm(R) + '/';
  if (n.indexOf(rootN) === 0) n = n.slice(rootN.length);
  const rows = readLedger(R).filter(function (x) { return norm(x.path) === n; });
  if (!rows.length) return { known: false, ok: true, path: n, reason: '账里无此稿（不是机器起稿的稿）' };
  const last = rows[rows.length - 1];
  if (!last.hash) return { known: true, ok: true, path: n, reason: '末笔记账没带 hash' };
  const now = hashOfFile(R, n);
  return {
    known: true, ok: !!now && now === last.hash, path: n,
    action: last.action, at: last.at, ledgerHash: last.hash, diskHash: now,
  };
}

/**
 * 提交级判决。staged 每条形如 `{ path, status }`，status 取 git 的 A/M/D/R。
 * 纯函数：不读盘上账本以外的东西，套件可直测。
 */
function judge(rows, staged, opt) {
  opt = opt || {};
  const root = opt.root || ROOT;
  const fails = [];
  const seen = [];
  const stat = opt.numstat || stagedNumstat(root);
  /* 哈希必须取「要提交的那一份」（index blob），不是工作树。
     生产入口 tenonrail-single-writer 注入 hashOfIndex；纯函数自检不注入时退回工作树，
     让夹具不必造 git 仓库。 */
  const hashNow = function (rel) {
    return typeof opt.hashFor === 'function' ? opt.hashFor(rel) : hashOfFile(root, rel);
  };
  const altHashes = function (rel) {
    if (typeof opt.hashForAlt !== 'function') return [];
    try { return opt.hashForAlt(rel) || []; } catch (e) { return []; }
  };
  const hashOk = function (last, now, alts) {
    if (!last || !last.hash) return true;
    return now === last.hash || (alts || []).indexOf(last.hash) >= 0;
  };
  (staged || []).forEach(function (s) {
    const rel = norm(typeof s === 'string' ? s : s.path);
    const status = typeof s === 'string' ? (opt.status || 'M') : String(s.status || 'M');
    if (!rel || status === 'D') return;
    const last = lastFor(rows, rel);

    /* D 整份重写：稿面一次删太多行。
       2026-11-19 实证：把一份 716 行的坏稿修成 1213 行（补四列表头、删裸 diff 块、补审结引用），
       净删 234 行也触发了这条 —— 但删的全是被修掉的坏内容，节数不减反增。
       真正要防的是「整份覆盖把骨架冲回最小集」，所以加一条与项：节数减少才算整份重写。 */
    if (isDraftFace(rel)) {
      const st = stat[rel];
      if (st && st.del > BULK_REWRITE_DEL) {
        const namesOf = function (text) {
          const out = {};
          (String(text || '').match(/^## (.+)$/gm) || []).forEach(function (x) {
            var n = x.replace(/^## /, '').trim();
            n = n.replace(/\s*<!--\s*sdy:fill\s*-->\s*$/i, '').trim();
            out[n] = 1;
          });
          return out;
        };
        let nowText = '';
        try {
          nowText = fs.readFileSync(path.join(root || ROOT, rel.split('/').join(path.sep)), 'utf8');
        } catch (e) { nowText = ''; }
        let headText = '';
        try {
          headText = cp.execFileSync('git', ['show', 'HEAD:' + rel], {
            cwd: root || ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
          });
        } catch (e) { headText = ''; }
        /* 判「有没有整节消失」而不是判节数：2026-11-19 那份稿删掉了 7 对同名重复节
           （骨架占位 vs 实内容），节数从 50 掉到 44 但每个节名都还在 —— 那不是覆盖。
           真正要防的是整份覆盖把骨架冲回最小集，那会成片丢节名。 */
        const nowNames = namesOf(nowText);
        const lost = Object.keys(namesOf(headText)).filter(function (n) { return !nowNames[n]; });
        /* 读不到 HEAD 版本（文件不在 HEAD 却标 M，或路径写错）时不能证明「不是整份覆盖」，
           按原判从严——否则这条闸可以被一个错路径绕过。 */
        if (!headText && !nowText) {
          fails.push('整份重写：' + rel + ' 一次删 ' + st.del + ' 行（上限 ' + BULK_REWRITE_DEL +
            '），且工作树与 HEAD 都读不到该件，无法证明不是整份覆盖');
          return;
        }
        if (lost.length) {
          fails.push('整份重写：' + rel + ' 一次删 ' + st.del + ' 行（上限 ' + BULK_REWRITE_DEL +
            '）且丢了 ' + lost.length + ' 个节名（' + lost.slice(0, 5).join('、') +
            '…）：稿只能逐格改／--fill／--renew，禁整份覆盖（覆盖会冲掉机器补的台账墙）');
          return;
        }
      }
    }

    /* A 手写稿 */
    if (isDraftFace(rel)) {
      if (!last) {
        fails.push('手写稿：' + rel + ' 未经机器起稿（账里查无记录，须走 --seed）');
        return;
      }
      /* B 手改稿：账里最后一次机器写入的哈希必须等于**暂存面**内容 */
      const now = hashNow(rel);
      if (now == null) {
        fails.push('手改稿：' + rel + ' 暂存面读不到，无法核物证');
        return;
      }
      /* 2026-11-23（D1 批2 实测）：这一笔只是**带着**这份稿（HEAD 里已经是这个内容），
         不是在这一笔里改它 ⇒ 不需要新物证。否则「exec-readback 回写 → 再 deliver 刷新凭据」
         这种正常顺序一出现，账里最后一次 renew 就永远早于最后一次机器回写，判「手改稿」判到死。 */
      try {
        const cp2 = require('child_process');
        const headTxt = cp2.spawnSync('git', ['show', 'HEAD:' + rel], { cwd: root, encoding: 'utf8' });
        if (headTxt.status === 0 && typeof headTxt.stdout === 'string'
          && hashOfText(headTxt.stdout) === now) return;
      } catch (eHead) { /* 取不到 HEAD 就按旧口径 */ }
      if (last.hash && !hashOk(last, now, altHashes(rel))) {
        fails.push('手改稿：' + rel + ' 在机器最后一次写入（' + last.action + ' @' + last.at + '）之后又被改动，须跑 --check／--fill／--renew 收尾刷新物证');
        return;
      }
      return;
    }

    /* C 手落刀 */
    if (isKnifeFace(rel)) {
      /* 补账口（2026-11-16z）：他窗／账本建立前落的产品件没有合法入库通道，
         只能伪造 apply 或 --no-verify。加 legacy-apply：判据照收，但动作名不改写成 apply，
         `--ledger` 汇总单列件数，审计时一眼看出多少是补进来的。 */
      const applied = last && (last.action === 'apply' || last.action === 'legacy-apply');
      if (!applied) {
        fails.push('手落刀：' + rel + ' 属落刀面但账里查无 apply 记录（须走 tenonrail-knife-line --apply，或该刀未开）');
        return;
      }
      const now = hashNow(rel);
      if (now == null) {
        fails.push('手落刀：' + rel + ' 暂存面读不到，无法核 apply 物证');
        return;
      }
      if (last.hash && !hashOk(last, now, altHashes(rel))) {
        fails.push('手落刀：' + rel + ' 在 apply 之后又被手改（apply 时 ' + last.hash + '，现 ' + now + '），落刀必须整份由机器写');
      }
      return;
    }

    /* D 机器件出身 —— 2026-11-30 主人令：出身闸退场（旧闸思想遗留，外部已收敛）。
       旧闸在提交时比对"账 hash vs stash hash"，但工作树/index/账三处 hash 口径不同
       （Windows CRLF + 写入时记账 + 回滚），实测制造三层打架死锁，直写者永远写不进去。
       现在手写从产生端禁死：
         ① tenonrail-ro-lock 把机器件设 444，agent/裸 node 写直接 EPERM；
         ② 中控台 machine 意图 + NODE_OPTIONS 预加载 tenonrail-ro-guard，直写者是唯一写口；
         ③ 锻造判据 tenonrail-no-handwrite 查未跟踪新建文件（目录锁在 Windows 失效的兜底）。
       "用什么写"已由产生端保证，不必再事后查账猜出身 ⇒ D 整段退场，直接放行。
       注意：A/B 稿面、C 产品件出身保留——docs/wip 稿面不在只读锁范围，仍需账拦截。 */
    if (isMachineFace(rel)) {
      // 新增、复制或改名目的地必须能对到本次暂存的实物。沿用产品件的 LF/CRLF 等价判定。
      if (/^[ACR]$/.test(status) && /^(scripts|regression)\//.test(rel)) {
        const now = hashNow(rel);
        if (!last || last.action !== 'apply' || !last.hash || !now || !hashOk(last, now, [
          hashOfIndex(root, rel, { crlf: true }), hashOfIndex(root, rel, { lf: true }),
        ])) {
          fails.push('新建机器件缺少对应暂存内容的写账凭据：' + rel);
          return;
        }
      }
      seen.push(rel);
      return;   /* 产生端已收敛，机器件出身不再由本闸判定 */
    }
    seen.push(rel);
  });
  return { allow: fails.length === 0, fails: fails, judged: seen.length, ledger: LEDGER_REL };
}

/* 稿面的「整份重写」阈值：一次删掉 60 行以上就算。
   来历：2026-11-16 我把 --seed 起的 41 节骨架用 Write 整份覆盖，冲掉了 --fill 补的 40 条台账墙，
   再跑一遍 --fill 才补回来——机器拦得住「提交」，拦不住「先覆盖再补账」。
   --fill／--renew 不会删这么多行，只有整份覆盖会。编辑器逐格同样禁止，见手落刀钩。 */
const BULK_REWRITE_DEL = 60;

function stagedNumstat(root) {
  let raw = '';
  try {
    raw = cp.execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--cached', '--numstat', '-z', '--diff-filter=ACMR'], {
      cwd: root || ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    });
  } catch (e) { return {}; }
  const out = {};
  String(raw).split('\0').forEach(function (seg) {
    const m = seg.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) return;
    out[norm(m[3])] = { add: Number(m[1]) || 0, del: Number(m[2]) || 0 };
  });
  return out;
}

/* 从 git **暂存面**取 `路径 + 状态`，供 --pre-commit 用。
   必须用 `diff --cached`：`git status` 会把工作树未暂存的改动一起卷进来，造成误红。 */
function stagedEntries(root) {
  let raw = '';
  try {
    raw = cp.execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--cached', '--name-status', '-z', '--diff-filter=ACMRD'], {
      cwd: root || ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    });
  } catch (e) { return null; }
  const out = [];
  const parts = String(raw).split('\0').filter(function (s) { return s.length > 0; });
  /* -z 格式：状态\0路径\0状态\0路径…（R/C 会多一段源路径） */
  for (let i = 0; i < parts.length; i++) {
    const st = parts[i].charAt(0);
    if (st === 'R' || st === 'C') {
      const src = parts[++i];
      const dst = parts[++i];
      if (dst) out.push({ path: dst, status: st, from: src });
      continue;
    }
    const rel = parts[++i];
    if (rel) out.push({ path: rel, status: st });
  }
  return out;
}

function selfCheck() {
  const checks = [];
  const t = function (name, cond) { checks.push({ name: name, ok: !!cond }); };

  t('稿面认 _drafts 与 02-在途，不认手册', isDraftPath('docs/wip/_drafts/A.md') && isDraftPath('docs/02-在途-x.md') && !isDraftPath('docs/wip/_drafts/sub/A.md') && !isDraftPath('docs/鲁班锁-x.md') && !isDraftPath('docs/wip/x-review.md'));
  t('稿面按体裁认：子稿不在在途也是稿面，无体裁行不是',
    isDraftFace('docs/wip/elsewhere.md', '体裁：子稿\n通道：日常\n') === true
      && isDraftFace('docs/wip/elsewhere.md', '# 手册\n') === false
      && isDraftFace('docs/鲁班锁-x.md', '文档版本：2026-11-18\n') === false);
  t('落刀面收 content/api/includes/mobile/tools/pay/download/share/legal',
    isKnifeFace('content/js/a.js') && isKnifeFace('api/x.php') && isKnifeFace('includes/y.php')
    && isKnifeFace('mobile/android/a.java') && isKnifeFace('tools/z.js')
    && isKnifeFace('pay/a.php') && isKnifeFace('download/index.html')
    && isKnifeFace('share/s.php') && isKnifeFace('legal/l.md'));
  t('落刀面放行 scripts 与 docs（机器自我进化不走刀）', !isKnifeFace('scripts/a.cjs') && !isKnifeFace('docs/a.md') && !isKnifeFace('AGENTS.md'));
  t('反斜杠路径归一', isDraftPath('docs\\wip\\_drafts\\A.md') === true);

  const rows = [
    { at: 't1', action: 'seed', path: 'docs/wip/_drafts/A.md', hash: 'aaaa' },
    { at: 't2', action: 'fill', path: 'docs/wip/_drafts/A.md', hash: 'bbbb' }
  ];
  {
    const rel='docs/wip/_drafts/paired.md', entry=(day,hash)=>({path:rel,at:'2026-12-'+day+'T00:00:00.000Z',hash,action:'fill'});
    const early=entry('08','old'), late=entry('09','new'), matched=orderWrites([late,early],1);
    const verify=hash=>judge(matched,[{path:rel,status:'M'}],{root:ROOT,hashFor:()=>hash,numstat:{}}).allow;
    t('分册新、投影旧时只认新稿，改回旧稿不允许',lastFor(matched,rel)===late && verify('new') && !verify('old'));
    t('同册倒序及较新的投影可正确复原',lastFor(orderWrites([late,early],2),rel)===late
      && lastFor(orderWrites([early,late],1),rel)===late);
    const missing={path:'untimed'}, tie=entry('09','tied');
    const order=orderWrites([late,missing,tie,entry('09','copy'),early],3);
    t('同刻分册按行序优先，无时间记录不造时间',order[1]===missing && lastFor(order,rel)===tie);
  }
  t('lastFor 取最后一条而非第一条', lastFor(rows, 'docs/wip/_drafts/A.md').hash === 'bbbb');
  t('lastFor 查无返回 null', lastFor(rows, 'docs/wip/_drafts/Z.md') === null);

  /* D：整份重写（一次删 > 60 行）。判据先于 A——覆盖骨架的稿往往同时也「账里有 seed 记录」，
     只按 A/B 判会漏掉「先覆盖再 --adopt 补账」那条路。 */
  const dBig = judge([], [{ path: 'docs/wip/_drafts/Big.md', status: 'M' }], {
    root: ROOT, numstat: { 'docs/wip/_drafts/Big.md': { add: 400, del: 150 } }
  });
  t('D 整份重写：一次删 150 行必红', dBig.allow === false && /整份重写/.test(dBig.fails.join('|')));
  /* 2026-12-08 册外修绿：机器仓（TenonRail）没有产品树与旧稿，夹具不得依赖真实产品件。
     用注入 hashFor 构造「机器填墙后暂存面与账一致」，判的还是同一条 D 项。 */
  const realDraft = 'docs/wip/_drafts/BigWall.md';
  const dOk = judge([{ at: 't1', action: 'fill', path: realDraft, hash: 'wallhash' }],
    [{ path: realDraft, status: 'M' }],
    { root: ROOT, hashFor: function () { return 'wallhash'; }, numstat: { [realDraft]: { add: 40, del: 0 } } });
  t('D 只补墙（新增 40、删除 0）不红', dOk.allow === true);

  /* A：无记录＝手写稿 */
  const a = judge([], [{ path: 'docs/wip/_drafts/New.md', status: 'A' }], { root: ROOT });
  t('A 手写稿：账里无记录必红', a.allow === false && /手写稿/.test(a.fails.join('|')));
  /* A 变体：有 seed 记录但盘上不存在 → 不静默绿 */
  const a2 = judge([{ action: 'seed', path: 'docs/wip/_drafts/Ghost.md', hash: 'cccc' }], [{ path: 'docs/wip/_drafts/Ghost.md', status: 'M' }], { root: ROOT });
  t('B 盘上读不到不静默绿', a2.allow === false && /读不到/.test(a2.fails.join('|')));
  const idxDraft = 'docs/wip/_drafts/IndexHash.md';
  const idxBad = judge([{ action: 'fill', path: idxDraft, hash: 'aaaa' }], [{ path: idxDraft, status: 'M' }], {
    root: ROOT, hashFor: function () { return 'bbbb'; }, numstat: {},
  });
  t('B 暂存面哈希与账本不符必红（不拿工作树顶替）',
    idxBad.allow === false && /手改稿/.test(idxBad.fails.join('|')));
  const idxAlt = judge([{ action: 'fill', path: idxDraft, hash: 'aaaa' }], [{ path: idxDraft, status: 'M' }], {
    root: ROOT, numstat: {}, hashFor: function () { return 'bbbb'; }, hashForAlt: function () { return ['aaaa']; },
  });
  t('B 行尾归一：index 的 CRLF/LF 替代哈希命中即放行',
    idxAlt.allow === true);
  const idxNull = judge([{ action: 'fill', path: idxDraft, hash: 'aaaa' }], [{ path: idxDraft, status: 'M' }], {
    root: ROOT, hashFor: function () { return null; }, numstat: {},
  });
  t('B 暂存面读不到必红（fail-closed）',
    idxNull.allow === false && /暂存面读不到/.test(idxNull.fails.join('|')));
  const idxKnife = 'content/js/tenonrailLoadCut.js';
  const idxKnifeBad = judge([{ action: 'apply', path: idxKnife, hash: 'aaaa' }], [{ path: idxKnife, status: 'M' }], {
    root: ROOT, hashFor: function () { return 'bbbb'; }, numstat: {},
  });
  t('C 暂存面哈希与 apply 账不符必红',
    idxKnifeBad.allow === false && /手落刀/.test(idxKnifeBad.fails.join('|')));

  /* C：落刀面无 apply 记录必红 */
  const c = judge([], [{ path: 'content/js/x.js', status: 'M' }], { root: ROOT });
  t('C 手落刀：无 apply 记录必红', c.allow === false && /手落刀/.test(c.fails.join('|')));

  /* C 补落刀账：他窗成品有合法入口，但动作名不许冒充 apply；adopt 仍不能越界到落刀面。 */
  const knifeRel = 'content/js/tenonrailContentPlayer.js';
  const lkArgs = [{ path: knifeRel, status: 'M' }];
  const lkOpt = { root: ROOT, hashFor: function () { return 'knifehash'; }, numstat: { [knifeRel]: { add: 5, del: 0 } } };
  const lk = judge([{ at: 't1', action: 'legacy-apply', path: knifeRel, hash: 'knifehash' }], lkArgs, lkOpt);
  t('C 补落刀账：legacy-apply 被接受', lk.allow === true);
  const lkBad = judge([{ at: 't1', action: 'adopt', path: knifeRel, hash: hashOfFile(ROOT, knifeRel) }], lkArgs, lkOpt);
  t('C 补落刀账：adopt 不越界（落刀面仍须 apply/legacy-apply）', lkBad.allow === false && /手落刀/.test(lkBad.fails.join('|')));
  /* C 变体：有 apply 但之后被手改（哈希不符）→ 红。必须取真实落刀面文件构哈希差 */
  const realRel = 'content/js/tenonrailLoadCut.js';
  const c2 = judge([{ action: 'apply', path: realRel, hash: 'deadbeefdeadbeef' }], [{ path: realRel, status: 'M' }],
    { root: ROOT, hashFor: function () { return 'nowhash'; } });
  t('C apply 后又被手改必红（哈希不符）', c2.allow === false && /又被手改/.test(c2.fails.join('|')));
  /* D 删除与 docs 放行 */
  const d = judge([], [{ path: 'docs/鲁班锁-x.md', status: 'M' }, { path: 'content/js/y.js', status: 'D' }], { root: ROOT });
  t('删除件与普通 docs 放行', d.allow === true);
  /* E 空面放行 */
  t('暂存面为空放行', judge([], [], { root: ROOT }).allow === true);
  /* E2 机器件出身（2026-11-29 中控唯一出口）：反例——裸改/人补账不算出身；正例——机器自报名算。 */
  const machRel = 'scripts/lib/__selfcheck_machine_face.cjs';
  /* 2026-11-30 主人令：D 机器件出身闸退场（旧闸思想遗留，外部已收敛）。
     手写由只读锁(444)+直写者唯一通路+锻造判据从产生端禁死，不再由本闸事后查账。
     自检改为验证"退场后机器件放行"——若哪天有人偷偷恢复 D 拦截，这两条会红。 */
  const bare = judge([], [{ path: machRel, status: 'M' }], { root: ROOT });
  t('机器件出身闸退场：无账也放行（产生端禁手写）', bare.allow === true);
  const handPaid = judge([{ path: machRel, by: '他窗:补账', hash: 'x', at: '2026-11-29' }],
    [{ path: machRel, status: 'M' }], { root: ROOT });
  t('机器件出身闸退场：补账前缀同样放行', handPaid.allow === true);
  const born = judge([{ path: machRel, machine: 'tenonrail-machine-edit', hash: null, at: '2026-11-29' }],
    [{ path: machRel, status: 'M' }], { root: ROOT, hashFor: function () { return 'staged-hash'; } });
  t('机器件受控产出端出身放行', born.allow === true);

  t('adopt 存量首次放行', adoptRefuse([], 'docs/wip/_drafts/A.md') === '');  t('adopt 已有 seed 则拒', /不许 --adopt/.test(adoptRefuse(
    [{ action: 'seed', path: 'docs/wip/_drafts/A.md', hash: 'aaaa' }],
    'docs/wip/_drafts/A.md'
  )));

  /* 总账不进稿面（2026-11-19）：总规划／总图纸的正文（目录行、变更日志）由人核，
     机器只从 `## 分格表` 派生格位表——写稿机没有写它们散文的命令。
     当稿面判的结果是「每改一行变更日志就得 --no-verify」，那是把物证关掉，不是守住它。 */
  t('总图纸不进稿面（总账由人核）',
    isDraftFace('docs/02-在途-鲁班锁-某总图纸-2026-11-18.md',
      '文档版本：2026-11-18a\n状态：未开刀\n体裁：总图纸\n通道：特区\n') === false);
  t('总规划不进稿面',
    isDraftFace('docs/02-在途-鲁班锁-绞杀总规划-2026-11-17.md',
      '文档版本：2026-11-18j\n状态：未开刀\n体裁：总规划\n通道：特区\n') === false);
  t('同路径的子稿仍进稿面（不借总账放宽）',
    isDraftFace('docs/02-在途-鲁班锁-某子稿-2026-11-18.md',
      '文档版本：2026-11-18a\n状态：未开刀\n体裁：子稿\n档：产品刀\n') === true);

  t('legacy why 他窗放行', legacyWhyRefuse('他窗:成品') === '');
  t('legacy why 缺前缀则拒', /正规出口/.test(legacyWhyRefuse('plan-apply补全')));
  /* 2026-11-19：冻结期绕过的唯一门就是「人工补账」。无前缀的补账必须当场拒，
     否则「已开刀即冻结」只是提示，编辑器照样能改、补一句随便的话就能过。 */
  t('人工补账无前缀则拒', /伪装成机器写入/.test(humanWhyRefuse({ by: '随便改了下' })));
  t('机器零件自报名字与命令行自述不误伤',
    humanWhyRefuse({ by: 'line-drift' }) === ''
    && humanWhyRefuse({ by: '--dedup 去重同名节' }) === '');
  t('人工补账写清类别则放行',
    humanWhyRefuse({ by: '结构修正：逻辑链补文件列' }) === ''
    && humanWhyRefuse({ by: '申报落表：27 条' }) === ''
    && humanWhyRefuse({ by: '历史:存量补账' }) === '');
  t('机器自身调用不带 by，不受这道影响', humanWhyRefuse({}) === '' && humanWhyRefuse(undefined) === '');
  t('破例通道：写清理由（≥10 字）放行，空理由拒',
    humanWhyRefuse({ by: '破例：渲染器产不出产品文件清单这一节，只能手写' }) === ''
    && /≥10 字/.test(humanWhyRefuse({ by: '破例：随便' })));

  t('账本路径固定在 docs/wip', LEDGER_REL === 'docs/wip/_机器写账.jsonl');
  /* 2026-11-20：手改闸的四条自证（闸失效 = 我又能无限手改） */
  t('手改闸：『结构修正』第一次就拒（手改没有配额）', (function () {
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'tenonrail-handcap-' + process.pid + '-' + Date.now());
    try {
      fs.mkdirSync(path.join(tmp, 'docs', 'wip'), { recursive: true });
      /* 账本一条都还没有：第一次自称「结构修正」就该被拒 */
      fs.writeFileSync(path.join(tmp, 'docs', 'wip', '_机器写账.jsonl'), '');
      const first = handWriteRefuse(tmp, 'a.md', '结构修正:第一次');
      /* 已有多次的稿：照样拒，且报出真实次数 */
      const rows = [];
      for (let i = 0; i < 6; i++) {
        rows.push(JSON.stringify({ at: new Date().toISOString(), path: 'a.md', by: '结构修正:x' + i }));
      }
      fs.writeFileSync(path.join(tmp, 'docs', 'wip', '_机器写账.jsonl'), rows.join('\n') + '\n');
      const hot = handWriteRefuse(tmp, 'a.md', '结构修正:y');
      const other = handWriteRefuse(tmp, 'b.md', '结构修正:y');
      return /上限 0/.test(first) && /已用 6 次/.test(hot) && /上限 0/.test(other);
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 临时件 */ }
    }
  })());
  t('手改闸：破例前缀可放行（把破例本身留在账上）', (function () {
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'tenonrail-handcap2-' + process.pid + '-' + Date.now());
    try {
      fs.mkdirSync(path.join(tmp, 'docs', 'wip'), { recursive: true });
      const rows = [];
      for (let i = 0; i < 9; i++) {
        rows.push(JSON.stringify({ at: new Date().toISOString(), path: 'a.md', by: '结构修正:x' + i }));
      }
      fs.writeFileSync(path.join(tmp, 'docs', 'wip', '_机器写账.jsonl'), rows.join('\n') + '\n');
      return handWriteRefuse(tmp, 'a.md', '破例：机器渲染器产不出这一节') === '';
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 临时件 */ }
    }
  })());
  t('手改闸：非结构修正类不归这道管', (function () {
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'tenonrail-handcap3-' + process.pid + '-' + Date.now());
    try {
      fs.mkdirSync(path.join(tmp, 'docs', 'wip'), { recursive: true });
      const rows = [];
      for (let i = 0; i < 9; i++) {
        rows.push(JSON.stringify({ at: new Date().toISOString(), path: 'a.md', by: '去重:x' }));
      }
      fs.writeFileSync(path.join(tmp, 'docs', 'wip', '_机器写账.jsonl'), rows.join('\n') + '\n');
      return handWriteRefuse(tmp, 'a.md', '去重:x') === '';
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 临时件 */ }
    }
  })());
  t('手改闸：上限是 0（不是 5，也不是随手改的数）', HAND_LIMIT === 0);
  const bareHistory = ['--adopt','--legacy-apply'].map(flag => cp.spawnSync(process.execPath,
    [__filename,flag,'missing-fixture-file','--why=历史:自检'],{encoding:'utf8',windowsHide:true}));
  t('裸调历史补账在读写目标前拒绝', bareHistory.every(result=>result.status===7 && result.stderr.includes('[BLOCKED]')));
  t('生产补账接口自身校验派发凭据', (() => {
    try { historicalReceipt(['--adopt','docs/wip/_drafts/nonexistent.md'],{}); return false; }
    catch(error) { return error.message.startsWith('[BLOCKED]'); }
  })());
  t('哈希长度 16 且稳定', hashOfText('x').length === 16 && hashOfText('x') === hashOfText('x'));
  t('不同内容哈希不同', hashOfText('x') !== hashOfText('y'));

  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function readTrackedText(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function replaceTrackedText(file, expected, next) {
  const temp = file + '.' + require('node:crypto').randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp,next,{encoding:'utf8',flag:'wx',flush:true});
    if (readTrackedText(file) !== expected) throw new Error('产物在写入前已变动：' + file);
    if (expected === null) { fs.linkSync(temp,file); return; }
    const mode = fs.statSync(file).mode & 0o777;
    fs.chmodSync(temp,mode);
    const relock = require('./tenonrail-ro-guard.cjs').unlockSync(file);
    try { fs.renameSync(temp,file); } finally { relock(); }
  } finally {
    if (fs.existsSync(temp)) { if (!(fs.statSync(temp).mode & 0o200)) fs.chmodSync(temp,0o600); fs.unlinkSync(temp); }
  }
}

function writeTrackedJson(root, rel, producer, label, data, options) {
  const {gitAt, atHead, runProducerIntake} = require('../tenonrail-island-onboard.cjs');
  const file = path.join(root, rel);
  const before = readTrackedText(file);
  const next = JSON.stringify(data, null, 2) + '\n';
  const status = gitAt(root, ['status', '--porcelain=v1', '--untracked-files=all', '--', rel]);
  if (status.status !== 0 || status.stdout.trim() ||
      (Object.hasOwn(options, 'expectedBefore') && before !== options.expectedBefore)) {
    throw new Error(label + '已有其他改动，保留现场：' + rel);
  }
  if (before === next && atHead(root, file, next)) return null;

  const proof = why => {
    const receipt = record(root, 'apply', rel, { machine: producer, why });
    if (!receipt || receipt.hash !== hashOfFile(root, rel)) throw new Error('实物凭据缺失');
    return receipt;
  };
  replaceTrackedText(file,before,next);
  try {
    const receipt = proof(producer);
    const sealed = runProducerIntake(root, [rel], options.runIntake);
    if (!atHead(root, file, next)) {
      throw new Error('入库机未收口（exit=' + sealed.status + '）：' + [sealed.stdout,sealed.stderr].join('\n').split(/\r?\n/).filter(line=>line && !line.includes('[文档管家')).slice(-10).join('\n').slice(-750));
    }
    if (readTrackedText(file) !== next) throw new Error('提交后工作树字节已变化');
    return receipt;
  } catch (error) {
    if (readTrackedText(file) !== next || atHead(root, file, next)) {
      throw new Error(label + '状态已变，保留现场：' + error.message, { cause: error });
    }
    if (before === null) fs.unlinkSync(file);
    else {
      replaceTrackedText(file,next,before);
      proof(producer + '-rollback');
    }
    throw new Error('已恢复原' + label + '，可重试：' + error.message, { cause: error });
  }
}

// 历史收据只认已提交的普通文件。先固定 Git 对象，再核对当前字节。
function historicalReceipt(args, env) {
  const [flag, rel, whyFlag] = args;
  const adopt = flag === '--adopt';
  if ((!adopt && flag !== '--legacy-apply') || args.length !== (adopt ? 2 : 3) ||
      typeof rel !== 'string' || rel.startsWith('-') || /[\\:\x00-\x1f]/.test(rel) ||
      rel.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
    throw Error('请逐件给出项目内的规范相对路径');
  }
  const why = adopt ? '历史:存量稿首次补账' : String(whyFlag).slice(6);
  if (!adopt && (!whyFlag.startsWith('--why=') || legacyWhyRefuse(why) || !/^(历史|他窗)[:：]\s*\S/.test(why))) {
    throw Error('补落刀账须写明历史或他窗来源');
  }
  const gate = require('./tenonrail-console-gate.cjs');
  const grant = gate.enterAction(ROOT,'lib/tenonrail-machine-ledger',args,env);
  if (!grant.ok) throw Error('[BLOCKED] ' + grant.why);
  const books = require('./tenonrail-machine-books.cjs');
  if (path.relative(fs.realpathSync(ROOT),fs.realpathSync(books.ROOT))) throw Error('当前工作树与机器写账所属主仓不符');
  const file = path.join(ROOT,rel);
  const real = fs.realpathSync(file);
  if (path.relative(path.join(fs.realpathSync(ROOT),rel),real) || !fs.lstatSync(file).isFile()) {
    throw Error('历史凭据须点名本项目普通文件');
  }
  const git = argv => cp.execFileSync('git',['--literal-pathspecs',...argv],
    {cwd:ROOT,windowsHide:true,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
  const head = git(['rev-parse','--verify','HEAD']).toString().trim();
  const tree = /^(100644|100755) blob ([0-9a-f]+)\t([^\0]+)\0$/u.exec(git(['ls-tree','-z',head,'--',rel]).toString());
  if (!tree || tree[3] !== rel || git(['ls-files','--stage','-z','--',rel]).toString() !== tree[1]+' '+tree[2]+' 0\t'+rel+'\0') {
    throw Error('当前提交与暂存区没有同一份正式文件');
  }
  const committed = git(['cat-file','blob',tree[2]]);
  const disk = fs.readFileSync(real);
  if (!disk.equals(committed)) {
    const text = committed.toString('utf8');
    if (committed.includes(0) || !Buffer.from(text).equals(committed) ||
        !Buffer.from(text.replace(/\r?\n/g,'\r\n')).equals(disk)) throw Error('工作树字节与已提交版本不符');
  }
  if (adopt ? !isDraftFace(rel,committed.toString()) : !isKnifeFace(rel)) throw Error('点名文件不属于本次补账的稿面或产品面');
  const rows = readLedger(ROOT);
  const previous = lastFor(rows,rel);
  const action = flag.slice(2), digest = hashOfText(disk);
  if (previous && previous.action === action && previous.blob === tree[2] && previous.hash === digest) {
    return {runId:grant.runId,action,path:rel,blob:tree[2],existing:true};
  }
  if (adopt && previous) throw Error(adoptRefuse(rows,rel));
  const row = appendRow(ROOT,{at:new Date().toISOString(),action,path:rel,hash:digest,
    machine:'none',why,head,blob:tree[2],runId:grant.runId});
  return {runId:grant.runId,action:row.action,path:rel,blob:row.blob,existing:false};
}

module.exports = {
  historicalReceipt,
  readTrackedText, replaceTrackedText, writeTrackedJson,
  ROOT: ROOT,
  LEDGER_REL: LEDGER_REL,
  KNIFE_FACE: KNIFE_FACE,
  isDraftPath: isDraftPath,
  isDraftFace: isDraftFace,
  isKnifeFace: isKnifeFace,
  hashOfText: hashOfText,
  hashOfFile: hashOfFile,
  hashOfIndex: hashOfIndex,
  ledgerPath: ledgerPath,
  readLedger: readLedger,
  lastFor: lastFor,
  adoptRefuse: adoptRefuse,
  legacyWhyRefuse: legacyWhyRefuse,
  record: record,
  draftEditedAfterMachine: draftEditedAfterMachine,
  judge: judge,
  stagedEntries: stagedEntries,
  selfCheck: selfCheck,
  handWriteRefuse: handWriteRefuse,
  HAND_LIMIT: HAND_LIMIT,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--ledger') >= 0) {
    const rows = readLedger(ROOT);
    const byAction = {};
    rows.forEach(function (r) { byAction[r.action] = (byAction[r.action] || 0) + 1; });
    console.log(JSON.stringify({ count: rows.length, byAction: byAction, last: rows.slice(-3) }, null, 2));
    process.exit(0);
  }
  if (argv.indexOf('--check') >= 0) {
    const r = judge(readLedger(ROOT), stagedEntries(ROOT), { root: ROOT });
    if (r.allow) { console.log('[机器写账] 通过：暂存面 ' + r.judged + ' 件均为机器产物'); process.exit(0); }
    console.error('[机器写账] 拒绝：' + r.fails.length + ' 件非机器产物');
    r.fails.forEach(function (f) { console.error('  - ' + f); });
    process.exit(1);
  }
  if (argv.includes('--adopt') || argv.includes('--legacy-apply')) {
    console.error('[BLOCKED] 历史补账走 node scripts/tenonrail-console.cjs 机器写账 <动作> <路径> [--why=历史:来源] --exec');
    process.exit(7);
  }
  console.log([
    '鲁班锁 · 机器写账',
    '  node scripts/lib/tenonrail-machine-ledger.cjs --self-check   纯函数自检',
    '  node scripts/lib/tenonrail-machine-ledger.cjs --check        人查当前暂存面',
    '  node scripts/lib/tenonrail-machine-ledger.cjs --ledger       只读汇总账本',
    '  node scripts/tenonrail-console.cjs 机器写账 --adopt <稿> --exec   仅存量首次补账；已有 seed/fill 不许洗哈希',
    '  node scripts/tenonrail-console.cjs 机器写账 --legacy-apply <产品件> --why=历史:…|他窗:… --exec  不是写稿失败后的正规出口'
  ].join('\n'));
}
