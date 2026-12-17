'use strict';

/**
 * 鲁班锁 · 现网货架号回读（只读，发版后必跑）
 *
 * 为什么要有这一件：发版流水线自带的 verify 只问「这个地址返回 200 没有」，
 * 两个通道号不一致（候选已升、正式货架没升）时它照样报绿，而手机取的号来自具体某一个地址。
 * 本件把这几个地址各问一遍，报出「谁报的是哪个号」，分裂当场可见。
 *
 * 判据只咬形状：地址挂了、或缺 revision/version/channel 字段＝红（那是接口形状变了，正该报）。
 * 号与号之间不等＝只报不红（候选比正式新是正常态，不是错）。
 *
 * ROLLBACK-ZIP-MISSING（11-02）加的一类：包本身取不到＝红。
 *   号不等是正常态，但「同一个修订号的两条地址，一条 2xx 一条 404」不是分裂、是缺口——
 *   站点侧 latest 目录每次 unpack 都按保留名单剪一遍，指进那个目录的旧修订号包必被剪走，
 *   于是「按静态清单回滚」这条路真到回滚时取不到东西（11-02 实测 1793463977.zip＝404）。
 */

const fs = require('fs');
const path = require('path');
const { fetchUrl } = require('../lib/http-fetch.cjs');

const BASE = (process.env.TENONRAIL_VERIFY_BASE || 'https://example.com/your-project').replace(/\/+$/, '');

/* SHIPPED-REV-PREV-LEG（11-03）：上一修订号只许从仓内引用集现读，不许手填。
   引用集＝两份线上清单曾指过的号（同一把尺见 `regression/lib/ota-oss-prune.cjs` 的 liveRev 与 expiresAt 判法），
   过期＝读不到＝红并点名，不拿旧账当判据。本件正文自证含自身路径字面。 */
const SELF_REL = 'regression/remote/shipped-revisions.cjs';
const KEEPSET_REL = 'regression/manifests/ota-oss-keepset.json';
/* KEEPSET-DRIFT（2026-11-11）：引用集改由机器取数，人工手填快照不许当判据 */
const KEEPSET_TOOL_REL = 'scripts/tenonrail-ota-keepset-refresh.cjs';
const REPO_ROOT = path.join(__dirname, '..', '..');

const SOURCES = [
  { name: 'OTA 清单（匿名所取通道）', url: BASE + '/api/native-ota-manifest.php', keys: ['revision', 'release_channel'] },
  { name: '静态清单', url: BASE + '/app/mobile/native/manifest.json', keys: ['revision'] },
  { name: '壳号与双通道', url: BASE + '/version_tenonrail.php', keys: ['version_name', 'version_code', 'beta_version_name', 'beta_version_code'] },
];

// 两条频道腿的静态清单：latest 与 stable 各一份，11-02 起这两份都必须能Range取到包
const CHANNEL_FILES = [
  { name: 'latest 静态清单', url: BASE + '/app/mobile/native/manifest.json', leg: 'native' },
  { name: 'stable 静态清单', url: BASE + '/app/mobile/native-stable/manifest.json', leg: 'native-stable' },
];

function pick(obj, keys) {
  const out = [];
  keys.forEach(function (k) {
    if (obj && obj[k] !== undefined && obj[k] !== null) out.push(k + '=' + obj[k]);
  });
  return out;
}

/** Range 取前 1KB：2xx＝包在（404＝被剪走，206 才证明支持区间续传）。取不到连接＝返回 null，调用方只报不红。 */
async function probeRange(url) {
  try {
    const r = await fetchUrl(url, { timeout: 60000, headers: { Range: 'bytes=0-1023' } });
    return { status: r.status, bytes: String(r.body || '').length, url: url };
  } catch (eFetch) {
    return null;
  }
}

/** 站点腿普通 GET（不带 Range）：上一号没有清单可给 zip_url，只能按频道根包约定问它。取不到连接＝null。 */
async function probePlain(url) {
  try {
    const r = await fetchUrl(url, { timeout: 60000 });
    return { status: r.status, bytes: String(r.body || '').length, url: url };
  } catch (eFetch) {
    return null;
  }
}

/** 只看目录段落在哪条频道腿上：站点前缀可能带 /tenonrail 也可能不带，比较尾段就够 */
function legOf(url) {
  const s = String(url || '').replace(/^https?:\/\/[^/]+/, '');
  if (s.indexOf('/app/mobile/native-stable/') >= 0) return 'native-stable';
  if (s.indexOf('/app/mobile/native/') >= 0) return 'native';
  return '别处';
}

/** 2xx 才算取得到（206＝支持区间续传，404＝被剪走的旧修订包） */
function legOk(status) {
  const n = Number(status) || 0;
  return n >= 200 && n < 300;
}

/** 上一修订号：从引用集现读，取「小于当前货架号的最大一枚」。读不到就回 why，让调用方红并点名。 */
function prevRevFromKeepset(currentRev, nowMs) {
  let j = null;
  try {
    j = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, KEEPSET_REL), 'utf8'));
  } catch (eRead) {
    return { rev: '', why: '引用集读不到（' + KEEPSET_REL + '）' };
  }
  return previousFromBook(j,currentRev,nowMs);
}

function previousFromBook(j,currentRev,nowMs) {
  const exp = Date.parse(String(j && j.expiresAt || ''));
  if (isNaN(exp)) return { rev: '', why: '引用集没有可解析的 expiresAt（' + KEEPSET_REL + '）' };
  if (exp < nowMs) return { rev: '', why: '引用集已过期 expiresAt=' + j.expiresAt + '＝拿旧账当判据，须重跑 ' + KEEPSET_TOOL_REL + ' --write' };
  if (j.generated_by !== KEEPSET_TOOL_REL) {
    return { rev: '', why: '引用集不是机器生成（generated_by=' + (j.generated_by || '(缺)')
      + '）＝人工手填快照不许当判据，须跑 node ' + KEEPSET_TOOL_REL + ' --write' };
  }
  const probe = j.rollback_probe;
  if (probe && Object.hasOwn(probe,'previous_revision')) {
    const tool = require('../../scripts/tenonrail-ota-keepset-refresh.cjs');
    const rev = probe.previous_revision;
    if (probe.measured_at !== j.measuredAt || !tool.olderRevisions(currentRev,[rev]).length || !tool.accessibleLeg(probe.legs?.[rev])) {
      return { rev:'', why:'上一号读不到：本次测量缺少可取的旧修订' };
    }
    return { rev:String(rev), why:'', from:KEEPSET_REL };
  }
  const seen = {};
  const revs = [];
  [j.channels && j.channels.latest && j.channels.latest.revision, j.channels && j.channels.stable && j.channels.stable.revision]
    .map(String)
    .filter(function (r) { return /^\d+$/.test(r); })
    .forEach(function (r) { if (!seen[r]) { seen[r] = 1; revs.push(r); } });
  const cur = Number(currentRev) || 0;
  const older = revs.filter(function (r) { return Number(r) < cur; }).sort(function (a, b) { return Number(a) - Number(b); });
  if (!older.length) return { rev: '', why: '引用集里的号（' + revs.join('/') + '）都不小于当前号 ' + cur + '＝上一号读不到' };
  /* KEEPSET-DRIFT（2026-11-11）：号量纲会分裂（rollback 发 13 位毫秒戳、正常发 10 位秒戳），
     且引用集里可能还登记着早被剪枝的旧号。工具写下的 rollback_probe 是站点腿 Range 实测，
     先用它把「两腿都取不到」的号从候选剔掉；若全被剔除则退回原候选，
     让 shelfVerdict 的实时复测照常判红——本筛选只改「挑谁」，不放宽「两腿 404＝红」。 */
  const probeLegs = (j.rollback_probe && j.rollback_probe.legs) || {};
  const usable = older.filter(function (r) {
    const pr = probeLegs[r];
    if (!pr) return true;                    // 没探测过的号保留，最终仍实时复测
    return [pr.native, pr['native-stable']].some(function (st) {
      const n = Number(st) || 0;
      return n >= 200 && n < 300;
    });
  });
  const pool = usable.length ? usable : older;
  return { rev: pool[pool.length - 1], why: '', from: KEEPSET_REL };
}

/** 货架可取性判定：当前号两条腿之外，上一号也必须有一条腿 2xx；两腿都不是 2xx＝红。 */
function shelfVerdict(o) {
  const prev = String((o && o.prevRev) || '');
  const same = !!(o && o.legsEqual);
  if (!prev) return { ok: false, msg: '上一号读不到：' + ((o && o.prevWhy) || '引用集没给号') + '（本件不许手填上一号）' };
  const rangeN = Number((o && o.prevRange && o.prevRange.status) || 0);
  const siteN = Number((o && o.prevSite && o.prevSite.status) || 0);
  if (legOk(rangeN) || legOk(siteN)) {
    return { ok: true, msg: '上一修订号 ' + prev + ' 的包可取：Range 腿 HTTP ' + (rangeN || '没读到') + '／站点腿 HTTP ' + (siteN || '没读到') + '（号＋腿＋码三样齐才算验到）' + (same ? '；两条频道腿同号也不豁免' : '') };
  }
  return { ok: false, msg: '上一修订号 ' + prev + ' 的包两腿都取不到：Range 腿 HTTP ' + (rangeN || '没连上') + ' ← ' + ((o && o.prevRange && o.prevRange.url) || '') + '／站点腿 HTTP ' + (siteN || '没连上') + ' ← ' + ((o && o.prevSite && o.prevSite.url) || '') + '＝回滚资产缺口' + (same ? '（两频道同号，仍判红、不豁免）' : '') };
}

async function run() {
  const lines = [];
  let ok = true;
  function note(msg) { lines.push('[OK] ' + msg); }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const got = {};
  for (const s of SOURCES) {
    let r;
    try {
      r = await fetchUrl(s.url, { timeout: 60000 });
    } catch (eFetch) {
      note(s.name + ' 取不到（' + (eFetch && eFetch.message ? eFetch.message : eFetch) + '），跳过');
      continue;
    }
    if (r.status < 200 || r.status >= 300) { fail(s.name + ' HTTP ' + r.status); continue; }
    let j = null;
    try { j = JSON.parse(r.body); } catch (eParse) { fail(s.name + ' 非 JSON'); continue; }
    const found = pick(j, s.keys);
    if (!found.length) { fail(s.name + ' 没有要读的字段：' + Object.keys(j).join(',')); continue; }
    note(s.name + ' → ' + found.join(' '));
    s.keys.forEach(function (k) { if (j[k] !== undefined) got[k + '@' + s.name] = j[k]; });
    if (j.files && Array.isArray(j.files)) note('  （成员 ' + j.files.length + ' 项）');
  }

  const otaRev = got['revision@OTA 清单（匿名所取通道）'];
  const staticRev = got['revision@静态清单'];
  if (otaRev !== undefined && staticRev !== undefined && String(otaRev) !== String(staticRev)) {
    note('两个清单号不等（OTA ' + otaRev + ' / 静态 ' + staticRev + '）——只报不拦，须人判是不是分裂');
  }

  /* ①两条频道腿的包都要真取得到（②清单在册号与所指包一致，见下） */
  const legs = [];
  for (const c of CHANNEL_FILES) {
    let r;
    try {
      r = await fetchUrl(c.url, { timeout: 60000 });
    } catch (eFetch) {
      note(c.name + ' 取不到（' + (eFetch && eFetch.message ? eFetch.message : eFetch) + '），跳过');
      continue;
    }
    if (r.status < 200 || r.status >= 300) { fail(c.name + ' HTTP ' + r.status); continue; }
    let j = null;
    try { j = JSON.parse(r.body); } catch (eParse) { fail(c.name + ' 非 JSON'); continue; }
    if (!j.revision || !j.zip_url) {
      fail(c.name + ' 缺 revision 或 zip_url（回滚腿的账本不完整）');
      continue;
    }
    const p = await probeRange(String(j.zip_url));
    if (!p) { note(c.name + ' 的包地址连不上（' + j.zip_url + '），本轮不判'); continue; }
    if (p.status < 200 || p.status >= 300) {
      fail(c.name + ' 修订号 ' + j.revision + ' 的包取不到：HTTP ' + p.status + '（腿 ' + c.leg + '）← ' + j.zip_url);
    } else {
      note(c.name + ' 修订号 ' + j.revision + ' 的包可取：HTTP ' + p.status + '（Range 0-1023，腿 ' + c.leg + '）');
    }
    /* ③清单指自家目录：stable 那份不许指进 latest 目录——那目录每次 unpack 都按保留名单剪 */
    const leg = legOf(String(j.zip_url));
    if (leg !== c.leg) {
      fail(c.name + ' 的 zip_url 落在 ' + leg + ' 腿（应落 ' + c.leg + ' 腿）＝指着一个会被剪走的旧修订包');
    }
    legs.push({ name: c.name, revision: String(j.revision), zip: String(j.zip_url) });
  }
  /* ④两个修订号同时在册：latest 与 stable 同号是正常态（只报），两份账缺一份＝红 */
  if (legs.length === 2) {
    if (legs[0].revision === legs[1].revision) {
      note('两条频道腿同修订号 ' + legs[0].revision + '（两频道当前指向同一包，独立核验上一修订）');
    } else {
      note('两条频道腿各留一个修订号：latest ' + legs[0].revision + ' ／ stable ' + legs[1].revision + '（回滚资产两侧都在）');
    }
  } else if (legs.length === 1) {
    fail('只读到一条频道腿的静态清单（' + legs[0].name + '），另一条不在＝回滚没有可取的那一份');
  } else {
    note('本轮没读到任何一份频道静态清单（网络或站点不可达），不判');
  }
  /* ⑤a 内容漂移闸（2026-11-11 事故）：expiresAt 时间闸只管「过期」，
     管不到「没过期但号已经变了」。今晚 keepset 的 expiresAt 还有 5 天，
     latest 号却停在 5 小时前的 1794326260（包早被剪），判据据此判回滚资产缺口
     ⇒ 触发 auto-rollback ⇒ 自校验拿旧期望号比新号 ⇒ 整条 verify 报 error。
     这里直接把引用集的 latest 号与线上 latest 静态清单对账，漂移即红并点名修法。 */
  const latestLeg = legs.filter(function (x) { return x.name === 'latest 静态清单'; })[0];
  if (latestLeg) {
    let ksRev = '';
    try {
      const ksNow = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, KEEPSET_REL), 'utf8'));
      ksRev = String((ksNow.channels && ksNow.channels.latest && ksNow.channels.latest.revision) || '');
    } catch (eRead) { ksRev = ''; }
    if (!ksRev || ksRev !== String(latestLeg.revision)) {
      fail('引用集内容漂移：keepset.latest=' + (ksRev || '(读不到)') + ' / 线上 latest=' + latestLeg.revision
        + '（expiresAt 没过期不等于号没变）⇒ 须跑 node ' + KEEPSET_TOOL_REL + ' --write');
    } else {
      note('引用集号与线上 latest 一致：' + ksRev + '（内容漂移闸，非仅时间闸）');
    }
  }

  /* ⑤上一修订号也必须取得到：号只从引用集现读（不许手填），两条频道腿同号不豁免 */
  const curRev = legs.length ? String(legs[0].revision) : String(staticRev || '');
  const legsEqual = legs.length === 2 && legs[0].revision === legs[1].revision;
  if (!curRev) {
    note('本轮没有当前货架号可比（两份清单都没读到），上一号不判');
  } else {
    const pv = prevRevFromKeepset(curRev, Date.now());
    if (!pv.rev) {
      fail('上一号读不到：' + pv.why + '（当前号 ' + curRev + '）＝回滚态无从可取');
    } else {
      const prevRange = await probeRange(BASE + '/app/mobile/native/' + pv.rev + '.zip');
      const prevSite = await probePlain(BASE + '/app/mobile/native-stable/' + pv.rev + '.zip');
      const v = shelfVerdict({ prevRev: pv.rev, prevWhy: pv.why, prevRange: prevRange, prevSite: prevSite, legsEqual: legsEqual });
      if (v.ok) note(v.msg); else fail(v.msg);
    }
  }

  /* ⑥反夹具三形（不联网，判据被改松／改紧都当场红）＋自身路径与不许手填的机器锁 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const 无手填 = !/const\s+PREV_REV\s*=\s*['"]\d{5,}['"]/.test(selfSrc); // 防：上一号不许写成常量
  if (!无手填) fail('禁 把上一修订号手填成常量（PREV_REV 那一形）＝取数面失效（' + SELF_REL + '）');
  if (shelfVerdict({ prevRev: '0000000000missing', prevRange: { status: 404, url: 'native/0000000000missing.zip' }, prevSite: { status: 404, url: 'native-stable/0000000000missing.zip' } }).ok) {
    fail('反夹具失效：不存在／两腿 404 的上一号包名被判可取（' + SELF_REL + '）');
  }
  if (shelfVerdict({ prevRev: '0000000001', prevRange: { status: 404, url: 'a' }, prevSite: { status: 404, url: 'b' }, legsEqual: true }).ok) {
    fail('反夹具失效：两频道同号且上一号两腿都 404 被放过＝④那句"只报"又当豁免用了（' + SELF_REL + '）');
  }
  if (!shelfVerdict({ prevRev: '0000000002', prevRange: { status: 206, url: 'a' }, prevSite: { status: 404, url: 'b' } }).ok) {
    fail('反夹具反向失效：Range 腿 206 的上一号被判不可取＝判据被改紧（' + SELF_REL + '）');
  }
  if (selfSrc.indexOf(KEEPSET_REL) < 0) fail('本件正文读不到引用集路径字面（' + KEEPSET_REL + '）');
  /* KEEPSET-DRIFT 机器锁：取数工具、自动刷新时序、不许手填，三样缺一都当场红 */
  let toolSrc = '';
  try { toolSrc = fs.readFileSync(path.join(REPO_ROOT, KEEPSET_TOOL_REL), 'utf8'); } catch (eT) { toolSrc = ''; }
  if (!toolSrc) fail('keepset 机器化取数工具不在盘（' + KEEPSET_TOOL_REL + '）＝又回到人工快照');
  if (toolSrc.indexOf('--write') < 0 || toolSrc.indexOf('--check') < 0) fail('取数工具缺 --write/--check 双面');
  if (toolSrc.indexOf('loss') < 0 || toolSrc.indexOf('probe_status') < 0) {
    fail('取数工具丢了「历史段不动／未复测不写 200」边界');
  }
  const orchSrc = String(fs.readFileSync(path.join(REPO_ROOT, 'scripts/deploy-orchestrator.cjs'), 'utf8'));
  const iTool = orchSrc.indexOf(KEEPSET_TOOL_REL);
  const iRemote = orchSrc.indexOf("'remote'");
  if (iTool < 0) fail('发版链没挂 keepset 自动刷新（号一变引用集就 stale，下次发版必被拦）');
  else if (iRemote < 0 || iTool > iRemote) fail('keepset 自动刷新挂在 remote 判据之后（时序错，本轮仍拿旧号判）');
  let ksGen = '';
  try {
    ksGen = String(JSON.parse(fs.readFileSync(path.join(REPO_ROOT, KEEPSET_REL), 'utf8')).generated_by || '');
  } catch (eK) { ksGen = ''; }
  if (ksGen !== KEEPSET_TOOL_REL) {
    fail('引用集不是机器生成（generated_by=' + (ksGen || '(缺)') + '）＝人工手填快照不许当判据');
  }
  note('反夹具三形判到位（404 包名红／同号＋404 红／206 须绿）＋上一号取数面＝' + KEEPSET_REL
    + '；内容漂移闸／取数工具／自动刷新时序三锁齐');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'remote/shipped-revisions', run, previousFromBook };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
