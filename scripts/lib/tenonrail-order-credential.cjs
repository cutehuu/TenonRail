#!/usr/bin/env node
'use strict';
/**
 * 主人令凭据（order-credential）—— 受保护件写入口的配对凭据（2026-12-20 主人令）。
 *
 * 背景：AGENTS.md / 项目 MEMORY.md 受 ACL DENY 保护，agent 裸写被拒，这是有意保护。
 * 主人要一条正路：凭"明确的主人令 + 精确时间"配对放行，不靠一刀切 ACL。
 *
 * 配对规则（缺一不可）：
 *   ① --at=<ISO 8601 精确时间>：合法且距当前在窗口内（默认 24h，TENONRAIL_ORDER_WINDOW_MS 可配）
 *   ② --order=<主人令原文>：在对话账 docs/_机器账本/对话账/ 里能查到同文 ownerText——
 *      证明是主人真说过的，不是 agent 现编的令。
 * fail-closed：账读不到、时间不合法一律拒，防 agent 造令绕保护。
 */
'use strict';
const fs = require('fs');
const path = require('path');

function ledgerRoot() {
  return process.env.TENONRAIL_DIALOGUE_ROOT || path.join(__dirname, '..', '..', 'docs', '_机器账本', '对话账');
}
/** 在对话账里找原文，返回命中条数。 */
function findOrder(text, root) {
  const base = root || ledgerRoot();
  const needle = String(text || '').trim();
  if (!needle) return 0;
  let hits = 0, days;
  try { days = fs.readdirSync(base); } catch (e) { return 0; }
  for (const day of days) {
    const dd = path.join(base, day);
    let hosts;
    try { if (!fs.statSync(dd).isDirectory()) continue; hosts = fs.readdirSync(dd); } catch (e) { continue; }
    for (const host of hosts) {
      const hd = path.join(dd, host);
      let files;
      try { if (!fs.statSync(hd).isDirectory()) continue; files = fs.readdirSync(hd); } catch (e) { continue; }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue;
        let raw;
        try { raw = fs.readFileSync(path.join(hd, f), 'utf8'); } catch (e) { continue; }
        for (const line of raw.split(/\r?\n/)) {
          if (!line.trim() || line.indexOf(needle) < 0) continue;
          let row;
          try { row = JSON.parse(line); } catch (e) { continue; }
          const owner = [row.ownerText].concat(row.ownerMessages || []).filter(Boolean).join('\n');
          if (owner.indexOf(needle) >= 0) hits++;
        }
      }
    }
  }
  return hits;
}
/** 主验证：order+at 配对。返回 {ok,why}。 */
function verify(o, nowMs) {
  const order = String((o && o.order) || '');
  const at = String((o && o.at) || '');
  if (!order.trim()) return { ok: false, why: '缺 --order（主人令原文）' };
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(at))
    return { ok: false, why: '--at 必须是 ISO 8601 精确时间（含时区）' };
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return { ok: false, why: '--at 时间无法解析' };
  const windowMs = Number(process.env.TENONRAIL_ORDER_WINDOW_MS || 24 * 3600 * 1000);
  const n = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (t > n + 60000 || n - t > windowMs)
    return { ok: false, why: '--at 不在窗口内（距当前 ' + Math.round((n - t) / 1000) + ' 秒）' };
  const hits = findOrder(order);
  if (!hits) return { ok: false, why: '--order 原文在对话账里查无——不是主人真说过的话，不给凭据' };
  return { ok: true, why: '主人令凭据成立：原文命中对话账 ' + hits + ' 条，时间 ' + at, hits };
}
function selfCheck(probeRoot) {
  const t = [];
  const ck = (n, ok) => t.push([n, !!ok]);
  ck('缺order拒绝', !verify({ at: new Date().toISOString() }).ok);
  ck('缺at拒绝', !verify({ order: 'x' }).ok);
  ck('非ISO时间拒绝', !verify({ order: 'x', at: '2026-12-20' }).ok);
  ck('超窗时间拒绝', !verify({ order: 'x', at: '2020-01-01T00:00:00Z' }).ok);
  ck('未来时间拒绝', !verify({ order: 'x', at: '2099-01-01T00:00:00Z' }).ok);
  const root = probeRoot || path.join(require('os').tmpdir(), 'tenonrail-order-test-' + Date.now());
  fs.mkdirSync(path.join(root, '2026-12-20', 'workbuddy'), { recursive: true });
  const book = path.join(root, '2026-12-20', 'workbuddy', 'w.jsonl');
  const now = Date.now();
  fs.writeFileSync(book, JSON.stringify({ ownerText: '把这段文本精简成一句', at: new Date(now - 1000).toISOString() }) + '\n', 'utf8');
  const prev = process.env.TENONRAIL_DIALOGUE_ROOT;
  process.env.TENONRAIL_DIALOGUE_ROOT = root;
  ck('原文在账配对通过', verify({ order: '把这段文本精简成一句', at: new Date(now).toISOString() }, now).ok);
  ck('原文不在账拒绝', !verify({ order: '主人从没说过这句xyz', at: new Date(now).toISOString() }, now).ok);
  if (prev === undefined) delete process.env.TENONRAIL_DIALOGUE_ROOT; else process.env.TENONRAIL_DIALOGUE_ROOT = prev;
  fs.rmSync(root, { recursive: true, force: true });
  t.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
  return t.every(c => c[1]) ? 0 : 1;
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) process.exit(selfCheck());
  const val = (k) => { const a = argv.find(x => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : ''; };
  const r = verify({ order: val('order'), at: val('at') });
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 7);
}
if (require.main === module) main();
module.exports = { verify, findOrder, selfCheck };
