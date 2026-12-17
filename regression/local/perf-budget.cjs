'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8'); }

  const budgetText = read('regression/manifests/perf-budget.json');
  const budget = JSON.parse(budgetText);
  const firstScreen = budget.firstScreen || {};
  const classes = budget.firstSound || {};
  pass('budget-shape：schema=1 且静态预算两键在', budget.schema === 1
    && typeof firstScreen.scripts === 'number' && typeof firstScreen.bytes === 'number');
  pass('budget-classes：三档首声阈值都在', ['avd-cold', 'avd-warm', 'device']
    .every(function (k) { return typeof classes[k] === 'number' && classes[k] > 0; }));
  /* 2026-11-10 抬顶：Vue 特区的岛进首包（每岛 66-68KB），按岛数线性留位 ⇒ scripts 516→529、bytes 3,680,000→3,860,000。
     顶不是随手改的：下面第一条只把顶抬到新值，第二条把「顶」与「账」钉死——
     raiseLog 末条的 to 必须逐字等于现值，改顶不记账（或记账不改顶）都要红。 */
  pass('防：预算不许放水', classes['avd-cold'] <= 8000 && classes['avd-warm'] <= 8000
    /* 2026-11-12：535 是第 5 座岛宿主的固定成本（详见 perf-budget.json raiseLog 末条）。
       字节顶没动（仍 3,960,000，实测余量 88KB）—— 紧的是件数，不是体积。
       两处必须同时改：这里与 perf-budget.json，缺一处就红（这就是防放水的第二道锁）。
       2026-11-17：B-10 落刀让首包皮文件 tenonrailUserWorks.js 净增 1,752 字节（44,222 对 B-07 记账的 42,470），
       实测 3,990,047 顶破 3,988,295 ⇒ 字节顶抬到 3,990,047（只到实测值，不留余量）。**件数仍 532 不动**：
       零余量是刻意的，本线铁律是不加首包件，抬件数等于开门。 */
    /* 2026-11-25：532 → 533。理由：986a4c54d 把 tenonrailHomeLaneHold 的指标拆成 tenonrailHomeLaneHoldMetrics.js
       （36 行从既有文件拆出，内容量几乎不变，字节仍 3,971,927 < 4,009,870），净代价只是首屏多 1 个请求，
       不是「往首包塞新功能」。
       2026-11-27 主人令改规则：拆分出的子文件**允许抬顶**（本判据数值 + perf-budget.json raiseLog 同步改，
       双锁防放水不变），且**不再保留「合回原文件」这条路**——既然是拆分，子文件就独立存在，不合回去。
       主文件原本在哪，子文件就在哪。拆分是上帝类改造第一优先，内部拆巨函数是次选。 */
    && classes.device <= 3000 && firstScreen.scripts <= 533 && firstScreen.bytes <= 4009870);
  const lastRaise = (budget.raiseLog || []).slice(-1)[0] || null;
  pass('防：抬顶必须有 raiseLog，且末条 to 逐字等于现值（改顶不记账即红）',
    !!lastRaise && !!lastRaise.to && !!lastRaise.why
      && lastRaise.to.scripts === firstScreen.scripts && lastRaise.to.bytes === firstScreen.bytes);

  const readings = JSON.parse(read('regression/manifests/perf-readings.json')).readings || [];
  pass('readings-classes：每档至少一条读数', ['avd-cold', 'avd-warm', 'device']
    .every(function (k) {
      return readings.some(function (r) { return r['class'] === k && r.firstSoundMs > 0; });
    }));
  pass('readings-within：每条读数不超本档阈值', readings.length > 0
    && readings.every(function (r) {
      return typeof r.firstSoundMs === 'number' && r.firstSoundMs <= classes[r['class']];
    }));
  pass('readings-provenance：读数带日期/来源/构建号', readings.every(function (r) {
    return /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && typeof r.source === 'string'
      && r.source.indexOf('docs/') === 0 && typeof r.build === 'string' && r.build.length > 0;
  }));
  const staleDays = budget.readingsStaleDays;
  pass('readings-fresh：每档最新读数不超过 45 天', typeof staleDays === 'number'
    && staleDays > 0 && staleDays <= 90
    && ['avd-cold', 'avd-warm', 'device'].every(function (k) {
      const latest = readings.filter(function (r) { return r['class'] === k; })
        .map(function (r) { return Date.parse(r.date + 'T00:00:00'); })
        .sort(function (a, b) { return b - a; })[0];
      return typeof latest === 'number' && (Date.now() - latest) / 86400000 <= staleDays;
    }));

  // Probe registration is owned by tenonrail-pathfinder. It does not create a
  // thirteenth business group, and consumes the exact same startup budget.
  const business=['boot','native-player','app-shell','messages','moments','profile',
    'sync-library','player-shell','home','random','discover-search','app-tail']
    .map((suffix,i)=>'js-'+String(i+1).padStart(2,'0')+'-'+suffix+'.php');
  const probe='js-13-probe.php';
  const entries=(text,extension)=>{
    const body=text.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^[ \t]*\/\/.*$/gm,'')
      .match(/\breturn\s*\[([\s\S]*?)\]\s*;\s*(?:\?>)?\s*$/);
    if(!body) throw Error('首包清单不是可核对的静态数组');
    const parts=body[1].split(',').map(item=>item.trim());
    if(parts.at(-1)==='')parts.pop();
    return parts.map(item=>{
      const name=/^(['"])([\w./-]+)\1$/.exec(item)?.[2];
      if(!name || !name.endsWith(extension) || name.startsWith('/') || path.posix.normalize(name)!==name || name.startsWith('../'))
        throw Error('首包清单中有无法计量的路径 '+item.slice(0,100));
      return name;
    });
  };
  const allowed=(lists,probes)=>JSON.stringify(lists)===JSON.stringify([...business,probe])
    && probes.every(file=>/^js\/probe\/[\w-]+\.js$/.test(file));
  const order=entries(read('content/version-lists/manifest.php'),'.php');
  const probes=entries(read('content/version-lists/'+probe),'.js');
  pass('固定12个业务组，只允许末组装配诊断探针',allowed(order,probes));
  pass('拒绝第十三业务组、遗漏业务组、空洞及探针夹带业务脚本',
    !allowed([...business,'js-13-business.php'],[]) && !allowed([...business.slice(1),probe],probes)
    && !allowed([...business,probe],['js/content-app.js']) && !allowed([...business,probe,probe],[]));
  let total = 0;
  let count = 0;
  const missing = [];
  const loaded=new Set();
  order.forEach(function (q) {
    const src = read('content/version-lists/'+q);
    entries(src,'.js').forEach(function (rel) {
      loaded.add(rel);
      const p = path.join(baseFor(root,'content/'+rel), 'content', rel);
      if (!fs.existsSync(p)) { missing.push(rel); return; }
      /* 2026-11-22 防红 #8 同法：量 LF 口径，不量工作树 CRLF 字节——
         干净 worktree 检出 CRLF 会把 3.96M 撑成 4.01M，主树绿、发版快照红。 */
      total += Buffer.byteLength(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
      count += 1;
    });
  });
  pass('first-list-missing：业务清单及探针清单无缺件',missing.length===0 && loaded.size===count);
  lines.push('[预算实测] '+count+'/'+firstScreen.scripts+' 件，'+total+'/'+firstScreen.bytes+' 字节，诊断探针 '+probes.length+' 件');
  pass('first-budget：首包件数与字节不超预算', count > 0
    && count <= firstScreen.scripts && total <= firstScreen.bytes);

  const manifestText = read('content/version-lists/manifest.php');
  pass('防：!/perf-budget/ 首包清单不许混入预算文件名', !/perf-budget/.test(manifestText));
  pass('防：诊断探针不许从首包计量中消失',probes.every(name=>loaded.has(name)));
  /* 2026-11-22 主人拍板接受 >4M（Hero 展开件移出首包仍超 4M），防放水红线从 4M 抬到 5M。 */
  pass('防：!/"bytes"\s*:\s*[5-9]\d{6}/ 静态件数字面不许改大', !/"bytes"\s*:\s*[5-9]\d{6}/.test(budgetText));
  pass('防：!/readingsStaleDays\s*:\s*(?:0|[6-9]\d|\d{3,})/ 过期天数不许放水', !/readingsStaleDays\s*:\s*(?:0|[6-9]\d|\d{3,})/.test(budgetText));

  const runSrc = read('regression/run.cjs');
  const sameAct = "require('./local/artifact-same-source.cjs'),";
  const act = "require('./local/perf-budget.cjs'),";
  pass('registered：登记紧跟同源套件', runSrc.indexOf(act) >= 0
    && runSrc.indexOf(act) > runSrc.indexOf(sameAct));
  pass('防：!/"readings"\\s*:/ 预算文件不许夹读数数组', !/"readings"\s*:/.test(budgetText));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/perf-budget', run: run };
