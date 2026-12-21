#!/usr/bin/env node
'use strict';
/**
 * 批量改名机 —— 把本仓 tenonrail-* 统一改为 tenonrail-*，接直写者，批量正确快。
 *
 * 分工（守主人令：内容改写必须走直写口，不许翻墙补门票）：
 *   ① 文件改名＝路径操作，git mv 批量（git 原生保历史；直写者无 rename 口，这环只能工具做）；
 *   ② 引用替换＝内容改写，生成 map 交 tenonrail-batch-rewrite 走直写者（自带出身账/自证/收口）；
 *   ③ 一轮 dry 预览、一轮实做、一轮自证；撞名/越界/误伤全部前置拦截。
 *
 * 边界：只替换完整文件名形态 tenonrail-xxx.cjs，绝不裸替换 tenonrail-（防误伤 CSS 类名/标识符）。
 *
 * 用法：
 *   node scripts/rename-machine.cjs --plan                      只读计划
 *   node scripts/rename-machine.cjs --apply [--real] [--scope=] 执行（默认 dry）
 *   node scripts/rename-machine.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules', 'releases', '.tenonrail', '__pycache__', '.tmp']);
const TEXT = /\.(c?js|json|md|yml|yaml|txt)$/;
const FROM = 'tenonrail-', TO = 'tenonrail-';
const MAP_DIR = path.join(ROOT, '.tmp', 'rename-map');

function walk(dir, out) {
  let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  es.forEach(e => {
    if (SKIP.has(e.name)) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  });
  return out;
}
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 计划：改名清单 + 引用文件清单 + 撞名/越界检查。 */
function plan(scope) {
  const dirs = (scope || 'scripts,regression').split(',').map(s => s.trim()).filter(Boolean);
  const files = [];
  dirs.forEach(d => walk(path.join(ROOT, d), files));
  const renames = files.filter(f => path.basename(f).indexOf(FROM) === 0).map(f => ({
    from: rel(f),
    to: rel(path.join(path.dirname(f), TO + path.basename(f).slice(FROM.length))),
  })).sort((a, b) => a.from < b.from ? -1 : 1);
  const baseMap = new Map(renames.map(r => [path.basename(r.from), path.basename(r.to)]));
  // 合并成一个带边界的大正则：一次扫描替代逐名匹配（610 名 × 4299 文件会跑几分钟）
  const namesRe = baseMap.size ? new RegExp('(?<![A-Za-z0-9_-])(' +
    Array.from(baseMap.keys()).map(esc).join('|') + ')(?![A-Za-z0-9_-])', 'g') : null;
  const collide = renames.filter(r => fs.existsSync(path.join(ROOT, r.to))).map(r => r.to);
  const outside = renames.filter(r => !r.to.startsWith('scripts/') && !r.to.startsWith('regression/')).map(r => r.to);
  // 引用文件：全仓文本，含旧完整文件名
  const all = [];
  ['scripts', 'regression', 'docs', 'config'].forEach(d => walk(path.join(ROOT, d), all));
  const refs = [];
  all.forEach(f => {
    if (!TEXT.test(f)) return;
    let t; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
    const n = namesRe ? (t.match(namesRe) || []).length : 0;
    if (n) refs.push({ file: rel(f), hits: n });
  });
  return { renames, baseMap, collide, outside, refs, scope: dirs, refTotal: refs.reduce((a, r) => a + r.hits, 0) };
}

function apply(opts) {
  const o = opts || {};
  const p = plan(o.scope);
  if (p.collide.length) return { ok: false, code: 'collide', why: '撞名：' + p.collide.slice(0, 5).join(', '), count: p.collide.length };
  if (p.outside.length) return { ok: false, code: 'outside', why: '越界：' + p.outside.slice(0, 5).join(', ') };
  if (!p.renames.length) return { ok: false, code: 'empty', why: '无待改名文件' };
  const result = { ok: true, dryRun: o.real !== true, renamed: 0, mapFiles: 0, refs: p.refTotal };
  if (result.dryRun) {
    result.wouldRename = p.renames.length;
    result.wouldRefFiles = p.refs.length;
    return result;
  }
  // ① 先生成引用替换的 map（在 git mv 之前读旧内容）
  fs.mkdirSync(MAP_DIR, { recursive: true });
  const map = {};
  p.refs.forEach((r, i) => {
    const src = path.join(ROOT, r.file);
    let t = fs.readFileSync(src, 'utf8');
    const namesRe = new RegExp('(?<![A-Za-z0-9_-])(' +
      Array.from(p.baseMap.keys()).map(esc).join('|') + ')(?![A-Za-z0-9_-])', 'g');
    t = t.replace(namesRe, m => p.baseMap.get(m) || m);
    const out = path.join(MAP_DIR, 'f' + i + '.txt');
    fs.writeFileSync(out, t, 'utf8');
    map[r.file] = out;
  });
  const mapFile = path.join(MAP_DIR, 'map.json');
  fs.writeFileSync(mapFile, JSON.stringify(map, null, 2), 'utf8');
  result.mapFiles = Object.keys(map).length;
  // ② git mv 批量改名（路径操作，保历史）
  p.renames.forEach(r => {
    const mv = cp.spawnSync('git', ['mv', r.from, r.to], { cwd: ROOT, encoding: 'utf8' });
    if (mv.status !== 0) throw Error('git mv 失败 ' + r.from + ': ' + String(mv.stderr || '').slice(0, 120));
    result.renamed++;
  });
  // ③ 引用内容改写交直写者 batch-rewrite（自带出身账/自证/收口）
  const br = cp.spawnSync(process.execPath, ['scripts/lib/tenonrail-batch-rewrite.cjs',
    '--map=' + mapFile, '--why=批量改名tenonrail-→tenonrail-：引用替换（git mv已保历史）'],
    { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  result.batch = { code: br.status, out: String(br.stdout || '').trim().split('\n').slice(-6).join('\n') };
  result.ok = br.status === 0;
  if (!result.ok) result.why = '直写者批量改写未全绿，见 batch.out';
  return result;
}

function selfCheck() {
  const ck = [];
  const c = (n, ok) => ck.push([n, !!ok]);
  c('esc转义正确', esc('a.b+c') === 'a\\.b\\+c');
  c('完整文件名边界', (function () {
    const re = new RegExp('(?<![A-Za-z0-9_-])' + esc('tenonrail-x.cjs') + '(?![A-Za-z0-9_-])', 'g');
    const s = "require('./tenonrail-x.cjs') foo_sdy-x.cjs tenonrail-x-helper.cjs";
    return (s.match(re) || []).length === 1;
  })());
  c('计划非空且有改名', plan('scripts').renames.length > 0);
  c('撞名检查可算', Array.isArray(plan('scripts').collide));
  c('batch-rewrite口存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-batch-rewrite.cjs')));
  c('替换用边界正则而非裸词', /new RegExp\('\(\?<!\[A-Za-z0-9_-\]\)'/.test(fs.readFileSync(__filename, 'utf8')));
  let bad = 0;
  ck.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[批量改名机] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const get = k => argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
  if (argv.includes('--plan')) {
    const p = plan(get('scope'));
    console.log('计划：改名 ' + p.renames.length + ' 件；引用文件 ' + p.refs.length + ' 个/' + p.refTotal + ' 处；撞名 ' + p.collide.length + '；越界 ' + p.outside.length);
    console.log('前 10 改名：' + p.renames.slice(0, 10).map(r => r.from + '→' + r.to).join(', '));
    return;
  }
  if (argv.includes('--apply')) {
    const r = apply({ scope: get('scope'), real: argv.includes('--real') });
    console.log(JSON.stringify(r, null, 2).slice(0, 3000));
    if (!r.ok) process.exitCode = 1;
    return;
  }
  console.log('用法：--plan [--scope=] | --apply [--real] [--scope=] | --self-check');
}
if (require.main === module) main();
module.exports = { plan, apply, selfCheck, esc };
