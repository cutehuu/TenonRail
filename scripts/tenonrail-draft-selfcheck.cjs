'use strict';
/**
 * 鲁班锁 · 稿面一次跑齐自查聚合器（DRAFT-SELF-CHECK）
 *
 *   node scripts/tenonrail-draft-selfcheck.cjs docs/wip/_drafts/某稿.md
 *   node scripts/tenonrail-draft-selfcheck.cjs <稿> --only=preflight,apply,census
 *   node scripts/tenonrail-draft-selfcheck.cjs <稿> --json
 *
 * 多面＝六面转调现成命令＋本件独有面（含 2026-11-20h `orderalign`：落刀步序↔--order 表）。
 *   draft      node scripts/tenonrail-plan-gate.cjs --draft=<稿>
 *   gate       node scripts/tenonrail-plan-gate.cjs --check=<稿>
 *   preflight  node scripts/tenonrail-plan-preflight.cjs <稿>
 *   apply      node scripts/tenonrail-plan-apply.cjs --check <稿>（无 ```diff 则跳过，落刀正文为施工语言）
 *   anchor     node scripts/tenonrail-plan-anchor-check.cjs --plan=<稿>
 *   sections   从 gate 的输出里归因「节号／编号连续性」那一族（§4.2-135，判据本体在 tenonrail-plan-rows.cjs）
 *   census     实测红（gate∪preflight）↔ §开刀轮红清单 申报逐条对账（两向差集都点名）
 *   placeholder稿内围栏外未填的 @@X@@ 与裸 @@ 计数（成对行锚由 anchor 面判，本面不复刻）
 * 输出＝「还差哪几格」清单（每行＝面名＋格名或键名＋稿内行号），不落全表。
 * 退码：0＝只剩申报过的红；1＝有差格；2＝取不到稿或没给路径（不静默打印成功）。
 *
 * ★本件的边界（必须随输出打印，也写死在注释里）：它只测闸绿不测写对——绿≠验收。
 *   它替代不了开刀前三轮查漏、§4.2-712 三审三核、五件套、双门＋preflight 那四道地板。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const BANNER = '[边界] 本件只测闸绿不测写对；绿≠验收（DRAFT-SELF-CHECK）';
const HUNK_RE = /^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/;
const PLACEHOLDER_RE = /@@[A-Za-z0-9_][A-Za-z0-9_.-]*@@/;
const LEDGER_HEADING = /^##\s*开刀轮红清单/;
const ANY_HEADING = /^##\s+/;

const FACES = ['draft', 'gate', 'preflight', 'apply', 'anchor', 'sections', 'census', 'placeholder', 'dupsection', 'landing', 'orderalign', 'claimcover', 'intentmap', 'anchored', 'handwrite'];

const CMDS = {
  draft: { script: 'scripts/tenonrail-plan-gate.cjs', args: function (rel) { return ['--draft=' + rel]; } },
  gate: { script: 'scripts/tenonrail-plan-gate.cjs', args: function (rel) { return ['--check=' + rel]; } },
  preflight: { script: 'scripts/tenonrail-plan-preflight.cjs', args: function (rel) { return [rel]; } },
  apply: { script: 'scripts/tenonrail-plan-apply.cjs', args: function (rel) { return ['--check', rel]; } },
  anchor: { script: 'scripts/tenonrail-plan-anchor-check.cjs', args: function (rel) { return ['--plan=' + rel]; } }
};

function readLines(abs) {
  return String(fs.readFileSync(abs, 'utf8')).replace(/\r\n/g, '\n').split('\n');
}

const QUOTE_NEIGHBOURS = '「」『』（）()【】“”';

function quoted(row, at, len) {
  const before = row.line.slice(Math.max(0, at - 1), at);
  const after = row.line.slice(at + len, at + len + 1);
  const wrapped = (before && QUOTE_NEIGHBOURS.indexOf(before) >= 0) || (after && QUOTE_NEIGHBOURS.indexOf(after) >= 0);
  return wrapped || inTick(row.spans, at);
}

/** 围栏外的行；反引号或引号包起来的 `@@X@@` 是"形名引用"，不是未填占位。 */
function outsideFences(lines) {
  const out = [];
  let inFence = false;
  lines.forEach(function (line, idx) {
    if (/^\u0060{3}/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;
    const spans = [];
    const tick = /`[^`]*`/g;
    let m;
    while ((m = tick.exec(line))) spans.push([m.index, m.index + m[0].length]);
    out.push({ line: line, n: idx + 1, spans: spans });
  });
  return out;
}

function inTick(spans, at) {
  return spans.some(function (s) { return at + 1 > s[0] && at < s[1]; });
}

function ledgerZoneLines(lines) {
  const start = lines.findIndex(function (l) { return LEDGER_HEADING.test(l); });
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (ANY_HEADING.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).map(function (l, i) { return { line: l, n: start + i + 1 }; });
}

/** §开刀轮红清单 的表行第二格＝申报的红原文。 */
function declaredReds(zone) {
  const out = [];
  if (!zone) return out;
  zone.forEach(function (row) {
    const l = row.line;
    if (!/^\|/.test(l) || /^\|\s*[-:]+\s*\|/.test(l)) return;
    const cells = l.split('|').map(function (c) { return c.trim(); });
    if (cells.length < 4 || /^#$/.test(cells[1]) || /红项原文/.test(cells[2])) return;
    const text = cells[2] || '';
    if (!text) return;
    out.push({ text: text.replace(/`/g, ''), n: row.n });
  });
  return out;
}

function measuredReds(parsed) {
  const out = [];
  (parsed.gate ? parsed.gate.fails : []).forEach(function (f) { out.push(f); });
  (parsed.preflight ? parsed.preflight.reds : []).forEach(function (f) { out.push(f); });
  return out;
}

function norm(s) {
  return String(s).replace(/[`＊*]/g, '').replace(/\s+/g, ' ').trim();
}

function spawn(spec, rel) {
  const abs = path.join(ROOT, spec.script.replace(/\//g, path.sep));
  // 必须带 TENONRAIL_EVOLVE_RERUN=1：进化缓存会让闸"文件未变"直接退 0 且一条都不打（11-03 在册那条），
  // 聚合器要是吃了缓存，它自己就成了第二枚假绿——这一形由 local/knife-speed-tools 的夹具反证。
  const env = {};
  Object.keys(process.env).forEach(function (k) { env[k] = process.env[k]; });
  env.TENONRAIL_EVOLVE_RERUN = '1';
  const r = cp.spawnSync(process.execPath, [abs].concat(spec.args(rel)), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: env
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  return { status: r.status, lines: out.replace(/\r\n/g, '\n').split('\n') };
}

function runFace(name, rel, lines) {
  const r = spawn(CMDS[name], rel);
  const headLineOf = function (re) {
    for (let i = 0; i < (lines || []).length; i++) if (re.test(lines[i])) return i + 1;
    return 0;
  };
  const res = { face: name, status: r.status, lines: r.lines, fails: [], reds: [], gaps: [], note: '' };
  let pendingMissing = false;
  r.lines.forEach(function (line, idx) {
    if (name === 'draft') {
      if (/^\[写作\] 未写完/.test(line)) pendingMissing = true;
      else if (/^\[写作\]/.test(line)) pendingMissing = false;
      else if (pendingMissing && /^  - (.+)$/.test(line)) {
        const nm = line.slice(4);
        const stem = nm.replace(/节$/, '');
        const at = headLineOf(new RegExp('^##\\s*' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        res.gaps.push({ item: nm + (at ? '' : '（NA：稿内找不到该节标题，故无自身行号）'), n: at });
      }
      return;
    }
    if (name === 'preflight') {
      const m = line.match(/^\[FAIL\] 预演红 (\d+) 条/);
      if (m) res.note = '预演红 ' + m[1] + ' 条';
      const r2 = line.match(/^  \[([^\]]+)\] (.+)$/);
      if (r2) res.reds.push('[' + r2[1] + '] ' + r2[2]);
      return;
    }
    const f = line.match(/^\[FAIL\] (.+)$/);
    if (f) res.fails.push(f[1]);
    if (name === 'anchor') {
      const a = line.match(/diff块=(\d+) 比对行=(\d+) 错锚=(\d+)/);
      if (a) res.note = 'diff块=' + a[1] + ' 比对行=' + a[2] + ' 错锚=' + a[3];
    }
  });
  if (name === 'gate') {
    res.fails = res.fails.filter(function (x) { return !/^第二道门闸未过/.test(x); });
  }
  // 退非零却一条明细都没解析出来＝读数是坏的，不许当成"这一面没事"（提速 2.0 ④ 同族：坏读数当场红、不写占位绿）
  const detail = res.fails.length + res.reds.length + res.gaps.length;
  if (res.status !== 0 && res.status !== null && detail === 0) {
    res.gaps.push({ item: '退出码 ' + res.status + ' 且明细取不到（NA，不许当绿）', n: 0 });
  }
  return res;
}

/** 独立成行（去掉行尾标点与空白后正好等于该形）才算"未填占位"；散文与题面逐字里的出现一律不算。
 *  取舍写进方案 §已拍板 与 §未闭合项：宁可漏报叙述里的占位，也不逼写窗把派单题面的逐字删掉。 */
function slotOnly(line, tok) {
  const t = String(line).trim().replace(/[。．.，,、：:；;！？!?）)】」』]*$/, '').trim();
  return t === tok;
}

/** 纯函数一：稿面未填占位与裸 @@ 扫描（只扫独立成行的槽位；块内行锚交给 anchor 面）。 */
function scanPlaceholders(lines) {
  const ph = [];
  outsideFences(lines).forEach(function (row) {
    let at = 0;
    for (;;) {
      const m = PLACEHOLDER_RE.exec(row.line.slice(at));
      if (!m) break;
      const start = at + m.index;
      if (!quoted(row, start, m[0].length) && slotOnly(row.line, m[0])) ph.push({ item: '未填占位 ' + m[0], n: row.n });
      at = start + 1;
    }
    if (ph.some(function (x) { return x.n === row.n; })) return;
    const bare = row.line.indexOf('@@');
    if (bare >= 0 && !HUNK_RE.test(row.line) && !quoted(row, bare, 2) && slotOnly(row.line, '@@')) {
      ph.push({ item: '裸 @@（成对行锚由 anchor 面判，本面只记位置）', n: row.n });
    }
  });
  return ph;
}

/** 纯函数二：实测红 ↔ 申报红 对账。红＝实测没申报（硬）；申报没实测＝WARN（稿里合法申报
 *  「落刀才自消／落刀态新增」那两形，判红就会逼写窗删申报，那是掩蔽）。两侧都必须带明细。 */
function censusPairs(declared, measured, zoneFound) {
  const gaps = [];
  const warns = [];
  if (!zoneFound) {
    /* 2026-11-16v：零实测、零申报时缺这一节不算红。
       这一节的唯一用途是「把实测红逐条申报」，两侧都空就没有可对账的对象。
       撞到它的真实场景是取证件：`--shell --genre=取证件` 只出 4 节、不含本节，
       照骨架写出来的取证件因此必红（实测 P1-01a 唯一红条就是这条），
       等于「骨架与判据不同源」的旧病换个体裁复发。有实测红却缺节，照旧硬红。 */
    const m = measured || [];
    const d = declared || [];
    if (m.length || d.length) {
      gaps.push({ item: '缺节：§开刀轮红清单 不在稿里（实测 ' + m.length + ' 枚／申报 ' + d.length + ' 枚，无从对账）', n: 0 });
    }
    return { gaps: gaps, warns: warns };
  }
  const hitOf = function (a, list) {
    const na = norm(a);
    return list.filter(function (d) {
      const nb = norm(d.text !== undefined ? d.text : d);
      return nb.indexOf(na.slice(0, 24)) >= 0 || na.indexOf(nb.slice(0, 24)) >= 0;
    })[0];
  };
  measured.forEach(function (m) {
    if (!hitOf(m, declared)) gaps.push({ item: '实测红未申报：' + m, n: 0 });
  });
  declared.forEach(function (d) {
    if (!hitOf(d.text, measured)) warns.push({ item: '申报红无实测（申报与实测不同形或那一枚已自消，请订正这一行）：' + d.text, n: d.n });
  });
  return { gaps: gaps, warns: warns };
}

/**
 * 2026-11-19 · 拍板覆盖（纯函数，check() 与套件反锁共用）。
 * 每条拍板要么在 §分刀 里挂到某把刀、而那把刀在落刀正文里至少一步；要么明写「本刀不落：第 N 条＋理由」。
 * 只对 文档版本 ≥ 2026-11-19 的稿生效：存量不追溯，否则老稿成片红。
 */
function claimCoverGaps(mdText) {
  const md = String(mdText || '');
  const ver = (md.match(/^文档版本[:：]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/m) || [])[1] || '';
  const secOf = function (title) {
    const m = new RegExp('^##\\s*' + title + '\\s*$', 'm').exec(md);
    if (!m) return null;
    const rest = md.slice(m.index + m[0].length);
    const nxt = rest.search(/^##\s/m);
    return nxt < 0 ? rest : rest.slice(0, nxt);
  };
  const claims = secOf(/^<!-- tenonrail-intent /m.test(md) ? '施工依据（技术判断）' : '已拍板');
  if (claims == null) return { gaps: [], note: '无 §已拍板' };
  const ns = [];
  String(claims).split(/\r?\n/).forEach(function (ln) {
    const m = ln.match(/^\|\s*(\d+)\s*\|\s*([^|]*)\|/);
    if (!m) return;
    const body = String(m[2] || '').trim();
    if (!body || body === '决定' || body === '待填') return;
    ns.push(Number(m[1]));
  });
  const declared = [];
  (md.match(/本刀不落[：:]?\s*第?\s*([\d、,，和及 ]+)\s*条/g) || []).forEach(function (s) {
    (s.match(/\d+/g) || []).forEach(function (d) { declared.push(Number(d)); });
  });
  /* 覆盖靠编号认：落刀正文每一块的引导行写「拍板 N」（可多号），机器才认第 N 条被覆盖。
     不按「步数 ≥ 拍板数」判——那会把两块步算成覆盖四条拍板，逼作者写假申报。 */
  const covered = [];
  (String(secOf('落刀正文') || '').match(/拍板\s*([\d、,，和及 ]+)/g) || []).forEach(function (s) {
    (s.match(/\d+/g) || []).forEach(function (d) { covered.push(Number(d)); });
  });
  const fendao = secOf('分刀');
  const gaps = [];
  const fresh = ver >= '2026-11-19';
  if (fresh && ns.length >= 3) {
    const uncovered = ns.filter(function (n) {
      return covered.indexOf(n) < 0 && declared.indexOf(n) < 0;
    });
    if (uncovered.length) {
      gaps.push({
        item: '拍板 ' + ns.length + ' 条，落刀正文只认到 ' + covered.length + ' 条（按引导行「拍板 N」）：第 '
          + uncovered.join('、') + ' 条既没有落刀步，也没写「本刀不落：第 N 条＋理由」。§分刀 '
          + (fendao == null ? '整节缺失' : (String(fendao).replace(/\s+/g, '').length ? '有内容' : '是空的'))
          + ' —— 分刀空＝没人把拍板拆成刀，后面链条无人对账。',
        n: 0
      });
    }
  }
  return { gaps: gaps, note: '拍板 ' + ns.length + ' 条／落刀认到 ' + covered.length + ' 条／申报 ' + declared.length + ' 条' + (fresh ? '' : '（老稿不追溯）') };
}

function allWarns(parsed) {
  return Object.keys(parsed).reduce(function (acc, k) { return acc.concat(parsed[k].warns || []); }, []);
}

function skipDiffFaces(lines) {
  return !lines.some(function (l) { return /^```diff\b/.test(l); });
}

function check(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  const problems = [];
  if (!fs.existsSync(abs)) {
    return { fatal: '取不到稿：' + rel, problems: [], parsed: {} };
  }
  const lines = readLines(abs);
  const parsed = {};
  const skipDiff = skipDiffFaces(lines);
  FACES.forEach(function (name) {
    if (!CMDS[name]) return;
    if (skipDiff && (name === 'apply' || name === 'anchor')) {
      parsed[name] = {
        face: name, status: 0, fails: [], reds: [], gaps: [],
        note: '无 ```diff，跳过（落刀正文为施工语言）'
      };
      return;
    }
    parsed[name] = runFace(name, rel, lines);
  });
  // sections：判据本体在 tenonrail-plan-rows.cjs（§4.2-135），本面只把门2 输出里那一族归出来并补上稿内行号。
  const headLine = function (re) {
    for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
    return 0;
  };
  const sec = (parsed.gate ? parsed.gate.fails : []).filter(function (x) {
    return /§4\.2-135|已拍板编号|缺已拍板第|自测回归缺已拍板第/.test(x);
  }).map(function (t) {
    return { item: t, n: /自测回归/.test(t) ? headLine(/^##\s*自测回归/) : headLine(/^##\s*已拍板/) };
  });
  parsed.sections = { face: 'sections', gaps: sec, note: '转调门2，不建第二家判定' };
  // placeholder：围栏外、且不在反引号形名引用里的未填占位与裸 @@
  const ph = scanPlaceholders(lines);
  parsed.placeholder = { face: 'placeholder', gaps: ph, note: '围栏外扫描' };
  /* dupsection（2026-11-19）：同名 `## ` 出现多次＝判据只读第一份，后面那份被静默忽略。
     实证：一份稿里 7 对「骨架占位 ＋ 实内容」并存，实现审计永远读到「未落刀」，假红二十几条。
     本面不进 census 对账——它是真错，要修，不是靠申报能消的。 */
  {
    const at = {};
    lines.forEach(function (l, i) {
      const m = /^##\s+(.+?)\s*$/.exec(l);
      if (!m) return;
      const k = m[1];
      (at[k] = at[k] || []).push(i + 1);
    });
    const dup = Object.keys(at).filter(function (k) { return at[k].length > 1; }).map(function (k) {
      return {
        item: '重复节「' + k + '」出现 ' + at[k].length + ' 次（第 ' + at[k].join('、') + ' 行）：'
          + '判据只读第一份，后面那份被静默忽略。处置：保留内容最长的一份，删掉其余（骨架占位常在前面）。',
        n: at[k][0]
      };
    });
    parsed.dupsection = { face: 'dupsection', gaps: dup, note: dup.length ? '' : '无同名节' };
  }
  /* claimcover（2026-11-19）：拍板 N 条 vs 落刀步 M 步 vs §分刀 映射。
     实证：11-18 付费方案 7 条拍板、落刀正文 1 步、§分刀 空 —— 照样过闸、还落了一刀，
     剩下六件（七平台包／网页七钮／App 七钮／站长开关／废旧两壳／接口空保持免费）一个字没写。
     只对 ≥2026-11-19 的新稿生效，存量不追溯（否则老稿成片红）。 */
  {
    const cc = claimCoverGaps(lines.join('\n'));
    parsed.claimcover = { face: 'claimcover', gaps: cc.gaps, note: cc.note };
  }
  /* intentmap（2026-11-19 主人定，常驻）：原话 → 翻译 → 落点 → 验收 四段留痕。
     同日两例：①「绿色胶囊付费开关」被落实成「一行文字＋开/关」，名字还改成「免费频道」；
     ②「消息列表/详情、名字、头像都缓存本地」做了缓存管理器，但进页面那条路不读盘，等于一半。
     两次都是自然语言到代码中间那层翻译没人核、没留痕。判据在 tenonrail-intent-map.cjs（7 条自证）。 */
  {
    let im;
    try {
      im = require('./tenonrail-intent-map.cjs').inspect(lines.join('\n'));
    } catch (e) {
      im = { gaps: [{ item: '意图对照器没跑成：' + String((e && e.message) || e).slice(0, 80), n: 0 }], note: '' };
    }
    parsed.intentmap = { face: 'intentmap', gaps: im.gaps, note: im.note };
  }
  /* anchored（2026-11-20）：§已拍板 每条都必须指到盘上一行。
     来历：2026-11-19 那份稿 4 条拍板全无锚 → --fill 停机（filledHeart 0）→
     我把「停机不编」误读成「机器不会填」，从空白节点手写 9 节结构，返工五六轮。
     机器能拦「你现在能不能写」，拦不住「你为什么要手写」——
     除非把「拍板必须有锚」变成开刀前必须绿的一条。
     只对「文档版本 ≥ 2026-11-20 且落刀正文已有步」的稿生效（存量不追溯）。 */
  {
    const all = lines.join('\n');
    const ver = (all.match(/文档版本[：:]\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
    const freshA = ver >= '2026-11-20';
    const ag = [];
    let secA = '';
    {
      const title=/^<!-- tenonrail-intent /m.test(all) ? '施工依据（技术判断）' : '已拍板';
      const mm=new RegExp('(?:^|\\n)##\\s*'+title+'[^\\n]*\\n([\\s\\S]*?)(?=\\n## |\\s*$)').exec(all);
      secA = mm ? mm[1] : '';
    }
    let stepsA = 0;
    try { stepsA = (require('./lib/tenonrail-knife-machine.cjs').inspect(all).judged || []).length; } catch (e) { stepsA = 0; }
    let noteA = freshA ? '拍板 ' + (secA ? secA.split('\n').filter(function (l) { return /^\|\s*\d+\s*\|/.test(l.trim()); }).length : 0) + ' 条' : '老稿不追溯';
    if (freshA && secA && stepsA > 0) {
      secA.split('\n').forEach(function (lnA) {
        const t = lnA.trim();
        if (!/^\|\s*\d+\s*\|/.test(t)) return;
        const nA = (t.match(/^\|\s*(\d+)/) || [])[1];
        const m = t.match(/((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)/);
        if (!m) {
          ag.push({ n: 0, item: '拍板第 ' + nA + ' 条没有 `路径:行号` 锚：不是可执行条款，--fill 也会因此停机不编。补一个盘上唯一的锚' });
          return;
        }
        const abs = /^(?:content|api|includes|mobile|pay)\//.test(m[1])
          ? require('./lib/tenonrail-paths.cjs').absOf(m[1]) : path.join(ROOT,m[1]);
        if (!fs.existsSync(abs)) {
          ag.push({ n: 0, item: '拍板第 ' + nA + ' 条的锚文件不在盘上：' + m[1] });
          return;
        }
        let cnt = 0;
        try { cnt = fs.readFileSync(abs, 'utf8').split('\n').length; } catch (e) { cnt = 0; }
        if (cnt && Number(m[2]) > cnt) {
          ag.push({ n: 0, item: '拍板第 ' + nA + ' 条行号越界：' + m[1] + ':' + m[2] + '（该文件只有 ' + cnt + ' 行）' });
        }
      });
      if (ag.length) noteA = '拍板 ' + secA.split('\n').filter(function (l) { return /^\|\s*\d+\s*\|/.test(l.trim()); }).length + ' 条／' + ag.length + ' 条无锚或越界';
    }
    parsed.anchored = { face: 'anchored', gaps: ag, note: noteA };
  }
  /* handwrite（2026-11-20，主人要求「只要开始手写，就给你指一条正路」）：
     机器能铺的 22 个节，铺过就在标题行盖 `<!-- tenonrail:fill -->`。
     这一面查：有正文/数据行、却没有标记的节 ⇒ 点名，并给出正路。
     不是禁止手写——是手写必须经过一次机器骨架，或者写明「手写理由：…」（≥10 字）。
     只对 ≥2026-11-20 的稿生效，存量不追溯。 */
  {
    const hw = [];
    const allH = lines.join('\n');
    const verH = (allH.match(/文档版本[：:]\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
    let noteH = verH >= '2026-11-20' ? '' : '老稿不追溯（' + (verH || '未写版本') + '）';
    if (verH >= '2026-11-20') {
      let fh = null;
      try { fh = require('./lib/tenonrail-draft-fill-heart.cjs'); } catch (e) { fh = null; }
      if (fh && Array.isArray(fh.MACHINE_SECTIONS)) {
        let checked = 0;
        fh.MACHINE_SECTIONS.forEach(function (title) {
          /* 落刀正文不是表格节，是施工语言，另有 landing 面管，不在这里判 */
          if (title === '落刀正文') return;
          checked += 1;
          const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const mm = new RegExp('(?:^|\\n)##\\s*' + esc + '([^\\n]*)\\n([\\s\\S]*?)(?=\\n## |\\s*$)').exec(allH);
          if (!mm) return;
          const head = mm[1] || '';
          const body = mm[2] || '';
          if (head.indexOf(fh.FILL_MARK) >= 0) return;            /* 机器铺过 */
          if (fh.isBlankOrShell(body)) return;                     /* 空/空壳，不算手写 */
          if (/手写理由：\s*\S{10,}/.test(body)) return;           /* 写明理由，放行 */
          hw.push({
            n: 0,
            item: '§' + title + ' 是手写的：这一节机器能铺骨架（表头／列数／拍板覆盖行），你从空白写会漏列、错列。'
              + '正路：node scripts/tenonrail-draft-machine.cjs --fill 落刀正文 --shell --plan=<本稿>，铺完只填数据行；'
              + '确需手写就在本节写「手写理由：…」（≥10 字，说清机器为什么铺不出来）'
          });
        });
        noteH = '查 ' + checked + ' 节／手写 ' + hw.length + ' 节';
      } else {
        noteH = '取不到机器节能名单（fill-heart 未导出 MACHINE_SECTIONS）';
      }
    }
    parsed.handwrite = { face: 'handwrite', gaps: hw, note: noteH };
  }
  /* landing（2026-11-19）：落刀正文机器认不认得出。目的就是「已经好了就别再改这一节」——
     读数行直接给 已完成／可执行／做不到／认不出，写窗不用逐条猜，也不会把已通过的推翻重写。 */
  {
    let ln = { probs: [], read: '', steps: 0 };
    try {
      const km = require('./lib/tenonrail-knife-machine.cjs');
      const r = km.inspect(lines.join('\n'));
      ln.read = (r.lines || []).filter(function (x) { return /^\[读数\]/.test(x); })[0] || '';
      ln.probs = (r.lines || []).filter(function (x) { return /^\[认不出\]|^\[做不到\]/.test(x); });
      ln.steps = (r.judged || []).length;
    } catch (e) {
      ln.probs = [{ item: '落刀正文取数没跑成：' + String((e && e.message) || e).slice(0, 80), n: 0 }];
    }
    parsed.landing = {
      face: 'landing',
      gaps: ln.probs.length
        ? [{ item: '落刀正文明细：' + ln.probs.slice(0, 3).join('　／　') + (ln.probs.length > 3 ? '　等 ' + ln.probs.length + ' 条' : ''), n: 0 }]
        : (ln.steps ? [] : [{
          item: '落刀正文零步：机器不代笔（.js 产品刀的渲染器只覆盖安卓开屏／values styles／listingPhp 三类）。'
            + '机器认得的两种写法：①`把 X 换成：` ＋ 新块围栏（它的下一个非空行不能再是「换成：」）；'
            + '②「块 N：…。原文：」＋ 旧块围栏 ＋ 单独一行 `换成：` ＋ 新块围栏。写好后跑 '
            + 'tenonrail-plan-cut --check 取读数：只修「可执行」那几条，「已完成」不要动。',
          n: 0
        }]),
      note: ln.steps ? (ln.read || ('落刀正文 ' + ln.steps + ' 步')) : '落刀正文零步'
    };
  }
  /* orderalign（2026-11-20，施工顺序图第 6 步）：落刀拆步与当场 --order 表逐步一致。
     只读、不 spawn；不一致归 A 层差格（exit 1），不进 C 层 plan-cut。 */
  {
    let oa = { gaps: [], note: '' };
    try {
      const ord = require('./lib/tenonrail-draft-order.cjs');
      const r = ord.checkLandOrderAlign(lines.join('\n'), { root: ROOT });
      if (r.skipped) {
        oa.note = r.note || '零步跳过';
      } else if (!r.ok) {
        oa.gaps = (r.gaps || []).map(function (g) {
          return { item: '落刀↔order：' + g.item, n: g.n || 0 };
        });
        oa.note = r.note || '';
      } else {
        oa.note = r.note || '对表齐';
      }
    } catch (e) {
      oa.gaps = [{ item: 'orderalign 取数没跑成：' + String((e && e.message) || e).slice(0, 96), n: 0 }];
    }
    parsed.orderalign = { face: 'orderalign', gaps: oa.gaps, note: oa.note };
  }
  // census：实测红 ↔ 申报红 两向对账
  const zone = ledgerZoneLines(lines);
  const declared = declaredReds(zone);
  const measured = measuredReds(parsed);
  const cen = censusPairs(declared, measured, zone !== null);
  parsed.census = {
    face: 'census',
    gaps: cen.gaps,
    warns: cen.warns,
    note: '实测 ' + measured.length + ' 枚／申报 ' + declared.length + ' 枚'
  };
  FACES.forEach(function (name) {
    const p = parsed[name];
    if (!p) return;
    (p.gaps || []).forEach(function (g) { problems.push(name + '：' + g.item + (g.n ? '（稿第 ' + g.n + ' 行）' : '')); });
    (p.reds || []).forEach(function (t) {
      if (/§4\.2-663/.test(t)) return; // 翻面项归开刀轮，已由 census 管申报，不重复列
    });
    if (p.fails && (name === 'apply')) {
      p.fails.forEach(function (t) { problems.push(name + '：' + t); });
    }
  });
  return { problems: problems, parsed: parsed };
}

function main() {
  const argv = process.argv.slice(2);
  const rel = (argv.filter(function (a) { return !/^-/.test(a); })[0] || '').replace(/\\/g, '/');
  if (!rel) {
    process.stderr.write('[draft-selfcheck] 用法：node scripts/tenonrail-draft-selfcheck.cjs <稿相对路径> [--only=面,面] [--json]\n');
    process.stderr.write(BANNER + '\n');
    return 2;
  }
  const onlyArg = (argv.filter(function (a) { return a.indexOf('--only=') === 0; })[0] || '').slice('--only='.length);
  const want = onlyArg ? onlyArg.split(',').map(function (s) { return s.trim(); }) : FACES;
  const bad = want.filter(function (w) { return FACES.indexOf(w) < 0; });
  if (bad.length) {
    process.stderr.write('[draft-selfcheck] 无此面：' + bad.join('、') + '（可用：' + FACES.join('／') + '）\n');
    return 2;
  }
  const r = check(rel);
  if (r.fatal) {
    process.stderr.write('[draft-selfcheck] ' + r.fatal + '\n');
    process.stderr.write(BANNER + '\n');
    return 2;
  }
  const parsed = {};
  Object.keys(r.parsed).forEach(function (k) { if (want.indexOf(k) >= 0) parsed[k] = r.parsed[k]; });
  const problems = r.problems.filter(function (p) { return want.indexOf(p.split('：')[0]) >= 0; });
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify({ plan: rel, problems: problems, warns: allWarns(parsed), faces: Object.keys(parsed) }, null, 2) + '\n');
  } else {
    FACES.forEach(function (name) {
      const p = parsed[name];
      if (!p) return;
      const n = (p.gaps || []).length + (p.fails || []).length + (p.reds || []).length + (p.warns || []).length;
      process.stdout.write('[面] ' + name + '：' + (p.note ? p.note + '／' : '') + '明细 ' + n + ' 条' + (n ? '' : '（无）') + '\n');
    });
    const warns = allWarns(parsed);
    if (warns.length) {
      process.stdout.write('[申报待订正] ' + warns.length + ' 条（WARN，不判红；逐条给行号，不许静默）：\n');
      warns.forEach(function (w) { process.stdout.write('  ~ ' + w.item + (w.n ? '（稿第 ' + w.n + ' 行）' : '') + '\n'); });
    }
    if (!problems.length) {
      process.stdout.write('[OK] 还差哪几格＝零格（只剩申报过的红）\n');
    } else {
      process.stdout.write('[差格] 还差 ' + problems.length + ' 格：\n');
      problems.forEach(function (p) { process.stdout.write('  - ' + p + '\n'); });
    }
    process.stdout.write(BANNER + '\n');
  }
  return problems.length ? 1 : 0;
}

if (require.main === module) process.exit(main());

module.exports = {
  check: check, FACES: FACES, BANNER: BANNER, declaredReds: declaredReds, ledgerZoneLines: ledgerZoneLines,
  outsideFences: outsideFences, HUNK_RE: HUNK_RE, PLACEHOLDER_RE: PLACEHOLDER_RE,
  scanPlaceholders: scanPlaceholders, censusPairs: censusPairs, claimCoverGaps: claimCoverGaps, quoted: quoted, norm: norm, slotOnly: slotOnly,
  skipDiffFaces: skipDiffFaces
};
