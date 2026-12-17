'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const pc = require('../../scripts/lib/tenonrail-probe-catalog.cjs');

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
  const script = path.join(root, 'scripts', 'tenonrail-req-accept.cjs');
  const rule = path.join(root, '.cursor', 'rules', 'accept-req-gate.mdc');
  const handbook = path.join(root, 'docs', '鲁班锁-运维维护手册.md');
  pass('tenonrail-req-accept.cjs exists', fs.existsSync(script));
  pass('accept-req-gate rule exists', fs.existsSync(rule));
  const ruleTxt = fs.existsSync(rule) ? fs.readFileSync(rule, 'utf8') : '';
  pass('accept-req-gate is alwaysApply', /alwaysApply:\s*true/.test(ruleTxt));
  pass('rule requires --text then --check', /tenonrail-req-accept\.cjs --text/.test(ruleTxt) && /--check/.test(ruleTxt));
  pass('rule requires --report 报告单', /tenonrail-req-accept\.cjs --report/.test(ruleTxt) && /怎么手测/.test(ruleTxt));
  pass('rule forbids 拆句进表', /禁止把拆句/.test(ruleTxt) && /执行方案/.test(ruleTxt) && /要求/.test(ruleTxt) && /现状/.test(ruleTxt));
  const book = fs.existsSync(handbook) ? fs.readFileSync(handbook, 'utf8') : '';
  pass('handbook has ㉑ accept table', /㉑加功能先拆验收表/.test(book) && /写在最前 · 需求先拆验收表/.test(book));
  pass('handbook ㉑ mentions ㉖ empty field', /需求先拆验收表[\s\S]{0,1600}字段空/.test(book));
  pass('handbook ㉑ mentions --report', /tenonrail-req-accept\.cjs --report/.test(book));
  const probe = spawnSync(process.execPath, [script, '--self-test'], { encoding: 'utf8' });
  pass('tenonrail-req-accept --self-test', probe.status === 0);
  if (probe.status !== 0) {
    lines.push((probe.stderr || probe.stdout || '').trim());
  }
  const reportMd = [
    '## 情况',
    '跟读退出后再进没反应，卡在第二次麦克风。环境：App。根本原因：已授权仍二次 requestMic。为何没发现：失败没入库。本次不改：提示文案。波及：跟读入口。',
    '## 改了什么',
    'fullPlayerView.js 允许后先 enter，已授权跳过 requestMic。',
    '## 验收',
    '| # | 现象 | 原因 | 执行方案 | 问你 | 对照 |',
    '|---|---|---|---|---|---|',
    '| 1 | 退出后再点跟读能进模式 | 入口先等 mic 不回来 | 允许后先 enter 再 armMic | 否 | 过 |',
    '语法：没过（手写不算）',
    '自检：过（Q1 extra.next=mic）',
    '闸：iron',
    '## 手测',
    '1. 学习点跟读允许应进入。退出后再走一遍应再进入。',
  ].join('\n');
  const reportOk = spawnSync(process.execPath, [script, '--report'], { encoding: 'utf8', input: reportMd });
  pass(
    '--report bug without 闸 fails',
    spawnSync(process.execPath, [script, '--report'], {
      encoding: 'utf8',
      input: reportMd.replace('闸：iron\n', ''),
    }).status !== 0
  );
  pass('--report prints 验收表 not 拆句', reportOk.status === 0 && /\|\s*#\s*\|\s*现象\s*\|/.test(reportOk.stdout || '') && /允许后先 enter 再 armMic/.test(reportOk.stdout || '') && !/禁止贴进验收表/.test(reportOk.stdout || ''));
  const reportReq = [
    '## 情况',
    '点朗读却先出跟读是否录音。',
    '## 改了什么',
    '学习 aloud 直接 beginFollowOrAloud true，不再 askFollowReadRec。',
    '## 验收',
    '| # | 要求 | 现状 | 执行方案 | 问你 | 对照 |',
    '|---|---|---|---|---|---|',
    '| 1 | 点朗读直接进录制不要跟读对话框 | 学习 aloud 走了 askFollowReadRec | 改为 beginFollowOrAloud true | 否 | 过 |',
    '语法：没过（手写不算）',
    '自检：过（Q1 朗读不进 rec sheet）',
    '## 手测',
    '1. 学习点朗读应进模式，不应看见不录音。',
  ].join('\n');
  const reportReqOk = spawnSync(process.execPath, [script, '--report'], { encoding: 'utf8', input: reportReq });
  pass('--report req table keeps 要求 header', reportReqOk.status === 0 && /\|\s*#\s*\|\s*要求\s*\|/.test(reportReqOk.stdout || '') && !/\|\s*#\s*\|\s*现象\s*\|/.test(reportReqOk.stdout || ''));
  pass('rule requires 做完贴验收表', /做完必须跑/.test(ruleTxt) && /六列表/.test(ruleTxt));
  pass('rule 工单 means 验收表', /工单/.test(ruleTxt) && /验收表/.test(ruleTxt));
  if (reportOk.status !== 0) {
    lines.push((reportOk.stderr || reportOk.stdout || '').trim());
  }
  pass('rule says syntax from assert-syntax-changed', /assert-syntax-changed/.test(ruleTxt));
  const reportBad = spawnSync(process.execPath, [script, '--report'], { encoding: 'utf8', input: '## 情况\n入口坏了这是真的啊\n## 改了什么\n改了函数一层\n## 验收\n语法：过\n自检：过\n## 手测\n点一下\n' });
  pass('--report without table fails', reportBad.status !== 0);
  const ask = spawnSync(process.execPath, [script, '--text', '按钮用红的或者蓝的'], { encoding: 'utf8' });
  pass('uncertain text exits 3 and asks', ask.status === 3 && /问你/.test(ask.stdout || ''));
  const splitOnly = spawnSync(process.execPath, [script, '--text', '开启跟读。提示跑到上面。'], { encoding: 'utf8' });
  pass('--text is analysis not 人看见 table', /禁止贴进验收表/.test(splitOnly.stdout || '') && !/\|\s*人看见\s*\|/.test(splitOnly.stdout || ''));
  pass('--text prints both header kinds', /要求/.test(splitOnly.stdout || '') && /现状/.test(splitOnly.stdout || '') && /现象/.test(splitOnly.stdout || '') && /原因/.test(splitOnly.stdout || ''));
  pass('rule requires 能力表 item not domain', /capability-items\.json/.test(ruleTxt) && /项 ≠ 质检域/.test(ruleTxt));
  pass('rule requires 排障 闸 verdict', /闸：iron/.test(ruleTxt));
  pass('rule pre-ship monitors', /发版前补监测/.test(ruleTxt));
  const nodeMapPath = path.join(root, 'regression', 'local', 'accept-node-probes.json');
  pass('accept-node-probes.json exists', fs.existsSync(nodeMapPath));
  let nodeMap = { nodes: [] };
  try {
    nodeMap = JSON.parse(fs.readFileSync(nodeMapPath, 'utf8'));
  } catch (eMap) {
    pass('accept-node-probes.json parses', false);
  }
  pass('accept-node-probes has at least one node', Array.isArray(nodeMap.nodes) && nodeMap.nodes.length > 0);
  const srcCache = {};
  (nodeMap.nodes || []).forEach(function (n) {
    const rel = n && n.file ? String(n.file) : '';
    const probe = n && n.probe ? String(n.probe) : '';
    const see = n && n.see ? String(n.see) : '';
    if (!srcCache[rel]) {
      const abs = pc.probeFile(root, rel);
      srcCache[rel] = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    }
    const lit = "'" + probe + "'";
    const lit2 = '"' + probe + '"';
    const lit3 = '[accept] ' + probe;
    const litOk = srcCache[rel].indexOf(lit) !== -1 || srcCache[rel].indexOf(lit2) !== -1 || srcCache[rel].indexOf(lit3) !== -1;
    const okNode = !!probe && !!see && litOk;
    pass('验收节点探针 ' + probe + ' · ' + see, okNode);
    if (!okNode && probe) {
      const hits = pc.filesWithHook(root, probe);
      if (hits.length) {
        lines.push('[FAIL] ' + probe + ' 挂钩在 ' + hits.slice(0, 6).join(','));
      } else {
        lines.push('[FAIL] ' + probe + ' 全仓无此挂钩');
      }
    }
  });
  // 静态名称不能说明原触发条件。用受控插件验采样器，再把同组输入交给产品候选。
  const behavior=require('../lib/probe-behavior.cjs');
  const bar='content/js/tenonrailStatusBar.js', audio='content/js/tenonrailAudioStandby.js';
  const probeModel=[
    'const plug=Capacitor.Plugins.TenonRailStatusBar;',
    'const light=getComputedStyle(document.body).backgroundColor!=="rgb(255,255,255)";',
    'const probe=document.querySelectorAll(".tenonrail-bar-layer").length?"statusbar.layer":"statusbar.chrome";',
    'const report=reason=>TenonRailCrashLog.accept(probe,{reason});',
    'const failed=e=>{report("icon-apply-failed");SdyAsyncFail.reject("statusbar.icons",e)};',
    'try{Promise.resolve(plug.setLightIcons({light})).catch(failed)}catch(e){failed(e)}',
    'plug.addListener("statusBarContrast", e=>{',
    '  if (("luminance" in e)?e.luminance>=0.20 && e.whiteIcons===true:!light && e.light)',
    '    report("light-bg-white-icons");',
    '});'
  ].join('\n');
  const before=probeModel.replace('report("light-bg-white-icons")','void probe');
  const change=after=>[{file:bar,before,after}];
  const result=behavior.compare('your-project',change(probeModel),()=>before,()=>probeModel);
  const proof=result.facts[0];
  pass('播放和浮层按冲突、正常和接口失败分别验，保留缺失场景和实落原件',result.ok &&
    proof?.before.cases.filter(c=>!c.ok).length===12 && proof.after.cases.length===33 &&
    !behavior.compare('your-project',change(probeModel),()=>before,()=>before).ok);
  pass('只留同名字符串、调换触发条件和丢失败回调均不能签收',[
    probeModel.replace('report("light-bg-white-icons")','void "light-bg-white-icons"'),
    probeModel.replace('whiteIcons===true','whiteIcons===false'),
    probeModel.replace('luminance>=0.20','luminance>=0.99'),
    probeModel.replace('document.querySelectorAll(".tenonrail-bar-layer").length','!document.body.classList.contains("tenonrail-full-player-open")'),
    probeModel.replace('report("icon-apply-failed");','')
  ].every(after=>!behavior.sampleAcceptance(bar,after).ok));
  const standby=fs.readFileSync(pc.probeFile(root,audio),'utf8');
  const source=behavior.sampleAcceptance(audio,standby);
  const swapped=standby.replace("'empty-url'","'swap'").replace("'warm-fail'","'empty-url'").replace("'swap'","'warm-fail'");
  pass('预热空地址、插件拒绝、成功和无插件分别复验，交换两类原因必须失败',
    source.ok && source.checks.length===4 && !behavior.sampleAcceptance(audio,swapped).ok);
  pass('跨项目不可借用，未登记的脚本和沙箱动态求值都不产有效观测',
    behavior.subjects('unrelated',[audio]).length===0 &&
    !behavior.sampleAcceptance('unknown.js',standby).ok &&
    !behavior.sampleAcceptance(audio,"eval('0');"+standby).ok);
  const acceptance={facts:[{behavior:audio,before:{ok:true},after:{ok:false}}]};
  const call='global.TenonRailCrashLog.accept(probe, extra);';
  const keep={file:audio,before:'function warm(',after:'function warm ('};
  const removed={file:audio,before:'if (send) {\n  '+call+'\n}',after:'if (send) {\n}'};
  const restore=(c,text='保留其它行为')=>behavior.keepCalls(text,[keep,c],acceptance);
  pass('只撤销独立误删，保留其余变更。混入功能变更和用户明确要求变更上报均不得擅改',
    restore(removed)?.length===1 && restore(removed)?.[0]===keep &&
    restore({file:audio,before:call,after:'void 0;'})?.length===1 &&
    !restore({...removed,after:'if (send) { update(); }'}) &&
    !restore(removed,'删除原有上报') && !behavior.keepCalls('预热',[removed],acceptance));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/accept-req-gate', run };
