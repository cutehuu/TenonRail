'use strict';
/**
 * 域内走线勘察：给一个域，列出它写哪些全局、谁读谁、文件怎么成簇。
 * 这是「域规划稿」的取证件，不是闸。
 *
 * 用法：node scripts/tenonrail-domain-wiring.cjs <域id>
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  const abs = path.join(ROOT, rel);
  try { return fs.readFileSync(abs, 'utf8'); } catch (e) { return ''; }
}

/* 与 tenonrail-dep-graph 的 WRITE_RE 同口径：global.X = / window.X = */
const WRITE_RE = /\b(?:global|window)\.([A-Za-z_$][\w$]*)\s*=/g;
const GENERIC = { init: 1, mount: 1, close: 1, show: 1, hide: 1, open: 1, load: 1, run: 1, ready: 1, start: 1, stop: 1 };

function stripComments(s) {
  return String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function writes(src) {
  const out = {};
  const t = stripComments(src);
  let m;
  WRITE_RE.lastIndex = 0;
  while ((m = WRITE_RE.exec(t))) {
    if (GENERIC[m[1]]) continue;
    out[m[1]] = 1;
  }
  /* 对象字面量赋值 var SdyXxx = { 也算该文件的对外产物 */
  const objRe = /(?:^|\n)(?:var|const|let)\s+(Sdy[A-Za-z0-9_$]*)\s*=/g;
  while ((m = objRe.exec(t))) out[m[1]] = 1;
  return Object.keys(out);
}

function deadAudit(id) {
  const map = JSON.parse(read('regression/domains/path-map.json'));
  const dom = (map.domains || []).find(function (d) { return d.id === id; });
  if (!dom) { console.log('域不存在：' + id); return 2; }
  const domFiles = (dom.paths || []).filter(function (p) { return /\.js$/.test(p); });
  const syms = {};
  domFiles.forEach(function (f) {
    writes(read(f)).forEach(function (s) { (syms[s] = syms[s] || []).push(f); });
  });
  function walkDir(rel, acc) {
    let ents;
    try { ents = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch (e) { return acc; }
    ents.forEach(function (e) {
      if (e.name === 'node_modules' || e.name === '.git') return;
      const p = rel + '/' + e.name;
      if (e.isDirectory()) walkDir(p, acc); else if (/\.js$/.test(e.name)) acc.push(p);
    });
    return acc;
  }
  const jsAll = walkDir('content/js', []).concat(walkDir('content/player-shell', []));
  /* 取证件不能有盲区：PHP 内联 JS 也要扫（2026-11-22 补，之前只扫 .js） */
  function walkPhp(rel, acc) {
    let ents;
    try { ents = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch (e) { return acc; }
    ents.forEach(function (e) {
      if (e.name === 'node_modules' || e.name === '.git') return;
      const p = rel + '/' + e.name;
      if (e.isDirectory()) walkPhp(p, acc); else if (/\.php$/.test(e.name)) acc.push(p);
    });
    return acc;
  }
  const phpAll = walkPhp('content', []);
  const cache = {};
  jsAll.concat(phpAll).forEach(function (p) { cache[p] = stripComments(read(p)); });
  const nativeSrc = walkDir('mobile/android', []).concat(walkDir('mobile/www', []))
    .map(function (p) { return p; });
  /* 原生调用只看安卓源码（.java/.kt）；mobile/www 是 web 镜像，本来就含这些符号的副本，算进去全是误判 */
  const nativeText = (function () {
    let buf = '';
    (function walkNative(rel) {
      let ents;
      try { ents = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch (e) { return; }
      ents.forEach(function (e) {
        if (e.name === 'node_modules' || e.name === '.git') return;
        const p = rel + '/' + e.name;
        if (e.isDirectory()) walkNative(p);
        else if (/\.(java|kt)$/.test(e.name)) buf += read(p) + String.fromCharCode(10);
      });
    })('mobile/android');
    return buf;
  })();

  const rows = Object.keys(syms).map(function (s) {
    const w = syms[s];
    /* 2026-11-23（实测 13 处误删的根因）：原来只认「符号后面跟 `.` 或 `(`」的读法，
       于是 `var prevSnap = global.__tenonrailNativeLyric;` 这种**裸属性读**、`global.X` 赋值后直接取值，
       全被判成"没人读" ⇒ 系统提示删活件。判读必须宁宽勿窄：
       ① 老口径：`X.` / `X(`；
       ② `global.X` / `window.X`（裸取，不带点不带括号）；
       ③ 任何 `<某对象>.X`（属性读）。 */
    const esc = s.replace(/\$/g, '\\$');
    /* 注意排除「赋值本身」：`global.X = {…}` 里那一处不是读。否则每个符号都会被自己的赋值行
       判成"自用"，可删数永远是 0（改宽判据时踩过一次）。 */
    const re = new RegExp('\\b' + esc + '\\s*[.(]|\\.\\s*' + esc + '\\b(?!\\s*=(?!=))');
    const selfUse = w.some(function (f) { return re.test(cache[f] || ''); });
    const inDomain = domFiles.filter(function (f) { return w.indexOf(f) < 0 && re.test(cache[f] || ''); });
    const outside = jsAll.filter(function (f) { return (dom.paths || []).indexOf(f) < 0 && re.test(cache[f] || ''); });
    /* 动态/按名引用有三型，少查一型就会把活件判成死件：
       ① `window['X']` 键式访问；
       ② **字符串字面等于符号名**——模块清单 `{ mod: 'X' }` 由 `global[item.mod]` 动态取，
          2026-11-22 就是漏了这一型，把整条 Accept 流水线的 17 个出口全判成「零读者」；
       ③ 原生侧 `.java/.kt` 里出现同名字符串。 */
    const dynKey = jsAll.some(function (f) {
      return new RegExp('\\[\\s*[\'"]' + s.replace(/\$/g, '\\$') + '[\'"]\\s*\\]').test(cache[f] || '');
    });
    const dynName = jsAll.some(function (f) {
      return new RegExp('[\'"]' + s.replace(/\$/g, '\\$') + '[\'"]').test(cache[f] || '');
    });
    const dyn = dynKey || dynName;
    const native = new RegExp('\\b' + s.replace(/\$/g, '\\$') + '\\b').test(nativeText);
    return {
      sym: s, writers: w.length,
      selfUse: selfUse, inDomain: inDomain.length, outside: outside.length,
      dyn: dyn, native: native,
      safe: !selfUse && inDomain.length === 0 && outside.length === 0 && !dyn && !native,
    };
  });
  rows.sort(function (a, b) { return (a.outside + a.inDomain) - (b.outside + b.inDomain); });
  const safe = rows.filter(function (r) { return r.safe; });
  console.log('[取证] ' + id + '　符号 ' + rows.length + ' 个；三问全否（可删）= ' + safe.length);
  console.log('  列＝本文件内用 / 域内其它文件读 / 域外读 / 动态键 / 原生引用');
  rows.slice(0, 30).forEach(function (r) {
    console.log('  ' + (r.safe ? '可删 ' : '保留 ') + r.sym.padEnd(36) +
      ' 自用=' + (r.selfUse ? 'Y' : 'n') + ' 域内=' + r.inDomain + ' 域外=' + r.outside +
      ' 动态=' + (r.dyn ? 'Y' : 'n') + ' 原生=' + (r.native ? 'Y' : 'n'));
  });
  return 0;
}

function main() {
  const id = process.argv[2];
  if (!id) { console.log('用法：node scripts/tenonrail-domain-wiring.cjs <域id> [--dead-audit]'); return 2; }
  if (process.argv.indexOf('--dead-audit') >= 0) return deadAudit(id);
  const map = JSON.parse(read('regression/domains/path-map.json'));
  const dom = (map.domains || []).find(function (d) { return d.id === id; });
  if (!dom) { console.log('域不存在：' + id); return 2; }
  const files = (dom.paths || []).filter(function (p) { return /\.(js|php)$/.test(p) && !/\/$/.test(p); });

  /* 只算真实文件（目录形态的路径跳过） */
  const writer = {};
  files.forEach(function (f) {
    writes(read(f)).forEach(function (sym) {
      (writer[sym] = writer[sym] || []).push(f);
    });
  });
  const syms = Object.keys(writer);

  /* 域内读者：同域其它文件读到该符号 */
  const inside = {};
  syms.forEach(function (sym) {
    const w = writer[sym];
    const readers = files.filter(function (f) {
      if (w.indexOf(f) >= 0) return false;
      const t = stripComments(read(f));
      return new RegExp('\\b' + sym.replace(/\$/g, '\\$') + '\\s*[.(]').test(t);
    });
    if (readers.length) inside[sym] = readers;
  });

  /* 文件成簇：按去掉 tenonrail/native 前缀后的首个词 */
  const clusters = {};
  files.forEach(function (f) {
    const base = path.basename(f).replace(/\.(js|php)$/, '');
    const key = (base.match(/^(?:tenonrail|native|tenonrail)?(?:Player|Play)?([A-Z]?[a-z]+)/) || [])[1] || base.slice(0, 8);
    (clusters[key] = clusters[key] || []).push(base);
  });

  console.log('[域] ' + id + '　文件 ' + files.length + ' 件，对外符号 ' + syms.length + ' 个');
  console.log('');
  console.log('## 对外符号（写它的文件数 / 域内读它的文件数）');
  syms.sort(function (a, b) { return (inside[b] || []).length - (inside[a] || []).length; })
    .slice(0, 24)
    .forEach(function (s) {
      const w = writer[s];
      console.log('  ' + s.padEnd(34) + ' 写 ' + String(w.length).padStart(2) + '　域内读 ' + String((inside[s] || []).length).padStart(2));
    });
  console.log('');
  console.log('## 文件成簇（按名字，仅供规划参考）');
  Object.keys(clusters).sort(function (a, b) { return clusters[b].length - clusters[a].length; })
    .slice(0, 16)
    .forEach(function (k) { console.log('  ' + String(clusters[k].length).padStart(3) + '  ' + k + '：' + clusters[k].slice(0, 6).join(' ')); });
  console.log('');
  console.log('## 多写者符号（域内耦合最重处，规划时优先拆）');
  Object.keys(writer).filter(function (s) { return writer[s].length > 1; })
    .slice(0, 12)
    .forEach(function (s) { console.log('  ' + s.padEnd(30) + ' 写者 ' + writer[s].length + '：' + writer[s].slice(0, 4).join(' ')); });
  return 0;
}

module.exports = { writes: writes };
if (require.main === module) process.exit(main() || 0);
