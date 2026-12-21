'use strict';

/**
 * 人未点名两端不同：网页与 App 同一套视觉。
 * 有 cssScope 的面：该选择器下尺寸/颜色/位置/样式声明必须有 pair，两端原文都在，缺一红。
 * 行为面：pairs.kind=behavior。新双枝视觉文件未入表 → 红。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const KINDS = ['size', 'color', 'position', 'style', 'behavior'];
const SKIP_PROP = {
  display: 1,
  flex: 1,
  'flex-direction': 1,
  'flex-wrap': 1,
  'flex-shrink': 1,
  'flex-grow': 1,
  order: 1,
  overflow: 1,
  'text-overflow': 1,
  'white-space': 1,
  'box-sizing': 1,
  'min-height': 1,
  'min-width': 1,
  visibility: 1,
  'z-index': 1,
  'grid-template-columns': 1,
  'grid-template-areas': 1,
  'grid-area': 1,
  'align-items': 1,
  'grid-column': 1
};
const SKIP_VAL = {
  auto: 1,
  contents: 1,
  none: 1,
  flex: 1,
  grid: 1,
  block: 1,
  '0': 1,
  '100%': 1,
  '400': 1,
  transparent: 1
};

function read(rel) {
  const base = rel.startsWith('.cursor/') ? require('../lib/product-root.cjs')(repoRoot()) : baseFor(repoRoot(),rel);
  const abs = path.join(base, rel.replace(/\//g,path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function loadSpec() {
  return JSON.parse(read('regression/local/visual-same-spec.json'));
}

function listed(spec) {
  const web = {};
  const app = {};
  (spec.surfaces || []).forEach(function (s) {
    (s.webFiles || []).forEach(function (f) { web[f.replace(/\\/g, '/')] = s.id; });
    (s.appFiles || []).forEach(function (f) { app[f.replace(/\\/g, '/')] = s.id; });
  });
  return { web: web, app: app };
}

function kindOfProp(prop) {
  if (/^(font-size|width|height|max-width|max-height|padding|padding-|margin|margin-|gap|line-height|--fp-)/.test(prop)) {
    return 'size';
  }
  if (/^(color|background)$/.test(prop)) return 'color';
  if (/^(top|bottom|left|right|transform|justify-content|text-align|margin-top|margin-bottom|padding-top)$/.test(prop)) {
    return 'position';
  }
  if (/^(font-weight|border|border-radius)$/.test(prop)) return 'style';
  if (/^(visibility)$/.test(prop)) return 'behavior';
  return 'style';
}

function stripCssComments(src) {
  return String(src || '').replace(/\/\*[\s\S]*?\*\//g, '');
}

function visualDecls(css, scope) {
  const out = [];
  const text = stripCssComments(css);
  const re = /([^{]+)\{([^}]+)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const sel = m[1].replace(/\s+/g, ' ').trim();
    if (sel.indexOf(scope) < 0) continue;
    String(m[2] || '').split(';').forEach(function (raw) {
      const line = raw.trim();
      if (!line) return;
      const i = line.indexOf(':');
      if (i < 1) return;
      const prop = line.slice(0, i).trim().toLowerCase();
      const val = line.slice(i + 1).trim();
      if (SKIP_PROP[prop]) return;
      if (SKIP_VAL[val]) return;
      if (/^var\(/.test(val) && prop === 'background') return;
      out.push({ prop: prop, val: val, kind: kindOfProp(prop), text: prop + ': ' + val, sel: sel });
    });
  }
  return out;
}

function covered(decl, pairs) {
  const t = decl.text;
  const v = decl.val;
  let i;
  for (i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const w = String(p.web || '');
    if (!w) continue;
    if (t.indexOf(w) >= 0 || w.indexOf(v) >= 0 || v.indexOf(w) >= 0) return p;
  }
  return null;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const spec = loadSpec();
  pass('visual-same-spec.json 有 surfaces', Array.isArray(spec.surfaces) && spec.surfaces.length > 0);
  const map = listed(spec);
  const bound = require('../lib/project-cases.cjs').productCases('visual-same-spec');
  if (bound) {
  const root = require('../lib/product-root.cjs')(repoRoot());

  (spec.scanWeb || []).forEach(function (rel) {
    const n = rel.replace(/\\/g, '/');
    pass('网页视觉已入对照表 ' + n, !!map.web[n] && fs.existsSync(path.join(root, n.replace(/\//g, path.sep))));
  });

  const javaDir = path.join(baseFor(root, (spec.scanApp || '').replace(/\//g, path.sep)), (spec.scanApp || '').replace(/\//g, path.sep));
  const appRe = new RegExp(spec.scanAppRe || 'Chrome');
  if (fs.existsSync(javaDir)) {
    fs.readdirSync(javaDir).forEach(function (f) {
      if (!appRe.test(f)) return;
      const rel = ('mobile/android/app/src/main/java/com/your-project/app/' + f).replace(/\\/g, '/');
      pass('App 视觉已入对照表 ' + f, !!map.app[rel]);
    });
  }

  (spec.surfaces || []).forEach(function (s) {
    const webBlob = (s.webFiles || []).map(read).join('\n');
    const appBlob = (s.appFiles || []).map(read).join('\n');
    if (s.indexOnly) {
      pass(s.id + ' 只登记文件', true);
      return;
    }
    pass(s.id + ' 有对照 pairs', Array.isArray(s.pairs) && s.pairs.length > 0);
    const kinds = {};
    (s.pairs || []).forEach(function (p) {
      const k = String(p.kind || '');
      pass(s.id + ' ' + p.name + ' 有 kind', KINDS.indexOf(k) >= 0);
      kinds[k] = 1;
      const w = webBlob.indexOf(p.web) >= 0;
      const a = p.appRe ? new RegExp(p.appRe).test(appBlob) : appBlob.indexOf(p.app) >= 0;
      pass(s.id + ' ' + p.name + ' 网页「' + p.web + '」', w);
      pass(s.id + ' ' + p.name + ' App「' + (p.appRe || p.app) + '」', a);
      if (w !== a) {
        pass(s.id + ' ' + p.name + ' 两端同一套（禁止只改一枝）', false);
      }
    });
    if (s.cssScope) {
      ['size', 'color', 'position', 'style'].forEach(function (k) {
        pass(s.id + ' 须有 ' + k, !!kinds[k]);
      });
      const cssFiles = (s.webFiles || []).filter(function (f) { return /\.css$/i.test(f); });
      const css = cssFiles.map(read).join('\n');
      const decls = visualDecls(css, s.cssScope);
      pass(s.id + ' cssScope 有视觉声明', decls.length > 0);
      decls.forEach(function (d) {
        const hit = covered(d, s.pairs || []);
        pass(s.id + ' 拦 ' + d.kind + ' 「' + d.text + '」', !!hit);
      });
    }
    if (s.behavior) {
      pass(s.id + ' 行为 pairs', !!kinds.behavior);
    }
  });

  } else {
    pass('网页和应用清单均已登记',Object.keys(map.web).length>0 && Object.keys(map.app).length>0);
    pass('空项目仍核验每组对照的字段',spec.surfaces.every(s=>s.indexOnly || (s.pairs?.length && s.pairs.every(p=>KINDS.includes(p.kind)))));
    lines.push('[INFO] 未登记对应产品，网页及应用文件对照不适用');
  }
  const planGate = read('scripts/tenonrail-plan-gate.cjs');
  pass('方案闸锁视觉本轮不改', /人未点名两端不同，禁止用「本轮不改」给视觉另立一套/.test(planGate));
  pass('方案闸全方案同一套视觉规格', /同一套视觉规格\|两端同一视觉/.test(planGate) && /STRICT_MUST/.test(planGate));
  pass('方案闸非枝特性则行为同一套', /非枝特性/.test(planGate) && /行为同一套/.test(planGate));
  pass('枝特性不入对照', Array.isArray(spec.inherent) && spec.inherent.length >= 3);
  pass('闸须 cssScope 穷尽声明', /cssScope/.test(read('regression/local/visual-same-spec.cjs')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/visual-same-spec', run };
