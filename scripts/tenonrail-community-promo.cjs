#!/usr/bin/env node
'use strict';
/**
 * 社区引流工具（TenonRail 本仓专用，不进发布仓）
 *
 * 产生端正路（2026-12-18 主人令）：
 *   ① 内容白名单——只从发布仓 README 的登记章节提炼，不读自由文本、不让 agent 现编文案；
 *   ② 平台白名单——只有 community-promo-whitelist.json 登记的平台能生成；
 *   ③ 默认只生成不发布——真发布无社区登录凭据，本件生成"可直接粘贴的发布包+平台入口"，
 *      不假装自动外发（假绿）。--publish 只产出发布清单，仍需人到平台贴。
 *
 * 用法：
 *   node scripts/tenonrail-community-promo.cjs --list
 *   node scripts/tenonrail-community-promo.cjs --generate [--platform=<id>]
 *   node scripts/tenonrail-community-promo.cjs --publish=<id>      生成发布清单（不真发）
 *   node scripts/tenonrail-community-promo.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const WHITELIST = path.join(ROOT, 'regression/manifests/community-promo-whitelist.json');
const OUT = path.join(ROOT, 'docs/wip/_promo');

function loadWhitelist() {
  return JSON.parse(fs.readFileSync(WHITELIST, 'utf8'));
}
function resolveReadme(w) {
  const p = path.resolve(ROOT, w.source.readme);
  return p;
}
/** 从 README 按二级标题抽取章节正文（只认登记章节名，不认自由文本）。 */
function extractSections(w) {
  const readme = resolveReadme(w);
  if (!fs.existsSync(readme)) return { ok: false, why: 'README 不存在：' + readme };
  const doc = fs.readFileSync(readme, 'utf8');
  const lines = doc.split(/\r?\n/);
  const out = {};
  for (const [key, title] of Object.entries(w.source.sections)) {
    const start = lines.findIndex(l => l.trim() === '## ' + title);
    if (start < 0) { out[key] = { title, body: '', found: false }; continue; }
    let end = start + 1;
    while (end < lines.length && !/^## /.test(lines[end])) end++;
    const body = lines.slice(start + 1, end).join('\n').trim()
      .replace(/^---\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    out[key] = { title, body, found: true };
  }
  return { ok: true, sections: out, readme };
}
/** 生成单个平台的发布包（文案只来自白名单章节）。 */
function generateOne(w, platform, sections) {
  const parts = [];
  if (platform.lead) parts.push(platform.lead);
  for (const key of platform.sections || []) {
    const s = sections[key];
    if (s && s.found && s.body) {
      // 去掉 README 里给站内读者看的元叙述句（分享文里突兀）
      const clean = s.body.replace(/^这张表是理解鲁班锁最快的入口[^\n]*\n?/m, '').trim();
      if (clean) parts.push(clean);
    }
  }
  const body = parts.join('\n\n---\n\n');
  const pkg = {
    platform: platform.id,
    name: platform.name,
    title: platform.titleTemplate,
    tags: platform.tags || [],
    entryUrl: platform.url,
    style: platform.style,
    repoUrl: w.source.repoUrl,
    sectionsUsed: (platform.sections || []).filter(k => sections[k] && sections[k].found),
    body,
    note: '文案由 README 登记章节生成；发布需人工到平台入口粘贴，本工具不自动外发（无社区登录凭据）。'
  };
  return pkg;
}
function generate(w, onlyId) {
  const ex = extractSections(w);
  if (!ex.ok) return { ok: false, why: ex.why };
  const targets = onlyId ? w.platforms.filter(p => p.id === onlyId) : w.platforms;
  if (!targets.length) return { ok: false, why: '平台不在白名单：' + onlyId };
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const made = [];
  for (const p of targets) {
    const pkg = generateOne(w, p, ex.sections);
    const file = path.join(OUT, p.id + '.md');
    const text = '# ' + pkg.title + '\n\n' + (pkg.tags.length ? '标签：' + pkg.tags.join(', ') + '\n\n' : '')
      + pkg.body + '\n\n---\n\n仓库：' + pkg.repoUrl + '\n发布入口：' + pkg.entryUrl + '\n\n> ' + pkg.note + '\n';
    fs.writeFileSync(file, text, 'utf8');
    made.push({ id: p.id, file, bytes: Buffer.byteLength(text, 'utf8') });
  }
  return { ok: true, generated: made, sectionsFound: Object.entries(ex.sections).filter(([, s]) => s.found).map(([k]) => k) };
}
function publishManifest(w, id) {
  const p = w.platforms.find(x => x.id === id);
  if (!p) return { ok: false, why: '平台不在白名单：' + id };
  const ex = extractSections(w);
  if (!ex.ok) return ex;
  const pkg = generateOne(w, p, ex.sections);
  return { ok: true, autoPublish: false, why: '本工具无社区登录凭据，不自动外发；以下为发布清单，需人工粘贴',
    platform: p.id, entryUrl: p.url, title: p.title, tags: pkg.tags,
    draftFile: path.join(OUT, p.id + '.md'), needsHuman: true };
}
function selfCheck() {
  const checks = [];
  const ck = (n, ok) => checks.push([n, !!ok]);
  const w = loadWhitelist();
  ck('白名单能加载且平台有登记', w.platforms.length >= 3 && w.platforms.every(p => p.id && p.url));
  ck('内容来源钉死README登记章节', Object.keys(w.source.sections).length >= 3 && !!w.source.readme);
  ck('未知平台被拒', !w.platforms.some(p => p.id === '__evil__') && generate(w, '__evil__').ok === false);
  const ex = extractSections(w);
  ck('章节能从README抽取(非假绿)', ex.ok && ex.sections.why && ex.sections.why.found && ex.sections.why.body.length > 50);
  const jike = w.platforms.find(p => p.id === 'jike');
  ck('短帖平台只取一句定位(章节为空)', jike && (!jike.sections || jike.sections.length === 0));
  ck('发布不自动外发(诚实边界)', publishManifest(w, 'juejin').autoPublish === false);
  ck('短帖lead生成正文(非空)', (function () {
    const jk = w.platforms.find(p => p.id === 'jike');
    const pkg = generateOne(w, jk, ex.sections);
    return !!jk.lead && pkg.body.indexOf('越权写入') >= 0;
  })());
  ck('分享文过滤README元叙述句', (function () {
    const v2 = w.platforms.find(p => p.id === 'v2ex');
    const pkg = generateOne(w, v2, ex.sections);
    return pkg.body.indexOf('这张表是理解鲁班锁最快的入口') < 0;
  })());
  // 变异自证：README 改路径后抽取必失败（钉数据链，不钉实现）
  const badW = JSON.parse(JSON.stringify(w)); badW.source.readme = '../__nonexistent__.md';
  ck('变异:README不存在则抽取失败', extractSections(badW).ok === false);
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[社区引流工具] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const w = loadWhitelist();
  if (argv.includes('--list')) {
    console.log('=== 白名单平台 ===');
    w.platforms.forEach(p => console.log('  ' + p.id + ' — ' + p.name + '（' + p.url + '）'));
    return;
  }
  const pub = argv.find(a => a.startsWith('--publish='));
  if (pub) {
    const r = publishManifest(w, pub.slice('--publish='.length));
    console.log(JSON.stringify(r, null, 2));
    if (!r.ok) process.exitCode = 1;
    return;
  }
  if (argv.includes('--generate')) {
    const only = argv.find(a => a.startsWith('--platform='));
    const r = generate(w, only ? only.slice('--platform='.length) : null);
    console.log(JSON.stringify(r, null, 2));
    if (!r.ok) process.exitCode = 1;
    return;
  }
  console.log('用法：--list | --generate [--platform=<id>] | --publish=<id> | --self-check');
}
if (require.main === module) main();
module.exports = { loadWhitelist, extractSections, generate, publishManifest, selfCheck };
