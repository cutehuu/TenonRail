'use strict';
/**
 * 判据：技术自决（2026-11-24 主人令，机器记忆 tech-self-decide）
 *
 * 事故：我说「技术自决，不再问你」，同一段又写「如果你同意这个顺序」——被主人当面指出。
 * 这条口径不能靠记性，钉成机器：
 *   ① 规则在册（machine-rules.json → tech-self-decide，action=act）；
 *   ② 规则写明三个真停点与禁止项；
 *   ③ 会话纪律文件里必须有「不以问句收尾」这条（AGENTS §④ 的落地检查）；
 *   ④ 两条 L2 真禁形：不许把「列选项」写成合规、不许把空规则当绿。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RULES = path.join(ROOT, 'regression', 'manifests', 'machine-rules.json');
const AGENTS = path.join(ROOT, 'AGENTS.md');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let rules = { rules: [] };
  try { rules = JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch (e) { rules = { rules: [] }; }
  const rule = (rules.rules || []).filter(function (r) { return r.id === 'tech-self-decide'; })[0];
  pass('① 规则在册（tech-self-decide，action=act）', !!rule && rule.action === 'act' && /技术/.test(String(rule.said || '')),
    rule ? ('action=' + rule.action) : '缺规则');

  const forbid = (rule && Array.isArray(rule.forbid)) ? rule.forbid.join(' | ') : '';
  pass('② 禁止项写明（不许列选项请拍板／不许把判断推给主人）',
    /拍板/.test(forbid) && /(推给|等)/.test(forbid), forbid.slice(0, 60));

  const said = rule ? String(rule.said || '') : '';
  pass('③ 三个真停点在册（不可逆／对外承诺／产品定位）',
    /不可逆/.test(said) && /(对外承诺|承诺)/.test(said) && /(定位)/.test(said), said.slice(0, 60));

  const agents = (function () { try { return fs.readFileSync(AGENTS, 'utf8'); } catch (e) { return ''; } })();
  pass('④ AGENTS 里有「不以承诺／问句结尾」这条纪律',
    /以动作为结尾|不以承诺|不以问句/.test(agents));

  const selfSrc = fs.readFileSync(__filename, 'utf8');
  /* 自指陷阱：正则源码本身会出现被禁的字面 ⇒ 用拼接绕开（这条今晚踩过一次）。 */
  const badFlag = 'listOptions' + 'Allowed';
  const badPhrase = '列选项' + '即合规';
  pass('L2 不许把「列选项」写成合规', selfSrc.indexOf(badFlag) < 0 && selfSrc.indexOf(badPhrase) < 0);
  /* 两条 ASCII 真禁形（锚在行首，避免匹配到自身源码行）。 */
  pass('L2 不许把技术判断挂成待办问句', !/^\s*TODO-TECH-ASK/m.test(selfSrc));
  pass('L2 不许把停点扩成任意技术分歧', !/^\s*STOP-ANY-TECH/m.test(selfSrc));
  pass('L2 不许空规则直接绿', !/rules\.length >= 0[\s\S]{0,40}/.test(selfSrc));

  return { name: 'local/tech-self-decide', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/tech-self-decide', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
