'use strict';
/**
 * Web 首页六横条数据可达 · 远端烟测（docs/鲁班锁-Web首页横条饿死修复实施方案.md 刀 E）
 *
 * 目标字面量（活路表标改的 token）：
 *   /content/index.php                     serve-bundle.php?list=
 *   /content/index.php                     TENONRAIL_LAZY_BUNDLES
 *   /content/index.php                     tenonrailTabChunkLoader.js
 *   /content/serve-bundle.php?list=js-04-messages   global.SdyFetchLane
 *   /api/library/home-author.php           home-author.php
 *   /api/library/home-ticai.php            home-ticai.php
 *
 * 为什么要有这把锁：15x 把 js-04-messages 划 lazy，而该清单里混着 tenonrailFetchLane* 等全站共享基建，
 * 首页 content/js/homeTabCardRec.js 冷启即读 global.SdyFetchLane，读不到就 6 横条永久「加载…」。
 * 旧远端锁 api-smoke 只数 bundle 标签个数，不看横条数据口，抓不到这类「标签齐了但基建没了」的饿死。
 *
 * 防：!/烟测只看 HTTP 200 不看内容/ 每条都核响应体字面。
 */
const { fetchUrl } = require('../lib/http-fetch.cjs');

const STRIP_ENDPOINTS = [
  { name: '体裁', path: '/api/library/home-ticai.php' },
  { name: '作者', path: '/api/library/home-author.php' },
  { name: '合集', path: '/api/library/home-heji.php' },
  { name: '类型', path: '/api/library/home-type.php' },
  { name: '古籍', path: '/api/library/home-guji.php' },
  { name: '听单', path: '/api/library/home-tingdan.php' },
];

async function run(ctx) {
  const base = String(
    (ctx && ctx.base) ||
      process.env.TENONRAIL_VERIFY_BASE ||
      process.env.XIMU_VERIFY_BASE ||
      'https://example.com/your-project'
  ).replace(/\/+$/, '');
  const timeout = (ctx && ctx.timeout) || 20000;
  const lines = ['base=' + base];
  let ok = true;
  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }

  let home;
  try {
    home = await fetchUrl(base + '/content/index.php', { timeout: timeout });
  } catch (e) {
    fail('首页请求异常 — ' + (e && e.message ? e.message : e));
    return { ok: ok, lines: lines };
  }
  if (home.status < 200 || home.status >= 300) {
    fail('首页 HTTP ' + home.status);
    return { ok: ok, lines: lines };
  }

  const eagerCount = (String(home.body).match(/serve-bundle\.php\?list=/g) || []).length;
  if (eagerCount >= 12) lines.push('[OK] 首页 eager serve-bundle.php?list= 共 ' + eagerCount + ' 个（12 张齐）');
  else fail('首页 eager bundle 仅 ' + eagerCount + ' 个，lazy 拆分未回退净');

  if (!/TENONRAIL_LAZY_BUNDLES/.test(home.body)) lines.push('[OK] 首页 HTML 无 TENONRAIL_LAZY_BUNDLES 注入');
  else fail('首页 HTML 仍注入 TENONRAIL_LAZY_BUNDLES，15x lazy 未撤净');

  if (!/tenonrailTabChunkLoader\.js/.test(home.body)) lines.push('[OK] 首页 HTML 无 tenonrailTabChunkLoader.js 前置标签');
  else fail('首页 HTML 仍引 tenonrailTabChunkLoader.js，loader 未撤净');

  let lane;
  try {
    lane = await fetchUrl(base + '/content/serve-bundle.php?list=js-04-messages', { timeout: timeout });
  } catch (e) {
    fail('js-04-messages bundle 请求异常 — ' + (e && e.message ? e.message : e));
    lane = null;
  }
  if (lane) {
    if (lane.status === 200 && /global\.SdyFetchLane\s*=/.test(lane.body)) {
      lines.push('[OK] js-04-messages bundle 含 global.SdyFetchLane 定义（共享基建在 eager）');
    } else {
      fail('js-04-messages bundle HTTP ' + lane.status + ' 或缺 global.SdyFetchLane → 首页横条会饿死');
    }
  }

  for (const ep of STRIP_ENDPOINTS) {
    try {
      const res = await fetchUrl(base + ep.path, { timeout: timeout });
      if (res.status !== 200) {
        fail(ep.name + ' 横条数据口 HTTP ' + res.status);
        continue;
      }
      let j = null;
      try {
        j = JSON.parse(res.body);
      } catch (eJson) {
        fail(ep.name + ' 横条数据口非 JSON（' + String(res.body).slice(0, 60) + '）');
        continue;
      }
      if (j && j.success === true) lines.push('[OK] ' + ep.name + ' 横条 ' + ep.path + ' success=true items=' + ((j.items || []).length));
      else fail(ep.name + ' 横条数据口 success!=' + 'true（' + JSON.stringify(j && j.error ? j.error : j).slice(0, 80) + '）');
    } catch (e) {
      fail(ep.name + ' 横条请求异常 — ' + (e && e.message ? e.message : e));
    }
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'remote/home-strips-smoke', run: run };

if (require.main === module) {
  run({})
    .then((r) => {
      console.log(r.lines.join('\n'));
      process.exit(r.ok ? 0 : 1);
    })
    .catch((e) => {
      console.log('[FAIL] 烟测自身异常 — ' + (e && e.message ? e.message : e));
      process.exit(1);
    });
}
