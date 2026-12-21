#!/usr/bin/env node
/* 鲁班锁开机（tenonrail-lock-boot）
 *
 * 2026-12-08：这一天没有一次"开机"。我在裸跑——没有会话态、没有地图、没有第一句确认，
 * 于是靠猜旗标、自己写脚本、门外搬目录，绕了 9 次路（门内 2 次全被拦，门外 7 次无人管）。
 *
 * 开机要给的不是"零件清单"（枚举必然漏且会过期），而是：
 *   ① 就绪语（第一条回复必须以它开头）
 *   ② 一个总入口：所有能力都在册，一按就看见全部
 *   ③ 三条纪律：动作走意图 / 诊断走审查 / 写脚本走造零件
 *
 * 认法：按目录，但以注册表为准——cwd（或 --dir=）落在 registry 里
 * 某个 takenOver=true 项目的 projectHome 下 ⇒ 开机；否则明说未接管，不展开任何指令。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const writerLib = require('./lib/tenonrail-writer.cjs');

const ROOT = path.resolve(__dirname, '..');

/* 2026-12-08（拆耦合第一步）：账本路径可由 TENONRAIL_PROJECTS_FILE 或 opts.registry 指定。
   插件与异地安装时，机器不再假设自己活在 TenonRail 仓里。 */
function registryFile(opts) {
  const o = opts || {};
  const p = o.registry || process.env.TENONRAIL_PROJECTS_FILE || '';
  return p ? path.resolve(String(p)) : path.join(ROOT, 'config/projects/registry.json');
}

/** 读账本：不存在就返回 {missing:true}，让调用方能分开报错。 */
function readRegistry(opts) {
  const f = registryFile(opts);
  if (!fs.existsSync(f)) return { missing: true, file: f, projects: [] };
  try {
    const config = path.join(__dirname, 'lib', 'tenonrail-project-config.cjs');
    if (fs.existsSync(config)) {
      return { missing: false, file: f, projects: require(config).registry(f).projects };
    }
    // 薄壳只带开机、接管和写者依赖，不能要求另装机器仓。
    const parent = path.dirname(f);
    const station = path.basename(parent) === 'projects' && path.basename(path.dirname(parent)) === 'config'
      ? path.resolve(parent, '..', '..') : parent;
    const { projects } = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!Array.isArray(projects)) throw Error('登记表缺 projects 数组');
    for (const p of projects) {
      const home = p?.projectHome;
      if (typeof home !== 'string' || !home || path.isAbsolute(home)) continue;
      if (/^[A-Za-z]:|^[\\/]/.test(home) || home.split(/[\\/]/).includes('..'))
        throw Error('相对项目根须位于登记站内：' + home);
      p.projectHome = path.resolve(station, home);
    }
    return { missing: false, file: f, projects };
  }
  catch (e) { return { missing: false, file: f, projects: [], bad: String(e.message || e) }; }
}
const STATION = process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer';
const STATE_FILE = path.join(STATION, 'work-temp', 'lock-state.json');
const READY_LINE = '主人，鲁班锁已就绪，现在遵从您的指令开始执行任务。';

function norm(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }
function readJson(rel, dflt) { try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (e) { return dflt; } }

function detect(dir, opts) {
  if (typeof dir !== 'string' || !dir.trim()) return null;
  const want = norm(path.resolve(dir));
  const reg = readRegistry(opts);
  const list = (reg.projects || []).filter(function (x) { return x && x.takenOver === true && x.projectHome; });
  for (const p of list) {
    const home = norm(p.projectHome);
    if (want === home || want.indexOf(home + '/') === 0) return p;
  }
  return null;
}

/** 能力总入口：一个命令看全部；再给册子里的三个总数（不枚举）。 */
function capability() {
  const parts = readJson('regression/manifests/arch-parts.json', { parts: [] }).parts || [];
  const tools = readJson('regression/manifests/tenonrail-tools.json', { tools: {} }).tools || {};
  const intents = readJson('regression/manifests/console-intents.json', { intents: [] }).intents || [];
  return {
    entry: 'node scripts/tenonrail-part-catalog.cjs --list',
    lookup: 'node scripts/tenonrail-part-catalog.cjs --match=<词>',
    counts: { parts: parts.length, tools: Object.keys(tools).length, intents: intents.length },
    discipline: [
      '动作走中控意图（意图 + 槽位），不猜旗标、不自己写脚本替代既有机器',
      '诊断走「审查」：tenonrail-audit-machine --machine=<宿主> / --all',
      '写新脚本走「造零件」：先 tenonrail-part-catalog --match=<词> 查册复用',
      '查无则如实说查无，不造词、不猜入口',
      /* 2026-12-09 产生端灌输：新窗口一睁眼就见写稿格式契约，不等人查手册。
         12-09 事故：agent 排完障带"根因已印证…仅写稿不落刀"喂 --ask，同时含"根因"+"写稿"
         触发 needRootCause，写稿机只回指路不起稿；agent 没读懂指路反而出去查内部件拆了黑箱。 */
      '写稿走「写稿」意图喂 --ask：症状+根因(path:line)+修法+产品路径四样一次给全；根因已查到就写"根因已印证/已确认：…"，别在同一段再写"写稿"二字（会触发查根因指路不起稿）；其余内部件全黑箱',
      /* 2026-12-09 主人令：说"教训"二字＝立即做机器能力改造，不许只写一句记忆了事。
         记忆馆写入口 signalOf 对带"教训"的信号打 force/zone:red，进化机据此强制进改造通道；
         agent 本轮必须真的改机器件（零件/判据/闸/脚本）并自证，只写记忆等于没说。 */
      '不许空口说教训：一说"教训"就当场把那条教训做成机器能力改造（改零件/判据/闸/脚本+自证），只写记忆等于没说；记忆馆已对"教训"信号打 force 强制改造标记',
    ],
  };
}

function boot(dir, opts) {
  /* 2026-12-08：boot 自己读一次账本，才能区分「账本缺失」与「未被接管」。 */
  const reg = readRegistry(opts);
  const o = opts || {};
  /* 2026-12-09 修（权威源）：detect 内部也读账本，opts 必须透传，否则异地安装时
     boot 读新账、detect 读 machines/config 旧账，同一进程两本账，误报未接管。
     昨天只修了 bundle/skill/已装三处副本，publish 一跑把旧版铺回所有产物——
     根在仓内权威源没修，这次从源头修。 */
  const proj = detect(dir, opts);
  if (!proj) {
    return {
      ok: false, code: 'not-taken-over',
      why: reg.missing
        ? '账本不存在，无法判断是否接管：' + String(reg.file)
        : '本目录未被鲁班锁接管：' + String(dir),
      next: '若这是项目目录，先在 config/projects/registry.json 登记 projectHome 且 takenOver=true；否则不要在此动手。',
    };
  }
  const state = { at: new Date().toISOString(), project: proj.project, projectHome: proj.projectHome, stateId: crypto.randomUUID(), dir: String(dir) };
  let stateWritten = false;
  if (!o.dryRun) {
    try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8'); stateWritten = true; } catch (e) { stateWritten = false; }
  }
  /* 2026-12-09 主人令：开机就确认写者身份通道，不是等写失败再切。
     真正起一次写者子进程（经启动器跑 tenonrail-console --writer-probe）；dry-run 只报静态可用性。 */
  const probeOn = o.probe !== false && String(process.env.TENONRAIL_BOOT_WRITER_PROBE || '') !== '0' && !o.dryRun;
  const writer = probeOn
    ? writerLib.probe({ timeoutMs: o.writerTimeoutMs || 20000 })
    : {
      available: writerLib.launcherAvailable() && writerLib.credentialAvailable(),
      probed: false,
      why: writerLib.launcherAvailable()
        ? (writerLib.credentialAvailable() ? '静态检查通过（未实跑探针）' : '写者凭据不在：' + writerLib.CREDENTIAL)
        : '启动器不在：' + writerLib.LAUNCHER,
    };
  writer.probed = !!writer.probed || probeOn;
  writer.current = process.env.USERNAME || '';
  // The thin skill also ships this file. Its registry can point to the full machine installation.
  const adapter = o.dryRun ? undefined : [ROOT, path.resolve(path.dirname(reg.file), '../..')]
    .map(root => path.join(root, 'adapters', 'tenonrail-codex-hooks.cjs')).find(file => fs.existsSync(file));
  const codexHooks = adapter ? require(adapter).register(proj.projectHome, { registry: reg.file }) : undefined;
  const grokFile = o.dryRun ? undefined : [ROOT, path.resolve(path.dirname(reg.file), '../..')]
    .map(root => path.join(root, 'scripts', 'lib', 'tenonrail-grok-build.cjs')).find(file => fs.existsSync(file));
  const grokHooks = grokFile ? require(grokFile).register(proj.projectHome, { registry: reg.file }) : undefined;
  return {
    ok: true, project: proj.project, projectHome: proj.projectHome, stateId: state.stateId,
    readyLine: READY_LINE, capability: capability(), writer: writer,
    stateFile: STATE_FILE, stateWritten: stateWritten, codexHooks, grokHooks,
  };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ n: n, ok: !!ok }); }
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-boot-'));
  try {
    const reg = readRegistry();
    const first = (reg.projects || []).filter(function (x) { return x && x.takenOver === true; })[0];
    ck('注册表里至少有一个已接管项目', !!first);
    if (first) {
      const r1 = boot(first.projectHome, { dryRun: true });
      ck('项目根目录开机', r1.ok === true && r1.project === first.project);
      const r2 = boot(path.join(first.projectHome, 'content'), { dryRun: true });
      ck('项目子目录也能开机（按注册表认，不按目录名猜）', r2.ok === true);
      ck('开机必带就绪语', String(r1.readyLine).indexOf('鲁班锁已就绪') >= 0);
      ck('开机给的是总入口而不是零件清单', typeof r1.capability.entry === 'string' && r1.capability.entry.indexOf('--list') >= 0);
      ck('总入口不给死数（只报三类计数）', ['parts', 'tools', 'intents'].every(function (k) { return typeof r1.capability.counts[k] === 'number'; }));
      ck('三条纪律齐全', Array.isArray(r1.capability.discipline) && r1.capability.discipline.length >= 3);
      /* 变异自证：删掉写稿灌输条就红——保证新窗口开机必见格式契约。 */
      ck('开机灌输含写稿格式契约与动作词避坑', r1.capability.discipline.some(function (d) {
        return /写稿/.test(d) && /--ask/.test(d) && /产品路径/.test(d) && /别在同一段再写"写稿"/.test(d);
      }));
      /* 2026-12-09 教训→能力纪律自证：新窗口一睁眼就见"说教训必须改机器"。 */
      ck('开机灌输含教训→能力强制改造纪律', r1.capability.discipline.some(function (d) {
        return /教训/.test(d) && /机器能力改造/.test(d) && /自证/.test(d);
      }));
      ck('开机回报写者身份通道（有 available/why，不假装已确认）', !!r1.writer
        && typeof r1.writer.available === 'boolean' && typeof r1.writer.why === 'string'
        && (r1.writer.available === false || r1.writer.available === true));
    }
    const marker = path.join(tmp, 'config', 'projects', 'registry.json');
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    const relative = { project:'fixture', takenOver:true, projectHome:'./unit' };
    fs.writeFileSync(marker, JSON.stringify({ projects: [relative] }), 'utf8');
    const nested = boot(path.join(tmp,'unit','src'), { registry: marker, dryRun: true });
    ck('异地登记的相对根从登记站解析，绝对子目录也能开机',
      nested.ok && nested.project === relative.project && nested.projectHome === path.join(tmp,'unit'));
    const r3 = boot(path.join(tmp, 'unit-other'), { registry: marker, dryRun: true });
    ck('未接管目录拒绝开机', r3.ok === false && r3.code === 'not-taken-over');
    ck('未接管时不给就绪语（不假装）', !r3.readyLine);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
  }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); });
    process.exit(r.ok ? 0 : 1);
  }
  const argOf = function (n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; };
  const asJson = argv.indexOf('--json') >= 0;
  const r = boot(argOf('dir') || process.cwd(), { registry: argOf('registry'), dryRun: asJson });
  if (!r.ok || asJson) { console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 2); }
  const c = r.capability;
  console.log('');
  console.log('  ' + r.readyLine);
  console.log('');
  console.log('  项目：' + r.project + '（' + r.projectHome + '）');
  console.log('  会话：' + r.stateId + (r.stateWritten ? '' : '（会话态未写入，仍可按纪律执行）'));
  const w = r.writer || {};
  console.log('  写者身份：' + (w.available
    ? (w.probed ? '已确认（' + w.username + '，' + w.ms + 'ms）' : '可用（静态检查，未实跑）')
    : '不可用：' + (w.why || '未知') + '｜项目件写入会失败'));
  if (r.codexHooks?.state === 'registered') console.log('  Codex 对话账钩子已登记。Codex 按自身信任状态加载。');
  if (r.codexHooks?.ok === false) console.log('  Codex 对话账钩子登记失败：' + r.codexHooks.why);
  if (r.grokHooks?.state === 'registered') console.log('  代理窗钩子已登记。会话开始按 .cursor/hooks.json 加载。');
  if (r.grokHooks?.ok === false) console.log('  代理窗钩子登记失败：' + r.grokHooks.why);
  console.log('');
  console.log('  【全部能力·一个入口】');
  console.log('    ' + c.entry);
  console.log('    ' + c.lookup);
  console.log('    机器 ' + c.counts.parts + ' 台 · 工具 ' + c.counts.tools + ' 条 · 意图 ' + c.counts.intents + ' 条（全在册，不在此枚举）');
  console.log('');
  console.log('  【纪律】');
  c.discipline.forEach(function (d, i) { console.log('    ' + (i + 1) + '. ' + d); });
  process.exit(0);
}

module.exports = { boot: boot, detect: detect, capability: capability, selfCheck: selfCheck, READY_LINE: READY_LINE };
