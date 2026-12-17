#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 交付凭据（2026-11-20 终点强制）
 *
 * 病：写稿机的正路是完整的（--blueprint → --fill → --check → --deliver），
 *     但人可以**跳过 --deliver 直接说「写好了」**，落刀机也不问一句就按稿写产品。
 *     2026-11-19/20 两次手写绕道，根都在这里：终点由人宣布，不是机器出。
 *
 * 法：--deliver 绿了就出一张凭据（记 planVer／slotsVersion／head／六项／稿内容 sha），
 *     落刀 --apply 先验凭据：没有 → 拒；稿在交付后又被改 → 拒。
 *     这样「没交付就想落刀」在物理上走不通，不必靠人记得。
 *
 * 用法：
 *   node scripts/lib/tenonrail-deliver-receipt.cjs --verify <稿>   验一张（只读）
 *   node scripts/lib/tenonrail-deliver-receipt.cjs --show <稿>     看凭据原文
 *   node scripts/tenonrail-console.cjs 写稿 --exec --resign <稿>  续签原施工正文不变的绿凭据
 *   node scripts/lib/tenonrail-deliver-receipt.cjs --resign <稿> --dry-run  只读预演
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'docs', 'wip', '_delivered');

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }
function abs(rel, root = ROOT) { return path.isAbsolute(rel) ? rel : path.join(root, norm(rel)); }

/* 2026-11-23：中文稿名会被压成同一个 `_` —— `docs/wip/_drafts/收藏…-2026-11-23.md` 与
   `docs/wip/_drafts/消息…-2026-11-23.md` 都变成 `docs_wip__drafts_-2026-11-23`，
   两份稿的凭据互相覆盖（实测：F 的交付把 G 的凭据冲掉）。丢过信息就补 8 位哈希。 */
function receiptPath(planRel, dir = DIR) {
  const rel = norm(planRel);
  let safe = rel.replace(/[^A-Za-z0-9._-]+/g, '_');
  if (/[^\x00-\x7F]/.test(rel)) {
    safe += '-' + crypto.createHash('sha1').update(rel, 'utf8').digest('hex').slice(0, 8);
  }
  return path.join(dir, safe + '.json');
}

/* 旧口径（无哈希）。只作读回兜底：改口径之前交付过的稿仍有老凭据在盘。 */
function legacyReceiptPath(planRel, dir = DIR) {
  const safe = norm(planRel).replace(/[^A-Za-z0-9._-]+/g, '_');
  return path.join(dir, safe + '.json');
}

function shaOfText(text) {
  return crypto.createHash('sha1').update(String(text || '').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function shaOf(file) {
  try {
    return shaOfText(fs.readFileSync(file, 'utf8'));
  } catch (e) { return ''; }
}

function landBodyOf(md) {
  const m = /##\s*落刀正文([\s\S]*?)(?=\n##\s|$)/.exec(String(md || ''));
  return m ? m[1] : '';
}

function sha256Of(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

// 正文沿用 Git 的 LF 身份。旧凭据可能在 Windows 检出时按原始 CRLF 签发。
function landBodyDigest(md) {
  return sha256Of(landBodyOf(md.replace(/\r\n/g, '\n')));
}

function matchesLegacyBody(md, digest) {
  return sha256Of(landBodyOf(md)) === digest
    || sha256Of(landBodyOf(md.replace(/\r?\n/g, '\r\n'))) === digest;
}

function stateOf(planRel) {
  var knife = '';
  try { knife = JSON.parse(fs.readFileSync(abs(planRel) + '.knife-state.json', 'utf8')).state || ''; } catch (eK) { knife = ''; }
  var draft = '';
  try { draft = JSON.parse(fs.readFileSync(abs(planRel) + '.state.json', 'utf8')).state || ''; } catch (eD) { draft = ''; }
  return knife || draft;
}

/** 已落刀稿凭据续签（落刀正文 sha 不变才可）。 */
function resign(planRel, opts) {
  const dry = !!(opts && opts.dry);
  const rel = norm(planRel);
  if (!/^docs\/.+\.md$/i.test(rel) || path.posix.normalize(rel) !== rel || /[:\x00-\x1f]/.test(rel)) {
    return {ok:false,why:'续签须点名本项目 docs 内的规范稿路径'};
  }
  const file = abs(rel);
  const target = receiptPath(rel);
  const ledger = require('./tenonrail-machine-ledger.cjs');
  let expected;
  try {
    const realRoot = fs.realpathSync(ROOT);
    for (const f of [file, DIR, target, legacyReceiptPath(rel), file+'.knife-state.json', file+'.state.json']) {
      if (!fs.existsSync(f) && !fs.lstatSync(f,{throwIfNoEntry:false})) continue;
      if (path.relative(path.join(realRoot,path.relative(ROOT,f)),fs.realpathSync(f))) throw Error('路径包含重定向');
    }
    if (!fs.statSync(file).isFile()) throw Error('目标不是普通文件');
    expected = ledger.readTrackedText(target);
  } catch (error) { return {ok:false,why:'续签文件无法核对：'+error.message}; }
  const st = stateOf(rel);
  if (st !== 'landed' && st !== 'draft-delivered' && st !== 'opened' && st !== 'opened-uncommitted') {
    return { ok: false, why: '只对已交付/已开刀的稿生效（当前 state=' + (st || '未知') + '）：请走 --deliver / --renew' };
  }
  let old;
  try { old = expected === null ? read(rel) : JSON.parse(expected); }
  catch { return {ok:false,why:'已有凭据无法解析，请核对原件'}; }
  if (!old) {
    return { ok: false, why: '没有交付凭据：这稿没交付过，走 --deliver' };
  }
  if (norm(old.plan) !== rel || old.exitCode !== 0 || old.deliverable === false) {
    return {ok:false,why:'仅可续签同一份稿的绿交付凭据'};
  }
  const md = fs.readFileSync(file,'utf8');
  const cur = shaOfText(md);
  const v = verifyReceipt(old,rel,ROOT,cur);
  if (v.ok) {
    return { ok: true, why: '', note: '凭据已对齐，无需续签' };
  }
  if (!old.landBodySha) return {ok:false,why:'旧凭据缺少原施工正文摘要，须重新交付'};
  const bodySha = landBodyDigest(md);
  const oldBodySha = old.landBodySha || '';
  if (oldBodySha && oldBodySha !== bodySha && !matchesLegacyBody(md, oldBodySha)) {
    return {
      ok: false,
      why: '落刀正文变了：正文一改就是另一刀，另写稿，不许续签',
      from: oldBodySha,
      to: bodySha,
    };
  }
  const rec = Object.assign({}, old, {
    draftSha: cur,
    landBodySha: bodySha,
    resignedAt: new Date().toISOString(),
    resignNote: '已落刀稿补非执行性内容后续签（正文未变）',
  });
  try {
    const checked = verifyReceipt(rec,rel,ROOT,cur);
    if (!checked.ok) return checked;
    if (dry) return {ok:true,dry:true,from:old.draftSha,to:cur};
    if (shaOf(file) !== cur) return {ok:false,why:'稿在续签期间有改动'};
    ledger.replaceTrackedText(target, expected, JSON.stringify(rec,null,2)+'\n');
  } catch (e) {
    return { ok: false, why: '凭据写不下：' + e.message };
  }
  const after = verify(rel);
  return after.ok ? { ok: true, receipt: rec } : { ok: false, why: after.why || '续签后仍红' };
}

/** --deliver 绿了才盖。fill-heart 不许盖齐。 */
function stampDraft(planRel, phase) {
  const file = abs(planRel);
  let src = '';
  try { src = fs.readFileSync(file, 'utf8'); } catch (e) { return { ok: false, why: '稿读不到' }; }
  let next = src.replace(/^写作成稿：未齐[ \t]*/m, '写作成稿：齐');
  next = next.replace(/^写作成稿：齐[ \t]+$/m, '写作成稿：齐');
  if (!/^写作成稿：齐/m.test(next)) {
    next = next.replace(/^(文档版本：[^\n]*\n)/, '$1写作成稿：齐\n');
  }
  /* 误插到标题前的交付行收回（齐行带尾空格时旧写法会 prepend）。 */
  next = next.replace(/^交付：绿[^\n]*\n+(?=# )/, '');
  const tag = String(phase || 'write');
  const line = '交付：绿（--deliver ' + tag + '）';
  const head = next.split(/\r?\n/).slice(0, 40).join('\n');
  if (!/^交付：绿/m.test(head)) {
    if (/^写作成稿：齐$/m.test(next)) {
      next = next.replace(/^写作成稿：齐$/m, '写作成稿：齐\n' + line);
    } else {
      next = next.replace(/^(文档版本：[^\n]*\n)/, '$1' + line + '\n');
    }
  }
  if (next !== src) {
    try { fs.writeFileSync(file, next, 'utf8'); } catch (e) {
      return { ok: false, why: '盖章写不下：' + e.message };
    }
  }
  return { ok: true, changed: next !== src, phase: tag };
}

/** 交付成功时调用：写凭据（含稿内容 sha，用于「交付后又改」检测）。 */
function write(planRel, payload) {
  let text = '';
  try { text = fs.readFileSync(abs(planRel), 'utf8'); } catch (_) { /* 保留缺稿诊断 */ }
  const intent=require('../tenonrail-intent-map.cjs').assess(text,undefined,norm(planRel));
  if (!intent?.checked || !intent.ok) throw Error('拒签交付凭据 '+(intent?.missing?.join('、')||'原话未复核'));
  const rec = Object.assign({}, payload || {}, {
    intentVersion:intent.version,
    plan: norm(planRel),
    draftSha: text ? shaOfText(text) : '',
    landBodySha: text ? landBodyDigest(text) : '',
    at: new Date().toISOString(),
  });
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(receiptPath(planRel), JSON.stringify(rec, null, 2), 'utf8');
  } catch (e) { /* 凭据写不下不挡交付；落刀会按「没凭据」拒，方向是安全的 */ }
  return rec;
}

function read(planRel, root = ROOT) {
  const dir = path.join(root, 'docs/wip/_delivered');
  /* 新口径优先；老凭据（改口径前交付的稿）按旧路径兜底——兜错也只会在 sha 上判红，方向安全。 */
  const tryOne = function (p) {
    try { return JSON.parse(String(fs.readFileSync(p, 'utf8'))); } catch (e) { return null; }
  };
  const rec = tryOne(receiptPath(planRel, dir));
  if (rec) return rec;
  const legacy = legacyReceiptPath(planRel, dir);
  if (legacy !== receiptPath(planRel, dir)) return tryOne(legacy);
  return null;
}

/**
 * 验凭据：落刀前置。
 * @returns {{ok:boolean, why?:string, receipt?:object, from?:string, to?:string}}
 */
function verify(planRel, root = ROOT) {
  return verifyReceipt(read(planRel,root),planRel,root,shaOf(abs(planRel,root)));
}

function verifyReceipt(rec,planRel,root,cur,source) {
  if (!rec) {
    return { ok: false, why: '没有交付凭据：这份稿没跑过 --deliver（或凭据被删）' };
  }
  if (norm(rec.plan) !== norm(planRel)) return { ok: false, why: '交付凭据属于另一份稿' };
  if (!cur) return { ok: false, why: '取不到稿内容（文件不存在？）：' + norm(planRel) };
  if (rec.draftSha !== cur) {
    return { ok: false, why: '稿在交付后又被改动（凭据 sha ≠ 现稿 sha）', from: rec.draftSha, to: cur };
  }
  if (!(rec.exitCode === 0 && rec.deliverable !== false)) {
    return { ok: false, why: '凭据不是绿的（exitCode=' + rec.exitCode + ' deliverable=' + rec.deliverable + '）' };
  }
  // apply、开工补签和重入均重读来源，正文摘要相同也不能沿用已经失效的确认。
  let text=source;
  try { text ??= fs.readFileSync(abs(planRel,root),'utf8'); }
  catch(e) { return {ok:false,why:'复核原话时无法回读交付稿 '+e.message}; }
  const intent=require('../tenonrail-intent-map.cjs').assess(text,undefined,norm(planRel));
  if (!intent?.checked || !intent.ok || intent.version!==(rec.intentVersion || '') || shaOfText(text)!==cur)
    return {ok:false,why:'交付依据不符 '+(intent?.missing?.join('、') || '需求已变更，须按新版本重新交付')};
  if (rec.freezeSha256) {
    const freezeSt = require('./tenonrail-draft-freeze-state.cjs');
    const ctx = freezeSt.resolveFreezeContext(root, planRel);
    if (ctx.lock && ctx.lock.sha256 && ctx.lock.sha256 !== rec.freezeSha256) {
      return {
        ok: false,
        why: '冻结态已更新：凭据对着旧 plan-freeze.lock，须重跑 --check 与 --deliver',
        from: rec.freezeSha256,
        to: ctx.lock.sha256,
      };
    }
    if (ctx.lock && ctx.lock.sha256 && ctx.planSha256 && ctx.planSha256 !== ctx.lock.sha256) {
      return {
        ok: false,
        why: '现稿 sha256 与 plan-freeze.lock 不一致：先按固定流程更新冻结哈希',
      };
    }
    if (ctx.lock && ctx.lock.slotsVersion && rec.slotsVersion &&
        String(ctx.lock.slotsVersion) !== String(rec.slotsVersion)) {
      return {
        ok: false,
        why: '凭据对着旧冻结态：slotsVersion 与 plan-freeze.lock 不一致，须重跑 --check 与 --deliver',
      };
    }
  }
  return { ok: true, receipt: rec };
}

module.exports = {
  DIR: DIR, receiptPath: receiptPath, write: write, read: read, verify: verify,
  shaOf: shaOf, shaOfText: shaOfText, stampDraft: stampDraft,
  resign: resign, landBodyOf: landBodyOf, stateOf: stateOf,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.length === 1 && argv.indexOf('--self-check') === 0) {
    const child = require('node:child_process');
    const assert = require('node:assert/strict');
    // 缺稿只用于鉴别拒绝发生在哪一层。自检在任何版本下都不触碰真实稿件。
    const plan = 'docs/wip/_drafts/receipt-check-' + crypto.randomUUID() + '.md';
    const run = args => child.spawnSync(process.execPath,[__filename,...args],{encoding:'utf8',windowsHide:true});
    const raw = run(['--resign',plan]);
    assert.equal(raw.status,7); assert.match(raw.stderr,/\[BLOCKED\]/);
    assert.equal(run(['--resign',plan,'--dry-run']).status,3);
    const source='文档版本：2026-12-15\n', sha=shaOfText(source);
    const sample = {plan,draftSha:sha,exitCode:0,deliverable:true};
    assert.equal(verifyReceipt(sample,plan,ROOT,sha,source).ok,true);
    const bad=source+'## 已拍板\n| 1 | 整页淡入 |';
    assert.equal(verifyReceipt({...sample,draftSha:shaOfText(bad)},plan,ROOT,shaOfText(bad),bad).ok,false);
    for (const invalid of [{...sample,plan:'docs/other.md'},{...sample,exitCode:1},{...sample,draftSha:'old'}]) {
      assert.equal(verifyReceipt(invalid,plan,ROOT,sha,source).ok,false);
    }
    console.log('[交付凭据] 直调拒绝、只读预演、归属与摘要自证通过');process.exit(0);
  }
  const rel = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!rel) {
    console.error('用法：node scripts/lib/tenonrail-deliver-receipt.cjs --verify|--show|--resign <稿> [--dry-run]');
    process.exit(2);
  }
  if (argv.indexOf('--resign') >= 0) {
    const dry = argv.indexOf('--dry-run') >= 0;
    if (!dry) {
      console.error('[BLOCKED] 续签须从 node scripts/tenonrail-console.cjs 写稿 --exec --resign <稿> 派发');
      process.exit(7);
    }
    const r = resign(rel, { dry: true });
    if (r.ok) {
      if (r.dry) {
        console.log('[resign] dry-run：将把凭据 draftSha ' + String(r.from || '').slice(0, 8) + ' → ' + String(r.to || '').slice(0, 8));
      } else if (r.note) {
        console.log('[resign] ' + r.note);
      } else {
        console.log('[resign] 续签成功');
      }
      process.exit(0);
    }
    console.error('[resign] 拒：' + r.why);
    process.exit(3);
  }
  if (argv.indexOf('--show') >= 0) {
    const rec = read(rel);
    console.log(rec ? JSON.stringify(rec, null, 2) : '（没有凭据）');
    process.exit(rec ? 0 : 2);
  }
  const v = verify(rel);
  if (v.ok) {
    console.log('[凭据] 通过：' + norm(rel) + ' 交付于 ' + v.receipt.at + '（planVer=' + v.receipt.planVer + ' head=' + String(v.receipt.head || '').slice(0, 8) + '）');
    process.exit(0);
  }
  console.error('[凭据] 拒：' + v.why);
  if (v.from) console.error('  凭据 sha=' + String(v.from).slice(0, 12) + ' 现稿 sha=' + String(v.to).slice(0, 12));
  process.exit(3);
}
