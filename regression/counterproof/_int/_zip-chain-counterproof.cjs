#!/usr/bin/env node
'use strict';
/**
 * 「打包链与发版收口」的反证（2026-11-12）
 *   node scripts/tenonrail-counterproof-all.cjs --only=zip-chain
 *
 * 反的是什么：
 *   1. 发版包交给外部进程去打 —— 2026-11-12 本机那个进程被系统直接终止
 *      （status=4294967295，stderr 一个字都没有），重试三次一模一样；
 *      临时换 tar 能产出 zip，服务端却报「无法打开」。两套实现、两套编码假设。
 *   2. 只验「文件存在且不为空」—— 那等于没验。上一轮就是「能打包、能上传、服务端打不开」。
 *   3. 收口靠人记 —— 提交脏件 / bump 时钟 / 重建镜像 / 刷 clean 报告 / 灌数 / 取 keepset，
 *      六件事每轮都会忘掉其中一件，忘一件就白等一轮。
 *
 * 这里全部真跑：真写包、真读回、真把字节改坏看它红、真把尾巴剪掉看它红。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const zip = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-zip.cjs'));

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-zip-cp-'));

function main() {
  /* ---------- A. 纯 Node 打包：写得出、读得回、别人也读得懂 ---------- */
  const zhName = 'js/中文 名字.js';
  const txt = 'const 标题 = "春江花月夜";\n'.repeat(400);
  const bin = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 1, 2, 3, 4, 5, 6, 7]); // 假装是已压缩件
  fs.writeFileSync(path.join(TMP, 'zh.js'), txt, 'utf8');
  fs.writeFileSync(path.join(TMP, 'a.js'), 'const a = 1;\n', 'utf8');
  fs.writeFileSync(path.join(TMP, 'pic.png'), bin);
  fs.writeFileSync(path.join(TMP, 'ota.zip'), bin);

  const zipPath = path.join(TMP, 'out.zip');
  const sampleEntries = [
    { name: zhName, source: path.join(TMP, 'zh.js') },
    { name: 'js/a.js', source: path.join(TMP, 'a.js') },
    { name: 'img/pic.png', source: path.join(TMP, 'pic.png') },
    { name: 'app/mobile/native/1794.zip', source: path.join(TMP, 'ota.zip') },
  ];
  const w = zip.writeZip(sampleEntries,zipPath);
  ok('A1 纯 Node 写出 zip（不调任何外部进程）', w.entries === sampleEntries.length && fs.existsSync(zipPath), JSON.stringify(w));

  const idx = zip.readZipIndex(zipPath);
  ok('A2 条目名按 UTF-8 原样往返（中文/空格一个字节不差）',
    idx.entries.some(function (e) { return e.name === zhName; }),
    JSON.stringify(idx.entries.map(function (e) { return e.name; })));

  const methods = {};
  idx.entries.forEach(function (e) { methods[e.name] = e.method; });
  ok('A3 文本走 deflate(8)、已是压缩格式走 store(0)（16MB 的 OTA zip 不必再压一遍）',
    methods[zhName] === 8 && methods['img/pic.png'] === 0 && methods['app/mobile/native/1794.zip'] === 0,
    JSON.stringify(methods));

  const back = zip.readZipEntry(zipPath, zhName).toString('utf8');
  ok('A4 解回来与原文逐字相同（CRC 与长度都对得上）', back === txt, back.length + '/' + txt.length);

  const get = zip.openVerifiedEntries(fs.readFileSync(zipPath));
  ok('A4b 首包恢复共用内存索引，条目大小与内容一致',get(zhName,Buffer.byteLength(txt)).toString('utf8')===txt);
  let rejected=false;
  try { get(zhName,Buffer.byteLength(txt)+1); } catch (_) { rejected=true; }
  ok('A4c 长度不符时拒绝交付',rejected);
  const v = zip.verifyZip(zipPath);
  ok('A5 自家结构+CRC 自检全绿', v.ok === true && v.count === sampleEntries.length, JSON.stringify(v.problems.slice(0, 3)));

  const py = zip.verifyZipIndependent(zipPath);
  ok('A6 独立实现也能打开，且条目数一致（这一条才是「服务端打得开」的背书）',
    py.ok === true && py.count === sampleEntries.length, JSON.stringify(py));

  /* ---------- B. 负向：闸必须有牙齿 ---------- */
  const buf = fs.readFileSync(zipPath);
  const first = idx.entries[0];
  const nl = buf.readUInt16LE(first.offset + 26);
  const xl = buf.readUInt16LE(first.offset + 28);
  const dataStart = first.offset + 30 + nl + xl;
  const broken = Buffer.from(buf);
  broken[dataStart + 5] = broken[dataStart + 5] ^ 0xff; // 翻一个数据字节，头部数字不动
  const brokenPath = path.join(TMP, 'broken.zip');
  fs.writeFileSync(brokenPath, broken);
  const vb = zip.verifyZip(brokenPath);
  const crossCheck = zip.verifyZipIndependent(brokenPath);
  ok('B1 独立实现同样拒绝被改字节的 ZIP', crossCheck.ok === false && !crossCheck.skipped, JSON.stringify(crossCheck));
  ok('B1 数据被改一个字节（头仍自洽）⇒ CRC 校验必须红',
    vb.ok === false && vb.problems.some(function (p) { return /CRC|解不开/.test(p); }),
    JSON.stringify(vb.problems.slice(0, 3)));

  const cutPath = path.join(TMP, 'cut.zip');
  fs.writeFileSync(cutPath, buf.slice(0, buf.length - 30));
  const vc = zip.verifyZip(cutPath);
  ok('B2 包被截断（丢 EOCD）⇒ 必须报出来，不许当成功',
    vc.ok === false && /EOCD|截断|越界/.test(vc.problems.join(' ')),
    JSON.stringify(vc.problems.slice(0, 2)));

  ok('B3 绝对路径与 `..` 在写的时候就被挡掉（不许解压到站外）',
    zip.normalizeEntryName('/etc/passwd') === null
    && zip.normalizeEntryName('a/../../x.js') === null
    && zip.normalizeEntryName('C:\\Windows\\x.dll') === null
    && zip.normalizeEntryName('js\\win\\path.js') === 'js/win/path.js');

  const dropPath = path.join(TMP, 'drop.zip');
  const wd = zip.writeZip([
    { name: '../escape.js', source: path.join(TMP, 'a.js') },
    { name: 'ok.js', source: path.join(TMP, 'a.js') },
  ], dropPath);
  ok('B4 非法条目名不会进包（写 2 件只落 1 件）', wd.entries === 1, JSON.stringify(wd));

  /* ---------- C. 打包链不再依赖外部进程 ---------- */
  const packSrc = read('scripts/deploy-pack-zip.cjs');
  ok('C1 deploy-pack-zip 不再 spawn 任何外部进程（PowerShell / tar 都退场）',
    !/require\('child_process'\)/.test(packSrc) && !/\bspawn(Sync)?\s*\(/.test(packSrc)
    && !/['"]tar['"]/.test(packSrc) && !/\.exe['"]/.test(packSrc));
  ok('C2 打包后必须过三重自检（结构+CRC / 独立实现 / 包内修订号）',
    /selfCheck\(/.test(packSrc) && /verifyZipIndependent/.test(packSrc) && /assertZipMatchesFolder/.test(packSrc));
  ok('C3 上传侧读 zip 也走同一实现（读不到就是读不到，不许静默返回 null 让校验跳过）',
    read('scripts/upload-native-deploy-fast.cjs').indexOf("require('./lib/tenonrail-zip.cjs')") >= 0);

  const filterMod = require(path.join(ROOT, 'scripts', 'deploy-pack-zip.cjs'));
  const curRev = (function () {
    try {
      const p = path.join(ROOT, 'dist', 'tenonrail-native-deploy', 'app', 'mobile', 'native', 'manifest.json');
      return String(JSON.parse(fs.readFileSync(p, 'utf8')).revision || '');
    } catch (e) { return ''; }
  })();
  const cand = ['app/mobile/native/111.zip', 'app/mobile/native/222.zip', 'content/a.js'];
  if (curRev) cand.push('app/mobile/native/' + curRev + '.zip');
  const filtered = filterMod.filterStaleOtaZips(cand);
  ok('C4 历史 OTA 包被剔除，只留当前修订号那一个（否则每版多带 16MB）',
    filtered.kept.indexOf('content/a.js') >= 0
    && filtered.kept.indexOf('app/mobile/native/111.zip') < 0
    && filtered.kept.indexOf('app/mobile/native/222.zip') < 0
    && (!curRev || filtered.kept.indexOf('app/mobile/native/' + curRev + '.zip') >= 0),
    JSON.stringify(filtered));
  ok('C5 部署包生成时也会剔除历史 OTA zip（源头拦一道）',
    /部署包剔除历史 OTA zip/.test(read('scripts/deploy-native-app-server.cjs')));

  /* ---------- C6/C7 删除重试（瞬时锁不该判死发版） ---------- */
  const fsr = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-fs-retry.cjs'));
  const lockFile = path.join(TMP, 'locked.zip');
  fs.writeFileSync(lockFile, 'x');
  ok('C6 普通文件删得掉（重试层不改变正常行为）',
    fsr.unlinkRetry(lockFile, { rel: 'locked.zip' }) === true && !fs.existsSync(lockFile));
  ok('C7 文件不存在时按「已删」处理；allowMissing=false 时才报错（区分「没了」与「删不掉」）',
    fsr.unlinkRetry(lockFile, { rel: 'locked.zip' }) === true
    && (function () {
      try { fsr.unlinkRetry(lockFile, { rel: 'locked.zip', allowMissing: false }); return false; }
      catch (eMissing) { return true; }
    })());
  ok('C7b 打不开的删除点都接了重试（publish 删上版 zip / 打包删上版包）',
    read('scripts/publish-mobile-native-ota.cjs').indexOf('unlinkRetry(full') >= 0
    && read('scripts/deploy-pack-zip.cjs').indexOf('unlinkRetry(destZip') >= 0);

  /* ---------- D. 收口步骤接线 ---------- */
  const orch = read('scripts/deploy-orchestrator.cjs');
  ok('D1 发版预设的第一项都是 preflight（upload_only/verify_only 除外，它们假定包已就绪）',
    /ota_fast: \['preflight'/.test(orch) && /web_fast: \['preflight'/.test(orch)
    && /full_slow: \['preflight'/.test(orch)
    && /upload_only: \['upload_fast'/.test(orch) && /verify_only: \['verify'\]/.test(orch));
  ok('D2 preflight 排在 ship_ready 之前（脏件/时钟不收口，五检必红）',
    orch.indexOf("id: 'preflight'") > 0 && orch.indexOf("id: 'preflight'") < orch.indexOf("id: 'ship_ready'"));

  const pre = read('scripts/tenonrail-deploy-preflight.cjs');
  /* 2026-11-18 主人下线「架构成熟度评估」：tenonrail-doc-facts 现在只打印「下线，不再更新」就退 0，
     收口里不再调它（preflight 0 次出现）。反证跟着决策走，但只减这一件——其余五件照旧必须接在收口里。 */
  const calls = ['tenonrail-release-commit.cjs', 'tenonrail-virus-clock.cjs', 'tenonrail-mirror-check.cjs',
    'tenonrail-ship-ready.cjs', 'tenonrail-ota-keepset-refresh.cjs'];
  ok('D3 五件「靠人记」的账本动作全在收口里（doc-facts 已于 2026-11-18 下线）',
    calls.every(function (c) { return pre.indexOf(c) >= 0; }), calls.filter(function (c) { return pre.indexOf(c) < 0; }).join(','));
  /* 边界：需要判断的东西一个都不许自动改。改了就变成「机器替人拍板」。 */
  ok('D4 收口不碰需要判断的台账（域映射 / 依赖基线 / 契约 / 清单基线一个都不写）',
    ['regression/domains/path-map.json', 'dep-baseline.json', 'contracts.json', 'version-lists-baseline.json']
      .every(function (f) { return pre.indexOf(f) < 0; }));
  ok('D5 「线上缺 <rev>.zip」不许用 --write 糊过去（那会把 probed 改成 mismatch）',
    /orphanZip/.test(pre) && /mismatch 不许落盘/.test(pre));

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (eRm) { void eRm; }
  process.exit(bad ? 1 : 0);
}

try { main(); } catch (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.message) || e));
  process.exit(1);
}
