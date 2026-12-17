#!/usr/bin/env node
/**
 * 跨端一比一还原核查。不看语义，只对三份源码。
 *
 *   node scripts/tenonrail-parity-checker.cjs measure --old=<老.php> --out=<规格.json>
 *   node scripts/tenonrail-parity-checker.cjs check --spec=<规格.json> --vue=<App.vue> --vue-css=<island.css> --bridge=<bridge.js>
 *   node scripts/tenonrail-parity-checker.cjs --self-test
 *   node scripts/tenonrail-parity-checker.cjs --live=settings-main
 *
 * 开工先 measure：把要点走的按钮、id、开关、会变的字、声明了的盒模型量成一份规格。
 * 搬的过程中随时 check：对不上就退出码 1，不用等全量 clean。
 * 尺寸对的是源码里写明的 padding / font-size / border 等，不是真机截图像素。
 * 豁免必须写在规格的 allowMissing / allowExtra 里，不写就按原样算。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');

const LIVE = {
  'settings-main': {
    old: 'content/partials/profile-overlays/settings.php',
    vue: 'tools/vue-settings-main/src/App.vue',
    bridge: 'content/js/vue-islands/settings-main-bridge.js',
    sliceStart: 'id="profile-settings-overlay"',
    sliceEnd: 'id="profile-notify-overlay"',
  },
};

function read(rel) {
  const abs = path.isAbsolute(rel) ? rel : path.join(repoRoot(), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function findPhp(basename) {
  const root = path.join(repoRoot(), 'content');
  const hits = [];
  function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === 'vendor') return;
        walk(p);
        return;
      }
      if (ent.name === basename) hits.push(p);
    });
  }
  if (fs.existsSync(root)) walk(root);
  return hits[0] ? fs.readFileSync(hits[0], 'utf8') : '';
}

function quoteMark(mark) {
  if (!mark) return '';
  if (mark.indexOf('"') >= 0) return mark;
  const m = String(mark).match(/^(id|class)=(.+)$/);
  if (!m) return mark;
  return m[1] + '="' + m[2] + '"';
}

function sliceOverlay(html, startMark, endMark) {
  startMark = quoteMark(startMark);
  endMark = quoteMark(endMark);
  if (!startMark) return html;
  const from = html.indexOf(startMark);
  if (from < 0) return html;
  const end = endMark ? html.indexOf(endMark, from + startMark.length) : -1;
  return end > from ? html.slice(from, end) : html.slice(from);
}

function inlineRequires(html) {
  let out = html;
  const re = /['"]([^'"]+\.php)['"]/g;
  let m;
  const seen = {};
  while ((m = re.exec(html))) {
    const base = path.basename(m[1]);
    if (seen[base]) continue;
    seen[base] = 1;
    out += '\n' + findPhp(base);
  }
  return out;
}

function plainText(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/[›×]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buttonChunks(html) {
  const out = [];
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    const cls = (attrs.match(/class="([^"]*)"/) || [])[1] || '';
    const id = (attrs.match(/\bid="([^"]+)"/) || [])[1] || '';
    let text = plainText(m[2]);
    /* 2026-11-20：胶囊开关本体没有文字（主人裁定：开关用胶囊、右侧不放「开/关」文字，
       状态只走 aria-checked），可访问名在 aria-label 上。原来「没文字就 continue」，
       于是这一行从老页面比对里整条消失，Vue 那边同样的行反被判「凭空多出」——
       1a2d35efd 我用「改回整行 button」去让它绿，方向是错的。只对 tenonrail-switch 回退 aria-label。 */
    if (!text && /(^|\s)tenonrail-switch(\s|$)/.test(cls)) {
      text = (attrs.match(/aria-label="([^"]+)"/) || [])[1] || '';
    }
    if (!text) continue;
    const toggle = /id="[^"]*state"/.test(m[2]) || /(^|\s)(开|关)(\s|$)/.test(text);
    const label = text.split(/\s+/).filter(function (w) { return w && w !== '开' && w !== '关'; }).join('');
    if (!/[\u4e00-\u9fffA-Za-z0-9]/.test(label)) continue;
    const classes = cls.split(/\s+/).filter(Boolean);
    classNames(m[2]).forEach(function (c) {
      if (classes.indexOf(c) < 0) classes.push(c);
    });
    out.push({ id: id, label: label, toggle: toggle, classes: classes, raw: text });
  }
  return out;
}

function dynamicSlots(html) {
  const out = [];
  const re = /<(\w+)\b([^>]*)>\s*<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    const id = (m[2].match(/\bid="([^"]+)"/) || [])[1] || '';
    if (!id || /\shidden\b/.test(m[2])) continue;
    if (out.indexOf(id) < 0) out.push(id);
  }
  return out;
}

function vueLabels(src) {
  const labels = [];
  const re = /label:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(src))) labels.push(m[1]);
  const re2 = />([\u4e00-\u9fff][^<]{0,20})</g;
  while ((m = re2.exec(src))) {
    const t = m[1].trim();
    if (t && labels.indexOf(t) < 0) labels.push(t);
  }
  return labels;
}

function bridgeIds(src) {
  const ids = [];
  const re = /['"](btn-[a-z0-9-]+|change-[a-z0-9-]+|invite-[a-z0-9-]+)['"]/gi;
  let m;
  while ((m = re.exec(src))) {
    if (ids.indexOf(m[1]) < 0) ids.push(m[1]);
  }
  return ids;
}

function bridgeLabels(src) {
  const labels = [];
  const re = /'([^']+)'\s*:/g;
  let m;
  while ((m = re.exec(src))) {
    if (/[\u4e00-\u9fff]/.test(m[1])) labels.push(m[1]);
  }
  const re2 = /label\s*===\s*'([^']+)'/g;
  while ((m = re2.exec(src))) labels.push(m[1]);
  return labels;
}

const BOX_PROPS = [
  'padding', 'margin', 'font-size', 'color', 'background', 'border', 'border-bottom',
  'border-radius', 'width', 'height', 'line-height', 'text-align', 'position', 'inset',
  'z-index', 'display', 'gap', 'font-weight'
];

function cssRules(css) {
  const src = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) rules.push({ sel: m[1], body: m[2] });
  return rules;
}

function declMap(body) {
  const out = {};
  String(body || '').split(';').forEach(function (part) {
    const i = part.indexOf(':');
    if (i < 0) return;
    const key = part.slice(0, i).trim().toLowerCase();
    const val = part.slice(i + 1).trim().replace(/\s+/g, ' ');
    if (BOX_PROPS.indexOf(key) >= 0 && val) out[key] = val;
  });
  return out;
}

function classNames(html) {
  const names = [];
  const re = /class="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    m[1].split(/\s+/).forEach(function (c) {
      if (c && names.indexOf(c) < 0) names.push(c);
    });
  }
  return names;
}

function stylesForClasses(css, classes) {
  const rules = cssRules(css);
  const box = {};
  classes.forEach(function (cls) {
    const acc = {};
    const token = new RegExp('(^|[^a-z0-9_-])' + cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9_-]|$)');
    rules.forEach(function (rule) {
      if (!rule.sel.split(',').some(function (s) {
        const one = s.trim();
        if (/[ >+]/.test(one) || /:last-child|:first-child|:nth-/.test(one)) return false;
        return token.test(one);
      })) return;
      const d = declMap(rule.body);
      Object.keys(d).forEach(function (k) { acc[k] = d[k]; });
    });
    if (Object.keys(acc).length) box[cls] = acc;
  });
  return box;
}

function walkJs(dir, hits, needle) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'vue-islands') return;
      walkJs(p, hits, needle);
      return;
    }
    if (!/\.js$/.test(ent.name) || /-island\.js$/.test(ent.name)) return;
    const text = fs.readFileSync(p, 'utf8');
    if (text.indexOf(needle) < 0) return;
    const lines = text.split(/\n/);
    lines.forEach(function (line, i) {
      if (line.indexOf(needle) < 0) return;
      hits.push(path.relative(repoRoot(), p).replace(/\\/g, '/') + ':' + (i + 1));
    });
  });
}

function handlerHits(id) {
  const hits = [];
  [path.join(repoRoot(), 'content', 'js'), path.join(repoRoot(), 'content', 'player-shell')].forEach(function (dir) {
    walkJs(dir, hits, id);
  });
  return hits.slice(0, 12);
}

function measureHtml(html, css) {
  const buttons = buttonChunks(html);
  const classes = [];
  buttons.forEach(function (b) {
    (b.classes || []).forEach(function (c) {
      if (classes.indexOf(c) < 0) classes.push(c);
    });
  });
  return {
    buttons: buttons,
    slots: dynamicSlots(html),
    styles: stylesForClasses(css || '', classes),
    chevron: html.indexOf('tenonrail-settings-chevron') >= 0 || html.indexOf('›') >= 0,
  };
}

function styleFails(spec, vueCss) {
  const fails = [];
  const css = String(vueCss || '').replace(/\s+/g, ' ');
  const styles = spec.styles || {};
  Object.keys(styles).forEach(function (cls) {
    const box = styles[cls];
    Object.keys(box).forEach(function (prop) {
      const val = box[prop];
      const needle = (prop + ':' + val).replace(/\s+/g, ' ');
      const loose = (prop + ': ' + val).replace(/\s+/g, ' ');
      if (css.indexOf(needle) < 0 && css.indexOf(loose) < 0 && css.replace(/\s+/g, '').indexOf((prop + ':' + val).replace(/\s+/g, '')) < 0) {
        fails.push('[FAIL] 尺寸不一致：老 .' + cls + ' 的 ' + prop + ' 是 ' + val + '，Vue 样式里没有');
      }
    });
  });
  return fails;
}

function measurePage(opt) {
  let html = read(opt.old);
  html = sliceOverlay(html, opt.sliceStart, opt.sliceEnd);
  html = inlineRequires(html);
  const css = (opt.css || []).map(read).join('\n');
  const spec = measureHtml(html, css);
  spec.old = opt.old;
  spec.sliceStart = opt.sliceStart || '';
  spec.sliceEnd = opt.sliceEnd || '';
  spec.css = opt.css || [];
  spec.allowMissing = opt.allowMissing || [];
  spec.allowExtra = opt.allowExtra || [];
  spec.handlers = {};
  spec.buttons.forEach(function (b) {
    if (b.id) spec.handlers[b.id] = handlerHits(b.id);
  });
  return spec;
}

function formatMeasure(spec) {
  const lines = [];
  lines.push('[parity] measure ' + (spec.old || ''));
  lines.push('按钮 ' + spec.buttons.length + '，开关 ' + spec.buttons.filter(function (b) { return b.toggle; }).length + '，动态字 ' + spec.slots.length + (spec.slots.length ? '：' + spec.slots.join('、') : ''));
  spec.buttons.forEach(function (b) {
    lines.push('  - ' + b.label + (b.id ? '  ' + b.id : '') + (b.toggle ? '  开关' : ''));
    (spec.handlers[b.id] || []).forEach(function (h) { lines.push('      ' + h); });
  });
  Object.keys(spec.styles).forEach(function (cls) {
    const box = spec.styles[cls];
    Object.keys(box).forEach(function (prop) {
      lines.push('  .' + cls + '  ' + prop + ': ' + box[prop]);
    });
  });
  return lines;
}

function checkSpec(spec, vueSrc, vueCss, bridgeSrc) {
  const opt = { allowMissing: spec.allowMissing || [], allowExtra: spec.allowExtra || [] };
  const base = checkSources('', vueSrc, bridgeSrc, opt);
  const buttons = spec.buttons || [];
  const oldLabels = [];
  buttons.forEach(function (b) {
    if (b.label && oldLabels.indexOf(b.label) < 0) oldLabels.push(b.label);
  });
  const rebuilt = buttons.map(function (b) {
    return '<button class="tenonrail-settings-row' + (b.toggle ? '' : '') + '" id="' + (b.id || '') + '"><span>' + b.label + '</span>'
      + (b.toggle ? '<span id="auto-apk-state">关</span>' : '')
      + '</button>';
  }).join('\n') + (spec.chevron ? '<span class="tenonrail-settings-chevron">›</span>' : '')
    + (spec.slots || []).map(function (id) { return '<span id="' + id + '"></span>'; }).join('\n');
  const compared = checkSources(rebuilt, vueSrc, bridgeSrc, opt);
  const fails = compared.fails.concat(styleFails(spec, vueCss));
  if (spec.old) {
    const fresh = measurePage(spec);
    const a = (fresh.buttons || []).map(function (b) { return b.label; }).join('\n');
    const b = buttons.map(function (x) { return x.label; }).join('\n');
    if (a !== b) fails.push('[FAIL] 尺子过期：老页面按钮已变，先重新 measure');
  }
  return { fails: fails, ignored: base.fails.length };
}

/* 2026-11-20：胶囊开关（btn-auto-apk）的状态不是从 DOM 抄的——bridge 的 snapshot()
   用 readAutoApk() 直接读 native，再以 autoApk 键交给 Vue，Vue 用 subscribe('autoApk') 跟。
   这比「把 DOM id 字面写进 snapshot」更真实，所以认这个语义键，不逼人凑字面。 */
const SLOT_SEMANTIC = { 'btn-auto-apk': 'autoApk' };

function snapshotWired(bridgeSrc, slotId) {
  const fn = bridgeSrc.match(/snapshot\s*:\s*function\s*\(\)\s*\{[\s\S]*?\n\s*\}/);
  const body = fn ? fn[0] : bridgeSrc;
  if (slotId === 'check-update-rev') return body.indexOf(slotId) >= 0 && /revision/.test(body);
  if (SLOT_SEMANTIC[slotId]) return new RegExp('\\b' + SLOT_SEMANTIC[slotId] + '\\b').test(body);
  return body.indexOf(slotId) >= 0;
}

function vueReadsSlot(vueSrc, slotId) {
  if (SLOT_SEMANTIC[slotId] && vueSrc.indexOf(SLOT_SEMANTIC[slotId]) >= 0) return true;
  if (slotId !== 'check-update-rev') return vueSrc.indexOf(slotId) >= 0;
  /* 形态 A（旧写法）：直接读 snap.revision，或 snapshot() 后 120 字内出现 revision。 */
  if (/snap\.revision|snapshot\(\)[\s\S]{0,120}revision/.test(vueSrc)) return true;
  /* 形态 B（2026-11-11）：snapshot() 的结果交给一个封装函数（如 applyRevision(x)）。
     只认「调用点确实把 snapshot() 传进去」且「该封装函数体内真的读了 revision」——
     两条齐才算注入。这样既认等价重构，又不给「包一层就过闸」放行。
     反向验证见 regression/local/parity-checker.cjs 的 P1/P2 断言。 */
  const call = /([A-Za-z_$][\w$]*)\s*\(\s*(?:[\w$]+\.)*snapshot\(\)\s*\)/.exec(vueSrc);
  if (!call) return false;
  const fnName = call[1];
  const bodyRe = new RegExp('function\\s+' + fnName.replace(/\$/g, '\\$') + '\\s*\\([^)]*\\)\\s*\\{([\\s\\S]{0,600}?)\\}');
  const m = bodyRe.exec(vueSrc);
  if (!m) return false;
  return /(?:\bvalue|\bsnap|\bx)\.(?:revision|version|rev)\b/.test(m[1]) || /String\s*\([^)]*revision/.test(m[1]);
}

function checkSources(oldHtml, vueSrc, bridgeSrc, opt) {
  opt = opt || {};
  const allowMissing = opt.allowMissing || [];
  const allowExtra = opt.allowExtra || [];
  const fails = [];
  const buttons = buttonChunks(oldHtml);
  const oldLabels = [];
  buttons.forEach(function (b) {
    if (b.label && oldLabels.indexOf(b.label) < 0) oldLabels.push(b.label);
  });
  const vue = vueLabels(vueSrc);
  oldLabels.forEach(function (label) {
    if (allowMissing.indexOf(label) >= 0) return;
    if (vue.indexOf(label) < 0) {
      fails.push('[FAIL] 节点缺失或幻觉：老页面存在「' + label + '」，Vue 模板未找到');
    }
  });
  vue.forEach(function (label) {
    if (allowExtra.indexOf(label) >= 0) return;
    if (oldLabels.indexOf(label) < 0) {
      fails.push('[FAIL] 节点缺失或幻觉：Vue 凭空多出「' + label + '」，老页面没有');
    }
  });
  const ids = bridgeIds(bridgeSrc);
  const labels = bridgeLabels(bridgeSrc);
  buttons.forEach(function (b) {
    if (!b.id) return;
    if (allowMissing.indexOf(b.label) >= 0) return;
    const byId = ids.indexOf(b.id) >= 0;
    const byLabel = labels.indexOf(b.label) >= 0;
    const checkUpdate = b.id === 'btn-check-update' && bridgeSrc.indexOf("'checkUpdate'") >= 0
      && vueSrc.indexOf("invoke('checkUpdate')") >= 0;
    if (!byId && !byLabel && !checkUpdate) {
      fails.push('[FAIL] 桥接断链：老页面存在交互「' + b.label + '」（' + b.id + '），Vue 侧无对应 invoke 或静默成死行');
    }
  });
  const toggles = buttons.filter(function (b) { return b.toggle; });
  toggles.forEach(function (b) {
    const hardcoded = new RegExp("label:\\s*'" + b.label + "'[\\s\\S]{0,80}value:\\s*'[开关]'").test(vueSrc);
    const subscribed = /\.subscribe\s*\(/.test(vueSrc);
    if (hardcoded || !subscribed) {
      fails.push('[FAIL] 状态脱节：老开关「' + b.label + '」切换后，Vue 视图未同步更新');
    }
  });
  dynamicSlots(oldHtml).forEach(function (slotId) {
    if (!vueReadsSlot(vueSrc, slotId) || !snapshotWired(bridgeSrc, slotId)) {
      fails.push('[FAIL] 动态数据未注入：老节点 ' + slotId + ' 会变，snapshot 没有把它交进 Vue');
    }
  });
  if (oldHtml.indexOf('tenonrail-settings-chevron') >= 0 && vueSrc.indexOf('›') < 0) {
    fails.push('[FAIL] 视觉不一致：老页面可点击行有箭头，Vue 模板没有');
  }
  return { fails: fails, oldLabels: oldLabels, vueLabels: vue };
}

function loadLive(name) {
  const spec = LIVE[name];
  if (!spec) return null;
  let html = read(spec.old);
  html = sliceOverlay(html, spec.sliceStart, spec.sliceEnd);
  html = inlineRequires(html);
  return checkSources(html, read(spec.vue), read(spec.bridge), spec);
}

function selfTest() {
  const old = [
    '<button class="tenonrail-settings-row" id="btn-settings-playback"><span>播放</span><span class="tenonrail-settings-chevron">›</span></button>',
    '<button class="tenonrail-settings-row" id="btn-auto-apk"><span>自动下载最新安装包</span><span id="auto-apk-state">关</span></button>',
    '<span id="check-update-rev"></span>',
  ].join('\n');
  const vueDrop = "label: '账号与安全'\n›";
  const vueHallu = "label: '播放'\nlabel: '模拟检查更新'\n›";
  const vueDead = "label: '播放'\nlabel: '自动下载最新安装包', value: '关'\ninvoke('账号与安全')\n›";
  const bridgeDead = "var ROW_TO_ID = { '账号与安全': 'btn-settings-account' }; snapshot: function () { return { userId: 0 }; }";
  const vueOk = [
    "label: '播放'",
    "label: '自动下载最新安装包'",
    "invoke('checkUpdate')",
    "snap.revision",
    ".subscribe('autoApk'",
    '›',
  ].join('\n');
  const bridgeOk = [
    "var ROW_TO_ID = { '播放': 'btn-settings-playback', '自动下载最新安装包': 'btn-auto-apk' };",
    "snapshot: function () { var revEl = document.getElementById('check-update-rev'); return { revision: revEl ? revEl.textContent : '' }; }",
  ].join('\n');
  const dropped = checkSources(old, vueDrop, bridgeOk);
  const halluc = checkSources(old, vueHallu, bridgeOk, { allowMissing: ['自动下载最新安装包'] });
  const dead = checkSources(old, vueDead, bridgeDead);
  const ok = checkSources(old, vueOk, bridgeOk);
  const lines = dropped.fails.concat(halluc.fails).concat(dead.fails);
  const pass = dropped.fails.some(function (l) { return l.indexOf('播放') >= 0 && l.indexOf('节点缺失') >= 0; })
    && halluc.fails.some(function (l) { return l.indexOf('模拟检查更新') >= 0; })
    && dead.fails.some(function (l) { return l.indexOf('桥接断链') >= 0 && l.indexOf('播放') >= 0; })
    && dead.fails.some(function (l) { return l.indexOf('状态脱节') >= 0; })
    && ok.fails.length === 0;
  const sized = measureHtml(
    '<button class="tenonrail-settings-row" id="btn-auto-apk"><span>自动下载最新安装包</span><span id="auto-apk-state">关</span></button>',
    '.tenonrail-settings-row{padding:12px 16px;font-size:16px}'
  );
  const styleMiss = styleFails(sized, '.x{font-size:16px}');
  const styleHit = styleFails(sized, '.x{padding:12px 16px;font-size:16px}');
  const styleOk = styleMiss.some(function (l) { return l.indexOf('padding') >= 0; }) && styleHit.length === 0;
  return { ok: pass && styleOk, lines: lines.concat(styleMiss), okFails: ok.fails };
}

function report(title, result) {
  const lines = result.fails.slice();
  if (!lines.length) {
    lines.push('[PASS] 节点一致 / 交互一致 / 状态一致');
  }
  console.log('[parity] ' + title);
  lines.forEach(function (l) { console.log(l); });
  return lines;
}

function argVal(args, name) {
  const hit = args.filter(function (a) { return a.indexOf(name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 1) : '';
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'measure') {
    const spec = measurePage({
      old: argVal(args, '--old'),
      sliceStart: argVal(args, '--slice-start'),
      sliceEnd: argVal(args, '--slice-end'),
      css: args.filter(function (a) { return a.indexOf('--css=') === 0; }).map(function (a) { return a.slice('--css='.length); }),
    });
    if (!spec.old) {
      console.log('[FAIL] measure 需要 --old=<老页面.php>');
      process.exit(1);
    }
    formatMeasure(spec).forEach(function (l) { console.log(l); });
    const out = argVal(args, '--out');
    if (out) {
      const abs = path.isAbsolute(out) ? out : path.join(repoRoot(), out);
      fs.writeFileSync(abs, JSON.stringify(spec, null, 2) + '\n');
      console.log('[parity] 规格已写入 ' + out);
    }
    process.exit(0);
  }
  if (args[0] === 'check') {
    const specPath = argVal(args, '--spec');
    if (!specPath) {
      console.log('[FAIL] check 需要 --spec=<measure 写出的 json>');
      process.exit(1);
    }
    const abs = path.isAbsolute(specPath) ? specPath : path.join(repoRoot(), specPath);
    const spec = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const result = checkSpec(spec, read(argVal(args, '--vue')), read(argVal(args, '--vue-css')), read(argVal(args, '--bridge')));
    report(spec.old || specPath, result);
    process.exit(result.fails.length ? 1 : 0);
  }
  if (args.indexOf('--self-test') >= 0) {
    const r = selfTest();
    console.log('[parity] self-test');
    r.lines.forEach(function (l) { console.log(l); });
    if (r.okFails.length) r.okFails.forEach(function (l) { console.log(l); });
    console.log(r.ok ? '[PASS] 反证能抓住丢行、幻觉行、死行、状态脱节' : '[FAIL] 反证没有抓住');
    process.exit(r.ok ? 0 : 1);
  }
  const liveArg = args.filter(function (a) { return a.indexOf('--live=') === 0; })[0];
  const name = liveArg ? liveArg.slice('--live='.length) : 'settings-main';
  const result = loadLive(name);
  if (!result) {
    console.log('[FAIL] 没有这组对照：' + name);
    process.exit(1);
  }
  report(name, result);
  process.exit(result.fails.length ? 1 : 0);
}

module.exports = {
  vueReadsSlot: vueReadsSlot,
  checkSources: checkSources,
  loadLive: loadLive,
  selfTest: selfTest,
  measurePage: measurePage,
  checkSpec: checkSpec,
  LIVE: LIVE,
};

if (require.main === module) main();
