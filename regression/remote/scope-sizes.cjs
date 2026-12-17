'use strict';

/**
 * 鲁班锁 · 范围量级烟测（只读 GET）
 *
 * 为什么要这一件：刀 M（邻窗查询限行）要不要做、给哪一档做，取决于
 * 「一个范围内有多少条作品」的量级。整表捞 id 的代价随条数走，
 * 几百条无所谓，几万条就是真问题。之前没有件能把这个数取出来。
 *
 * 只打现网只读接口，不写、不改、不建数据；取不到就当没这条（不误拦别窗发版）。
 * 判据：接口返回必须有 total 字段且是数字；缺字段或不是数字才算红（那是接口形状变了，正该报）。
 */

const path = require('path');
const { fetchUrl } = require('../lib/http-fetch.cjs');

const BASE = (process.env.TENONRAIL_VERIFY_BASE || 'https://example.com/your-project').replace(/\/+$/, '');
const SAMPLE_PER_PAGE = 3;

function scopeOf(qs) {
  return BASE + '/api/content/works.php?' + qs;
}

async function getJson(url) {
  const r = await fetchUrl(url, { timeout: 20000 });
  if (r.status < 200 || r.status >= 300) return { err: 'HTTP ' + r.status };
  try {
    return { j: JSON.parse(r.body) };
  } catch (eParse) {
    return { err: '非 JSON' };
  }
}

function pickTotal(j) {
  if (!j) return undefined;
  if (j.total !== undefined && j.total !== null) return j.total;
  if (j.pagination && j.pagination.total !== undefined) return j.pagination.total;
  return undefined;
}

async function run() {
  const lines = [];
  let ok = true;
  function note(msg) { lines.push('[OK] ' + msg); }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const sample = await getJson(scopeOf('per_page=' + SAMPLE_PER_PAGE));
  if (sample.err) {
    note('现网取不到样本（' + sample.err + '），本条不计量级');
    return { ok: true, lines: lines };
  }
  const items = (sample.j && sample.j.items) || [];
  if (!items.length) {
    note('样本为空，本条不计量级');
    return { ok: true, lines: lines };
  }
  const gTotal = pickTotal(sample.j);
  if (typeof gTotal === 'number' || (typeof gTotal === 'string' && /^\d+$/.test(gTotal))) {
    note('全站（不带范围）total=' + gTotal);
  } else {
    fail('works.php 返回里没有 total（顶层与 pagination 都无）：' + Object.keys(sample.j).join(','));
  }

  const seen = {};
  const probes = [];
  const want = [
    ['体裁', 'cid'],
    ['作者', 'zid'],
    ['合集', 'sid'],
    ['古籍', 'gid'],
  ];
  items.forEach(function (it, i) {
    want.forEach(function (w) {
      const v = it[w[1]];
      if (v === undefined || v === null || v === '' || v === 0) return;
      const key = w[1] + '=' + v;
      if (seen[key]) return;
      seen[key] = 1;
      probes.push([w[0] + ' ' + key, w[1] + '=' + encodeURIComponent(String(v))]);
    });
  });
  items.forEach(function (it) {
    const t = it.type_id !== undefined ? it.type_id : it.type;
    if (t === undefined || t === null || t === '') return;
    const key = 'type_id=' + t;
    if (seen[key]) return;
    seen[key] = 1;
    probes.push(['类型 ' + key, 'type_id=' + encodeURIComponent(String(t))]);
  });

  for (const p of probes.slice(0, 8)) {
    const r = await getJson(scopeOf(p[1] + '&per_page=1'));
    if (r.err) { fail(p[0] + ' 读取失败 ' + r.err); continue; }
    const total = pickTotal(r.j);
    if (typeof total !== 'number' && !(typeof total === 'string' && /^\d+$/.test(total))) {
      fail(p[0] + ' 无 total 字段（接口形状变了）');
      continue;
    }
    note(p[0] + ' 名下作品条数 total=' + total);
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'remote/scope-sizes', run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
