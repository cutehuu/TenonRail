'use strict';

/**
 * API 响应方言棘轮（阶段 5-2）。
 * 活路动作：tenonrail_api_json / tenonrail_api_error / tenonrail_api_ok
 * 现网基线：regression/manifests/api-dialect-baseline.json（scripts/tenonrail-api-dialect-baseline.cjs 生成）。
 * 改后应绿；改前本件在 get_audio 迁移项上红。
 * 防：!/echo json_encode\(/（get_audio 仍直出）
 * 防：新件直出 echo json_encode( / 新件用 'ok' => 方言
 * 防：!/['\"]ok['\"]\s*=>/（新文件不得引入 ok 键方言）
 * 防：!/2026-\d\d-\d\d/（例外到期比较写成日历常量＝要么到点自锁挡发版，要么半夜把日期改掉放水）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect-baseline.cjs');

const JSON_EXIT = 'api/_json.php';
const HOT = 'api/get_audio.php';

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const base = dialect.readBaseline(root);
  const snap = dialect.scan(root);
  pass('基线在盘（生成器单一实现）', !!base && !!base.files && !!base.totals);

  let deepened = [];
  if (base && base.files) {
    Object.keys(snap.files).forEach(function (rel) {
      const b = base.files[rel];
      if (!b) {
        const c = snap.files[rel];
        if (c.jsonEncode || c.okKey || c.fail200) deepened.push(rel + ':new');
        return;
      }
      const c = snap.files[rel];
      ['jsonEncode', 'okKey', 'fail200'].forEach(function (k) {
        if (c[k] > b[k]) deepened.push(rel + ':' + k);
      });
    });
  }
  pass('L2 禁 方言变深', deepened.length === 0);
  const totalsOk = base && ['jsonEncode', 'okKey', 'fail200'].every(function (k) {
    return snap.totals[k] <= base.totals[k];
  });
  pass('L2 禁 总量回涨', !!totalsOk);

  const exitSrc = fs.readFileSync(path.join(root, JSON_EXIT), 'utf8');
  const hot = fs.readFileSync(path.join(root, HOT), 'utf8');
  pass('L2 须 出口支持 no-store', /cacheControl/.test(exitSrc) && /no-store/.test(hot)
    && /flags/.test(exitSrc) && /JSON_UNESCAPED_UNICODE/.test(hot));

  pass('L2 禁 get_audio 直出', !/echo json_encode\(/.test(hot) && /tenonrail_api_json(_ex)?\(/.test(hot));
  pass('L2 须 get_audio 同载荷', /'success'\s*=>\s*true/.test(hot) && /'timing'\s*=>/.test(hot));
  const fresh = base && base.files ? Object.keys(snap.files).filter(function (rel) {
    return !base.files[rel];
  }) : [];
  pass('L2 禁 新件 ok 方言', fresh.every(function (rel) {
    return !/['"]ok['"]\s*=>/.test(fs.readFileSync(path.join(root, rel), 'utf8'));
  }));

  /* ① 引导例外白名单：bootstrap=session 的接口逐件定性；白名单外的件数必须为 0。 */
  const bootTool = require('../../scripts/tenonrail-api-dialect.cjs');
  const rows = bootTool.scanAll(root).filter(function (f) { return f.role === '接口'; });
  const wlRel = 'regression/manifests/session-boot-whitelist.cjs';
  const wl = require('../manifests/session-boot-whitelist.cjs');
  const listed = wl.entries || {};
  const reasons = wl.reasons || {};
  const sessionRows = rows.filter(function (f) { return f.boot.split('+').indexOf('session') >= 0; });
  const unlisted = sessionRows.filter(function (f) { return !listed[f.file]; }).map(function (f) { return f.file; });
  pass('白名单外 session 接口数', unlisted.length === 0);
  pass('session 白名单无幽灵键', Object.keys(listed).every(function (rel) {
    return sessionRows.some(function (f) { return f.file === rel; });
  }));
  pass('白名单每条有锚与类别', Object.keys(listed).every(function (rel) {
    const e = listed[rel] || {};
    return Object.prototype.hasOwnProperty.call(reasons, e.reason)
      && (e.verdict === 'keep' || e.verdict === 'merge-candidate')
      && typeof e.anchor === 'string' && e.anchor.split(':')[0] === rel && /:\d+$/.test(e.anchor);
  }));
  pass('L2 禁 白名单理由写兜底词', !/历史遗留|unknown|other/i.test(JSON.stringify(listed)));

  /* ①b 例外三硬字段（DEBT-TEETH 线 2）：负责人／到期日／撤销条件，到期即红，条数只降不升 */
  const hardOk = function (map) {
    return Object.keys(map).every(function (rel) {
      const e = map[rel] || {};
      return !!e.owner && /^\d{4}-\d{2}-\d{2}$/.test(String(e.due || '')) && String(e.undo_when || '').length >= 8;
    });
  };
  const dueOk = function (map, nowMs) {
    return Object.keys(map).every(function (rel) {
      return Date.parse(String(map[rel].due) + 'T23:59:59') >= (nowMs || Date.now());
    });
  };
  pass('白名单每条有 owner＋due＋undo_when', hardOk(listed));
  pass('白名单到期未过（比现读挂钟，不写日历常量）', dueOk(listed));
  pass('白名单条数只降不升', Object.keys(listed).length <= wl.entryCeiling);
  pass('白名单抬高条目须留 raiseLog', (function () {
    const grow = Object.keys(listed).length > wl.entryCeiling;
    return grow ? (wl.raiseLog || []).length > 0 : true;
  })());
  /* 反跑夹具的样本件＝仍在册的 keep 条目（api/logout.php：写会话，不许并档）；
     并档撤销的件不能再当夹具——条目不在册时 bad[...] 会抛 TypeError 把整把套件顶红。 */
  pass('反跑：删掉 undo_when 即红', (function () {
    const bad = JSON.parse(JSON.stringify(listed));
    delete bad['api/logout.php'].undo_when;
    return hardOk(bad) === false;
  })());
  pass('反跑：到期日写成过去即红', (function () {
    const bad = JSON.parse(JSON.stringify(listed));
    bad['api/logout.php'].due = '2000-01-01';
    return dueOk(bad) === false;
  })());
  pass('反跑：新增一条 session 例外就把条目数撑过上限即红', (function () {
    const bumped = JSON.parse(JSON.stringify(listed));
    bumped['api/ghost-session.php'] = Object.assign({}, listed['api/logout.php']);
    return Object.keys(bumped).length > wl.entryCeiling;
  })());
  pass('L2 禁 白名单到期比较写死日历常量', !/2026-\d\d-\d\d/.test(fs.readFileSync(__filename, 'utf8')));

  /* ①c 并档第一批（N2-BOOT-UNIFY）：白名单里三条 merge-candidate 真并进 api/_boot.php，
     判据只认现扫的 boot 分类与产品件正文，不认登记数字。本件里不许写日历常量（下面那条自扫拦的就是本文件正文）。 */
  const MERGED = ['api/app_bootstrap.php', 'api/check-username.php', 'api/get-video.php'];
  const BOOT_LINE = "require_once __DIR__ . '/_boot.php';";
  function mergedSrc(rel) {
    return fs.readFileSync(path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
  }
  const mergedRows = rows.filter(function (f) { return MERGED.indexOf(f.file) >= 0; });
  pass('L2 须 并档三件现扫都判 unified', mergedRows.length === MERGED.length && mergedRows.every(function (f) { return f.boot === 'unified'; }));
  pass('L2 须 并档三件正文都有 _boot.php 那一行', MERGED.every(function (rel) { return mergedSrc(rel).indexOf(BOOT_LINE) >= 0; }));
  pass('L2 须 并档三件仍有真出口（tenonrail_api_json／tenonrail_api_ok／tenonrail_api_error 至少一处被调用）', MERGED.every(function (rel) {
    return /tenonrail_api_(json|ok|error)\(/.test(mergedSrc(rel));
  }) && mergedSrc('api/app_bootstrap.php').indexOf('tenonrail_api_json(') >= 0);
  /* 防：!/require_once __DIR__ . '/_session.php';/ —— 并档件不许留裸 session 引导（那等于绕过统一入口自己开会话） */
  pass('L2 禁 并档三件留裸 session 引导', !MERGED.some(function (rel) {
    return /require_once __DIR__ \. '\/_session\.php';/.test(mergedSrc(rel));
  }));
  /* 防：!/require_once __DIR__ . '/_json.php';/ —— 并档件不许再直接 require 出口件（重复引导＝半统一） */
  pass('L2 禁 并档三件直接 require _json.php', !MERGED.some(function (rel) {
    return /require_once __DIR__ \. '\/_json\.php';/.test(mergedSrc(rel));
  }));
  pass('L2 禁 并档件留在白名单里（并完必须同笔撤销条目，否则 session 幽灵键由上一条拦）', MERGED.every(function (rel) { return !listed[rel]; }));
  pass('反跑：把并档件退回 session 双 require 那一形，上面两条禁导必须判它红', (function () {
    const backdated = mergedSrc('api/get-video.php').replace(BOOT_LINE, "require_once __DIR__ . '/_session.php';\nrequire_once __DIR__ . '/_json.php';");
    return /require_once __DIR__ \. '\/_session\.php';/.test(backdated) === true
      && /require_once __DIR__ \. '\/_json\.php';/.test(backdated) === true
      && backdated.indexOf(BOOT_LINE) < 0;
  })());
  /* 债册与白名单是两处实算：原先只有 scripts/tenonrail-debt-register.cjs 一侧比，改白名单不碰债册没人拦。 */
  const regJson = JSON.parse(fs.readFileSync(path.join(root, 'regression/manifests/debt-register.json'), 'utf8'));
  pass('L2 须 债册边界读数＝白名单条目实数', Number((regJson.kindCounts || {}).boundary) === Object.keys(listed).length);
  /* 并档件同时也是部署面与质量面要算账的件：热更名单不补、质量基线不钉，就是本刀自己留的坑。 */
  const hotList = require('../manifests/web-hotfiles.cjs').WEB_HOTFILES;
  pass('L2 须 并档三件都在 regression/manifests/web-hotfiles.cjs 的名单里', MERGED.every(function (rel) {
    return hotList.indexOf(rel) >= 0;
  }));
  const qbase = JSON.parse(fs.readFileSync(path.join(root, 'regression/domains/quality-scan/quality-baseline.json'), 'utf8'));
  pass('L2 须 质量基线里并档三件的 lines 与实物一致（删引导行须同笔重钉，只钉本刀三件不 sweep 别人）', MERGED.every(function (rel) {
    return !!qbase.files[rel] && qbase.files[rel].lines === mergedSrc(rel).split('\n').length;
  }));
  pass('L2 须 本件自读在（并档判据被整段搬走就红，与日历常量自扫同族靠 __filename 之外再留一条路径字面）',
    /mergedSrc/.test(fs.readFileSync(path.join(root, 'regression/local/api-dialect-ratchet.cjs'), 'utf8')));

  /* ② 派发器识别：入口 api/<X>.php 引 api/<X>/bootstrap.php、动作在 api/<X>/actions/ 下，
     身份与出口由入口那份 bootstrap 负责；按目录结构认，工具里不许出现写死的域名特例。 */
  const bootSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-api-dialect.cjs'), 'utf8');
  const dispFiles = rows.filter(function (f) { return f.boot === 'dispatched'; }).map(function (f) { return f.file; });
  const need = ['api/moments.php'].concat([
    'comment', 'delete', 'delete_comment', 'get_comments', 'get_users',
    'like', 'list', 'publish', 'user_list'
  ].map(function (a) { return 'api/moments/actions/' + a + '.php'; }));
  pass('派发器件计入 dispatched', need.every(function (rel) { return dispFiles.indexOf(rel) >= 0; }));
  const dispBody = (bootSrc.match(/function dispatchedBoot[\s\S]*?\n}/) || [''])[0];
  pass('L2 禁 派发器写死域名', dispBody.length > 0 && !/api\/moments|'moments'|"moments"/.test(dispBody));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/api-dialect-ratchet', run: run };
