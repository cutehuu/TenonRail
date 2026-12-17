'use strict';
// reads content/js/vue-islands/
/**
 * 岛反证同步闸（2026-11-17 B-03）
 *
 * 病灶：`docs/wip/_int/*island-counterproof.cjs` 是每座岛的「反向证明」，
 *   可它们只在发版链 `counterproof-all --live-only` 里跑，落刀那一刻没有入口。
 *   于是 2026-11-13 默认档翻成 vue（提交 ef8f7b457）之后，8 份反证仍断言 legacy，
 *   红着也没人看见——闸写在纸上不跑，等于没有闸。
 *
 * 本件：把「岛反证必须逐件 exit=0」变成 local 套件，落刀时就能验收，之后长期防漂移。
 *   不 spawn 就不算跑过：逐件起子进程，逐件要 exit=0，红一件就红整把。
 *   一件都找不到也红（不许「一个反证都没扫到」当绿，那是假绿最坏的一形）。
 *
 * 防：!/把"文件在盘上"当成"反证跑过了"/；
 *   防：!/只核反证件字面不真跑（反证里的断言改了但跑起来红，字面核不出来）/；
 *   防：!/把 spawn 失败（退出码 null，例如超时被杀）读成通过/；
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PER_FILE_TIMEOUT_MS = 60000;
const MIN_FILES = 10;

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (!cond && detail ? ' => ' + detail : ''));
    if (!cond) ok = false;
  }

  const root = path.join(__dirname, '..', '..');
  const dir = path.join(root, 'docs', 'wip', '_int');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(function (f) {
      return /island-counterproof\.cjs$/.test(f);
    }).sort();
  } catch (e) {
    files = [];
  }

  pass('岛反证件在盘（≥' + MIN_FILES + ' 件）', files.length >= MIN_FILES,
    '实见 ' + files.length + ' 件' + (files.length ? '：' + files.join('、') : '（目录读不到）'));
  if (!files.length) return { name: 'island-counterproof-sync', ok: ok, lines: lines };

  const red = [];
  const timing = [];
  files.forEach(function (f) {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [path.join(dir, f)], {
      cwd: root,
      encoding: 'utf8',
      timeout: PER_FILE_TIMEOUT_MS,
    });
    const ms = Date.now() - t0;
    if (r.status !== 0) {
      const fails = String(r.stdout || '').split(/\r?\n/)
        .filter(function (x) { return x.indexOf('[FAIL]') === 0; })
        .slice(0, 3).join(' / ');
      red.push(f + '(exit=' + r.status + (fails ? '：' + fails : '') + ')');
    }
    timing.push(f + ' ' + ms + 'ms');
  });

  pass('岛反证逐件 exit=0', red.length === 0, '红 ' + red.length + ' 件：' + red.join('；'));

  /* 2026-11-22 防红 #1（指路）：默认 App 闸（island-host 的 isApp()）下，jsdom 里岛不挂。
     凡注 island-host.js 的反证，必须先设 SdyNativeConfig.isNative=true，否则「岛照常挂」那类断言会假红。
     这是静态指路（先于真跑点出漏设），真正的绿仍由上面的逐件 exit=0 守。 */
  const noMock = files.filter(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    return /island-host\.js/.test(src) && !/SdyNativeConfig/.test(src);
  });
  pass('每个注 island-host 的反证都设了 SdyNativeConfig（App 闸下岛才照常挂）', noMock.length === 0, noMock.join('、'));

  /* L2 强度：反锁本件自己，防止它被改成空壳还报绿（规范 §4.2-119D）。
     两条都是「禁止某形态出现在本文件里」，不是复读上面的正断言。 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('L1 不许把退出码 null（超时/被杀）当成通过',
    !/status\s*===?\s*null\s*\|\|/.test(selfSrc) && /if \(r\.status !== 0\)/.test(selfSrc));
  pass('L2 不许只核文件在盘不真跑',
    /spawnSync\(process\.execPath/.test(selfSrc) && !/\/\/\s*spawnSync\(process\.execPath/.test(selfSrc));

  lines.push('[留痕] ' + timing.join('，'));
  return { name: 'island-counterproof-sync', ok: ok, lines: lines };
}

module.exports = { name: 'island-counterproof-sync', run: run, timeoutMs: 180000 };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
