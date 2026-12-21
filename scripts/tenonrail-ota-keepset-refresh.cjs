#!/usr/bin/env node
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
/**
 * 鲁班锁 · OTA OSS 引用集（keepset）机器化取数
 *
 * 2026-11-11 发版事故的最后一环修复。事故根因：
 *   `regression/manifests/ota-oss-keepset.json` 是写窗**人工重取**的快照，
 *   `regression/remote/shipped-revisions.cjs` 却拿它当「上一修订号」的取数面。
 *   发版（尤其 rollback 会发 13 位毫秒戳）之后没人刷它 ⇒
 *   expiresAt 明明还有 5 天「没过期」，号却已是 5 小时前的旧值。
 *   判据据旧值挑出早已被剪枝的号（1794326260，两腿 404）⇒ 判「回滚资产缺口」⇒
 *   触发 auto-rollback ⇒ 自校验拿旧期望号比新号 ⇒ 整条 verify 报 error。
 *
 * ⇒ **时间闸（expiresAt）管不到内容漂移**。本件把取数做成机器动作，
 *   并由 deploy-orchestrator.cjs 在 upload_fast 之后、verify 之前自动跑 --write，
 *   号一变引用集就跟着变，不再靠人记得重取。
 *
 * 用法：
 *   node scripts/tenonrail-ota-keepset-refresh.cjs --check   只读比对（默认），drift 退出 1
 *   node scripts/tenonrail-ota-keepset-refresh.cjs --write   取线上真值生成引用集
 *   node scripts/tenonrail-ota-keepset-refresh.cjs --json    --check 的机器可读输出
 *
 * 三条硬边界（2026-11-09 定，2026-11-11「存量债清零」升级）：
 *   1. probe_status 只许写**实测到的那个值**：
 *        清单列得出、目录对象数＝file_count、同级 <rev>.zip 在 ⇒ "probed"；
 *        列得出但对不上 ⇒ "mismatch"（本轮直接判红，且拒绝落盘，不许把破包记成好包）；
 *        真测不到（无凭据／列举失败）⇒ "unprobed"。
 *      11-09 那句「一律 unprobed」是**当时没有实测手段**时的诚实写法；
 *      现在能列桶了还写 unprobed，就是拿「不撒谎」当借口不干活（存量债 ①）。
 *   2. bundle_base_oss 取线上清单里的真字段（含主机别名），不再由 revision 拼；
 *      只有清单真缺这个字段才退回推导，并同时标 source='derived' + derived 说明。
 *   3. loss.*、candidate_for_repay.*、stable.retarget_* 是历史登记，一个字节不改。
 *
 * 站点腿 zip 的 Range 探测是**实测**，写进 rollback_probe 只供判据筛候选；
 * 判据最终仍会实时复测两腿（shelfVerdict），本件不代替那道闸。
 *
 * 退出码：0＝一致／写成功；1＝drift 或自校验失败；2＝线上读数取不到（拒绝写，不拿半截账当判据）。
 */
const fs = require('fs');
const path = require('path');
const { fetchUrl } = require('../regression/lib/http-fetch.cjs');

const ROOT = path.join(__dirname, '..');
const KS_REL = /* @fixture-data */ 'regression/manifests/ota-oss-keepset.json';
const KS = path.join(ROOT, KS_REL);
const TOOL_NAME = 'scripts/tenonrail-ota-keepset-refresh.cjs';
const TOOL_ABS = path.join(ROOT, TOOL_NAME);
// 只在访问远端时读取项目地址，离线解析和回滚检查无需服务器配置。
function verifyBase() { return (process.env.TENONRAIL_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, ''); }
const TTL_DAYS = 7;

const apkOss = require('./upload-tenonrail-apk-oss.cjs');
const otaPack = require('./ota-oss-pack.cjs');
const OSS_SCHEME_OK = /^https?:\/\//i;

const CHANNELS = [
  { ch: 'latest', dir: 'native', get url() { return this.bundle + 'manifest.json'; }, get bundle() { return verifyBase() + '/app/mobile/native/'; } },
  { ch: 'stable', dir: 'native-stable', get url() { return this.bundle + 'manifest.json'; }, get bundle() { return verifyBase() + '/app/mobile/native-stable/'; } },
];

function isRev(s) { return /^\d+$/.test(String(s || '')); }
function httpOk(n) { const x = Number(n) || 0; return x >= 200 && x < 300; }

async function getJson(url, timeout) {
  const r = await fetchUrl(url, { timeout: timeout || 20000 });
  if (!httpOk(r.status)) throw new Error('HTTP ' + r.status + ' ← ' + url);
  let j;
  try { j = JSON.parse(r.body); } catch (e) { throw new Error('非 JSON ← ' + url); }
  return j;
}

/** 站点腿 Range 实测：取不到连接＝0（不是 200），不撒谎 */
async function probeZip(rev) {
  const out = {};
  for (const c of CHANNELS) {
    let code = 0;
    try {
      const r = await fetchUrl(verifyBase() + '/app/mobile/' + c.dir + '/' + rev + '.zip',
        { timeout: 15000, headers: { Range: 'bytes=0-1023' } });
      code = Number(r.status) || 0;
    } catch (e) { code = 0; }
    out[c.dir] = code;
  }
  return out;
}

/** 从 URL 取 OSS 对象前缀（去掉主机与问号签名），'https://h/ota/latest/1/' ⇒ 'ota/latest/1/' */
function ossPrefixOf(url) {
  const u = String(url || '');
  if (!OSS_SCHEME_OK.test(u)) return '';
  try {
    const pathname = new URL(u).pathname || '';
    return pathname.replace(/^\/+/, '').replace(/\/+$/, '') + '/';
  } catch (e) { return ''; }
}

/**
 * OSS 私有桶实测（存量债 ① 的根治）：
 *   11-02 那次丢包之后，keepset 一直写 probe_status=unprobed、bundle_base_oss 靠 revision 推，
 *   谁都不知道桶里到底还有没有这一版。现在按清单里的真前缀**列一遍**：
 *     目录对象数 === file_count（清单自己说的件数）且同级 <rev>.zip 在 ⇒ probed
 *     列得出但对不上 ⇒ mismatch（真红：线上包残了，不许当成好包记进引用集）
 *     无凭据／列举失败 ⇒ unprobed，reason 逐字写明，不冒充 probed
 *   同时记 oss_prefix_channel：前缀是不是落在 ota/<自己频道>/ 里。stable 指到 ota/latest/
 *   就是**跨频道别名**（剪 latest 会连带剪到正式版本），这条读数给剪枝当保护面用。
 */
async function probeOss(channels) {
  const at = new Date().toISOString();
  let cfg = null;
  try { cfg = apkOss.loadOssCfg(); } catch (eCfg) { cfg = null; }
  const hasCreds = !!(cfg && cfg.id && cfg.secret);
  const legs = {};
  const aliases = {};
  for (const c of CHANNELS) {
    const ch = channels[c.ch];
    const prefix = ossPrefixOf(ch.bundle_base_oss);
    if (!prefix) {
      /* 清单没给 OSS 前缀 ⇒ 站点自宿主。这是**合法状态**，不是破损：
         bundle_base 指向站点，客户端按站点拉包，用户照常更新。
         记 site-only（可见、可统计），但不判红。 */
      ch.probe_status = 'site-only';
      ch.oss_prefix = '';
      legs[c.ch] = { status: 'site-only', reason: 'manifest bundle_base_oss empty（站点自宿主）' };
      continue;
    }
    ch.oss_prefix = prefix;
    const seg = /^ota\/([^/]+)\//.exec(prefix);
    ch.oss_prefix_channel = seg ? seg[1] : '(not ota/<channel>/<rev>/)';
    if (seg && seg[1] !== c.ch) aliases[c.ch] = seg[1];
    if (!hasCreds) {
      ch.probe_status = 'unprobed';
      legs[c.ch] = { status: 'unprobed', reason: 'no-credentials', prefix: prefix };
      continue;
    }
    const head = prefix.replace(/\/+$/, '');
    try {
      const keys = await otaPack.listOtaKeys(cfg, head);
      const dirKeys = keys.filter(function (k) { return k.indexOf(head + '/') === 0; }).length;
      const zipKey = keys.indexOf(head + '.zip') >= 0;
      const expect = Number(ch.file_count) || 0;
      const ok = dirKeys === expect && zipKey;
      ch.probe_status = ok ? 'probed' : 'mismatch';
      legs[c.ch] = {
        status: ok ? 'ok' : 'mismatch',
        prefix: prefix,
        dir_keys: dirKeys,
        expect: expect,
        zip_key: zipKey,
        probed_at: at,
      };
    } catch (eList) {
      ch.probe_status = 'unprobed';
      legs[c.ch] = {
        status: 'unprobed',
        reason: 'list-failed: ' + String((eList && eList.message) || eList).slice(0, 120),
        prefix: prefix,
      };
    }
  }
  return {
    at: at,
    method: 'list',
    bucket: hasCreds ? cfg.bucket + '.' + cfg.endpoint : '',
    creds: hasCreds,
    aliases: aliases,
    legs: legs,
  };
}

/** 取线上真值 + 逐号探测站点腿。两腿清单任一读不到 ⇒ 抛错，绝不半截写入。 */
function revisionOrder(revision) {
  const value = String(revision ?? '');
  if (!/^\d{1,16}$/.test(value)) return null;
  // 旧回滚修订使用毫秒，普通 OTA 使用秒。短号只用于既有的非时间序列账。
  return BigInt(value) * (value.length === 10 ? 1000n : 1n);
}

function accessibleLeg(legs) {
  return !!legs && (httpOk(legs.native) || httpOk(legs['native-stable']));
}

function olderRevisions(current, revisions) {
  const end = revisionOrder(current);
  if (end === null) return [];
  return Array.from(new Set(revisions.map(String))).filter(rev => {
    const key = revisionOrder(rev);
    return key !== null && key < end;
  }).sort((a,b) => revisionOrder(a) > revisionOrder(b) ? -1 : revisionOrder(a) < revisionOrder(b) ? 1 : a.localeCompare(b));
}

// 上次的 2xx 只能指出该重读哪一条腿。本轮已有更新且可取的旧包时，可以跳过更老的探测。
async function previousProbe(current, known, measured, probe) {
  const revisions = olderRevisions(current, [...Object.keys(measured),
    ...Object.keys(known).filter(rev => accessibleLeg(known[rev]))]);
  for (const rev of revisions) {
    if (!Object.hasOwn(measured, rev)) measured[rev] = await probe(rev);
    if (accessibleLeg(measured[rev])) return rev;
  }
  return null;
}

async function collect(previous) {
  const at = new Date().toISOString();
  const channels = {};
  const revisions = [];
  for (const c of CHANNELS) {
    const j = await getJson(c.url);
    if (!isRev(j.revision)) throw new Error('清单缺纯数字 revision ← ' + c.url);
    const files = Array.isArray(j.files) ? j.files.length : 0;
    channels[c.ch] = {
      revision: String(j.revision),
      file_count: Number(j.file_count || files || 0),
      min_shell_code: Number(j.min_shell_code || 0),
      built_at: String(j.built_at || ''),
      bundle_base: String(j.bundle_base || c.bundle),
      source: c.url,
      /* 真字段优先：清单自己写的就是「这一版到底放哪」，别再拿 revision 拼 */
      /* 清单说没有 OSS，就是没有。**不许拿 revision 推一个出来去查** ——
         推出来的路径当然查不到对象，然后被判成 mismatch（「线上包已残」），
         可事实是「这一版就是站点自宿主」。判据把「缺失」当「破损」，是老病第三次发作。 */
      bundle_base_oss: String(j.bundle_base_oss || ''),
      /* source 说的是「这个值从哪来」，不是「有没有值」。
         写成「有值才叫 manifest」的话，site-only 这一版就成了 source=none，
         而 none 在判据眼里等于「根本没读清单」——于是合法状态被当成没取数。
         空值就是清单里真的空着，来源仍然是 manifest。 */
      bundle_base_oss_source: 'manifest',
      probe_status: 'unprobed',
    };
    if (!String(j.bundle_base_oss || '')) {
      channels[c.ch].bundle_base_oss_note = 'manifest 未声明 OSS 前缀：这一版走站点自宿主（publish 时 OSS PUT 失败或未启用）';
    }
    if (revisions.indexOf(String(j.revision)) < 0) revisions.push(String(j.revision));
  }
  /* 把引用集里旧登记号也探一遍：判据挑「小于当前号的最大旧号」时可能挑到它们，
     若它们已被剪枝，rollback_probe 会让判据优先跳过，而不是等到实时探测才红。 */
  let old = previous;
  if (!old) { try { old = readKeepset(); } catch (_) { /* 只读诊断仍可拿到线上读数 */ } }
  if (old && old.channels) {
    CHANNELS.forEach(function (c) {
      const r = old.channels[c.ch] && old.channels[c.ch].revision;
      if (isRev(r) && revisions.indexOf(String(r)) < 0) revisions.push(String(r));
    });
  }
  if (old && old.candidate_for_repay && isRev(old.candidate_for_repay.revision)
      && revisions.indexOf(String(old.candidate_for_repay.revision)) < 0) {
    revisions.push(String(old.candidate_for_repay.revision));
  }
  /* OSS 私有桶实测：能列就列，列不出来照实写，不猜 */
  const oss = await probeOss(channels);
  const legs = {};
  for (const rev of revisions) legs[rev] = await probeZip(rev);
  const prior = await previousProbe(channels.latest.revision, old?.rollback_probe?.legs || {}, legs, probeZip);
  return {
    at: at,
    base: verifyBase(),
    channels: channels,
    oss_probe: oss,
    rollback_probe: {
      measured_at: at,
      previous_revision: prior,
      note: '站点腿 Range 实测（非 OSS 私有桶）；仅供判据筛候选，最终 shelfVerdict 仍实时复测',
      legs: legs,
    },
  };
}

function readKeepset() {
  try { return JSON.parse(fs.readFileSync(KS, 'utf8')); }
  catch (e) { throw new Error('引用集读不到或不是合法 JSON：' + KS_REL); }
}

/** 只读比对：除时间闸外，逐字段比对内容漂移（时间闸管不到「没过期但号变了」）。 */
function diff(old, live) {
  const out = [];
  CHANNELS.forEach(function (c) {
    const a = (old.channels && old.channels[c.ch]) || {};
    const b = live.channels[c.ch];
    ['revision', 'file_count', 'min_shell_code', 'built_at', 'bundle_base', 'bundle_base_oss'].forEach(function (k) {
      if (String(a[k] === undefined ? '' : a[k]) !== String(b[k])) {
        out.push(c.ch + '.' + k + ': 引用集=' + (a[k] === undefined ? '(缺)' : a[k]) + ' / 线上=' + b[k]);
      }
    });
    /* site-only 是合法值（清单没给 OSS 前缀＝这一版站点自宿主），不是漂移。
       2026-11-12 补：上一轮引入 site-only 时只改了 --write 的校验，
       漏了 --check 这份允许值表 —— 结果是「刚写进去的合法状态，下次一查就报漂移」，
       下一次发版 qa_local 的 keepset 反证会拿这条假红卡住整条链。 */
    const allowed = ['probed', 'unprobed', 'mismatch', 'site-only'];
    if (allowed.indexOf(String(a.probe_status)) < 0) {
      out.push(c.ch + '.probe_status=' + a.probe_status + '（只认 probed/unprobed/mismatch/site-only）');
    }
    if (b.probe_status === 'mismatch') {
      out.push(c.ch + ' OSS 实测对不上：目录对象数与 file_count 不等或缺 <rev>.zip（线上包已残）');
    }
  });
  const exp = Date.parse(String(old.expiresAt || ''));
  const mAt = Date.parse(String(old.measuredAt || ''));
  if (isNaN(exp) || isNaN(mAt)) out.push('measuredAt/expiresAt 不可解析');
  else if (mAt >= exp) out.push('measuredAt >= expiresAt（把过期写成过去刷绿）');
  if (isNaN(exp) || exp <= Date.now()) out.push('expiresAt 已过期：' + old.expiresAt);
  if (old.generated_by !== TOOL_NAME) out.push('generated_by 不是 ' + TOOL_NAME + '（人工手填的读数不许当判据）');
  return out;
}

function check(live, asJson) {
  const old = readKeepset();
  const d = diff(old, live);
  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: d.length === 0, drift: d, at: live.at,
      latest: live.channels.latest.revision, stable: live.channels.stable.revision,
      keepset_latest: old.channels && old.channels.latest && old.channels.latest.revision,
      keepset_stable: old.channels && old.channels.stable && old.channels.stable.revision,
    }, null, 2) + '\n');
  } else if (d.length) {
    console.log('[keepset] 内容漂移 ' + d.length + ' 项（时间闸管不到号已变，须 --write）：');
    d.forEach(function (x) { console.log('  - ' + x); });
  } else {
    console.log('[keepset] 与线上一致：latest=' + live.channels.latest.revision
      + ' stable=' + live.channels.stable.revision + ' expiresAt=' + old.expiresAt);
  }
  return d.length === 0;
}

function prepareMeasurement(root, env = process.env) {
  const {gitAt, atHead} = require('./tenonrail-island-onboard.cjs');
  const source = fs.realpathSync(root);
  let account = source;
  const frozen = env.TENONRAIL_SHIP_SNAPSHOT_ISO === '1';
  if (frozen) {
    const trees = gitAt(source, ['worktree', 'list', '--porcelain', '-z']);
    const first = String(trees.stdout || '').split('\0')[0];
    if (trees.status !== 0 || !first.startsWith('worktree ')) throw Error('无法识别回滚引用表所属主仓');
    account = fs.realpathSync(first.slice(9));
    if (source !== account) {
      const head = gitAt(source, ['rev-parse', '--verify', 'HEAD']);
      if (!env.TENONRAIL_SHIP_READ_ROOT || fs.realpathSync(env.TENONRAIL_SHIP_READ_ROOT) !== source ||
          head.status !== 0 || !/^[0-9a-f]{40}$/.test(env.TENONRAIL_SHIP_READ_HEAD || '') ||
          head.stdout.trim() !== env.TENONRAIL_SHIP_READ_HEAD) throw Error('引用表来源与本轮冻结 SHA 不符');
    }
  }
  const sourceFile = path.join(source, KS_REL);
  const before = fs.readFileSync(path.join(account, KS_REL), 'utf8');
  const sourceBefore = fs.readFileSync(sourceFile, 'utf8');
  if (source !== account && !atHead(source, sourceFile, sourceBefore) &&
      sourceBefore.replace(/\r\n/g, '\n') !== before.replace(/\r\n/g, '\n')) {
    throw Error('冻结引用表已有其他改动');
  }
  return {source, account, before, sourceBefore};
}

function persistMeasurement(context, data, options = {}) {
  const {source, account, before, sourceBefore} = context;
  const {writeTrackedJson, replaceTrackedText} = require('./lib/tenonrail-machine-ledger.cjs');
  const previous = JSON.parse(before);
  const measured = Date.parse(data.measuredAt);
  if (!Number.isFinite(measured) || measured < Date.parse(previous.measuredAt)) throw Error('回滚引用表读数早于已登记读数');
  const file = path.join(source, KS_REL);
  const next = JSON.stringify(data, null, 2) + '\n';
  if (source !== account && fs.readFileSync(file, 'utf8') !== sourceBefore) throw Error('采集期间冻结引用表已变');
  // 先点名入库并回读主仓，再把本次实测的同一份数据交给快照里的远端验收。
  writeTrackedJson(account, KS_REL, 'tenonrail-ota-keepset-refresh', '回滚引用表', data,
    {...options, expectedBefore: before});
  if (source !== account && sourceBefore !== next) replaceTrackedText(file, sourceBefore, next);
  if (fs.readFileSync(file, 'utf8') !== next) throw Error('验收用的引用表内容与入库内容不符');
}

function write(live, context = prepareMeasurement(ROOT)) {
  const old = JSON.parse(context.before);
  /* 历史段逐字保留（用同一对象，只覆盖允许字段） */
  const next = JSON.parse(JSON.stringify(old));
  const lossBefore = JSON.stringify(old.loss);
  const candBefore = JSON.stringify(old.candidate_for_repay);
  const retargetBefore = JSON.stringify([old.channels && old.channels.stable && old.channels.stable.retarget_applied,
    old.channels && old.channels.stable && old.channels.stable.retarget_note]);

  const atMs = Date.parse(live.at);
  next.measuredAt = live.at;
  next.expiresAt = new Date(atMs + TTL_DAYS * 86400000).toISOString();
  next.generated_by = TOOL_NAME;
  next.rollback_probe = live.rollback_probe;
  next.oss_probe = live.oss_probe;
  const measurementNote = ' 2026-11-11 机器化：本件由 ' + TOOL_NAME + ' --write 从线上两份静态清单生成（发版链 upload_fast 后自动刷）；'
    + ' 2026-11-11 存量债清零：bundle_base_oss 改取清单真字段（source=manifest），'
    + ' OSS 私有桶改为 list 实测（对象数对 file_count、同级 zip 键在 ⇒ probe_status=probed；'
    + ' 测不到写 unprobed 并记 reason，对不上写 mismatch 且拒绝落盘）；'
    + ' oss_probe.aliases 记跨频道前缀别名（stable 指到 ota/latest/ 即别名），站点腿 zip 的 Range 实测记在 rollback_probe。';
  next.note = String(old.note || '').split(measurementNote).join('').trimEnd() + measurementNote;
  CHANNELS.forEach(function (c) {
    const base = (next.channels && next.channels[c.ch]) || {};
    next.channels[c.ch] = Object.assign({}, base, live.channels[c.ch]);
    /* 真字段到手后，旧的「derived」标记必须撤掉，否则留着就是一句过期的假话 */
    if (next.channels[c.ch].bundle_base_oss_source === 'manifest') {
      delete next.channels[c.ch].bundle_base_oss_derived;
    }
  });

  /* 写入前自校验：任何一条不满足都拒绝落盘 */
  const problems = [];
  CHANNELS.forEach(function (c) {
    const ch = next.channels[c.ch];
    if (!isRev(ch.revision)) problems.push(c.ch + '.revision 不是纯数字');
    if (!(ch.file_count > 0)) problems.push(c.ch + '.file_count 读不到');
    if (['probed', 'unprobed', 'site-only'].indexOf(String(ch.probe_status)) < 0) {
      problems.push(c.ch + '.probe_status=' + ch.probe_status + '（mismatch 不许落盘：那是线上包已残，不是读数）');
    }
    if (ch.probe_status === 'site-only' && String(ch.bundle_base_oss || '')) {
      problems.push(c.ch + ' probe_status=site-only 但清单给了 OSS 前缀（自相矛盾）');
    }
    const leg = (live.oss_probe && live.oss_probe.legs && live.oss_probe.legs[c.ch]) || {};
    if (ch.probe_status === 'probed') {
      if (leg.status !== 'ok') problems.push(c.ch + '.probe_status=probed 但实测腿不是 ok');
      if (Number(leg.dir_keys) !== Number(ch.file_count)) problems.push(c.ch + ' 实测对象数 ' + leg.dir_keys + ' ≠ file_count ' + ch.file_count);
      if (leg.zip_key !== true) problems.push(c.ch + ' 实测缺 <rev>.zip');
      if (!ch.oss_prefix) problems.push(c.ch + '.oss_prefix 空（probed 必须有实测前缀）');
    }
    if (ch.probe_status === 'unprobed' && !leg.reason) {
      problems.push(c.ch + '.probe_status=unprobed 但没写 reason（测不到也要说清为什么）');
    }
  });
  if (!(Date.parse(next.measuredAt) < Date.parse(next.expiresAt))) problems.push('measuredAt >= expiresAt');
  if (!(Date.parse(next.expiresAt) > Date.now())) problems.push('expiresAt 不在未来');
  if (JSON.stringify(next.loss) !== lossBefore) problems.push('loss 段被改动（历史不许改）');
  if (JSON.stringify(next.candidate_for_repay) !== candBefore) problems.push('candidate_for_repay 被改动');
  if (JSON.stringify([next.channels.stable.retarget_applied, next.channels.stable.retarget_note]) !== retargetBefore) {
    problems.push('stable.retarget_* 登记被改动');
  }
  if (problems.length) {
    console.error('[keepset] 拒绝写入，自校验 ' + problems.length + ' 条红：');
    problems.forEach(function (p) { console.error('  - ' + p); });
    return false;
  }
  persistMeasurement(context, next);
  console.log('[keepset] 已刷新 ' + KS_REL);
  CHANNELS.forEach(function (c) {
    const o = old.channels[c.ch] || {};
    const n = next.channels[c.ch];
    console.log('  ' + c.ch + ': ' + o.revision + ' → ' + n.revision
      + ' (file_count=' + n.file_count + ' min_shell=' + n.min_shell_code + ')');
  });
  console.log('  measuredAt=' + next.measuredAt + ' expiresAt=' + next.expiresAt);
  if (live.oss_probe) {
    console.log('  OSS 私有桶实测（' + live.oss_probe.method + '／creds=' + (live.oss_probe.creds ? 'yes' : 'no')
      + '／bucket=' + (live.oss_probe.bucket || '(未知)') + '）：');
    CHANNELS.forEach(function (c) {
      const leg = live.oss_probe.legs[c.ch] || {};
      console.log('    ' + c.ch + ': ' + (leg.status || '?')
        + (leg.status === 'ok' ? '（' + leg.dir_keys + ' 个对象／期望 ' + leg.expect + '／zip=' + (leg.zip_key ? '有' : '无') + '）' : '')
        + (leg.reason ? '（' + leg.reason + '）' : ''));
    });
    const al = Object.keys(live.oss_probe.aliases || {});
    if (al.length) {
      al.forEach(function (k) { console.log('    ! 跨频道别名：' + k + ' 的包实际放在 ota/' + live.oss_probe.aliases[k] + '/ 下'); });
    }
  }
  console.log('  rollback_probe 站点腿实测 ' + Object.keys(live.rollback_probe.legs).length + ' 个号：');
  Object.keys(live.rollback_probe.legs).forEach(function (r) {
    const p = live.rollback_probe.legs[r];
    console.log('    ' + r + ' native=' + p.native + ' native-stable=' + p['native-stable']);
  });
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const doWrite = args.indexOf('--write') >= 0;
  const asJson = args.indexOf('--json') >= 0;
  let live, context;
  try {
    if (doWrite) context = prepareMeasurement(ROOT);
    live = await collect(context && JSON.parse(context.before));
  } catch (e) {
    console.error('[keepset] 线上读数取不到，拒绝' + (doWrite ? '写入' : '判定')
      + '（不拿半截账当判据）：' + ((e && e.message) || e));
    process.exit(2);
  }
  if (doWrite) {
    try { process.exitCode = write(live, context) ? 0 : 1; }
    catch (error) { console.error('[keepset] 表未完成收口：' + error.message); process.exitCode = 1; }
    return;
  }
  process.exit(check(live, asJson) ? 0 : 1);
}

module.exports = {
  prepareMeasurement, persistMeasurement, previousProbe, olderRevisions, accessibleLeg,
  KS_REL: KS_REL, TOOL_NAME: TOOL_NAME, TOOL_ABS: TOOL_ABS,
  CHANNELS: CHANNELS, get BASE() { return verifyBase(); }, TTL_DAYS: TTL_DAYS,
  isRev: isRev, httpOk: httpOk, collect: collect, diff: diff, check: check, write: write,
  probeOss: probeOss, ossPrefixOf: ossPrefixOf,
};

if (require.main === module) main();
