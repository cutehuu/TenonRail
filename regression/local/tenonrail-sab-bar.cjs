'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * ㉒ 贴底 --tenonrail-sab：regression:local 红则 ota-only / deploy:fast 停（qa_local）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const CSS_DIR = 'content/css';

/** 库存贴底未垫高：新选择器不许往这里加；垫高后删行。 */
const ALLOW_NO_SAB = new Set([
  '.moment-detail-page .bottom-input-bar',
  '.moment-detail-page .bottom-login-prompt',
  '.moment-detail-page .share-panel',
  '.full-comment-overlay',
]);

function stripComments(src) {
  return String(src || '').replace(/\/\*[\s\S]*?\*\//g, '');
}

function normSel(sel) {
  return String(sel || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .trim();
}

function walkRules(css, onRule) {
  let i = 0;
  const n = css.length;
  while (i < n) {
    const brace = css.indexOf('{', i);
    if (brace < 0) break;
    const sel = css.slice(i, brace).trim();
    let depth = 1;
    let j = brace + 1;
    while (j < n && depth > 0) {
      const ch = css[j];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      j += 1;
    }
    const body = css.slice(brace + 1, j - 1);
    if (sel.startsWith('@')) walkRules(body, onRule);
    else if (sel) onRule(sel, body);
    i = j;
  }
}

function isFullscreen(body) {
  return /inset\s*:\s*0\b/.test(body) || (/top\s*:\s*0\b/.test(body) && /bottom\s*:\s*0\b/.test(body));
}

function isDockedBar(body) {
  if (!/position\s*:\s*fixed\b/.test(body)) return false;
  if (!/bottom\s*:\s*0\b/.test(body)) return false;
  if (/bottom\s*:\s*calc\(/.test(body)) return false;
  if (!/left\s*:\s*0\b/.test(body) || !/right\s*:\s*0\b/.test(body)) return false;
  if (isFullscreen(body)) return false;
  return true;
}

function hasSab(body) {
  return /--tenonrail-sab\b/.test(body) || /--fp-sab\b/.test(body);
}

function listCss(root) {
  const dir = path.join(baseFor(root, CSS_DIR), CSS_DIR);
  return fs.readdirSync(dir)
    .filter((n) => n.endsWith('.css'))
    .map((n) => path.join(CSS_DIR, n).replace(/\\/g, '/'));
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const app = fs.readFileSync(path.join(baseFor(root, 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  pass('bottom-nav padding-bottom --tenonrail-sab', /\.bottom-nav[\s\S]{0,280}padding-bottom: var\(--tenonrail-sab\)/.test(app));
  pass(
    'tenonrail-vip-buy-bar padding includes --tenonrail-sab',
    /\.tenonrail-vip-buy-bar[\s\S]{0,220}padding: 8px 16px calc\(8px \+ var\(--tenonrail-sab\)\)/.test(app)
  );

  const ship = fs.readFileSync(path.join(root, 'scripts/ship-native-app.cjs'), 'utf8');
  const orch = fs.readFileSync(path.join(root, 'scripts/deploy-orchestrator.cjs'), 'utf8');
  /* 2026-11-25（发版链改走 ship 轨入口后）：这条原来钉「船坞直调 regression/run.cjs local」，
     现已改成 clean 的 ship 轨入口（--only-rail=ship），语义仍是「打包前先跑回归」，按入口跟改，
     不许退回整包（整包会把 machine/hygiene 轨也拉进打包门）。 */
  pass('deploy:fast runs regression first（ship 轨入口）',
    /tenonrail-ci-clean-smoke\.cjs', '--tree=\.', '--only-rail=ship'/.test(ship)
    && !/regression\/run\.cjs',\s*'local'/.test(ship));
  /* 2026-11-12：允许链首多一步 preflight（自动收口），但顺序语义不变：五检在质检前。 */
  pass("ota-only ship_ready then qa_local", /ota_fast: \[(?:'preflight', )?'ship_ready', 'qa_local'/.test(orch));
  const runner = fs.readFileSync(path.join(root, 'regression/lib/suite-runner.cjs'), 'utf8');
  // 记齐：套件 FAIL 后继续跑，末尾 FAIL list；禁止首个 FAIL 就 break 丢后面红点
  pass(
    'suite fail keeps going',
    /suite FAIL:/.test(runner)
      && /FAIL list/.test(runner)
      && !/stop: .+ suite\(s\) not run/.test(runner)
      && !/suite FAIL:[\s\S]{0,220}break;/.test(runner)
  );

  for (const rel of listCss(root)) {
    const raw = fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
    walkRules(stripComments(raw), (sel, body) => {
      if (!isDockedBar(body) || hasSab(body)) return;
      const parts = sel.split(',').map(normSel);
      for (const part of parts) {
        if (ALLOW_NO_SAB.has(part)) continue;
        ok = false;
        lines.push('[FAIL] ' + rel + ' docked bar without --tenonrail-sab: ' + part);
      }
    });
  }

  if (ok) lines.push('[OK] content/css docked bars use --tenonrail-sab (or listed inventory)');
  return { ok, lines };
}

module.exports = { name: 'local/tenonrail-sab-bar', run };
