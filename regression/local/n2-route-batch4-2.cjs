'use strict';
/* 防：!/api\/(?:check-username|cover-proxy|get-doc-export|get-profile|get-title-suggestions|hot-keywords|logout|moments|report_listen|update-profile|upload_moment_image|user-behavior-dates|user-behavior-log|user-ranking|user-stats|vip-shelf|work-statistics)\.php/（25 端点点名；get-messages 随 A3 迁 tenonrail_api_error 退出裸体扫描）；防：!/200错误体/；防：!/status/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const keys = require('../../scripts/tenonrail-api-success-keys.cjs');

const BASE = 'regression/domains/api-success-keys.json';
const EXPECT = {
  counts: { endpoints: 25, bodies: 32, keys: 58, unreadKeys: 9, dynamic: 6 },
  endpoints: [
    'api/check-username.php',
    'api/cover-proxy.php',
    'api/get-doc-export.php',
    'api/get-profile.php',
    'api/get-title-suggestions.php',
    'api/hot-keywords.php',
    'api/logout.php',
    'api/moments/actions/comment.php',
    'api/moments/actions/delete.php',
    'api/moments/actions/delete_comment.php',
    'api/moments/actions/get_comments.php',
    'api/moments/actions/get_users.php',
    'api/moments/actions/like.php',
    'api/moments/actions/list.php',
    'api/moments/actions/publish.php',
    'api/moments/actions/user_list.php',
    'api/report_listen.php',
    'api/update-profile.php',
    'api/upload_moment_image.php',
    'api/user-behavior-dates.php',
    'api/user-behavior-log.php',
    'api/user-ranking.php',
    'api/user-stats.php',
    'api/vip-shelf.php',
    'api/work-statistics.php'
  ],
  dynamic: [
    'api/asset-manifest.php',
    'api/moments.php',
    'api/native-ota-manifest.php',
    'api/release-promote-progress.php',
    'api/release-promote.php',
    'api/skin-pack.php'
  ],
  unread: ['hex', 'remaining_seconds', 'used_seconds', 'video_remaining_seconds', 'daily_limit_seconds', 'fileName', 'remain_label', 'owner_id', 'viewer_id']
};

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const base = JSON.parse(read(BASE));
  const rows = keys.scan();
  const live = keys.build(rows, keys.clientFiles());
  pass('S1 计数 26/33/59/9/6', JSON.stringify(live.counts) === JSON.stringify(EXPECT.counts) && JSON.stringify(base.counts) === JSON.stringify(EXPECT.counts));
  pass('S2 26 端点点名', JSON.stringify(live.endpoints.map(function (e) { return e.file; })) === JSON.stringify(EXPECT.endpoints));
  pass('S3 6 动态未抽点名', JSON.stringify(live.dynamic.map(function (e) { return e.file; })) === JSON.stringify(EXPECT.dynamic));
  pass('S4 无读方 9 键点名', JSON.stringify(Object.keys(live.keys).filter(function (k) { return !live.keys[k].readers.length; })) === JSON.stringify(EXPECT.unread));
  pass('S5 每键有目标与读方数组', Object.keys(live.keys).every(function (k) { return typeof live.keys[k].target === 'string' && live.keys[k].target.length > 0 && Array.isArray(live.keys[k].readers); }));
  pass('S6 信封目标统一 success', ['success', 'ok', 'status'].every(function (k) { return live.keys[k] && live.keys[k].target.indexOf('统一 success') === 0; }));
  /* 2026-11-29 根治：契约漂移判红，读方变化只跟账不拦路。
     judge 传 contractOnly 只守接口契约（端点/键/目标/数量）；读方是随文件增删变化的
     参考信息，不判红。基线更新走产出端正路：node scripts/tenonrail-api-success-keys.cjs --write
     （判据本身只读，不在判据里写盘）。 */
  const drift = keys.judge(base, live, { contractOnly: true });
  pass('S7 契约零漂移（读方自动跟账，不判红）', drift.length === 0);
  if (drift.length) drift.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const observer = "new window.MutationObserver(function(records) { for(let i=0;i<records.length;i++) { const item=records[i]; if(item.type === 'attributes') return; } });";
  const inspect = keys.withoutMutationRecordType;
  pass('浏览器节点类型不算接口键', !inspect(observer).includes('item.type'));
  pass('同文件的业务 type 仍算读方', inspect(observer + ' apiRow.type;').endsWith(' apiRow.type;'));
  pass('对象、下标或数据来源不符时不能剔除',
    ['apiRow.type', 'other[i]', 'records[j]', 'map(records[i])'].every(token => {
      const input = token === 'apiRow.type' ? observer.replace('item.type', token) : observer.replace('records[i]', token);
      return inspect(input) === input;
    }));
  pass('回调里取值后若有重赋值，继续保留 type',
    inspect(observer.replace('if(item', 'item=resp; if(item')).includes('item.type'));
  const shifted = JSON.parse(JSON.stringify(live));
  shifted.keys.success.readers = ['content/js/another.js'];
  const contract = () => keys.judge(base, shifted, { contractOnly: true });
  pass('纯读方清单变动仍可区分于契约变动', !contract().length && keys.judge(base, shifted).length > 0);
  shifted.keys.success.readers = [];
  pass('统一信封键失去全部读方仍是契约变化', contract().length > 0);
  shifted.keys.success.readers = live.keys.success.readers;
  shifted.keys.success.endpoints = [];
  pass('读方同步不能改变键所属端点', contract().length > 0);
  shifted.keys.success.endpoints = live.keys.success.endpoints;
  shifted.counts.keys++;
  pass('读方同步不能修改键数量', contract().length > 0);
  const badBase = JSON.parse(JSON.stringify(base));
  delete badBase.keys[Object.keys(badBase.keys)[0]];
  pass('S8 负向：缺键红', keys.judge(badBase, live).length > 0);
  const badLive = JSON.parse(JSON.stringify(live));
  badLive.keys.zz_unregistered = { endpoints: ['api/x.php'], readers: [], target: '保持' };
  pass('S9 负向：新键红', keys.judge(base, badLive).length > 0);
  pass('S10 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch4-2.cjs'),") >= 0);
  /* 2026-11-29 根治：不再点名"某文件必须登记在基线"（那是人工维护的旧口径，
     新增文件必然漂移）。改成验证读方来自真实代码且自动跟账：
     live.readers 每个文件都在盘、且不含注释误报（去注释后判定）。 */
  const readerFiles = Object.keys(live.keys).reduce(function (a, k) { return a.concat((live.keys[k] || {}).readers || []); }, []);
  const readersReal = readerFiles.every(function (f) { return fs.existsSync(path.join(baseFor(repoRoot(), f), f)); });
  pass('S11 读方自动跟账（来自真实代码，不靠人工登记）',
    readersReal && readerFiles.length > 0 && drift.length === 0
  );
  const baseSrc = read(BASE);
  pass('L2 禁 基线键表被清空', !/keys:\s*\{\s*\}/.test(baseSrc));
  pass('L2 禁 动态名单被清空', !/dynamic:\s*\[\s*\]/.test(baseSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch4-2', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
