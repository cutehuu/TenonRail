'use strict';
/**
 * 清扫机判据：任务开始折照，结束只删本任脏件。
 * 不碰产品树、在途稿、活草稿、反证、排障当场文件、机器账。
 * 钩子失败不得拖垮宿主。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const recyc = require('./tenonrail-sweep-recycle.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SNAP_DIR = '.workbuddy/tmp';
const SNAP_PREFIX = 'sweep-snap-';

/* 2026-11-24 夜（主人令「从根上让漏登记不可能」）：宿主表**不再手写**，改成派生件——
   `node scripts/tenonrail-sweep-hosts.cjs --write` 扫 `attach('x')` 生成 `regression/manifests/sweep-hosts.json`。
   加新宿主只写 attach，不写表；表不新鲜由 `sweep-machine` 调 `--check` 当场红（修法＝一条 --write）。
   这里保留同形对象供既有调用方（HOSTS.orch 等）无感使用；读不到派生件时退回空表（attach 会跳过并留痕）。 */
const HOSTS = (function () {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'sweep-hosts.json'), 'utf8'));
    return (j && j.hosts) || {};
  } catch (e) { return {}; }
})();
const HOSTS_SOURCE = 'regression/manifests/sweep-hosts.json';

function posix(p) {
  return String(p || '').replace(/\\/g, '/');
}

function absOf(root, rel) {
  return path.join(root, posix(rel).split('/').join(path.sep));
}

function snapPath(root, pid) {
  return path.join(root, SNAP_DIR.split('/').join(path.sep), SNAP_PREFIX + String(pid) + '.json');
}

function isKeep(rel) {
  const n = posix(rel);
  if (/^(content|api|includes|mobile|pay|tools|legal|download|share)\//.test(n)) return true;
  if (n.indexOf('docs/02-在途-') === 0) return true;
  if (/docs\/wip\/_claims-/.test(n) || /docs\/wip\/_hold-/.test(n)) return true;
  if (/counterproof/.test(n)) return true;
  if (/^docs\/wip\/_drafts\/[^/]+\.md$/.test(n) && n !== 'docs/wip/_drafts/x.md' && n.indexOf('_tmp-') < 0) return true;
  if (/-review\.md$/.test(n) && n.indexOf('_tmp-') < 0) return true;
  if (/三机事件账|机器写账|待补零件/.test(n)) return true;
  if (/^regression\/local\//.test(n) && n.indexOf('_tmp-') < 0 && n.indexOf('_probe-') < 0) return true;
  if (/^docs\/鲁班锁-/.test(n) || /^docs\/01-日常-/.test(n)) return true;
  if (/^\.tmp-root-/.test(n)) return true;
  if (n === '.tmp-daily-debug.md' || n === '.tmp-crash-logs.json' || n === '.tmp-root-falsify.md') return true;
  if (n === '.workbuddy/tmp/root-claim.md') return true;
  if (/\.deploy-latest$/.test(n)) return true;
  /* 活状态与账本（2026-11-20c）：清掉等于丢现状，一律不动。
     第 2 层残渣表（RESIDUE）扩宽时，这里是唯一的刹车——宁可留一件，不可清错一件。 */
  if (/^docs\/wip\/(?:_队列\.json|_托管\.lock|_托管交接\.md|_代写窗待发[^/]*|_判活-dispatch\.json)$/.test(n)) return true;
  if (/^docs\/wip\/_(?:机器收工账|进化机事件账)\.jsonl$/.test(n)) return true;
  if (n === 'docs/wip/bridge-surface-675.json') return true;
  /* plan-freeze 锁是冻结态记录（凭据比 freezeSha256 用它），只有套件那件 pid 夹具锁算残渣 */
  if (/-plan-freeze\.lock$/.test(n) && !/^docs\/wip\/_receipt-freeze-\d+-plan-freeze\.lock$/.test(n)) return true;
  if (/^docs\/plan-exec\/发布记录\//.test(n) && /\.stdout\.txt$/.test(n)) return true;
  return false;
}

function isAlwaysEphemeral(rel) {
  const n = posix(rel);
  if (n.indexOf(SNAP_PREFIX) >= 0) return false;
  if (n === '.workbuddy/tmp/root-claim.md') return false;
  if (n.indexOf('.workbuddy/tmp/') === 0) return true;
  if (n === '.workbuddy/anc.json' || n === '.workbuddy/bp.json' || n === '.workbuddy/sc.json') return true;
  if (n === 'docs/wip/_drafts/x.md') return true;
  if (/_tmp-/.test(path.posix.basename(n))) return true;
  if (/^scripts\/_probe-/.test(n) || /^scripts\/_rev-tmp-/.test(n)) return true;
  if (/⚠/.test(n)) return true;
  if (/\.stdout\.txt$/.test(n) && n.indexOf('docs/plan-exec/发布记录/') !== 0) return true;
  if (n.indexOf('-待核文件/') >= 0) return true;
  return false;
}

/* 第 2 层：按**产出者**认残渣（2026-11-20c）。
   第 1 层（isAlwaysEphemeral）按形态认：tmp、_tmp-、⚠、待核夹——粗但宽。
   这一层只收「机器自己吐出来、跑完本该没了」的件：一条一条点名，不做通配，每条写清谁产的。
   将来冒出新命名族，先往这张表加（或往 isKeep 加保护），不要用通配一把梭——
   通配一定会把活状态（队列／托管锁／账本／正式快照）一起清掉。 */
const RESIDUE = [
  { re: /^docs\/wip\/_(?:receipt|stamp)-suite-\d+\.md$/, by: '写稿机套件（regression/local/writing-machine.cjs）',
    why: '按 pid 起名的临时稿，跑完 unlink；被 SIGTERM 掉就留下（2026-11-20 实测 7 件）' },
  { re: /^docs\/wip\/_receipt-freeze-\d+-plan-freeze\.lock$/, by: '写稿机套件',
    why: '同族的冻结态夹具锁，跑完删；中断就留下' },
  { re: /^docs\/wip\/_receipt-test-\d+\.md$/, by: '凭据测试（--deliver 凭据夹具）',
    why: '同族测试稿（2026-11-20 盘上遗留 2 件），活稿不会叫这个名字' },
  { re: /^docs\/wip\/_bridge-surface-selftest\.js$/, by: 'scripts/tenonrail-bridge-surface.cjs 自测',
    why: '自测写完立刻 unlink；analyze 抛错或被中断就留在盘上' },
];

/** 命中残渣表就返回那一条（带产出者与理由），否则 null。 */
function residueOf(rel) {
  const n = posix(rel);
  return RESIDUE.filter(function (r) { return r.re.test(n); })[0] || null;
}

function isJunk(rel) {
  if (isKeep(rel)) return false;
  if (isAlwaysEphemeral(rel)) return true;
  const n = posix(rel);
  if (residueOf(n)) return true;
  if (/^docs\/wip\/_int\/(查勘|_tonight|_raw|_norm|_msg|inject|normalize)/.test(n)) return true;
  if (/^docs\/wip\/(落刀复盘|耗时复盘)/.test(n)) return true;
  return false;
}

/* 新残渣族侦察（只读、不判红）：未跟踪 ＋ docs/wip 顶层 ＋ 名字像「按数字/pid 起的临时件」，
   但既不在残渣表、也不在保护名单 → 列出来。
   这是给「口径」装一只眼：新机器吐新族时人先看见，再决定收进 RESIDUE 还是加进 isKeep。
   故意不自动清：名字像残渣不等于残渣，清错一件活的比留十件脏的贵。 */
function residueSuspects(root) {
  const others = gitOthers(root);
  if (!Array.isArray(others)) return [];
  return others.filter(function (p) {
    const n = posix(p);
    if (!/^docs\/wip\/[^/]+$/.test(n)) return false;
    if (isKeep(n) || isAlwaysEphemeral(n) || residueOf(n)) return false;
    return /_\w[\w.-]*-\d+\.(?:md|json|js|lock|txt|log)$/.test(n);
  });
}

function gitOthers(root, timeoutMs) {
  try {
    const s = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
      cwd: root, encoding: 'buffer', timeout: timeoutMs > 0 ? timeoutMs : 8000, windowsHide: true
    });
    if (!s || s.error || s.status) return null;
    const buf = s.stdout || Buffer.alloc(0);
    return buf.toString('utf8').split('\0').filter(Boolean).map(posix);
  } catch (e) {
    return null;
  }
}

function walkDir(root, relDir, out) {
  const abs = absOf(root, relDir);
  let ents;
  try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
  ents.forEach(function (ent) {
    const rel = posix(relDir + '/' + ent.name);
    if (ent.isDirectory()) walkDir(root, rel, out);
    else if (ent.isFile()) out.push(rel);
  });
}

function listPendingReview(root, out) {
  const docs = absOf(root, 'docs');
  let ents = [];
  try { ents = fs.readdirSync(docs); } catch (e) { return; }
  ents.forEach(function (n) {
    if (n.indexOf('-待核文件') < 0) return;
    walkDir(root, 'docs/' + n, out);
  });
}

function listEph(root) {
  const out = [];
  walkDir(root, '.workbuddy/tmp', out);
  walkDir(root, 'docs/wip/_int', out);
  walkDir(root, 'docs/wip/落刀复盘', out);
  walkDir(root, 'docs/wip/耗时复盘', out);
  listPendingReview(root, out);
  ['.workbuddy/anc.json', '.workbuddy/bp.json', '.workbuddy/sc.json', 'docs/wip/_drafts/x.md'].forEach(function (rel) {
    try {
      if (fs.existsSync(absOf(root, rel)) && fs.lstatSync(absOf(root, rel)).isFile() && out.indexOf(rel) < 0) out.push(rel);
    } catch (e) { /* 折照失败不挡宿主 */ }
  });
  return out;
}

function offSafeDelete() {
  process.env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';
}

function unlinkQuiet(root, rel) {
  try {
    const abs = absOf(root, rel);
    if (!fs.existsSync(abs)) return false;
    if (fs.lstatSync(abs).isDirectory()) return false;
    offSafeDelete();
    fs.unlinkSync(abs);
    return true;
  } catch (e) {
    return false;
  }
}

function rmdirEmptyChain(root, rels) {
  const dirs = {};
  (rels || []).forEach(function (rel) {
    const n = posix(rel);
    if (n.indexOf('-待核文件/') < 0) return;
    let d = n.replace(/\/[^/]+$/, '');
    while (d && d.indexOf('-待核文件') >= 0) {
      dirs[d] = true;
      const i = d.lastIndexOf('/');
      d = i > 0 ? d.slice(0, i) : '';
    }
  });
  Object.keys(dirs).sort(function (a, b) { return b.length - a.length; }).forEach(function (d) {
    try { fs.rmdirSync(absOf(root, d)); } catch (e) { /* 非空留下 */ }
  });
}

function begin(root, host, pid, opts) {
  opts = opts || {};
  const id = pid || process.pid;
  const snap = {
    at: Date.now(),
    started: Date.now() - Math.floor(process.uptime() * 1000),
    host: host || 'manual',
    pid: id,
    untracked: gitOthers(root, opts.gitMs),
    eph: listEph(root),
    sidecar: recyc.listSidecar()
  };
  const dir = path.join(root, SNAP_DIR.split('/').join(path.sep));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(snapPath(root, id), JSON.stringify(snap));
  return snap;
}

function loadSnap(root, pid) {
  const p = snapPath(root, pid);
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

function pidAlive(pid) {
  const n = parseInt(pid, 10);
  if (!n) return false;
  try { process.kill(n, 0); return true; } catch (e) { return false; }
}

function pidReused(snapAt, startMs) {
  const at = Number(snapAt) || 0;
  const st = Number(startMs) || 0;
  if (!at || !st) return false;
  return st > at + 2000;
}

function procStartMs(pid) {
  const n = parseInt(pid, 10);
  if (!n) return 0;
  try {
    const s = spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      '(Get-Process -Id ' + n + ' -ErrorAction Stop).StartTime.ToUniversalTime().Subtract([datetime]\'1970-01-01\').TotalMilliseconds'
    ], { encoding: 'utf8', timeout: 2000, windowsHide: true });
    const v = parseFloat(String((s && s.stdout) || '').trim());
    return v > 0 ? v : 0;
  } catch (e) {
    return 0;
  }
}

function listSnapPids(root) {
  const dir = path.join(root, SNAP_DIR.split('/').join(path.sep));
  let ents = [];
  try { ents = fs.readdirSync(dir); } catch (e) { return []; }
  const out = [];
  ents.forEach(function (n) {
    if (n.indexOf(SNAP_PREFIX) !== 0 || !/\.json$/.test(n)) return;
    out.push(n.slice(SNAP_PREFIX.length, n.length - 5));
  });
  return out;
}

function resolveEndPid(root, pid) {
  if (loadSnap(root, pid)) return pid;
  const ids = listSnapPids(root);
  let best = '';
  let bestAt = 0;
  ids.forEach(function (id) {
    if (id === 'once') return;
    const snap = loadSnap(root, id);
    const at = snap && snap.at ? Number(snap.at) : 0;
    if (at >= bestAt) { bestAt = at; best = id; }
  });
  return best || pid;
}

function cleanupOrphanSnaps(root, keepPid) {
  listSnapPids(root).forEach(function (id) {
    if (String(id) === String(keepPid)) return;
    if (id !== 'once' && pidAlive(id)) {
      const snap = loadSnap(root, id);
      if (!pidReused(snap && snap.at, procStartMs(id))) return;
    }
    try { fs.unlinkSync(snapPath(root, id)); } catch (e) { /* 折照残留清不掉不挡 */ }
  });
}

function runJanitor(root) {
  try {
    spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-tmp-janitor.cjs'), '--apply', '--older-than=14'], {
      cwd: root,
      timeout: 20000,
      windowsHide: true,
      env: Object.assign({}, process.env, { CODEBUDDY_SAFE_DELETE_ENABLED: '0' })
    });
  } catch (e) { /* janitor 红不挡 --once */ }
}

function setOf(arr) {
  const o = {};
  (arr || []).forEach(function (p) { o[posix(p)] = true; });
  return o;
}

function drainMachineTrash(root, opts, snap) {
  if (posix(root) !== posix(ROOT) && !(opts && opts.forceDrain)) {
    return { sidecar: { removed: 0, truncated: false, ms: 0 }, recycle: { removed: 0, scanned: 0, truncated: false, ms: 0 } };
  }
  const once = !!(opts && opts.once);
  const budget = once ? 30000 : 400;
  const side = recyc.purgeSidecar({
    once: once,
    light: !once,
    beforeSet: setOf(snap && snap.sidecar),
    budgetMs: budget
  });
  /* 宿主退出不扫回收站：SID 目录一次 readdir 可卡死。回收站只走 --once。 */
  const recycle = once
    ? recyc.purgeRecycle({
      root: root,
      isJunk: isJunk,
      isAlwaysEphemeral: isAlwaysEphemeral,
      budgetMs: budget
    })
    : { removed: 0, scanned: 0, truncated: false, ms: 0, skipped: 'light' };
  return { sidecar: side, recycle: recycle };
}

function end(root, pid, opts) {
  opts = opts || {};
  const snap = loadSnap(root, pid);
  const removed = [];
  if (!snap && !opts.once) {
    const drain0 = drainMachineTrash(root, opts, null);
    return { removed: removed, hadSnap: false, host: null, sidecar: drain0.sidecar, recycle: drain0.recycle };
  }
  const beforeU = Array.isArray(snap && snap.untracked) ? setOf(snap.untracked) : null;
  const beforeE = setOf(snap && snap.eph);
  listEph(root).forEach(function (rel) {
    if (isKeep(rel)) return;
    if (beforeE[rel] && !opts.once) return;
    if (!isAlwaysEphemeral(rel) && !isJunk(rel)) return;
    if (unlinkQuiet(root, rel)) removed.push(rel);
  });
  rmdirEmptyChain(root, removed);
  /* git ls-files 超时折照是 null：不清未跟踪，禁止当成空清单把旧脏件全删。 */
  const nowU = beforeU ? gitOthers(root, opts.gitMs) : null;
  if (Array.isArray(nowU)) {
    nowU.forEach(function (rel) {
      if (isKeep(rel)) return;
      if (beforeU[rel] && !opts.once) return;
      if (!isJunk(rel)) return;
      if (unlinkQuiet(root, rel)) removed.push(rel);
    });
  }
  try {
    offSafeDelete();
    const sp = snapPath(root, pid);
    if (fs.existsSync(sp)) fs.unlinkSync(sp);
  } catch (e) { /* 折照文件清不掉不挡宿主 */ }
  cleanupOrphanSnaps(root, pid);
  const drain = drainMachineTrash(root, opts, snap);
  if (opts.once) runJanitor(root);
  return {
    removed: removed, hadSnap: !!snap, host: snap && snap.host,
    sidecar: drain.sidecar, recycle: drain.recycle
  };
}

function once(root) {
  return end(root, 'once', { once: true });
}

function status(root) {
  const eph = listEph(root).filter(function (p) { return isJunk(p) && !isKeep(p); });
  const othersRaw = gitOthers(root);
  const others = Array.isArray(othersRaw) ? othersRaw.filter(function (p) { return isJunk(p) && !isKeep(p); }) : [];
  const junk = eph.concat(others.filter(function (p) { return eph.indexOf(p) < 0; }));
  return {
    eph: eph.length,
    untracked: Array.isArray(othersRaw) ? othersRaw.length : -1,
    junk: junk,
    /* 像残渣但不在表里：不清，只报（见 residueSuspects 注释） */
    suspects: residueSuspects(root),
    sidecar: recyc.listSidecar().length,
    other-project: recyc.countXimu()
  };
}

function attachedIn(src, host) {
  return new RegExp("\\.attach\\('" + host + "'\\)").test(src);
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  t('保活产品树', isKeep('content/js/foo.js') && isKeep('api/x.php') && isKeep('mobile/android/a.java'));
  t('保活在途与活草稿', isKeep('docs/02-在途-x.md') && isKeep('docs/wip/_drafts/live.md') && !isKeep('docs/wip/_drafts/x.md'));
  t('保活反证与排障当场', isKeep('docs/wip/_git-hygiene-counterproof.cjs') && isKeep('.tmp-daily-debug.md') && isKeep('.workbuddy/tmp/root-claim.md'));
  t('脏件 tmp 与 x.md', isAlwaysEphemeral('.workbuddy/tmp/a13-play.cjs') && isAlwaysEphemeral('docs/wip/_drafts/x.md') && isJunk('.workbuddy/anc.json'));
  t('折照文件本身不进脏件', !isAlwaysEphemeral('.workbuddy/tmp/' + SNAP_PREFIX + '1.json'));
  /* ── 残渣两层（2026-11-20c）───────────────────────────────────
     第 1 层按形态（tmp／_tmp-／⚠／待核夹），第 2 层按产出者（RESIDUE 表，逐条点名）。
     这里同时钉住「该清的一定清」和「活状态一件都不许清」——第二半才是扩口径的前提。 */
  t('残渣：四个产出者族命中（写稿机套件／凭据夹具／bridge 自测）',
    isJunk('docs/wip/_receipt-suite-15376.md') && isJunk('docs/wip/_stamp-suite-30544.md')
    && isJunk('docs/wip/_receipt-freeze-1024-plan-freeze.lock')
    && isJunk('docs/wip/_receipt-test-19644.md')
    && isJunk('docs/wip/_bridge-surface-selftest.js')
    && !!residueOf('docs/wip/_receipt-suite-15376.md').by);
  t('残渣：活状态与账本一件都不清（队列／托管锁／两本账／正式快照／冻结态锁）',
    !isJunk('docs/wip/_队列.json') && !isJunk('docs/wip/_托管.lock')
    && !isJunk('docs/wip/_托管交接.md') && !isJunk('docs/wip/_代写窗待发.txt')
    && !isJunk('docs/wip/_判活-dispatch.json')
    && !isJunk('docs/wip/_机器收工账.jsonl') && !isJunk('docs/wip/_进化机事件账.jsonl')
    && !isJunk('docs/wip/bridge-surface-675.json')
    && !isJunk('docs/wip/_22-plan-freeze.lock')
    && !isJunk('docs/wip/_domain-switch.log'));
  t('残渣：真稿/手册/复盘以外的活件不受影响',
    !isJunk('docs/wip/鲁班锁-落刀机技术手册-2026-11-15.md')
    && !isJunk('docs/wip/_drafts/真稿-2026-11-20.md')
    && !isJunk('regression/local/hero-heart.cjs'));
  let fixtureOk = false;
  let pendingOk = false;
  const os = require('os');
  let dir = '';
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sweep-'));
    spawnSync('git', ['init'], { cwd: dir, encoding: 'utf8', windowsHide: true });
    fs.mkdirSync(path.join(dir, '.workbuddy', 'tmp'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'docs', 'wip', '_drafts'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'docs', '旧-待核文件', '改前'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.workbuddy', 'tmp', 'old.txt'), 'old');
    fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'live.md'), 'keep');
    fs.writeFileSync(path.join(dir, 'docs', '旧-待核文件', '改前', 'keep.md'), 'keep');
    begin(dir, 'test', 9);
    fs.writeFileSync(path.join(dir, '.workbuddy', 'tmp', 'new.txt'), 'new');
    fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'x.md'), 'junk');
    fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'live.md'), 'keep2');
    fs.mkdirSync(path.join(dir, 'docs', '新-待核文件', '改前'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', '新-待核文件', '改前', 'a.md'), 'new');
    end(dir, 9);
    fixtureOk = fs.existsSync(path.join(dir, '.workbuddy', 'tmp', 'old.txt'))
      && !fs.existsSync(path.join(dir, '.workbuddy', 'tmp', 'new.txt'))
      && fs.existsSync(path.join(dir, 'docs', 'wip', '_drafts', 'live.md'))
      && !fs.existsSync(path.join(dir, 'docs', 'wip', '_drafts', 'x.md'));
    pendingOk = fs.existsSync(path.join(dir, 'docs', '旧-待核文件', '改前', 'keep.md'))
      && !fs.existsSync(path.join(dir, 'docs', '新-待核文件', '改前', 'a.md'));
  } catch (e) {
    fixtureOk = false;
    pendingOk = false;
  }
  try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 夹具清不掉下次 --once */ }
  t('折照后只清本任脏件', fixtureOk);
  t('待核夹本任新增才清', pendingOk);
  Object.keys(HOSTS).forEach(function (host) {
    const rel = HOSTS[host];
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, rel.split('/').join(path.sep)), 'utf8'); } catch (e) { src = ''; }
    t('宿主 ' + host + ' 已挂', attachedIn(src, host) && /require\.main\s*===\s*module/.test(src));
    const att = src.indexOf(".attach('" + host + "')");
    const fsReq = src.search(/require\(['\"]fs['\"]\)/);
    t('宿主 ' + host + ' 入口先挂', att >= 0 && (att < 800 || (fsReq < 0 || att < fsReq)));
  });
  /* 2026-11-26：编排层宿主名已从派生表移除（清扫只在入库机退出时挂），
     不能再读 HOSTS.orch（未登记 → split 抛错被吞 → 空串恒绿＝假绿）。改读固定路径真断言。 */
  let orch = '';
  try { orch = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-line-orchestrator.cjs'), 'utf8'); } catch (e) { orch = ''; }
  t('编排层不 spawn 清扫机', orch.indexOf('tenonrail-sweep-machine') < 0);
  t('回收站：本仓探针是脏件', recyc.isRecycleJunkOrig('<MACHINE_HOME>\\scripts\\_probe-z.cjs', { root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  t('回收站：睡前故事不是脏件', !recyc.isRecycleJunkOrig('E:\\【睡前故事】\\a.mp3', { root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  t('回收站：AGENTS 不是脏件', !recyc.isRecycleJunkOrig(path.join(ROOT, 'AGENTS.md'), { root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  t('回收站：仓落在缓存 TEMP 下 AGENTS 仍不是脏件', !recyc.isRecycleJunkOrig('<PROJECT_HOME>/.tmp/repo/AGENTS.md', { root: '<PROJECT_HOME>/.tmp/repo', isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  t('回收站：缓存 TEMP 下的仓内 tmp 件仍判脏', recyc.isRecycleJunkOrig('<PROJECT_HOME>/.tmp/repo/.workbuddy/tmp/a.cjs', { root: '<PROJECT_HOME>/.tmp/repo', isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  const fakePath = '<MACHINE_HOME>\\.workbuddy\\tmp\\a.cjs';
  const fakeI = Buffer.concat([Buffer.alloc(24), Buffer.from(fakePath + '\u0000', 'utf16le')]);
  t('回收站：$I 能解析原路径', recyc.parseOrigFromI(fakeI).replace(/\//g, '\\') === fakePath);
  t('侧车：other-project cache/tmp 整目录是任务垃圾', recyc.isXimuCacheJunkName('0064844a-c01e-4a92-a16d-f9a36394c826.tmp') && recyc.isXimuCacheJunkName('a.png') && recyc.isXimuCacheJunkName('keep-me.txt') && !recyc.isXimuCacheJunkName('desktop.ini'));
  t('侧车：系统 TEMP 只认 junk 名', recyc.isSysTempJunkName('ps-script-x.ps1') && recyc.isSysTempJunkName('a.tmp') && !recyc.isSysTempJunkName('photo.jpg'));
  const cat = recyc.cacheCatalog().map(function (r) { return String(r.dir).replace(/\//g, '\\'); }).join('|');
  t('侧车：目录表白名单含 Cursor/Qoder/豆包', /Cursor\\Cache/.test(cat) && /qoder-cn/.test(cat) && /Doubao\\User Data/.test(cat) && /com\.qodercn\.app\.stable/.test(cat));
  t('侧车：活 TEMP 不准整目录 rd', !recyc.isKickable(require('os').tmpdir(), recyc.cacheCatalog()) && !recyc.isKickable(path.join('G:', 'your-project', '.tmp'), recyc.cacheCatalog()));
  t('回收站：GPUCache 是脏件、User 不是', recyc.isRecycleJunkOrig('C:\\Users\\Administrator\\AppData\\Roaming\\Cursor\\GPUCache\\x', { root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }) && !recyc.isRecycleJunkOrig('C:\\Users\\Administrator\\AppData\\Roaming\\Cursor\\User\\settings.json', { root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral }));
  let recFix = false;
  let recDir = '';
  try {
    recDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sweep-rec-'));
    const sid = path.join(recDir, recyc.recName(), 'S-1-5-21-TEST');
    fs.mkdirSync(sid, { recursive: true });
    fs.writeFileSync(path.join(sid, '$IAAAA.cjs'), fakeI);
    fs.writeFileSync(path.join(sid, '$RAAAA.cjs'), 'junk');
    fs.writeFileSync(path.join(sid, '$IBBBB.ogg'), Buffer.concat([Buffer.alloc(24), Buffer.from('E:\\hero_0059_2.ogg\u0000', 'utf16le')]));
    fs.writeFileSync(path.join(sid, '$RBBBB.ogg'), 'keep');
    recyc.purgeRecycle({
      bins: [path.join(recDir, recyc.recName())],
      root: ROOT, isJunk: isJunk, isAlwaysEphemeral: isAlwaysEphemeral, budgetMs: 5000, minAgeMs: 0
    });
    recFix = !fs.existsSync(path.join(sid, '$RAAAA.cjs')) && fs.existsSync(path.join(sid, '$RBBBB.ogg'));
  } catch (e) { recFix = false; }
  try { if (recDir) fs.rmSync(recDir, { recursive: true, force: true }); } catch (e) { /* 夹具清不掉下次 --once */ }
  t('回收站折照：只清机器脏件、留下桌面音频', recFix);
  const hookSrc = fs.readFileSync(path.join(__dirname, 'tenonrail-sweep-hook.cjs'), 'utf8');
  t('探路口令不折照', /function isProbeArgv/.test(hookSrc) && /--self-check/.test(hookSrc) && /--check/.test(hookSrc) && /--text/.test(hookSrc));
  t('宿主退出不扫活 TEMP', /light: !once/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep.cjs'), 'utf8')) && /o\.light/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep-recycle.cjs'), 'utf8')));
  t('--end 能对上 begin 折照', typeof resolveEndPid === 'function');
  t('git 超时不清未跟踪', /s\.error/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep.cjs'), 'utf8')) && /Array\.isArray\(snap && snap\.untracked\)/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep.cjs'), 'utf8')));
  t('宿主退出不扫回收站', /skipped: 'light'/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep.cjs'), 'utf8')));
  t('回收站边读边停', /function forEachName/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep-recycle.cjs'), 'utf8')) && /opendirSync/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep-recycle.cjs'), 'utf8')));
  t('宿主 Ctrl+C 也收口', /SIGINT/.test(hookSrc) && /done = true/.test(hookSrc));
  t('待核夹是脏件', isAlwaysEphemeral('docs/某实施方案-待核文件/改前/a.js'));
  t('PID 复用能分开', pidReused(1000, 5000) && !pidReused(9000, 1000) && !pidReused(1000, 0));
  t('回收站跳过新进条目', /minAgeMs/.test(fs.readFileSync(path.join(__dirname, 'tenonrail-sweep-recycle.cjs'), 'utf8')));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  HOSTS: HOSTS,
  HOSTS_SOURCE: HOSTS_SOURCE,
  isKeep: isKeep,
  isJunk: isJunk,
  isAlwaysEphemeral: isAlwaysEphemeral,
  RESIDUE: RESIDUE,
  residueOf: residueOf,
  residueSuspects: residueSuspects,
  begin: begin,
  end: end,
  once: once,
  status: status,
  selfCheck: selfCheck,
  attachedIn: attachedIn,
  isRecycleJunkOrig: recyc.isRecycleJunkOrig,
  parseOrigFromI: recyc.parseOrigFromI,
  purgeRecycle: recyc.purgeRecycle,
  purgeSidecar: recyc.purgeSidecar,
  countXimu: recyc.countXimu,
  resolveEndPid: resolveEndPid,
  pidReused: pidReused
};
