'use strict';

const fs = require('fs');
const path = require('path');

function load(root) {
  const abs = path.join(root, 'regression', 'local', 'capability-items.json');
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function validate(root) {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  let raw;
  try {
    raw = load(root);
  } catch (e) {
    return { ok: false, lines: ['[FAIL] capability-items.json ' + e.message] };
  }
  const items = Array.isArray(raw.items) ? raw.items : [];
  pass('capability-items has at least one item', items.length > 0);
  const ids = {};
  items.forEach(function (it, i) {
    const id = String((it && it.id) || '');
    const label = String((it && it.label) || '');
    const probe = String((it && it.probe) || '');
    const sets = (it && it.settlements) || [];
    pass('item ' + (id || i) + ' has id label probe domains', !!id && !!label && !!probe && Array.isArray(it.domains) && it.domains.length > 0);
    if (ids[id]) {
      ok = false;
      lines.push('[FAIL] duplicate item ' + id);
    }
    ids[id] = 1;
    const sid = {};
    pass(id + ' has settlements', Array.isArray(sets) && sets.length >= 3);
    (sets || []).forEach(function (s) {
      const x = String((s && s.id) || '');
      if (!x || sid[x]) {
        ok = false;
        lines.push('[FAIL] ' + id + ' settlement ' + x);
        return;
      }
      sid[x] = 1;
      if (!String((s && s.see) || '').trim()) {
        ok = false;
        lines.push('[FAIL] ' + id + '.' + x + ' missing see');
      }
    });
    pass(
      id + ' has click overlay settle stations',
      !!(sid.click && (sid.overlay || sid.sheet) && sid.settle)
    );
    ['click', 'overlay', 'sheet', 'settle'].forEach(function (st) {
      if (!sid[st]) return;
      const row = sets.filter(function (s) { return String(s.id) === st; })[0];
      const via = String((row && row.via) || '');
      const need = st === 'settle' ? { js: 1, api: 1 } : st === 'click' ? { click: 1 } : { overlay: 1, sheet: 1 };
      pass(id + '.' + st + ' has via', !!need[via]);
    });
  });
  pass('study.extras is a capability item', !!ids['study.extras']);
  const fv = fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerView.js'), 'utf8');
  const bindX = fs.readFileSync(path.join(root, 'content', 'player-shell', 'tenonrailPlayerBindExtras.js'), 'utf8');
  const extrasJs = fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerStudyExtras.js'), 'utf8');
  pass('study.extras source has click and overlay via',
    (/via:\s*'click'/.test(fv) || /via:\s*'click'/.test(bindX))
    && (/via:\s*'overlay'/.test(fv) || /via:\s*'overlay'/.test(extrasJs)));
  return { ok: ok, lines: lines };
}

module.exports = { load, validate };
