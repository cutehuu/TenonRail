'use strict';

/**
 * 方案审核标准 · 结构性硬锚（规范 §4.2-540 / 541 / 542）。
 * 全文清单：docs/鲁班锁-方案审核标准.md。
 * 540：SHA / 假新建 / 生命周期 / API 混名（≥2026-10-10j）。
 * 541：宣称整份审/全量扫须十六类表（≥2026-10-10k）。
 * 542：「齐」须先译成闸能核的硬锚再审（≥2026-10-10l）。闸仍不理解语义（§4.3），只核硬锚存在。
 * 543：点名审核闸须挂口；探针合同须失败判据+key+persist（≥2026-10-10m）。
 * 545：证伪已选层；现象行≥两个文件路径:行号；禁止只圆已选刀（≥2026-10-11）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsAuditStd(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 'j';
}

function needsAuditStdK(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 'k';
}

function needsAuditStdL(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 'l';
}

function needsAuditStdM(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 'm';
}

function checkHangCiteAudit(src, fails) {
  if (!/checkPlanAuditStd|§4\.2-540|§4\.2-541|§4\.2-542|§4\.2-545|checkFalsifyChosen/.test(src)) return;
  if (!/tenonrail-plan-gate\.cjs:\d+/.test(src)) {
    fails.push('点名 checkPlanAuditStd/§540–542/545 须写挂口 tenonrail-plan-gate.cjs:行号（规范 §4.2-543）');
  }
}

function needsHangLineLive(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-20') return true;
  return day === '2026-10-20' && letter >= 'h';
}

/** §4.2-684：写了 tenonrail-plan-gate.cjs:行号 紧邻函数名，该行必须还有这个函数。 */
function checkHangLineLive(src, fails) {
  if (!needsHangLineLive(planDocVer(src))) return;
  const gatePath = path.join(repoRoot(), 'scripts', 'tenonrail-plan-gate.cjs');
  let lines = [];
  try {
    lines = fs.readFileSync(gatePath, 'utf8').split(/\r?\n/);
  } catch (e) {
    fails.push('闸挂口读不到 tenonrail-plan-gate.cjs（规范 §4.2-684）');
    return;
  }
  const re = /tenonrail-plan-gate\.cjs:(\d+)`\s*`([A-Za-z_][A-Za-z0-9_]*)`/g;
  const seen = {};
  let m;
  while ((m = re.exec(String(src || '')))) {
    const n = Number(m[1]);
    const name = m[2];
    const key = n + '|' + name;
    if (seen[key]) continue;
    seen[key] = 1;
    const line = lines[n - 1] || '';
    if (line.indexOf(name) < 0) {
      fails.push('闸挂口 ' + name + ' 不在 tenonrail-plan-gate.cjs:' + n + '（规范 §4.2-684）');
    }
  }
}

function needsAuditStd11(ver) {
  if (!ver) return false;
  return String(ver).slice(0, 10) >= '2026-10-11';
}

function deduceSec(src) {
  const m = String(src || '').match(/##\s*函数推演([\s\S]*?)(?=\n##\s|\n?$)/);
  return m ? m[1] : '';
}

function checkFalsifyChosen(src, fails) {
  if (!needsAuditStd11(planDocVer(src))) return;
  const body = String(src || '');
  if (!/函数推演/.test(body)) return;
  if (!/证伪：/.test(body)) {
    fails.push('文档≥2026-10-11 须写「证伪：」：点名看见至少两条互不蕴含错走法，禁止只圆已选刀（规范 §4.2-545）');
  }
  if (!/互不蕴含|禁止只圆已选刀/.test(body)) {
    fails.push('文档≥2026-10-11 须写「互不蕴含」或「禁止只圆已选刀」（规范 §4.2-545）');
  }
  const sec = deduceSec(body);
  const lines = sec.split(/\r?\n/);
  let inPhen = false;
  let thin = 0;
  let phenRows = 0;
  lines.forEach(function (ln) {
    if (/^\|/.test(ln) && /现象/.test(ln) && /错的走法/.test(ln)) {
      inPhen = true;
      return;
    }
    if (inPhen && /^\|/.test(ln) && /---/.test(ln)) return;
    if (inPhen && !/^\|/.test(ln)) {
      inPhen = false;
      return;
    }
    if (!inPhen || !/^\|\s*/.test(ln)) return;
    phenRows += 1;
    const cites = ln.match(/[\w./-]+\.(?:js|cjs|php|java):\d+/g) || [];
    const files = {};
    cites.forEach(function (c) {
      files[c.replace(/:\d+$/, '')] = 1;
    });
    if (Object.keys(files).length < 2) thin += 1;
  });
  if (phenRows >= 1 && thin > 0) {
    fails.push('函数推演现象行须至少两个文件的路径:行号，禁止只圆已选刀（规范 §4.2-545）');
  }
}

function needsCaliber(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'b';
}

function checkProbeContractDetail(src, fails) {
  if (!/##\s*探针合同/.test(src)) return;
  if (!/失败判据|判定失败/.test(src)) {
    fails.push('探针合同须写失败判据/判定失败（规范 §4.2-543）');
  }
  if (!/(?:^|\|)[\s*]*key[\s*]*[|：:=]/m.test(src) && !/`key`/.test(src) && !/key\s*[：:=]/.test(src)) {
    fails.push('探针合同须写 key（规范 §4.2-543）');
  }
  if (!/persist/.test(src)) {
    fails.push('探针合同须写 persist（规范 §4.2-543）');
  }
  if (!needsCaliber(planDocVer(src))) return;
  if (/从有到无/.test(src) && (!/分母/.test(src) || !/多少算过/.test(src))) {
    fails.push('从有到无须写分母与多少算过（规范 §4.2-690）');
  }
  const probe = extractSection(src, /探针合同/) || '';
  String(probe).split(/\r?\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    if (/:\d+/.test(ln) && /reason|失败判据/.test(ln) && !/key\s*:/.test(ln)) {
      fails.push('探针合同失败判据贴了行号则同行须贴 key: 赋值原文（规范 §4.2-691）');
    }
  });
}

const SCAN_CATS = [
  '状态与支线',
  '产品清单',
  '行为表',
  '判据',
  '环境验证',
  '生命周期',
  '穷扫',
  '拆激活',
  '灌槽',
  '新增字段',
  '闸与规范',
  '回滚',
  '术语',
  '格式',
  '产品树',
  '未点名',
];

function repoRoot() {
  return path.join(__dirname, '../..');
}

function checkShaHard(src, fails) {
  if (!/预修改：启动/.test(src)) return;
  if (/本笔 commit 后填|commit 后填短 SHA|（本笔 commit 后填/.test(src)) {
    fails.push('预修改后 SHA 禁止占位「本笔 commit 后填」（须钉死短 SHA；规范 §4.2-540）');
  }
  const shaSec = extractSection(src, /预修改后 SHA/) || '';
  const bag = shaSec.length > 20 ? shaSec : src;
  if (/预修改后 SHA/.test(src) && !/`[a-f0-9]{7,40}`/.test(bag)) {
    fails.push('预修改后 SHA 须钉死短 SHA 硬锚（规范 §4.2-540）');
  }
  // §4.2-624（≥2026-10-16）：待填占位 + 预修改后 SHA 与开刀 commit 角色分钉
  const day = String(planDocVer(src) || '').slice(0, 10);
  if (day >= '2026-10-16') {
    if (/预修改后 SHA[^\n`|]{0,4}\|\s*待填|预修改后 SHA[^\n`]{0,6}待填/.test(src)) {
      fails.push('预修改后 SHA 禁止「待填」占位，须钉死短 SHA（规范 §4.2-624）');
    }
    const preM = String(src).match(/预修改后 SHA[^\n`]{0,8}`([a-f0-9]{7,40})`/);
    const cutM = String(src).match(/开刀 commit[^\n`]{0,8}`([a-f0-9]{7,40})`/);
    if (preM && cutM && preM[1] === cutM[1]) {
      fails.push('预修改后 SHA 不得等于开刀 commit（角色分钉；规范 §4.2-624）');
    }
  }
  if (day >= '2026-11-18') {
    const parentM = String(src).match(/开刀父提交[^\n`]{0,40}`([a-f0-9]{7,40})`/);
    const cutBody = String(src).match(/开刀 commit[^\n`]{0,20}`([a-f0-9]{7,40})`/);
    const preBody = String(src).match(/预修改后 SHA[^\n`]{0,8}`([a-f0-9]{7,40})`/);
    if (parentM && cutBody && parentM[1] === cutBody[1]) {
      fails.push('开刀父提交不得等于开刀 commit（同体 SHA；规范 §4.2-624）');
    }
    if (parentM && preBody && parentM[1] === preBody[1]) {
      fails.push('预修改后 SHA 不得等于开刀父提交（同体 SHA；规范 §4.2-624）');
    }
    const ready = /写作成稿：\s*齐/.test(src) || /状态：\s*已开刀/.test(src);
    if (ready) {
      if (/开刀父提交[^\n]{0,120}开工当轮重钉/.test(src)) {
        fails.push('开刀父提交禁止占位「开工当轮重钉」（须钉死短 SHA；规范 §4.2-624）');
      }
      if (/开刀 commit[^\n]{0,80}落地后回填/.test(src)) {
        fails.push('开刀 commit 禁止占位「落地后回填」（须钉死短 SHA；规范 §4.2-624）');
      }
    }
  }
}

function checkFakeNew(src, fails, root) {
  const re = /新建\s*`([^`]+)`|`([^`]+)`（新）|（新）\s*`([^`]+)`/g;
  let m;
  const seen = {};
  while ((m = re.exec(src))) {
    const rel = (m[1] || m[2] || m[3] || '').replace(/\\/g, '/').trim();
    if (!rel || seen[rel]) continue;
    if (!/^content\/|^mobile\/|^api\/|^includes\//.test(rel)) continue;
    if (!/\.(js|cjs|mjs|css|php|ts|tsx|java)$/.test(rel)) continue;
    seen[rel] = true;
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) {
      fails.push(
        '写「新建」但仓内已有：' + rel + '（须写扩现网/改现网；规范 §4.2-540 / 方案审核标准）'
      );
    }
  }
}

function checkLifecycle(src, fails) {
  if (!/精确实现/.test(src)) return;
  const exact = extractSection(src, /精确实现/) || '';
  const bag = exact.length > 40 ? exact : src;
  if (!/classList\.add\s*\(\s*['"][\w-]+['"]\s*\)/.test(bag) && !/\.is-[\w-]+/.test(bag)) {
    return;
  }
  if (!/生命周期/.test(src)) {
    fails.push('精确实现含 classList.add / 新 class 时须有「生命周期」（规范 §4.2-540）');
  }
}

function checkApiNameOne(src, fails) {
  const hasOld = /syncLoading\s*\(|showLoading\s*\(/.test(src);
  const hasNew = /SdyMiniSyncTrack\.show\s*\(|function\s+show\s*\(\s*core\s*\)/.test(src);
  if (hasOld && hasNew) {
    fails.push('目标 API 名混用（syncLoading/showLoading 与 show/hide/sync 并存；规范 §4.2-540）');
  }
}

function countCatCoverage(src) {
  let n = 0;
  SCAN_CATS.forEach(function (c) {
    if (src.indexOf(c) < 0) return;
    const i = src.indexOf(c);
    const win = src.slice(Math.max(0, i - 40), i + c.length + 80);
    if (/齐|漏|还差|未对齐|部分对齐|不适用/.test(win)) n += 1;
  });
  return n;
}

function checkClaimFullScan(src, fails) {
  const claim = String(src || '').replace(/不等于(整份审|全量扫)/g, '');
  if (!/整份审|全量扫/.test(claim)) return;
  src = claim;
  const cov = countCatCoverage(src);
  const rowMarks = (src.match(/\|[^|\n]*(齐|漏|还差|未对齐|部分对齐|不适用)[^|\n]*\|/g) || []).length;
  if (cov < 12 || rowMarks < 12) {
    fails.push(
      '宣称整份审/全量扫须贴十六类覆盖（类名+齐/漏≥12，表行≥12；禁止窄扫冒充；规范 §4.2-541）'
    );
  }
}

/** 行内是否有闸能核的硬锚（存在即过；不审「齐」语义对不对） */
function rowHasVerifiableAnchor(line) {
  const root = repoRoot();
  // 命令类硬锚（字面即可）
  if (/rg\s+-n|query-crash-logs|git\s+checkout|native-ota-manifest|--probe=/.test(line)) {
    return true;
  }
  // SHA
  if (/`[a-f0-9]{7,40}`/.test(line)) return true;
  // 反引号路径或 路径:行号
  const ticks = line.match(/`([^`]+)`/g) || [];
  for (let i = 0; i < ticks.length; i++) {
    const inner = ticks[i].slice(1, -1).trim();
    const cite = inner.match(/^((?:content|docs|regression|scripts|api|includes|mobile|\.cursor)\/[\w./\-]+?)(?::(\d+))?$/);
    if (cite) {
      const rel = cite[1];
      if (fs.existsSync(path.join(root, rel))) return true;
    }
    // 裸文件名带目录
    if (/^(?:content|docs|regression|scripts)\//.test(inner) && fs.existsSync(path.join(root, inner.split(':')[0]))) {
      return true;
    }
  }
  // 无反引号的 path:line
  const bare = line.match(/\b((?:content|docs|regression|scripts|api|includes)\/[\w./\-]+\.(?:js|cjs|md|css|php|json)):(\d+)/);
  if (bare && fs.existsSync(path.join(root, bare[1]))) return true;
  return false;
}

function checkQiTranslated(src, fails) {
  const claim = String(src || '').replace(/不等于(整份审|全量扫)/g, '');
  if (!/整份审|全量扫|审核自查/.test(claim)) return;
  const lines = src.split(/\n/);
  let qiN = 0;
  let miss = 0;
  lines.forEach(function (line) {
    // 表行且结论格为「齐」（避免「齐全」）
    if (!/^\|/.test(line)) return;
    if (!/\|\s*齐\s*\|/.test(line)) return;
    qiN += 1;
    if (!rowHasVerifiableAnchor(line)) {
      miss += 1;
      if (miss <= 5) {
        fails.push(
          '「齐」须先译硬锚（同行反引号路径存在 / path:行号 / SHA / rg|query-crash-logs|git checkout）：' +
            line.replace(/\|/g, '¦').slice(0, 100) +
            '（规范 §4.2-542）'
        );
      }
    }
  });
  if (qiN >= 3 && miss > 0 && miss === qiN) {
    // already pushed per-row
  } else if (qiN >= 1 && miss > 5) {
    fails.push('另有 ' + (miss - 5) + ' 行「齐」缺硬锚（规范 §4.2-542）');
  }
}

function checkPlanAuditStd(md, root = repoRoot()) {
  const fails = [];
  if (!needsAuditStd(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!/预修改：启动|允许改产品|精确实现|本刀产品文件清单/.test(src)) return fails;

  checkShaHard(src, fails);
  checkFakeNew(src, fails, root);
  checkLifecycle(src, fails);
  checkApiNameOne(src, fails);
  if (needsAuditStdK(planDocVer(md))) {
    checkClaimFullScan(src, fails);
  }
  if (needsAuditStdL(planDocVer(md))) {
    checkQiTranslated(src, fails);
  }
  if (needsAuditStdM(planDocVer(md))) {
    checkHangCiteAudit(src, fails);
    checkProbeContractDetail(src, fails);
  }
  if (needsAuditStd11(planDocVer(md))) {
    checkFalsifyChosen(src, fails);
  }
  if (needsHangLineLive(planDocVer(md))) {
    checkHangLineLive(src, fails);
  }
  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const hollow =
    '文档版本：2026-10-10j\n预修改：启动\n## 精确实现\n新建 `content/player-shell/tenonrailMiniSyncTrack.js`\n' +
    '预修改后 SHA 钉死：（本笔 commit 后填短 SHA）。\n' +
    'el.classList.add(\'is-cut-loading\');\n';
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'rail-new-'));
  let fHollow;
  try {
    const file = path.join(dir,'content/player-shell/tenonrailMiniSyncTrack.js');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    pass('空目录允许新建',!checkPlanAuditStd(hollow,dir).some(x=>/新建|已有/.test(x)));
    fs.writeFileSync(file,'function existing() {}\n');
    fHollow = checkPlanAuditStd(hollow,dir);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  pass('旧文档不追溯', checkPlanAuditStd('文档版本：2026-10-10f\n预修改：启动\n新建 `content/player-shell/tenonrailMiniSyncTrack.js`\n').length === 0);
  pass('SHA 占位红', fHollow.some(function (x) { return /SHA|占位/.test(x); }));
  pass('新建撞现网红', fHollow.some(function (x) { return /新建|已有/.test(x); }));
  pass('无生命周期红', fHollow.some(function (x) { return /生命周期/.test(x); }));

  // §4.2-624 ≥2026-10-16：待填占位 + 预修改后 SHA 与开刀 commit 角色分钉
  const shaTian =
    '文档版本：2026-10-16a\n预修改：启动\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '## SHA 关系\n| 关系 | SHA | 语义 |\n|---|---|---|\n| 预修改后 SHA | 待填 | 钉死 |\n';
  pass('624 待填占位红', checkPlanAuditStd(shaTian).some(function (x) { return /待填/.test(x); }));
  const shaSame =
    '文档版本：2026-10-16a\n预修改：启动\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '执行记录：预修改后 SHA：`9f4e5c1d`；开刀 commit：`9f4e5c1d`。\n';
  pass('624 预修改后=开刀红', checkPlanAuditStd(shaSame).some(function (x) { return /角色分钉|不得等于开刀/.test(x); }));
  const shaSplit =
    '文档版本：2026-10-16a\n预修改：启动\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '执行记录：开刀 commit：`9f4e5c1d`；预修改后 SHA：`596afe88`。\n';
  pass('624 角色分钉不误红', !checkPlanAuditStd(shaSplit).some(function (x) { return /角色分钉|不得等于开刀|待填/.test(x); }));

  const sameBody =
    '文档版本：2026-11-18a\n预修改：启动\n状态：已开刀\n写作成稿：齐\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：`aaaaaaaa`\n开刀 commit：`aaaaaaaa`\n预修改后 SHA：`bbbbbbbb`\n';
  pass('624 同体 SHA 红', checkPlanAuditStd(sameBody).some(function (x) { return /同体 SHA/.test(x); }));
  const shaPlace =
    '文档版本：2026-11-18a\n预修改：启动\n状态：已开刀\n写作成稿：齐\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：（开工当轮重钉当时的 HEAD）\n开刀 commit：`9f4e5c1d`\n预修改后 SHA：`596afe88`\n';
  pass('624 取证占位红', checkPlanAuditStd(shaPlace).some(function (x) { return /开工当轮重钉/.test(x); }));
  const shaOldSame =
    '文档版本：2026-11-17a\n预修改：启动\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：`aaaaaaaa`\n开刀 commit：`aaaaaaaa`\n预修改后 SHA：`bbbbbbbb`\n';
  pass('624 同体 SHA 不追溯 11-17', !checkPlanAuditStd(shaOldSame).some(function (x) { return /同体 SHA/.test(x); }));

  const good =
    '文档版本：2026-10-10j\n预修改：启动\n## 精确实现\n扩现网 `content/player-shell/tenonrailMiniSyncTrack.js`\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`a943e1fc`\n' +
    '### 字段生命周期：`is-cut-loading`\n初值无 class\n' +
    'el.classList.add(\'is-cut-loading\');\n';
  pass('齐套绿', checkPlanAuditStd(good).length === 0);

  const mix =
    '文档版本：2026-10-10j\n预修改：启动\n## 精确实现\n' +
    'syncLoading(env)\nfunction show(core){}\n## 预修改后 SHA\n预修改后 SHA 钉死：`deadbeef`\n';
  pass('API 混名红', checkPlanAuditStd(mix).some(function (x) { return /混用/.test(x); }));

  const fakeFull =
    '文档版本：2026-10-10k\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    '整份审吸纳。状态自洽过了。\n';
  pass('窄扫冒充整份审红', checkPlanAuditStd(fakeFull).some(function (x) { return /十六类|冒充|§4\.2-541/.test(x); }));
  const notFull =
    '文档版本：2026-10-10k\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n审法：窄扫。不等于全量扫。不等于穷尽。\n';
  pass(
    '不等于全量扫不冒充',
    !checkPlanAuditStd(notFull).some(function (x) { return /十六类|冒充|§4\.2-541/.test(x); })
  );

  function sixteenRows(withAnchor) {
    const cats = SCAN_CATS;
    let t =
      '文档版本：2026-10-10l\n预修改：启动\n## 精确实现\n扩现网\n' +
      '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
      '## 审核自查（全量扫）\n| 类 | 结论 | 硬锚 |\n|---|---|---|\n';
    cats.forEach(function (c, i) {
      const verd = i % 5 === 0 ? '漏' : i % 7 === 0 ? '不适用' : '齐';
      const anc = withAnchor
        ? '`docs/鲁班锁-方案审核标准.md` `rg -n`'
        : '状态过了';
      t += '| ' + c + ' | ' + verd + ' | ' + (verd === '齐' ? anc : '—') + ' |\n';
    });
    t += '整份审。\n';
    return t;
  }

  pass(
    '十六类表齐绿 k',
    checkPlanAuditStd(sixteenRows(true).replace('2026-10-10l', '2026-10-10k')).filter(function (x) {
      return /十六类|冒充|541/.test(x);
    }).length === 0
  );

  const qiBare = sixteenRows(false);
  pass('齐无硬锚红', checkPlanAuditStd(qiBare).some(function (x) { return /硬锚|§4\.2-542/.test(x); }));

  const qiGood = sixteenRows(true);
  pass(
    '齐有硬锚绿',
    checkPlanAuditStd(qiGood).filter(function (x) {
      return /硬锚|542/.test(x);
    }).length === 0
  );

  const mHangBare =
    '文档版本：2026-10-10m\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    'checkPlanAuditStd §4.2-540\n';
  pass(
    'm 缺挂口红',
    checkPlanAuditStd(mHangBare).some(function (x) {
      return /挂口|§4\.2-543/.test(x);
    })
  );
  const mHangOk =
    mHangBare + '挂口 `tenonrail-plan-gate.cjs:1027`\n## 探针合同\n| 失败判据 | sticky |\n| key | k |\n| persist | 失败 |\n';
  pass(
    'm 挂口+探针绿',
    checkPlanAuditStd(mHangOk).filter(function (x) {
      return /543|挂口|失败判据|key|persist/.test(x);
    }).length === 0
  );
  const mProbeBare =
    '文档版本：2026-10-10m\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    'checkPlanAuditStd 挂口 `tenonrail-plan-gate.cjs:1027`\n## 探针合同\nvia=js\n';
  pass(
    'm 探针缺判据红',
    checkPlanAuditStd(mProbeBare).some(function (x) {
      return /失败判据|543/.test(x);
    })
  );

  const thin11 =
    '文档版本：2026-10-11a\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    '## 函数推演\n对的走法 错的走法\n' +
    '| 现象 | 对的走法 | 错的走法 | 赋值 |\n|---|---|---|---|\n' +
    '| 空窗 | stub | 无正文 | Fill.run |\n';
  pass(
    '11 只圆已选刀红',
    checkPlanAuditStd(thin11).some(function (x) {
      return /545|只圆|互不蕴含|两个文件/.test(x);
    })
  );
  pass(
    '10s 不追溯证伪',
    checkPlanAuditStd(
      '文档版本：2026-10-10s\n预修改：启动\n## 精确实现\n扩现网\n' +
        '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
        '## 函数推演\n对的走法 错的走法\n| 现象 | 对的走法 | 错的走法 | 赋值 |\n|---|---|---|---|\n| 空窗 | a | b | Fill.run |\n'
    ).filter(function (x) {
      return /545|只圆|两个文件/.test(x);
    }).length === 0
  );
  const fat11 =
    '文档版本：2026-10-11a\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    '证伪：互不蕴含。禁止只圆已选刀。\n' +
    '## 函数推演\n对的走法 错的走法\n' +
    '| 现象 | 对的走法 | 错的走法 | 赋值 |\n|---|---|---|---|\n' +
    '| 空窗 | 有包走 flush | `_cutPending` return | `lyricSplitMiss.js:24` `tenonrailLyricRetry.js:39` |\n';
  const hangOld =
    '文档版本：2026-10-20h\n预修改：启动\n## 精确实现\n扩现网\n' +
    '## 预修改后 SHA\n预修改后 SHA 钉死：`aabbccdd`\n' +
    '挂口 `tenonrail-plan-gate.cjs:1163` `checkWriteShell`\n';
  pass(
    '20h 挂口行号对不上函数红',
    checkPlanAuditStd(hangOld).some(function (x) { return /684|不在 tenonrail-plan-gate/.test(x); })
  );
  const gateLines = fs.readFileSync(path.join(repoRoot(), 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8').split(/\r?\n/);
  let liveHang = 0;
  for (let i = 0; i < gateLines.length; i++) {
    if (/\.checkWriteShell\(md\)/.test(gateLines[i])) { liveHang = i + 1; break; }
  }
  const hangNow = hangOld.replace('1163', String(liveHang));
  pass(
    '20h 挂口行号对上函数绿',
    checkPlanAuditStd(hangNow).filter(function (x) { return /684|不在 tenonrail-plan-gate/.test(x); }).length === 0
  );
  pass(
    '20g 不追溯挂口行号',
    checkPlanAuditStd(hangOld.replace('2026-10-20h', '2026-10-20g')).filter(function (x) {
      return /684|不在 tenonrail-plan-gate/.test(x);
    }).length === 0
  );

  pass(
    '11 两条错走法绿',
    checkPlanAuditStd(fat11).filter(function (x) {
      return /545|只圆|两个文件/.test(x);
    }).length === 0
  );

  if (require.main === module) {
    console.log(lines.join('\n'));
    console.log(ok ? 'ok=true' : 'ok=false');
    process.exit(ok ? 0 : 1);
  }
  return { ok: ok, lines: lines };
}

module.exports = {
  checkPlanAuditStd: checkPlanAuditStd,
  needsAuditStd: needsAuditStd,
  needsAuditStdK: needsAuditStdK,
  needsAuditStdL: needsAuditStdL,
  needsAuditStdM: needsAuditStdM,
  needsAuditStd11: needsAuditStd11,
  checkFalsifyChosen: checkFalsifyChosen,
  checkHangLineLive: checkHangLineLive,
  needsHangLineLive: needsHangLineLive,
  countCatCoverage: countCatCoverage,
  rowHasVerifiableAnchor: rowHasVerifiableAnchor,
  selfCheck: selfCheck,
};

if (require.main === module) selfCheck();
