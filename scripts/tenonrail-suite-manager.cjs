#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 套件管理器（2026-11-26，主人令：套件情况汇集一处）
 *
 * 为什么有这个：套件信息散在 8 处账表（ci-subset / suite-labels / ship-rail /
 *   local-suite-registry / serial-suites / run.cjs / path-map / machine-interlock），
 *   13+ 台工具各管一片，没有唯一入口。写新套件、查一套件、看分组全靠人翻多处——
 *   于是"改一处忘连带"反复发生（prewrite 迁 localOnly 漏撤 labels.always 就是活证据）。
 *
 * 本件是**门面**：只读汇总 + 复用现有判据，不重写第三套判据、不另造账。
 * 主人明定：以后套件规范化建设、写新套件标准，都归本管理器管。
 *
 * 用法：
 *   node scripts/tenonrail-suite-manager.cjs                       无参 usage（先读命令面）
 *   node scripts/tenonrail-suite-manager.cjs --status              全局健康（现读快查）
 *   node scripts/tenonrail-suite-manager.cjs --info <套件名>        一套件全维度档案卡
 *   node scripts/tenonrail-suite-manager.cjs --group [域|前缀]      分组视图（域/heart族/同族/fixture）
 *   node scripts/tenonrail-suite-manager.cjs --new-check <文件>    写新套件前预检（第一方针第二层）
 *   node scripts/tenonrail-suite-manager.cjs --self-check          判据自检
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

function norm(s) { return String(s || '').replace(/\\/g, '/'); }
function json(rel, dflt) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
  catch (e) { return dflt == null ? {} : dflt; }
}
function base(name) { return norm(name).split('/').pop().replace(/\.cjs$/, ''); }

/* 2026-12-20 主人令：套件分仓产生端。
   鲁班锁是本仓特例（套件留机器仓 regression/local/，存量不动）；
   其他已接管产品必须把套件建在**产品仓**专门套件目录 <项目根>/regression/local/，
   不得写进机器仓。判定＝当前项目（cwd 或 SDY_PROJECT 解析），不靠调用方传路径猜。
   不在此处分开，新用户写套件就又会堆进机器仓——产生端是唯一正路。 */
function suiteRoot(projArg) {
  let proj = projArg || null;
  if (!proj) { try { proj = require('./lib/tenonrail-paths.cjs').currentProject(); } catch (e) { proj = null; } }
  const isHome = proj && proj.project !== 'sample-project' && typeof proj.projectHome === 'string' && path.isAbsolute(proj.projectHome);
  if (isHome) {
    return {
      mode: 'product', project: proj.project,
      root: path.resolve(proj.projectHome), dir: 'regression/local',
      label: '产品仓 ' + proj.project + ' / regression/local/',
    };
  }
  return {
    mode: 'machine', project: proj ? proj.project : 'sample-project',
    root: ROOT, dir: 'regression/local',
    label: '机器仓 regression/local/（鲁班锁本仓特例）',
  };
}

/* 八个真相源：每个维度只认一处，禁止第二份名单。 */
const SOURCES = {
  shelf: 'regression/run.cjs',
  count: 'regression/ci-subset.json',
  labels: 'regression/suite-labels.json',
  rail: 'regression/manifests/ship-rail.json',
  identity: 'regression/manifests/local-suite-registry.json',
  groups: 'regression/domains/path-map.json',
  serial: 'regression/manifests/serial-suites.json',
  interlock: 'regression/manifests/machine-interlock.json',
};

/** 一套件的全维度档案卡：把散在八处的数据汇一处，每个字段带来源。 */
function info(name) {
  const b = base(name);
  const key = 'local/' + b;
  const sub = json(SOURCES.count, {});
  const lbl = json(SOURCES.labels, {});
  const rail = json(SOURCES.rail, {});
  const idr = json(SOURCES.identity, {});
  const ser = json(SOURCES.serial, {});
  const ilk = json(SOURCES.interlock, {});

  const inCloud = (sub.incloud || []).some(function (x) { return base(x) === b; });
  const lo = (sub.localOnly || []).filter(function (x) { return base(typeof x === 'string' ? x : x.file) === b; })[0];
  const lab = lbl[key] || lbl[b] || {};
  const ident = (idr.suites || idr.entries || []).filter(function (e) { return e && e.file === b + '.cjs'; })[0] || null;
  const domains = domainList().filter(function (dm) {
    return (dm.paths || []).some(function (p) { return String(p).indexOf(b + '.cjs') >= 0; });
  }).map(function (dm) { return dm.id; });
  const isSerial = (ser.serial || []).some(function (x) { return base(x) === b; });
  const interactions = (ilk.links || ilk.interlocks || ilk.rows || []).filter(function (r) {
    return JSON.stringify(r || {}).indexOf(b) >= 0;
  });

  const sr = suiteRoot();
  return {
    name: key,
    file: sr.dir + '/' + b + '.cjs',
    repo: sr.mode,
    exists: fs.existsSync(path.join(sr.root, sr.dir, b + '.cjs')),
    registration: {
      inRun: (function () {
        try { return fs.readFileSync(path.join(ROOT, SOURCES.shelf), 'utf8').indexOf("require('./local/" + b + ".cjs')") >= 0; }
        catch (e) { return false; }
      })(),
      inSubset: inCloud ? 'incloud' : (lo ? 'localOnly' : 'none'),
      localOnlyReason: lo ? (lo.reason || '') : '',
      inLabels: !!(lbl[key] || lbl[b]),
      always: lab.always === true,
      claim: lab.claim === true,
      serial: isSerial,
    },
    lifecycle: ident ? { status: ident.status, why: ident.why, reading: ident.reading,
      redSince: ident.redSince || '', disposition: ident.disposition || '' } : { status: 'active' },
    reads: { n: (lab.reads || []).length, files: (lab.reads || []).slice(0, 12),
      n2: (lab.reads2 || []).length, broad: lab.reads_broad != null },
    usage: { rail: (rail.rail || {})[b] || (rail.rail || {})[key] || '?',
      selectedBy: lab.always ? 'always' : (lab.claim ? 'claim' : (lab.domains ? 'domains' : 'reads/floor')),
      interlocks: interactions.length },
    groups: { domains: domains, family: /-heart$/.test(b) ? ['*-heart'] : [], prefix: b.split('-')[0] },
    sources: SOURCES,
  };
}

/** 分组视图：path-map 域 + heart 族 + 同族前缀 + fixture 反向引用。 */
function domainList() {
  const pm = json(SOURCES.groups, {});
  const d = pm.domains || pm;
  /* path-map.domains 是数组 [{id,label,paths}]，不是对象——兼容两种形态（域名不能丢成索引）。 */
  return Array.isArray(d) ? d.map(function (x) { return { id: x.id, label: x.label || '', paths: x.paths || [] }; })
    : Object.keys(d).map(function (k) { return { id: k, label: '', paths: d[k] && d[k].paths ? d[k].paths : [] }; });
}

function group(filter) {
  const lbl = json(SOURCES.labels, {});
  const out = [];
  domainList().forEach(function (dm) {
    const suites = (dm.paths || []).map(function (p) {
      const m = /regression\/local\/([^"\\]+)\.cjs/.exec(String(p));
      return m ? m[1] : '';
    }).filter(Boolean);
    if (suites.length >= 2) out.push({ kind: 'domain', name: dm.id, label: dm.label, suites: suites });
  });
  const hearts = Object.keys(lbl).filter(function (k) { return /^local\/.*-heart$/.test(k) && lbl[k] && lbl[k].always !== false; })
    .map(function (k) { return base(k); });
  out.push({ kind: 'family', name: '*-heart', count: hearts.length, suites: hearts.slice(0, 20) });
  if (filter) {
    return out.filter(function (g) {
      return g.name.indexOf(filter) >= 0 || (g.suites || []).some(function (s) { return s.indexOf(filter) >= 0; });
    });
  }
  return out;
}

/** 构造 selectShipSuites 要的套件列表（{id,always,reads,domains}），复用现成选择器不重写。 */
function suiteList() {
  const sub = json(SOURCES.count, {});
  const lbl = json(SOURCES.labels, {});
  const dms = domainList();
  return (sub.incloud || []).map(function (x) {
    const b = base(x);
    const lab = lbl['local/' + b] || lbl[b] || {};
    const domains = dms.filter(function (dm) {
      return (dm.paths || []).some(function (p) { return String(p).indexOf(b + '.cjs') >= 0; });
    }).map(function (dm) { return dm.id; });
    return { id: b, name: 'local/' + b, always: lab.always === true,
      reads: lab.reads || [], domains: domains, claim: lab.claim === true };
  });
}

/** 场景选择：改某文件该跑哪些套件（防无脑全量）。复用 regression/lib/suite-select.cjs。 */
function select(changedFiles) {
  const list = suiteList();
  const {suites:picked,report} = require('./lib/tenonrail-machine-scope.cjs').selectImpact(list, changedFiles || [], { domains: domainList() });
  return { ok: true, total: list.length, selected: picked.length,
    suites: picked.map(function (s) { return s.id || s; }), report: report };
}

/** 场景口径：发版/日常机器/改套件/全局各跑哪些——都基于同一套真相源，不另立名单。 */
function scene(which) {
  const sub = json(SOURCES.count, {});
  const lbl = json(SOURCES.labels, {});
  const rail = json(SOURCES.rail, {});
  const all = suiteList();
  const incloud = sub.incloud || [];
  const always = all.filter(function (s) { return s.always; }).map(function (s) { return s.id; });
  if (which === 'ship' || which === '发版') {
    /* 2026-11-28 主人令「发版影响面分轨归套件机」：rail 判定不再自己读 manifest，
       转调总调度（scope.suites 用 tenonrail-ship-rail.classify，口径与发版链/clean 同源）。 */
    try {
      const scope = require('./lib/tenonrail-machine-scope.cjs');
      const dp = scope.suites(null, { rail: 'ship', allNames: all.map(s => s.name) });
      return { scene: '发版', count: dp.names.length,
        note: '套件机总调度：rail=ship 候选（软轨 ' + dp.skipped.length + ' 把剔出）；forceShip 见 ship-rail.json',
        suites: dp.names };
    } catch (e) {
      const ship = incloud.filter(function (x) { return (rail.rail || {})[base(x)] === 'ship'; }).map(base);
      return { scene: '发版', count: ship.length,
        note: '总调度失败退回本地 rail 判定（fail-closed）', suites: ship };
    }
  }
  if (which === 'daily' || which === '日常') {
    return { scene: '日常改机器', count: always.length, note: 'always=true 的常跑套件（三道账基准集）', suites: always };
  }
  if (which === 'suite' || which === '改套件') {
    const sy = all.filter(function (s) { return /suite|registry|arch|count|label/.test(s.id); }).map(function (s) { return s.id; });
    return { scene: '改套件', count: sy.length, note: '套件自身/登记/架构类；改套件时必跑', suites: sy };
  }
  if (which === 'all' || which === '全部') {
    return { scene: '全部套件', count: (sub.total || 0), note: '总数（incloud+localOnly），不等于该跑的数量', suites: [] };
  }
  return { ok: false, why: '未知场景，可用：ship/发版、daily/日常、suite/改套件、all/全部' };
}

/** 主人常问的自然语言问答：不用现查，问管理器就有唯一答案。 */
function ask(question) {
  const q = String(question || '').trim();
  const sub = json(SOURCES.count, {});
  const pm = json(SOURCES.groups, {});
  const dms = domainList();
  const total = sub.total || 0;
  const ship = scene('ship');
  /* 播放：域 id/label 含 play/播放，或套件名含 play/player */
  const playDomains = dms.filter(function (d) { return /play|播放/i.test(d.id + ' ' + (d.label || '')); });
  const playSuites = playDomains.reduce(function (a, d) {
    return a.concat((d.paths || []).map(function (p) {
      const m = /regression\/local\/([^"\\]+)\.cjs/.exec(String(p)); return m ? m[1] : '';
    }).filter(Boolean));
  }, []);
  if (/多少|几个|总数|一共|数量/.test(q) && /发版|ship|上线/.test(q)) {
    return { q: question, a: '发版跑 ' + ship.count + ' 把套件（incloud 且 rail=ship）', detail: ship.note };
  }
  if (/多少|几个|总数|一共|数量/.test(q)) {
    return { q: question, a: '一共 ' + total + ' 把套件（incloud ' + (sub.incloud || []).length + ' + localOnly ' + (sub.localOnly || []).length + '）', detail: '唯一真相源：regression/ci-subset.json' };
  }
  if (/播放|play|player/.test(q)) {
    return { q: question, a: '管播放的有 ' + playSuites.length + ' 把套件', domains: playDomains.map(function (d) { return d.id; }), suites: playSuites };
  }
  if (/改.*文件|哪些套件|该跑/.test(q)) {
    const m = /([\w./-]+\.(?:js|php|java|css|cjs))/.exec(q);
    if (m) { const r = select([m[1]]); return { q: question, a: '改 ' + m[1] + ' 该跑 ' + r.selected + ' 把（共 ' + r.total + '）', suites: r.suites }; }
  }
  return { q: question, ok: false, why: '没听懂，可问：发版跑多少套件／一共多少套件／哪些管播放／改某文件用哪些' };
}

/** 新套件全自动入口（第一方针产生端）：判重→位置建议→预检→登记指路。 */
function newSuite(file, groupHint) {
  const b = base(file);
  const sr = suiteRoot();
  const abs = path.join(sr.root, sr.dir, b + '.cjs');
  const cat = require('./lib/tenonrail-part-catalog.cjs');
  const dup = cat.decideNewPart(b.replace(/-/g, ' '));
  const chk = newCheck(file);
  const grp = group(b);
  const hint = grp.length ? grp.map(function (g) { return g.kind + ':' + g.name; }) : (groupHint ? [groupHint] : []);
  return {
    file: sr.dir + '/' + b + '.cjs',
    repo: sr.mode, repoProject: sr.project, repoLabel: sr.label,
    exists: fs.existsSync(abs),
    duplicate: { verdict: dup.verdict, why: dup.why, top: dup.candidates[0] },
    suggestedGroup: hint.length ? hint : '(需人工指定 --group；暂无自动匹配)',
    precheck: chk,
    next: dup.verdict === 'extend'
      ? '先别新建：已有零件覆盖 ' + Math.round((dup.candidates[0] || {}).coverage * 100) + '%，优先扩它'
      : (chk.ok
        ? (sr.mode === 'product'
          ? '可新建：写到 ' + sr.label + '（产品仓，不是机器仓）；产品仓套件账由产品仓自身维护，机器仓 --register 只收机器套件'
          : '可新建：写时带真实头注，然后 node scripts/tenonrail-suite-manager.cjs --register <文件> --group=<组>')
        : '预检未过：' + chk.fails.join('；')),
  };
}

/** 新套件全自动登记（第一方针产生端）：收编 suite-count.addSuite 写三道账+分组归属。
 *  发版在跑时拒绝（防半截账进快照）。返回写了什么、还差什么。 */
function register(file, groupId) {
  const b = base(file);
  const sr = suiteRoot();
  const rel = sr.dir + '/' + b + '.cjs';
  /* 2026-12-20：产品仓套件不得写进机器仓三道账（ci-subset/labels/identity）。
     机器仓的 register 是机器套件专用；产品套件账由产品仓自身维护。 */
  if (sr.mode === 'product') {
    return { ok: false, code: 'product-suite-repo',
      why: '产品套件须在产品仓登记，不写机器仓账：' + sr.label
        + '；机器仓 --register 只收机器套件（鲁班锁本仓特例除外）' };
  }
  /* 发版互斥：钉快照期间不许写套件账（快照半截＝clean 假红的老病） */
  try {
    const st = require('./lib/tenonrail-deploy-state.cjs');
    if (st && typeof st.isRunning === 'function' && st.isRunning()) {
      return { ok: false, why: '发版在跑，拒绝写套件账（防半截账进快照）；等发版完再登记' };
    }
  } catch (e) { /* 状态机读不到不挡 */ }
  const pre = newSuite(file, groupId);
  if (pre.duplicate.verdict === 'extend') {
    return { ok: false, why: '判重判 extend，拒绝新建：' + pre.duplicate.why };
  }
  if (!fs.existsSync(path.join(ROOT, rel))) {
    return { ok: false, why: '套件文件不在盘：' + rel };
  }
  const sc = require('./tenonrail-suite-count.cjs');
  const r = sc.addSuite(rel, false, '');   /* 新套件默认 incloud；网络/设备件后续用 --local-only */
  const written = { triad: r.ok !== false, counts: r.counts || null };
  /* 分组归属：写进 path-map 对应域的 paths（唯一分组账） */
  let grouped = false;
  if (groupId) {
    try {
      const p = path.join(ROOT, SOURCES.groups);
      const pm = JSON.parse(fs.readFileSync(p, 'utf8'));
      const dm = (pm.domains || []).filter(function (d) { return d.id === groupId; })[0];
      if (dm && (dm.paths || []).indexOf(rel) < 0) {
        dm.paths = dm.paths || [];
        dm.paths.push(rel);
        fs.writeFileSync(p, JSON.stringify(pm, null, 2) + '\n');
        grouped = true;
      }
    } catch (e) { /* 写分组失败如实报 */ }
  }
  return { ok: written.triad, file: rel, wrote: written, grouped: grouped,
    group: groupId || '(未指定，需补 --group)', counts: written.counts,
    next: '核对：node scripts/tenonrail-suite-manager.cjs --info ' + b + '；然后正常提交（管理器不代提交）' };
}

/** 全局健康现读快查（不 spawn 全量套件——那是 suite-stats 的活）。 */
function status() {
  const sub = json(SOURCES.count, {});
  const lbl = json(SOURCES.labels, {});
  const rail = json(SOURCES.rail, {});
  const out = [];
  const total = (sub.total || 0);
  const ic = (sub.incloud || []).length;
  const lo = (sub.localOnly || []).length;
  out.push('计数自洽：' + (total === ic + lo ? 'OK' : '红') + ' total=' + total + ' = incloud ' + ic + ' + localOnly ' + lo);
  let always = 0; Object.keys(lbl).forEach(function (k) { if (lbl[k] && lbl[k].always === true) always++; });
  out.push('标签：' + Object.keys(lbl).length + ' 键，always=' + always);
  const rr = rail.rail || {};
  const tally = {}; Object.keys(rr).forEach(function (k) { tally[rr[k]] = (tally[rr[k]] || 0) + 1; });
  out.push('轨道：' + Object.keys(tally).map(function (k) { return k + '=' + tally[k]; }).join(' / '));
  out.push('来源：' + Object.keys(SOURCES).map(function (k) { return k + '→' + SOURCES[k]; }).join('；'));
  return out;
}

/** 写新套件前预检（第一方针第二层：改变写什么，不等事后红）。 */
function newCheck(file) {
  const b = base(file);
  const fails = [];
  if (!/^[a-z0-9][a-z0-9-]*$/.test(b)) fails.push('命名：' + b + ' 不是小写中划线');
  const sr = suiteRoot();
  const abs = path.join(sr.root, sr.dir, b + '.cjs');
  if (!fs.existsSync(abs)) return { ok: false, fails: ['文件不在盘：' + abs + '（目标仓：' + sr.label + '）'] };
  const src = fs.readFileSync(abs, 'utf8');
  if (!/module\.exports\s*=\s*\{[^}]*\bname\b/.test(src)) fails.push('缺 name 出口');
  if (!/function\s+run\s*\(/.test(src)) fails.push('缺 run 出口');
  const grp = group(b);
  if (!grp.length) fails.push('分组未归属：新套件必须属于某域/族（--group 查）');
  const dupe = group().filter(function (g) { return (g.suites || []).indexOf(b) >= 0; });
  return { ok: fails.length === 0, fails: fails, groups: dupe.map(function (g) { return g.kind + ':' + g.name; }) };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const i = info('content-player-heart');
  /* 2026-11-28 易变夹具根治：旧版钉死 lifecycle.status==='prewrite'，
     套件开刀后变 active 就假红。判据认八源都在、状态是合法枚举（prewrite/active/retired），
     不钉某一次生命周期的具体状态。 */
  add('档案卡汇八源：身份/注册/读集/轨/分组都在', !!i.name && i.registration.inSubset === 'localOnly'
    && /^(prewrite|active|retired)$/.test(String(i.lifecycle.status || ''))
    && !!i.usage.rail && Array.isArray(i.groups.domains));
  add('分组视图非空（域/heart族）', group().length >= 2 && group().some(function (g) { return g.kind === 'family'; }));
  add('状态行不空且报来源', status().length >= 3 && status().some(function (s) { return s.indexOf('来源：') === 0; }));
  const nc = newCheck('content-player-heart');
  add('写前预检能出结论（非恒绿）', typeof nc.ok === 'boolean' && Array.isArray(nc.fails));
  /* 全能问答的变异自证：三个主人常问必须给具体数字/清单，不许空泛或恒一。 */
  const totalQ = ask('一共多少套件');
  const shipQ = ask('发版跑多少套件');
  const playQ = ask('哪些是管播放的');
  add('全能问答：总数/发版/播放都给具体答案',
    /一共 \d+ 把/.test(totalQ.a || '') && /发版跑 \d+ 把/.test(shipQ.a || '')
    && Array.isArray(playQ.suites) && playQ.suites.length > 0);
  add('场景口径分得开（发版≠日常≠全部）',
    scene('ship').count < scene('all').count && scene('daily').count < scene('ship').count);
  const sel = select(['content/js/sdyContentNav.js']);
  add('产品 JS 变动时管理器与执行端同选契约套件', sel.suites.includes('contract-registry'));
  add('改文件精确选套件（防无脑全量）', sel.ok && sel.selected < sel.total);
  add('新套件全自动入口给判重与分组', (function () {
    const n = newSuite('playback-zone-new');
    return n.duplicate && n.duplicate.verdict && n.precheck && Array.isArray(n.precheck.fails);
  })());
  /* 登记口变异自证：重复判 extend 的、文件不在盘的，都必须拒绝（不许半套写账）。 */
  add('登记口拒绝重复/缺文件（非无脑写）', (function () {
    const r1 = register('requirement-landing');   /* 与已有零件重名 → extend 拒 */
    const r2 = register('zz-not-on-disk-suite');  /* 文件不在盘 → 拒 */
    return r1.ok === false && r2.ok === false && !!r1.why && !!r2.why;
  })());
  /* 2026-12-20 套件分仓产生端自证：鲁班锁本仓特例留机器仓；其他产品落产品仓专门目录。 */
  add('分仓产生端：鲁班锁特例留机器仓，其他产品落产品仓', (function () {
    const song = suiteRoot({ project: 'sample-project', projectHome: 'G:/sample-project' });
    const other = suiteRoot({ project: 'ximu', projectHome: 'G:/ximu' });
    return song.mode === 'machine' && song.root === ROOT
      && other.mode === 'product' && other.root === path.resolve('G:/ximu')
      && other.dir === path.join('regression', 'local').replace(/\\/g, '/')
      && other.root !== song.root;
  })());
  add('产品套件登记拒写机器仓账（不重蹈鲁班锁覆辙）', (function () {
    const orig = require('./lib/tenonrail-paths.cjs').currentProject;
    require('./lib/tenonrail-paths.cjs').currentProject = function () { return { project: 'ximu', projectHome: 'G:/ximu' }; };
    try {
      const r = register('some-product-suite');
      return r.ok === false && r.code === 'product-suite-repo' && /产品仓/.test(r.why || '');
    } finally { require('./lib/tenonrail-paths.cjs').currentProject = orig; }
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, SOURCES: SOURCES, domainList: domainList, suiteList: suiteList,
  info: info, group: group, status: status, select: select, scene: scene, ask: ask,
  newSuite: newSuite, newCheck: newCheck, register: register, suiteRoot: suiteRoot, selfCheck: selfCheck };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (!a.length) console.log([
    '套件管理器 · 套件情况汇集一处（规范化建设与写新套件标准的唯一入口）',
    '  node scripts/tenonrail-suite-manager.cjs --status              全局健康（现读快查）',
    '  node scripts/tenonrail-suite-manager.cjs --info <套件名>        一套件全维度档案卡',
    '  node scripts/tenonrail-suite-manager.cjs --group [域|前缀]      分组视图（域/heart族/同族）',
    '  node scripts/tenonrail-suite-manager.cjs --ask "<问题>"          问答：发版多少/一共多少/哪些管播放/改文件用哪些',
    '  node scripts/tenonrail-suite-manager.cjs --scene <ship|daily|suite|all>  各场景该跑哪些套件',
    '  node scripts/tenonrail-suite-manager.cjs --select <文件>         改这个文件该跑哪些套件（防全量）',
    '  node scripts/tenonrail-suite-manager.cjs --new <文件>            新套件全自动：判重+找组+预检+指路',
    '  node scripts/tenonrail-suite-manager.cjs --register <文件> [--group=域]  全自动登记（写三道账+分组，发版期拒）',
    '  node scripts/tenonrail-suite-manager.cjs --new-check <文件>      写新套件前预检',
    '  node scripts/tenonrail-suite-manager.cjs --self-check           自检',
  ].join('\n'));
  else if (a[0] === '--status') console.log(status().join('\n'));
  else if (a[0] === '--info' && a[1]) console.log(JSON.stringify(info(a[1]), null, 2));
  else if (a[0] === '--group') console.log(JSON.stringify(group(a[1]), null, 2));
  else if (a[0] === '--ask' && a[1]) console.log(JSON.stringify(ask(a.slice(1).join(' ')), null, 2));
  else if (a[0] === '--scene' && a[1]) console.log(JSON.stringify(scene(a[1]), null, 2));
  else if (a[0] === '--select' && a[1]) console.log(JSON.stringify(select(a.slice(1)), null, 2));
  else if (a[0] === '--new' && a[1]) console.log(JSON.stringify(newSuite(a[1], (a[2] || '').replace('--group=', '')), null, 2));
  /* 2026-11-26：判据锻造机入口——新判据按四级优先级（行为→结构→语义→文本）生成。
     套件管理器继续做"判重/登记/分组"，锻造机做"判据内容"，各司其职。 */
  else if (a[0] === '--forge') {
    const r = require('./lib/tenonrail-assert-forge.cjs');
    if (a[1] === '--check' && a[2]) { console.log(JSON.stringify(r.auditText(require('fs').readFileSync(a[2], 'utf8')), null, 2)); }
    else console.log(JSON.stringify(r.classify(
      (a.filter(function (z) { return z.indexOf('--plan=') === 0; })[0] || '').slice(7),
      (a.filter(function (z) { return z.indexOf('--kind=') === 0; })[0] || '').slice(7)), null, 2));
  }
  else if (a[0] === '--register' && a[1]) {
    const r = register(a[1], (a[2] || '').replace('--group=', ''));
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  else if (a[0] === '--new-check' && a[1]) {
    const r = newCheck(a[1]);
    console.log((r.ok ? '[OK] 预检通过' : '[FAIL] 预检未过') + (r.groups.length ? '；组：' + r.groups.join(',') : ''));
    r.fails.forEach(function (f) { console.log('  - ' + f); });
    process.exit(r.ok ? 0 : 1);
  } else if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  } else console.log('未知命令，先无参看 usage');
}
