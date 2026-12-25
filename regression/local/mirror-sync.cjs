'use strict';

/**
 * 三镜像同步锁（阶段 6-3）：content/ → mobile/www/app/your-project/ → app/mobile/native/
 * 判据不复制：检查器 scripts/tenonrail-mirror-check.cjs 复用现网构建器的排除函数。
 * 防：!/function\s+isExtraApkSplashGif\s*\(/（禁止另抄开屏 GIF 排除规则）
 * 防：!/function\s+isOtaHeavyAsset\s*\(/（禁止另抄 OTA 重型资产规则）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const mirror = require('../../scripts/tenonrail-mirror-check.cjs');

const CHECKER = 'scripts/tenonrail-mirror-check.cjs';

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const checker = fs.readFileSync(path.join(root, CHECKER), 'utf8');
  const r = mirror.check(root);

  pass('三面都非空（分母自证）', r.counts.a > 500 && r.counts.b > 500 && r.counts.c > 500);
  pass('L2 禁 复制开屏排除规则', !/function\s+isExtraApkSplashGif\s*\(/.test(checker));
  pass('L2 禁 复制重型资产规则', !/function\s+isOtaHeavyAsset\s*\(/.test(checker));
  pass('镜像无不解释差异', r.ok && r.diffBundle.length===0);
  const text=Buffer.from('one\ntwo\n'), work=Buffer.from('one\r\ntwo\n');
  const oid=require('crypto').createHash('sha1').update('blob '+text.length+'\0').update(text).digest('hex');
  pass('仅同一提交对象的工作区 CRLF 可与冻结页同源',mirror.sameCheckout(work,text,oid)
    && !mirror.sameCheckout(work,text,'f'.repeat(40)) && !mirror.sameCheckout(work,text,''));
  pass('正文、空格、末尾换行和二进制变化均红', ['one\r\ntoo\n','one \r\ntwo\n','one\r\ntwo','one\0\r\ntwo\n']
    .every(value=>!mirror.sameCheckout(Buffer.from(value),text,oid)));
  /* 2026-11-24（主人问「上一轮挡发版的 4 条做机器级防红了吗」）：
     preflight 三镜像整步红过一次，真因是「导出器往壳里生成 js/tenonrail-list/，而差异判据不认这个前缀」。
     防红钉两件：① 生成目录必须仍在导出器里（改了目标这条要红）；② 它必须在允许前缀里（有人删了允许项也红）。 */
  const exporter = fs.readFileSync(path.join(root, 'scripts/content-export-html.cjs'), 'utf8');
  const prefixList = (function () {
    const m = /const BUNDLE_EXTRA_PREFIXES = \[([^\]]*)\]/.exec(checker);
    return m ? (m[1].match(/'[^']+'/g) || []).map(function (x) { return x.replace(/'/g, ''); }) : [];
  })();
  pass('导出器生成的壳内目录仍在（js/tenonrail-list/）且被差异判据允许',
    /js['"],\s*'tenonrail-list'/.test(exporter) && prefixList.indexOf('js/tenonrail-list/') >= 0);
  if (!r.ok) {
    [['diffBundle',r.diffBundle],['missingAB', r.missingAB], ['diffAB', r.diffAB], ['extraB', r.extraB],
      ['missingBC', r.missingBC], ['diffBC', r.diffBC], ['extraC', r.extraC]].forEach(function (pair) {
      if (pair[1].length) lines.push('[EVID] ' + pair[0] + '=' + pair[1].slice(0, 6).join(', '));
    });
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/mirror-sync', run: run };
