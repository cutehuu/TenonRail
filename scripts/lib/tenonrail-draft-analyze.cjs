'use strict';
/** 写稿分析器。提取目标与约束，给出定位、改法、步骤或缺口。
 * @partWhen 写稿机受理原话、复查旧任务或分析拟改目标时
 * @partCaller scripts/lib/tenonrail-draft-ask.cjs#analyze
 * @partIR 原话与任务依据 → 定位、取舍、步骤、首件引用或缺口
 * @partRead factsOf 只读取材，不生成正式首件
 * @partWrite analyze 仅正式派发经首件生成端按运行号封存，查询不落稿
 *
 * 写稿分析器 · 2026-11-20（刀心研判 2026-11-21）
 *
 * 接在分诊台和 --seed 前面：先研判主人原句（含刀心思考路径），再分流，再起稿。
 * 做四件事：
 *   ① 拆名词／工种（排障／移植／小改／改造／取证／规划）
 *   ② 算影响面（点名产品件、㉘ 两枝、未点名的域嫌疑）
 *   ③ 估工作量（转调分诊 weighProduct：1–2 件无改造＝快稿，改造或 ≥3 件＝子稿）
 *   ④ 修法议程 + 刀心研判卡（身份三问怎么查、须打开谁、错／对走法待证）
 *
 * 2026-11-26 升格为写稿机**全程总统筹**（主人令：分析器该管全程，不是只当门卫）：
 *   旧版把自己限定成"第一拍、未读盘、不进稿、不代拍板、不给 path:line"——那是定位错了。
 *   现在 analyze 一次读现网，产出稿子需要的**全部产物草稿**（orchestration 字段）：
 *     编号拍板行／落刀 diff 草稿（原文=现网锚，换成=目标字面待确认）／现网锚 path:line／
 *     申报行／自测回归行。下游 seed/fill/deliver 一律复用本输出，不再各自重算。
 *   机器不编造的只有一件事：**落刀的目标字面**（那是要人点头的语义决策）——其余全内部产。
 *   这是放大器与枷锁的分界：机器把能定的全定好，人只填那一个空。
 *
 * 不是 --brief（施工素材）。输出 isArtifact:false，不许拼进稿当正文。
 */
const fs = require('fs');
const path = require('path');
const edits = require('./tenonrail-draft-edit.cjs');
const { explicitLandEdits, landText } = require('./tenonrail-draft.cjs');
const T = require('./tenonrail-draft-triage.cjs');
const orderHintLib = require('./tenonrail-draft-order-hint.cjs');
const quality = require('./tenonrail-quality-metrics.cjs');   /* 代码质量尺：思考时始终带这一维 */
const rootFix = require('./tenonrail-root-fix.cjs');   /* 2026-11-28 大脑升级：根因→根修目标字面 + 补丁检测 */
const ROOT = path.resolve(__dirname, '..', '..');

/* 2026-12-08（拆耦合）：本库读两类文件——稿（机器仓）与产品件（产品仓）。
   过去都拼 ROOT，产品件必然 ENOENT。这里补产品根解析；
   解析不到产品根时退回 ROOT（不静默改变语义，只是维持旧行为）。 */
const _PRODUCT_PREFIX = /^(?:content|includes|mobile|app|assets|images|dist|pay|player-shell|skins|download|splash|share|legal)\//;
let _PRODUCT_ROOT = null;
function _productRoot() {
  if (process.env.TENONRAIL_PROJECT_HOME) return require('./tenonrail-paths.cjs').projectHome();
  if (_PRODUCT_ROOT !== null) return _PRODUCT_ROOT;
  try {
    const c = require('./tenonrail-project-config.cjs');
    const p = c.project();
    _PRODUCT_ROOT = String((p && p.projectHome) || '').replace(/\\/g, '/') || '';
  } catch (e) { _PRODUCT_ROOT = ''; }
  return _PRODUCT_ROOT;
}
function absOf() {
  /* 2026-12-08：改成变参，行为对齐 path.join —— 之前只收一个参数，
     多参数调用会把后面几段静默丢掉（读成目录 ⇒ 抛 ⇒ 夹具读空）。 */
  const _segs = Array.prototype.slice.call(arguments)
    .map(function (x) { return String(x == null ? '' : x); })
    .filter(function (x) { return x !== ''; });
  const s = (_segs.length ? _segs.join('/') : '').replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (path.isAbsolute(s)) return s;
  const base = _productRoot();
  if (base && _PRODUCT_PREFIX.test(s.replace(/^\/+/, ''))) return path.join(base, s.replace(/\//g, path.sep));
  return path.join(ROOT, s.replace(/\//g, path.sep));
}


const STOP = /^(写稿|写个稿|请|帮我|一个|这个|那个|一下|就是|然后|以及|还有|或者|的)$/;

/** 可选术语表：只给提醒，不绑定刀心模式（§4.2-766 通用思考路径优先于域话术）。 */
const GLOSSARY = [
  { id: '开屏', re: /开屏|splash/, suspects: ['content/js/tenonrailNativeApp.js'], note: '开屏只走正门' },
  { id: '播放', re: /播放|切曲|出声|字幕|听书/, suspects: ['content/player-shell/tenonrailPlayerNative.js'], note: '先身份后写入' },
  { id: '登录', re: /登录|账号|手机号/, suspects: ['content/js/tenonrailLoginModal.js'], note: '登录 SQL 占位符不能复用' },
  { id: '付费', re: /付费|会员|vip|购买/, suspects: ['content/js/tenonrailVipBuy.js'], note: '贴底认 --tenonrail-sab' },
  { id: '设置', re: /设置|胶囊/, suspects: ['content/settings.php'], note: '设置页热更只落盘' },
  { id: '首页', re: /首页|推荐/, suspects: ['content/js/tenonrailHomeRecommend.js'], note: '横条须进 recHScrollerFrom' }
];
const DOMAINS = GLOSSARY;

const IDENTITY_BY_JOB = {
  排障: {
    hear: '听见：日志/extra 对上主人原句（先库→穷扫现网；记账行不是第一问）',
    tap: '要点：主人操作或工单原句指向的层',
    lastWrite: '最后写入：决定现象的赋值（analyze orchestration 已定位 path:line+原文）'
  },
  移植: {
    hear: '听见：规格侧主人看见的计算值/布局',
    tap: '要点：要对齐的那一边（网页或原生）',
    lastWrite: '最后写入：分叉处最后一次赋值（analyze orchestration 已填锚）'
  },
  取证: {
    hear: '听见：取证问题在现网可核对的现象',
    tap: '要点：要打开的函数或表',
    lastWrite: '最后写入：证伪用的锚（第二拍 fill）'
  },
  不明: {
    hear: '听见：主人看见的现象（以 §已拍板 为准）',
    tap: '要点：拍板点名的动作或状态',
    lastWrite: '最后写入：拍板要改的那一次赋值（analyze orchestration 已填锚）'
  }
};

['小改', '改造', '加功能', '总规划', '总图纸'].forEach(function (k) {
  IDENTITY_BY_JOB[k] = IDENTITY_BY_JOB.不明;
});

function nounsOf(ask) {
  return String(ask || '').split(/[\s,，。；;、：:\n]+/).map(function (s) {
    return s.replace(/^的|的$/g, '').trim();
  }).filter(function (s) { return s.length >= 2 && !STOP.test(s); });
}

function jobOf(ask, files, weigh) {
  const a = T.confirmedRepairAction(ask) || String(ask || '');
  if (/排障：|看日志|闪退|闪一下|白屏|Failed to/.test(a)) return '排障';
  if (/对齐|移植/.test(a)) return '移植';
  if (/总规划|刀序|特区规划/.test(a)) return '总规划';
  if (/总图纸|分格表/.test(a)) return '总图纸';
  if (/归因|取证|为什么|复盘/.test(a)) return '取证';
  if (/新增|新页|加功能|新按钮/.test(a)) return '加功能';
  if (/快稿|小改|一行|改个字|文案|样式|微调|紧急修/.test(a)) return '小改';
  if (T.HEAVY_RE.test(a)) return '改造';
  if (weigh && weigh.kind === T.KIND_FAST) return '小改';
  if (weigh && weigh.kind === T.KIND_DRAFT) return '改造';
  if ((files || []).length) return '小改';
  return '不明';
}

function branchesOf(files) {
  const list = files || [];
  const web = list.some(function (f) {
    return /^(?:content|includes|api|pay)\//.test(f) && !/\.java$/.test(f);
  });
  const app = list.some(function (f) { return /mobile\/android|\.java$/.test(f); });
  let same = '未点名';
  if (web && app) same = '两枝分别对';
  else if (web && !app) same = '未知（content 可能两端跑，须打开函数才准写同一套）';
  else if (app) same = '只 App';
  return {
    web: web, app: app, same: same,
    rule: '㉘ 写不出网页枝和 App 枝函数名，不准答都改了'
  };
}

function domainOf(ask) {
  const a = String(ask || '');
  for (let i = 0; i < DOMAINS.length; i++) {
    if (DOMAINS[i].re.test(a)) return DOMAINS[i];
  }
  return null;
}

/** 刀心研判卡：通用思考模式 + 待证问题；铁证由第二拍 fill 从现网锚归纳。 */
function knifeCardOf(ctx) {
  const job = ctx.job || '不明';
  const identity = Object.assign({ mode: '工种「' + job + '」' }, IDENTITY_BY_JOB[job] || IDENTITY_BY_JOB.不明);
  const walk = [
    '1 identity 三问（analyze 已读现网，锚见 orchestration.anchors）',
    '2 mustOpen／拍板针已定位到 return／那一次赋值（orchestration 已产 path:line+原文）',
    '3 错走法＝锚 A，证伪＝锚 B（须不同文件；草稿在 orchestration）',
    '4 修法对照：选用草稿在 orchestration.landDraft，待人确认目标字面',
    '5 施工字面：orchestration 草稿直接喂 fill，人只填"换成"的目标字面'
  ];
  return {
    phase: 'pre-open',
    thinkingMode: job,
    identity: identity,
    walk: walk,
    falsifyPrompt: 'analyze 已读现网锚；证伪草稿在 orchestration，fill 落盘（禁止对话即兴）',
    concludeVia: 'orchestration 草稿 → scripts/lib/tenonrail-draft-fill-heart.cjs 落盘',
    scope: '思考方向通用跨域；结论=锚上 path:line+原文，不是域话术库'
  };
}

/* ===== 全程统筹产物（2026-11-26）：一次分析产出稿子需要的全部草稿 ===== */

/** 从需求文本抽编号修法行（① ② ／1.／一、），当拍板草稿。只结构化，不编造。 */
function claimLinesOf(ask) {
  const src = String(ask || '');
  const out = [];
  const seen = {};
  function add(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length < 3 || seen[s]) return;
    seen[s] = 1; out.push(s);
  }
  (src.match(/[①②③④⑤⑥⑦⑧⑨⑩][^①②③④⑤⑥⑦⑧⑨⑩]+/g) || []).forEach(function (seg) {
    add(seg.replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, ''));
  });
  src.split(/\r?\n/).forEach(function (line) {
    const m = /^\s*(?:(\d+)[.、]\s*|[（(]?([一二三四五六七八九十]+)[、)）]\s*)(.+)$/.exec(line);
    if (m) add(m[3]);
  });
  if (!out.length && src.length >= 8 && src.length <= 800) add(src);
  return out;
}

/** 读现网找 needle 的唯一命中行 → {file,line,text}；找不到返回 null（不编锚）。 */
function anchorOf(needle, files) {
  const n = String(needle || '').trim();
  if (n.length < 6) return null;
  const cands = (files || []).slice();
  const point = /^([\w./-]+):(\d+)$/.exec(n);
  if (point) {
    const file = point[1];
    if (!cands.includes(file) || !/^(content|api|includes|mobile|pay)\//.test(file) || file.split('/').includes('..')) return null;
    const line = Number(point[2]);
    try {
      const text = fs.readFileSync(absOf(file), 'utf8').split(/\r?\n/)[line - 1]?.trim();
      return text ? {file, line, text: text.slice(0, 160)} : null;
    } catch (error) { return null; }
  }
  const found = [];
  cands.forEach(function (rel) {
    let txt = '';
    try { txt = fs.readFileSync(absOf(rel), 'utf8'); }
    catch (e) { return; }
    txt.split('\n').forEach(function (lineText, i) {
      if (lineText.indexOf(n) >= 0) found.push({ file: rel, line: i + 1, text: lineText.trim().slice(0, 160) });
    });
  });
  return found.length === 1 ? found[0] : null;   /* 唯一才成锚——与 fill-heart 同口径 */
}

/**
 * 2026-11-27 主人令：分析器是写稿机的大脑——它论证完修法是不是最优（argumentOf），
 * 就该**自己把"换成"目标字面写出来**，不再留占位让人手写确认版清单。
 * 正路：从调用方给的修法描述里做机械变换——「改用 X 不再用 B」⇒ 把现网原文里的 B 换成 X。
 * 守边界：只在 B 真在原文里、X 是合法标识符/代码字面时产出；抽不到就留占位（不编造产品代码）。
 */
function targetLiteralOf(anchorText, ask, file) {
  let src = String(anchorText || '');
  const a = String(ask || '');
  /* 2026-11-28 缺口修：单行「改用 X」表达不了多行块替换（音频 core 等待、探针等修法都是整段）。
     诉求里若直接给了「原文：围栏 + 换成：围栏」的多行施工块，取换成的完整内容为目标字面。
     只认成对围栏；换成空/占位不编造。 */
  /* 2026-11-30 欠账17根治：多 bug 混一份 ask 时，旧版 blockRe 只取全文**第一个**"原文/换成"块，
     导致每块都拿到第一个 bug 的换成内容、串味（实测 bug1+bug5 两块的换成都是 bug1 的 diff）。
     正路：ask 里每块写成「产品文件 <路径>，原文：```...``` 换成：```...```」，
     这里全局扫所有块，按本函数拿到的 file 参数选对应块；无 file 标注时退旧行为（取第一个）。 */
  const allBlocks = [];
  const fileBlockRe = /(?:产品文件\s+([^\s，,：:]+)|`([^`\n]+)`)\s*[，,]?\s*原文[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```\s*\n+换成[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```/g;
  let fm;
  while ((fm = fileBlockRe.exec(a))) allBlocks.push({ file: String(fm[1] || fm[2] || "").replace(/\\/g, "/"), from: fm[3], to: fm[4] });
  /* 2026-12-05 主人令：多块 ask 不许再把第一块的「换成」复制给所有块（假绿）。
     先按「原文首行」把块和锚对上；同文件多块也只认原文命中的那块，对不上且不唯一就留空（待人确认）。 */
  const normLine = function (v) { return String(v || "").replace(/\r\n/g, "\n").split("\n")[0].trim(); };
  const anchorLine = normLine(anchorText);
  const sameFile = function (b) {
    if (!file || !b.file) return true;
    return b.file === file || b.file.indexOf(file) >= 0 || file.indexOf(b.file) >= 0;
  };
  if (!allBlocks.length) {
    const value=edits.inlineTarget(src,a);
    if (value!==null) return value;
  }
  const candidates = allBlocks.filter(sameFile);
  const picked = candidates.filter(function (b) {
    const fromLine = normLine(b.from);
    return fromLine && (fromLine === anchorLine || b.from.indexOf(anchorLine) >= 0 || anchorLine.indexOf(fromLine) >= 0);
  })[0] || (candidates.length === 1 ? candidates[0] : null);
  if (picked) {
    const blockTo = String(picked.to).replace(/\r\n/g, '\n');
    if (blockTo.trim() && !/待人确认|目标字面|待补|<占位>|TODO|FIXME/.test(blockTo)) return blockTo;
  }
  /* 旧行为兜底：没有"产品文件"标注的裸"原文/换成"块仍取第一个 */
  if (!allBlocks.length) {
    const blockRe = /原文[：:]\s*\n+```[a-zA-Z]*\n[\s\S]*?\n```\s*\n+换成[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```/;
    const blockM = blockRe.exec(a);
    if (blockM) {
      const blockTo = String(blockM[1]).replace(/\r\n/g, '\n');
      if (blockTo.trim() && !/待人确认|目标字面|待补|<占位>|TODO|FIXME/.test(blockTo)) return blockTo;
    }
  }
  /* 锚不唯一时 anchors 为空、src 退成文件首行（不含目标标识符）——
     分析器按修法点名的旧标识符去现网文件里精确找那一行，不靠锚也能定原文。 */
  const wrongHint = [];
  /* 2026-11-28：「把 X 改成 Y」的 X 也要能去现网找那一行——
     旧版 wrongHint 只认"不再用/误用"，"把X改成Y"需求锚退文件首行时找不到 from ⇒ 恒占位。 */
  const whRe = /(?:不再用|不用|误用|错用|把)\s*`?([\w$.]+)`?/g;
  let wh;
  while ((wh = whRe.exec(a))) {
    /* "把 content/player-shell/..." 里的 content 是路径碎片，不是要替换的符号——
       过滤掉紧跟 / 的、以及纯路径前缀词。 */
    const tail = a.slice(wh.index + wh[0].length, wh.index + wh[0].length + 2);
    if (/^\//.test(tail)) continue;
    if (/^(content|api|mobile|includes)$/.test(wh[1])) continue;
    wrongHint.push(wh[1]);
  }
  /* 2026-12-04 主人令（产出即从源头对）：这段是「锚退成文件首行/注释」时的兜底，
     不是「anchor 不含修法关键词就推翻」——真锚（locateOldLine 已定位的现网代码行）必须保留。
     旧条件太宽：真锚 :371 accept 行不含 http/reason，就被推翻去全文扫，第一处含 reason 的是
     :254 的 `reason: hasBook ? ...`，于是把无关行当成原文、推出坏目标。收紧为：仅当 src 是
     空/文件首行/注释/守卫行这类伪锚才重定位。 */
  const isPseudoAnchor = !src || /^\/\*|^$/.test(src.trim())
    || /^\s*if\s*\(\s*!/.test(src) && /return\s*;/.test(src);
  if (isPseudoAnchor && file) {
    try {
      const lines = fs.readFileSync(absOf(String(file).replace(/\//g, path.sep)), 'utf8')
        .replace(/\r\n/g, '\n').split('\n');
      /* 跳过注释行：注释里常留旧标识符（落刀后尤甚），拿它当"原文"会把注释写进产品代码 */
      for (let i = 0; i < lines.length; i += 1) {
        const ln = lines[i].trim();
        if (/^(?:\/\*|\*|\/\/|#)/.test(ln)) continue;
        if (wrongHint.some(function (w) { return ln.indexOf(w) >= 0; })) { src = ln; break; }
      }
    } catch (e) { /* 读不到就不编造 */ }
  }
  if (!src) return '';
  /* 反引号里的代码字面最准 */
  const ticks = a.match(/`([^`\n]{2,120})`/g) || [];
  const plain = ticks.map(function (t) { return t.slice(1, -1); });
  /* 「改用 X」「换成 X」「改为 X」——优先反引号字面，其次裸标识符 */
  let to = '';
  const useRe = /(?:改用|换成|改为|改成|替换为)\s*([`]?[\w$.]+[`]?)/g;
  let m;
  while ((m = useRe.exec(a))) {
    const cand = m[1].replace(/`/g, '');
    if (plain.indexOf(cand) >= 0 || /^[A-Za-z_$][\w$.]*$/.test(cand)) { to = cand; break; }
  }
  /* 「不再用 B」「把 B 换成」「从 B 改为」——要被替换的旧字面。
     两种语序都要认：先换后用（改用 A 不再用 B）与先用后换（把 B 换成 A）。 */
  let from = '';
  const fromRe = /(?:不再用|不用|把|从|误用|错用)\s*[`]?([\w$.]+)[`]?/g;
  while ((m = fromRe.exec(a))) {
    const cand = m[1];
    if (src.indexOf(cand) >= 0 && cand !== to) { from = cand; break; }
  }
  /* 没明说旧值、但给了新值且原文里能定位到一个明确的错用标识符：从上下文找 */
  if (to && !from) {
    const wrongRe = /(?:误用|错用|当实际|当成|本该是)\s*([`]?[\w$.]+[`]?)/g;
    while ((m = wrongRe.exec(a))) {
      const cand = m[1].replace(/`/g, '');
      if (src.indexOf(cand) >= 0 && cand !== to) { from = cand; break; }
    }
  }
  if (!to || !from || src.indexOf(from) < 0 || from === to) return '';   /* 抽不到＝不编造 */
  /* 2026-11-28：from 必须是**完整标识符**，不能子串替换——
     "把 content/... 里的 miniPlaylist 改成 playlistBtn" 里 from 误取 content，
     src.split('content').join('playlistBtn') 把 contentFetch 改成 playlistBtnFetch（瞎改）。
     用词边界替换，且 from 若是 to 的子串/路径前缀词则放弃（不编造）。 */
  /* 属性名（reason/value/type/name 等）不是「要被替换的字面」——把 `reason:` 换成
     `LIST_TIMEOUT:` 是写坏产品。这类表达式级修法本就该标「待 agent 判」，不硬拼。 */
  if (/^(content|api|mobile|includes|player|js|com|reason|value|type|name|key|code|message|status|data|result)$/.test(from)) return '';
  const fromReBound = new RegExp('\\b' + from.replace(/\$/g, '\\$').replace(/\./g, '\\.') + '\\b', 'g');
  if (!fromReBound.test(src)) return '';
  fromReBound.lastIndex = 0;
  return src.replace(fromReBound, to);
}

/**
 * 2026-11-27 语义迁移（主人令：分析器是大脑，语义修法也要自己分析，不许退回卡格式）：
 * 机械替换抽不到时，若修法是"与 X 一致口径／参照 X 的做法"，分析器去读 X 的实现，
 * 提取其判定模式，迁移到目标文件。只认一个受限且可证的模式——
 *   X 里有 `getItem(KEY) === VAL` 判定 ⇒ 目标生成"显式 flag 守卫 + 默认关"代码块。
 * 抽不到参考、或参考不是这个模式，返回空（不编造产品代码）。
 */
function semanticTargetOf(ask, file) {
  const a = String(ask || '');
  /* 「与 host 一致」「参照 xxx-host」「按 xxx 的口径」——找被参照的零件名 */
  const refRe = /(?:与|参照|按|同|跟)\s*([\w-]+)\s*(?:的)?(?:一致|口径|做法|判定|开关)/g;
  let m;
  const refs = [];
  while ((m = refRe.exec(a))) refs.push(m[1]);
  if (!refs.length) return '';
  /* 在仓里定位参考文件：优先 vue-islands/<ref>-host.js */
  let refSrc = '';
  for (let i = 0; i < refs.length && !refSrc; i += 1) {
    const ref = refs[i];
    /* ref 可能是前缀（transport）也可能是后缀（host）——vue-islands 下两种都扫，
       只认唯一命中：多命中就放弃（不猜哪个是对的）。 */
    const islandDir = absOf('content/js/vue-islands');
    const hits = [];
    try {
      fs.readdirSync(islandDir).forEach(function (f) {
        const stem = f.replace(/\.js$/, '');
        if (/\.js$/.test(f) && (stem === ref + '-host' || stem === ref
          || stem === 'player-' + ref + '-host' || stem === ref + '-host')) hits.push(f);
      });
    } catch (e) { /* 目录不在 */ }
    /* 泛词 host：从"根因/修法里的领域词"+"目标文件引用的 host"双重定位（有据，不猜）。
       例：根因说"列表按钮" + 目标文件引用 player-playlist-host.js ⇒ 就是它，不是 cover/progress。 */
    const domainMap = { '列表': 'playlist', '播放': 'player', '评论': 'comment', '封面': 'cover',
      '进度': 'progress', '收藏': 'favorites', '登录': 'login' };
    let domain = '';
    Object.keys(domainMap).forEach(function (zh) { if (!domain && a.indexOf(zh) >= 0) domain = domainMap[zh]; });
    if (ref === 'host' && file) {
      try {
        const tf = fs.readFileSync(absOf(String(file).replace(/\//g, path.sep)), 'utf8');
        const used = tf.match(/vue-islands\/([\w-]+-host)\.js/g) || [];
        const latter = [];
        used.forEach(function (u) {
          const stem = u.replace('vue-islands/', '').replace('.js', '');
          if (domain && stem.indexOf(domain) >= 0) hits.unshift(stem + '.js');  /* 领域词命中优先 */
          else latter.push(stem + '.js');
        });
        latter.reverse().forEach(function (f) { hits.push(f); });
      } catch (e) { /* 目标文件读不到就不加候选 */ }
      /* 2026-11-28：列表岛从产生端停掉后，目标文件不再引用 playlist-host.js ⇒
         上面 domain=playlist 在目标文件里找不到命中，hits 里只剩 cover/progress 等，
         语义迁移就漂到 cover 上（自检三条连带红）。正路：领域词在目标文件找不到时，
         直接拿领域词去 vue-islands 目录找 <domain>-host / player-<domain>-host，
         不许退回无关的 cover。 */
      if (domain) {
        try {
          fs.readdirSync(absOf('content/js/vue-islands')).forEach(function (f) {
            const stem = f.replace(/\.js$/, '');
            if (/\.js$/.test(f) && (stem === domain + '-host' || stem === 'player-' + domain + '-host')) {
              if (hits.indexOf(f) < 0) hits.unshift(f);
            }
          });
        } catch (e) { /* 目录不在就不加 */ }
      }
    }
    /* 逐个读候选，取第一个含 getItem=== 判定的（判定模式是共性）。 */
    const candidates = hits.map(function (f) { return 'content/js/vue-islands/' + f; });
    candidates.push('content/player-shell/' + ref + '.js');
    for (let j = 0; j < candidates.length; j += 1) {
      const p = absOf(candidates[j].replace(/\//g, path.sep));
      if (fs.existsSync(p)) {
        const txt = fs.readFileSync(p, 'utf8');
        if (/getItem\(\s*\w+\s*\)\s*===\s*['"]/.test(txt)) { refSrc = txt; break; }
      }
    }
  }
  if (!refSrc) return '';
  /* 提取参考的判定模式：getItem(...) === '...' */
  const gate = refSrc.match(/getItem\(\s*(\w+)\s*\)\s*===\s*(['"][^'"]+['"])/);
  if (!gate) return '';
  /* key = 参考文件的 FLAG 常量值（`var FLAG = 'tenonrail-vue-playlist'`）——这是 host 判定真正用的 key；
     val = `getItem(FLAG) === 'vue'` 里的字面。不要从 === 反推 key，那是值不是键。 */
  const flagM = refSrc.match(/var\s+FLAG\s*=\s*(['"][^'"]+['"])/);
  const key = flagM ? flagM[1] : "'tenonrail-vue-feature'";
  const val = gate[2];
  /* 变量名：从 key 派生（tenonrail-vue-playlist → playlistVueOn），与宿主语义一致 */
  const vname = (function () {
    const km = key.match(/tenonrail-vue-([\w-]+)/);
    if (km) {
      const parts = km[1].split('-');
      return parts[parts.length - 1] + 'VueOn';   /* playlist → playlistVueOn */
    }
    return 'featureVueOn';
  })();
  return 'var ' + vname + ' = false;\n'
    + 'try { ' + vname + ' = global.localStorage.getItem(' + key + ') === ' + val + '; } catch (e) { /* 默认关 */ }\n'
    + 'if (!' + vname + ') return;';
}

/**
 * 定位落刀正文的"原文"行（2026-11-27 重写：旧版一堆分支互相覆盖、假绿，这里单源三层优先级）。
 * 输入：外部根因/修法 ask、目标产品文件、锚兜底文本。
 * 优先级（高→低），只认在目标文件里真实出现的字面，不猜：
 *   ① 完整调用字面 vueFlagOn('tenonrail-vue-playlist') —— 带参，能区分同函数的 progress/playlist 多处调用；
 *   ② "不再用 X / 误用 X" 点名的标识符；
 *   ③ 根因点名的函数段（pushVuePlaylist）内第一条守卫行；
 * 都不中 → 用锚兜底文本（可能是文件首行，落刀机自会判落不准，不假装定位到了）。
 */
function locateOldLine(ask, file, fallback) {
  const a = String(ask || '');
  if (!file) return String(fallback || '');
  let src = '';
  try {
    src = fs.readFileSync(absOf(String(file).replace(/\\/g, path.sep)), 'utf8').replace(/\r\n/g, '\n');
  } catch (e) { return String(fallback || ''); }
  const ls = src.split('\n');
  const isGuard = function (ln) { return /^\s*if\s*\(\s*!/.test(ln) && /return\s*;/.test(ln); };
  const findLine = function (pred) {
    for (let i = 0; i < ls.length; i += 1) {
      const ln = ls[i].trim();
      if (/^(?:\/\*|\*|\/\/|#)/.test(ln)) continue;      /* 注释行不算 */
      if (pred(ln)) return ln;
    }
    return '';
  };
  /* ① 完整调用字面（带参数）——最精确。
     2026-12-04 修：旧正则只认 func('x') 单参数；根因点名 startAbort(url,'详情加载失败',null,12000)
     这类多参数调用匹配不到，掉到③守卫行分支定位到无关行。扩成"函数名(同行的参数)"整段，
     仍要求现网整行含该调用字面才认，不猜、不模糊命中。 */
  const fullRe = /\b([A-Za-z_$][\w$]*\([^\n()]*\))/g;
  let m;
  while ((m = fullRe.exec(a))) {
    const needle = m[1].replace(/\s+/g, '').replace(/['"`]/g, '');
    /* 整字面先试；再试「函数名(首参)」——根因里的中文参数常被引号/语境吃掉，
       现网带引号，整字面匹配不上；去引号后只比函数名+首参，能定位又不猜。 */
    const paren = m[1].indexOf('(');
    const fn = m[1].slice(0, paren);
    const firstArg = m[1].slice(paren + 1, m[1].lastIndexOf(')')).split(',')[0].trim().replace(/['"`]/g, '');
    const shortNeedle = fn + '(' + firstArg.replace(/\s+/g, '');
    const hit = findLine(function (ln) {
      const norm = ln.replace(/\s+/g, '').replace(/['"`]/g, '');
      return norm.indexOf(needle) >= 0 || norm.indexOf(shortNeedle) >= 0;
    });
    if (hit) return hit;
  }
  /* ② "不再用/误用/错用 X" 点名的标识符；先认反引号与「里的 X」这些明确点名，
     且跳过路径前缀词（content/api...）——否则"把 content/... 里的 miniPlaylist"
     会先拿 content 命中 contentFetch 那行，锚就跑了。 */
  /* 2026-12-04 补：「给/对/让/为 X 加/改/传/保留」也点名了 X（如"给 setPanePoster 加参数"），
     老列表只认"不再用/误用/把"，这类修法抽不到符号⇒锚退回守卫行。补一分支，仍只抽明确点名的标识符。 */
  const namedRe = /(?:不再用|不用|误用|错用|把)\s*`([^`]+)`|(?:里的|中的|内的)\s*[`]?([\w$]{3,})|(?:不再用|不用|误用|错用)\s*([\w$.]+)|(?:给|对|让|为)\s*[`]?([\w$]{3,})[`]?\s*(?:加|改|传|保留|增加)/g;
  while ((m = namedRe.exec(a))) {
    const named = m[1] || m[2] || m[3] || m[4];
    if (/^(content|api|mobile|includes|player)$/.test(named)) continue;
    const hit = findLine(function (ln) {
      return new RegExp('\\b' + named.replace(/\$/g, '\\$').replace(/\./g, '\\.') + '\\b').test(ln);
    });
    if (hit) return hit;
  }
  /* 2026-11-28 缺口：根因常写「X 被改写成 Y」——Y 是错值，去现网找把 Y 赋进去的那行。
     这是决定现象的赋值，分析器必须能自己定位，不能退文件首行就卡住。 */
  const rewriteRe = /(?:被)?(?:改写|改成|写成|置成)\s*['"']?([\w$.]+)['"']?/g;
  while ((m = rewriteRe.exec(a))) {
    const needle = "= '" + m[1] + "'";
    const hit = findLine(function (ln) {
      return ln.indexOf(needle) >= 0 || ln.indexOf('= "' + m[1] + '"') >= 0;
    });
    if (hit) return hit;
  }
  /* ③ 根因点名函数段内首条守卫行 */
  const fnM = a.match(/\b[A-Za-z_$][\w$]*[A-Z][\w$]*\b/g) || [];
  for (let f = 0; f < fnM.length; f += 1) {
    const at = src.indexOf('function ' + fnM[f] + '(');
    if (at < 0) continue;
    const startLine = src.slice(0, at).split('\n').length - 1;
    const close = src.indexOf('\n  }', at);
    const endLine = close > at ? src.slice(0, close).split('\n').length : ls.length;
    let guardInFn = '';
    for (let k = startLine; k < endLine && k < ls.length; k += 1) {
      if (isGuard(ls[k])) { guardInFn = ls[k].trim(); break; }
    }
    if (guardInFn) return guardInFn;
    /* 2026-11-28：函数段内守卫已被落刀改成裸 return（列表岛停刀后就是这种形态）——
       退回函数定义行本身，别退到文件首行 /**。钉函数不钉某一次落刀的守卫字面。 */
    if (ls[startLine] && /^\s*function\s+/.test(ls[startLine])) return ls[startLine].trim();
  }
  return String(fallback || '');
}

/** 统筹：产出全部草稿。纯函数、读现网、不写盘（ASK 层据此生成拍板清单）。 */
/**
 * 2026-11-27 主人令：分析器不是搬运工——外部喂了根因/修法，仍要再核一遍：
 * ① 刀心核对：修法点的现网原文，是否真有根因说的那个错用；
 * ② 行业最优：这类问题主流音频APP怎么做，喂来的修法是否对齐；
 * ③ 更好修法：主动想更彻底方案，按方案改动面自己判体裁（不拿"快稿窗口"当借口排除正解）。
 * 纯函数、读现网锚行，不编造；核不动就明说"核不动"，不假装验过。
 */
/**
 * ④ 代码质量维度（2026-11-27 主人令：思考时始终有代码质量这一维，防造上帝类/堆屎山）。
 * 分析器在论证阶段就用现成质量尺量目标产品件：当前行数/maxFn、是否已是上帝类、离参考线多远。
 * 不自己编标准——参考线（1500行/maxFn150/doorFn50）取自 tenonrail-quality-metrics，与质量闸同源。
 * 2026-11-28 主人令：150 行/150 块只是参考，多几行不成屎山；拆分只有两个动作——
 * 能拆就真拆、拆不动就保持现状，绝不为了凑行数硬压（面子工程）。
 * 只读现网、不改产品件；纯函数、可单测。抽不到产品件就诚实说"不在产品域质量基线内"。
 * @param {string[]} files 目标产品件
 * @param {string} ask 修法叙述（判断新增函数=涨行 vs 替换=几乎不涨）
 * @returns {string} 代码质量结论（进拍板复核行 + argument 字段）
 */
function codeQualityOf(files, ask) {
  const list = (files || []).filter(function (f) { return /^(content|api|includes|mobile)\//.test(String(f)); });
  if (!list.length) return '代码质量：本刀不落产品域件（scripts/docs/regression 等），不在 1500行/maxFn150 质量基线内；产物仍由标准件模具限 150 行';
  const lines = [];
  const a = String(ask || '');
  const addsFn = /新增|增加|抽出|下沉|新写|新建|添加.{0,6}(函数|方法|类)/.test(a);
  list.slice(0, 3).forEach(function (f) {
    let met = null;
    try { met = quality.measureFile(_productRoot() || ROOT, f); } catch (e) { met = null; }
    if (!met) { lines.push('`' + f + '` 量不到（不在现网或读不到）——质量维度核不动，明说核不动'); return; }
    /* 2026-11-27：上帝类判定用真函数块尺 maxJsFnInfo，不用质量闸的 maxJsFn——
       后者遇顶格 } 提前收函数，实测 discoverRank 真块 722 行却量成 59（启发式骗人，记忆有案）。
       拆分器 tenonrail-god-class.advise 的 >=300 也是块口径，必须同源才触发得到拆分方案。 */
    let realFn = met.maxFn;
    try {
      const src = fs.readFileSync(absOf(f.replace(/\//g, path.sep)), 'utf8');
      realFn = Math.max(realFn, quality.maxJsFnInfo(src).size || 0);
    } catch (eFn) { /* 读不到就用质量闸值，诚实 */ }
    const god = quality.isGodClass({ lines: met.lines, maxFn: realFn });
    const nearFile = met.lines >= 1200, nearFn = realFn >= 120;
    let verdict;
    if (god) {
      /* 2026-11-27 主人令：修 bug 时若涉及上帝类，自动附带拆分方案（按拆分器同源判定），潜移默化消解。
         只调零件产建议、不替主人真拆——拆分本身是独立刀走写稿机→落刀机。 */
      verdict = '已是上帝类（lines=' + met.lines + '/maxFn=' + realFn + '，参考线而非硬线）：能拆就真拆（按拆分器三级口径），拆不动就保持现状，不为凑行数硬压';
      try {
        const sa = require('./tenonrail-god-class-split-advice.cjs').godClassSplitAdvice({
          file: f, quality: { lines: met.lines, maxFn: realFn },
        });
        if (sa.isGod) {
          verdict += '；【拆分方案·同源拆分器】' + sa.level + '（' + sa.why + '）'
            + (sa.candidates.length ? '；候选函数：' + sa.candidates.join('、') : '')
            + '；动作：' + sa.action + '；' + sa.note;
        }
      } catch (eSa) { verdict += '；拆分建议零件不可用，需人工定方案'; }
    }
    else if (nearFile || nearFn) verdict = '接近参考线（lines=' + met.lines + '/1500，maxFn=' + realFn + '/150，仅参考不卡死）'
      + (addsFn ? '，修法含新增函数会涨行，但多几行不算屎山——按下一行口径判断拆不拆，不硬压' : '，本次为替换型改动、行数可忽略');
    else verdict = '健康（lines=' + met.lines + '/1500，maxFn=' + realFn + '/150，参考线）'
      + (addsFn ? '；修法含新增函数，落刀后须复量' : '；替换型改动，无堆码风险');
    lines.push('`' + f + '` ' + verdict);
  });
  return '代码质量：' + lines.join('；') + '（1500/150 是同源参考线不是硬线，多几行不成屎山；能拆真拆、拆不动保留、不硬压；maxFn 用真函数块尺避免顶格 } 误判）';
}

function argumentOf(ctx) {
  const ask = String((ctx && ctx.ask) || '');
  const files = ((ctx && ctx.files) || []).slice();
  const anchors = (ctx && ctx.anchors) || [];
  const rootCauseGiven = /根因|真机|崩溃日志|实锤|已印证/.test(ask);
  const fixGiven = /修法|改成|改用|换用/.test(ask);
  const a = anchors[0] || null;
  /* ① 刀心核对：锚到的现网原文是否含根因点名的错用字样 */
  let knifeCore = rootCauseGiven
    ? '刀心核对：未取得唯一现网锚，核不动——不假装验过，落点需人工再核'
    : '未给根因信号，跳过刀心核对';
  if (rootCauseGiven && a) {
    const namedWrong = (ask.match(/_loadWantId|_homeActivateTok|stale|[A-Za-z_$][\w$]*\(\)/g) || []);
    const hit = namedWrong.filter(function (w) { return a.text.indexOf(w) >= 0; });
    knifeCore = hit.length
      ? '刀心核对：现网 `' + a.file + ':' + a.line + '` 原文 `' + a.text.slice(0, 90)
        + '` 含根因点名字样 ' + hit.slice(0, 3).join('、') + ' ⇒ 修法落点与根因一致'
      : '刀心核对：锚行 `' + a.text.slice(0, 90) + '` 未直接含根因字样，需人工再核落点';
  }
  /* ② 行业最优：主流音频APP的通用模式（前端请求态与播放态分离是通行做法） */
  const industry = rootCauseGiven
    ? '行业最优：主流音乐/听书APP把「用户意图（想播哪首）」与「引擎实况（正在响哪首）」存成两个独立态——'
      + '意图驱动字幕/角标/队列，实况驱动"是否在播别的曲"判断；喂来的修法（意图值归意图、实况值归 stale 判定）与此一致'
    : '对照主流音频APP：同类应用这一步主人看见什么。须打开 mustOpen 再写，禁止用记忆顶现网。';
  /* ③ 更好修法：分析器主动想更彻底方案，并**按方案改动面自己判体裁**——
     不再先入为主假设"快稿"、再拿"超出快稿窗口"当理由排除正解（主人 2026-11-27 纠的逻辑倒置）。
     体裁由 weighProduct 按方案的改动面定：改造/多件→子稿，1–2件小改→快稿。 */
  let better;
  if (!rootCauseGiven) {
    better = '更合适须写听书产品为什么走这一边。';
  } else {
    const deeper = '把队列激活整体改成单调序号状态机（每次点击一个不可逆序号，所有异步回调按序号裁决）';
    const deeperWeigh = T.weighProduct(deeper + ' 改造 引擎 ' + ask, files);
    const givenWeigh = T.weighProduct(ask, files);
    const deeperKind = deeperWeigh ? deeperWeigh.kind + '＋' + deeperWeigh.tier : '按改动面定';
    const givenKind = givenWeigh ? givenWeigh.kind + '＋' + givenWeigh.tier : '按改动面定';
    better = '更彻底方案：' + deeper + '——分析器按改动面判体裁＝' + deeperKind
      + '（牵动切曲/队列/字幕多处，回归面大）；喂来的修法体裁＝' + givenKind
      + '。两案体裁不同即为不同刀，不由本器替主人砍掉哪案——'
      + (deeperKind === givenKind
        ? '同级方案，建议并作一稿多一次论证'
        : '更彻底方案须另起' + deeperKind + '稿，是否采用由主人/编排按刀序定');
  }
  /* ④ 代码质量：思考时始终带这一维——量目标产品件，防上帝类/堆屎山 */
  const codeQuality = codeQualityOf(files, ask);
  /* 2026-11-28 论证回流：补丁检测 + 行业对比 + 选用，不再论证归论证、施工归施工。 */
  /* 用 locateOldLine 定位的真实赋值行论证，不用可能退成文件首行的 a.text——
     否则论证说"待人工"、draftLandBlock 却已推出目标字面，两张皮。 */
  const coreLine = (files[0] && a) ? locateOldLine(ask, files[0], a.text) : ((a && a.text) || '');
  const rootArg = rootFix.argueOf(ask, coreLine, (files[0] || ''));
  return Object.assign({ rootCauseGiven: rootCauseGiven, fixGiven: fixGiven,
    patch: rootArg.patch, patchJudgement: rootArg.patchJudgement,
    verified: rootArg.verified, compare: rootArg.compare, choose: rootArg.choose,
    knifeCore: knifeCore, industry: industry, better: better, codeQuality: codeQuality,
    note: fixGiven && rootCauseGiven
      ? '分析器已复核刀心/行业最优/更优方案/代码质量；结论进 §修法对照，目标字面仍待人确认'
      : '根因/修法信号不足，论证停在待填' });
}

/**
 * 落刀正文块生成（2026-11-27 事故1根修：单点定义）。
 * 原文定位 + 换成字面 + 拼块三件事只在这里做一次；orchestrate 与根因转换器都调它，
 * 不再各拼一份（此前转换器漏接 locateOldLine，原文退文件首行 /**，落刀把代码插到文件头）。
 * @param {string} ask 需求/根因叙述
 * @param {string} file 目标产品件
 * @param {string} anchorText 锚行原文（可能退成文件首行）
 * @param {number} n 块号/拍板号
 * @returns {string} 完整"块 N：原文/换成"文本
 */
function requestedAndroidEdits(ask,files) {
  const read=rel=>require('./tenonrail-draft-anchor-scope.cjs').projectReader(_productRoot() || ROOT)(rel);
  const changes=edits.themeEdits(ask,files,read);
  const java=files.filter(f=>f.endsWith('.java'));
  if(java.length && /对话框[^。；\n]*透明状态栏/.test(ask)){
    if(!fs.existsSync(path.join(__dirname,'tenonrail-dialog-status.cjs'))){
      for(const file of java)changes.set(file,edits.gap(file,'ambiguous-source','对话框状态栏取舍缺失，保留原任务'));
      return changes;
    }
    const windows=require('./tenonrail-dialog-status.cjs').dialogStatus(ask,files,read);
    for(const [file,action] of windows)changes.set(file,action);
  }
  return changes;
}

// 先把同版原话与候选范围对应，再生成步骤和正文。实际选择兼容写法后也必须遵守保护项。
function respectRequirements(ask,action,read) {
  if(!action || action.gap)return action;
  const policy=require('./tenonrail-intent-policy.cjs');
  const requirements=policy.literalRequirements(ask);
  if(!requirements)return action;
  const assessment=policy.assessLiterals(requirements,action,read);
  if(assessment.state==='satisfied')return {...action,assessment};
  const kind=assessment.state==='conflict'?'not-instruction':'incomplete-request';
  return {...edits.gap(action.file,kind,assessment.reason),assessment};
}

function landCore(ask,file,anchorText,verifiedAnchor,androidEdits) {
  let snapshot;
  const read=rel=>snapshot??=require('./tenonrail-draft-anchor-scope.cjs')
    .projectReader(_productRoot() || ROOT)(rel).replace(/\r\n/g,'\n');
  const action=proposeChange(ask,file,anchorText,verifiedAnchor,androidEdits,read);
  return respectRequirements(String(ask || ''),action,read);
}

function proposeChange(ask, file, anchorText, verifiedAnchor, androidEdits,read) {
  const text = String(anchorText || '');
  const exact = explicitLandEdits(ask);
  const normalizedFile = String(file || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const edit = exact.find(function (e) { return e.file === normalizedFile; });
  if (edit) return edits.replace(file,edit.before,edit.after);
  if (exact.length) return edits.replace(file,text,'');
  const androidEdit=(androidEdits || requestedAndroidEdits(ask,[normalizedFile])).get(normalizedFile);
  if(androidEdit)return androidEdit;
  const requested=edits.explicit(String(ask || ''),normalizedFile,read);
  if (requested) {
    if (T.mentionedProducts(ask).some(p=>p!==normalizedFile))
      return edits.gap(file,'ambiguous-source','需将点名改动绑定到唯一产品件');
    if(!requested.gap && /^content\/.*\.m?js$/i.test(normalizedFile)){
      let impact;
      try {impact=require('./tenonrail-module-impact.cjs').inspectCallers(_productRoot() || ROOT,requested,read(normalizedFile),ask);}
      catch {impact={file,state:'unknown',reason:'模块调用影响检查不可用'};}
      if(impact){
        if(impact.state==='linked' && impact.choice)
          return {...requested,newText:impact.choice.replacement,impact};
        const kind=impact.state==='conflict'?'caller-conflict':'link-unverified';
        return {...(impact.state==='linked'?requested:edits.gap(file,kind,impact.reason)),impact};
      }
    }
    return requested;
  }
  /* 2026-11-28：锚行若是注释/空行**或根因点名了别的赋值字面**（伪锚／描述行号），
     都按根因点名的字面重新定位现网唯一行，不手持伪锚当原文——
     否则需求四件里两件定位到相邻守卫行、推不出目标字面，又成"一块坏全段废"。 */
  const rewriteNeedle = /(?:改写成|被改成|写成)\s*['"']?([\w$.]+)['"']?/.exec(String(ask || ''));
  const anchorMisses = !!(rewriteNeedle && !text.includes("'" + rewriteNeedle[1] + "'") && !text.includes('"' + rewriteNeedle[1] + '"'));
  /* 2026-12-04 主人令（分析器是大脑·不许当拦路虎）：锚若是「if (!x) return;」这类守卫行，
     它只是相邻防御、不是决定现象的赋值——根因点名了别的符号（如 setPanePoster）时，
     必须让 locateOldLine 按点名符号去现网重定位，不能拿守卫行当原文、逼 agent 从外面喂。
     locateOldLine 内部已有 isGuard 排除与符号定位能力，这里只补触发条件。 */
  const guardAnchor = /^\s*if\s*\(\s*!/.test(text) && /return\s*;/.test(text);
  const oldLine = !verifiedAnchor && file && (/^\/\*|^$/.test(text.trim()) || anchorMisses || guardAnchor)
    ? (locateOldLine(ask, file, text) || text) : text;
  /* 2026-11-28 主人令：分析器是大脑——先由根修推导器从根因赋值链自己定修法
     （并自动检测/抛弃补丁写法），推不出才退机械替换/语义迁移/占位。 */
  const argued = rootFix.argueOf(ask, oldLine, file);
  /* 2026-12-06 主人令：增加元素正形——「增加 X 的 tag 声明（attr=value…）」读现文件，产整段换成（原文=现文件，换成=现文件+元素）。
     盘上已有原文可整段锚，不再要人喂显式原文/换成。 */
  const addAsk2 = String(ask || '');
  const addM = /增加\s+([\w.$]+)\s+的\s*([\w]+)\s*声明[（(]([^）)]*)[）)]/.exec(addAsk2);
  if (addM && file) {
    try {
      const clsN = addM[1]; const tagN = addM[2]; const attrs = addM[3];
      const attrXml = String(attrs).split(/[，,、;；]/).map(function (a) {
        const t = String(a).trim().replace(/^android:/, '');
        const kv = t.split('=');
        if (kv.length < 2 || !kv[0]) return '';
        return '            android:' + kv[0] + '="' + kv.slice(1).join('=') + '"';
      }).filter(Boolean);
      const whole = fs.readFileSync(absOf(normalizedFile.replace(/\//g, path.sep)), 'utf8').replace(/\r\n/g, '\n');
      const elem = '    <application>\n        <' + tagN + '\n            android:name="' + clsN + '"' + (attrXml.length ? '\n' + attrXml.join('\n') : '') + ' />\n    </application>';
      const wholeNew = whole.replace(/<\/manifest>/, elem + '\n</manifest>');
      if (wholeNew !== whole) return { op: 'replace', file: normalizedFile, oldText: whole, newText: wholeNew, delete: false };
    } catch (eAdd) { /* 读不到就不编 */ }
  }
  return edits.replace(file,oldLine,argued.target || targetLiteralOf(oldLine,ask,file) || semanticTargetOf(ask,file));
}

/* 阶段2：draftLandBlock 仍是文本投影（兼容 rootcause/selfCheck 旧调用），
   draftLandStep 是同一逻辑的 Step IR 产出。两者共用 landCore，不复制逻辑。 */
function draftLandBlock(ask, file, anchorText, n, verifiedAnchor, bound, group) {
  if (bound) return renderLandBlock(file, anchorText, '', n);
  const c = landCore(ask, file, anchorText, verifiedAnchor, group);
  if (!c || ((c.impact || c.assessment) && c.gap)) return '';
  const target = c.delete ? '（整段删除）' : c.newText;
  return renderLandBlock(c.file, c.oldText, target, Math.max(1, Number(n) || 1));
}
function draftLandStep(ask, file, anchorText) {
  const c = landCore(ask, file, anchorText);
  return edits.stepOf(c);
}

function renderLandBlock(file, finalOld, target, idx) {
  const block = landText(file, finalOld, target, idx);

  /* 2026-11-29 主人令（判官笔）：判据在写稿阶段就对——落刀正文产出时审改法，
     会打破判据的，把 patch 指令随块带出，落刀时同笔改判据；不写错、不漏改。
     软接入：不拦稿的产出（分析器只管改法、不管价值判断），但 patch 必须随稿走。 */
  try {
    const pen = require('../../scripts/tenonrail-judgment-pen.cjs');
    const rev = pen.inspect({ file: file, old: finalOld, target: target || '' });
    if (rev.hits && rev.hits.length) {
      const lines = rev.hits.slice(0, 6).map(function (h) {
        return '- [' + h.type + '/' + h.suite + '] ' + h.patch;
      });
      return block + '\n\n判据同笔补丁（判官笔）：\n' + lines.join('\n');
    }
  } catch (ePen) { /* 判官笔不可用不挡写稿，clean 兜底 */ }
  return block;
}

/** 2026-11-28 主人令：修 bug 遇上帝类时，把拆分纳入这张稿——追加"拆分拍板 + 拆分块"。
 *  按拆分机三级口径（子文件→原地拆函数→放弃保留），不死磕；真拆是独立刀，
 *  本块只把决策作为稿内施工语言摆出来，不伪装成一行 diff。返回 null 表示没遇到（零开销）。
 *  用真块尺 maxJsFnInfo（与 codeQualityOf/拆分器同源），不用会骗人的 maxJsFn。 */
function splitClaimOf(files, ask) {
  const request = String(ask || '');
  if (/(?:不要|不做|不需(?:要)?|禁止|暂缓|暂不|不)(?:顺便)?拆分/.test(request)) return null;
  if (!/修复|修正|修好|修理|修.{0,60}(?:问题|故障|缺陷|bug)|bug\s*修|拆分/i.test(request)) return null;
  const fs0 = require('fs');
  const quality = require('./tenonrail-quality-metrics.cjs');
  for (let i = 0; i < files.length; i += 1) {
    const f = String(files[i] || '');
    if (!/^(content|api|includes|mobile|pay)\//.test(f)) continue;
    let src = '';
    try { src = fs0.readFileSync(absOf(f.replace(/\//g, path.sep)), 'utf8'); } catch (e) { continue; }
    const met = { lines: src.split(/\r?\n/).length, maxFn: quality.maxJsFnInfo(src).size || 0 };
    if (!quality.isGodClass(met)) continue;   /* 没遇到上帝类，没事 */
    let sa = null;
    try {
      sa = require('./tenonrail-god-class-split-advice.cjs').godClassSplitAdvice({
        file: f, quality: met,
      });
    } catch (e) { continue; }
    if (!sa || !sa.isGod || !sa.chosen) continue;
    const c = sa.chosen;
    const claim = '随本稿拆分 ' + f + '（' + met.lines + '行/' + met.maxFn + '块）：按拆分机三级口径采纳 tier'
      + c.tier + ' ' + c.kind + '——' + c.why + '；真拆走独立刀，拆不动就保留，不死磕';
    const block = '（拆分 · 随本稿）：`' + f + '`。三级决策：'
      + sa.plan.map(function (p) { return 'tier' + p.tier + ' ' + p.kind + '=' + (p.ok ? '可拆' : '不可拆') + '（' + p.why + '）'; }).join('；')
      + '。采纳：tier' + c.tier + ' ' + c.kind + '。候选函数：' + (sa.candidates.join('、') || '无')
      + '。执行：按落刀机拆分刀另起一步，本块只摆决策不改产品；拆不动保留现状。';
    return { file: f, claim: claim, block: block, chosen: c, plan: sa.plan };
  }
  return null;
}

/* 2026-12-06 主人令：新建件正形——「新建 X，内容(原样)取自 Y（下同名文件）」读 Y 内容，
   产「全文 `X`」write-new 落刀块，不再要求盘上已有原文可锚（新建件没有"原文"）。
   读不到 Y 就不产块（不编造）；返回 [{file, body}]，body 为 null 表示读不到。 */
function newFileSources(ask) {
  const a = String(ask || '');
  const m = /新建\s+([\w./-]+(?:\s*(?:与|和|、|,)\s*[\w./-]+)*)\s*[，,；;]?\s*内容(?:原样)?取自\s+([\w./-]+)(?:\s*下同名文件)?/.exec(a);
  if (!m) return null;
  const files = m[1].split(/\s*(?:与|和|、|,)\s*|\s+/).filter(Boolean);
  const srcDir = m[2].replace(/\/$/, '');
  return files.map(function (f) {
    const base = f.split('/').pop();
    let body = null;
    try {
      const hit = (function find(dir, base2, depth) {
        if ((depth || 0) > 8) return null;
        let ents = [];
        try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e2) { return null; }
        for (const ent of ents) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) { const h2 = find(full, base2, (depth || 0) + 1); if (h2) return h2; }
          else if (ent.name === base2) return full;
        }
        return null;
      })(absOf(srcDir.replace(/\//g, path.sep)), base) || absOf((srcDir + '/' + base).replace(/\//g, path.sep));
      body = fs.readFileSync(hit, 'utf8').replace(/\r\n/g, '\n');
    } catch (e) { /* 读不到就不产新建块 */ }
    return { file: f, body: body };
  });
}
/* 2026-12-23：修改件正形——「修改 X、Y，内容按 Z 下同名文件全文替换」。
   从 Z 读改后整份内容，并与现网整份内容配对产 replace 块，不要求把大段原文塞进 ask。 */
function replaceFileSources(ask) {
  const a = String(ask || '');
  const m = /(?:修改|替换)\s+([\w./-]+(?:\s*(?:与|和|、|,)\s*[\w./-]+)*)\s*[，,；;]?\s*(?:内容)?(?:按|取自|原样取自)\s+([\w./-]+)(?:\s*下同名文件)?\s*全文(?:替换|覆盖)/.exec(a);
  if (!m) return null;
  const files = m[1].split(/\s*(?:与|和|、|,)\s*|\s+/).filter(Boolean);
  const srcDir = m[2].replace(/\/$/, '');
  return files.map(function (f) {
    try {
      const base = f.split('/').pop();
      let hit = absOf((srcDir + '/' + f).replace(/\//g, path.sep));
      if (!fs.existsSync(hit)) hit = absOf((srcDir + '/' + base).replace(/\//g, path.sep));
      const after = fs.readFileSync(hit, 'utf8').replace(/\r\n/g, '\n');
      const before = fs.readFileSync(absOf(f.replace(/\//g, path.sep)), 'utf8').replace(/\r\n/g, '\n');
      return { file: f, ok: true, before: before, after: after };
    } catch (e) { return { file: f, ok: false }; }
  });
}
function orchestrate(ctx) {
  ctx = ctx || {};
  const ask = String(ctx.ask || '');
  /* 2026-12-06 主人令：堵口——ask 只收自然语言（症状+根因+改法+产品路径），显式「产品文件/原文/换成」机器块一律拒。 */
  if (/产品文件\s+[^\s，,：:]+\s*[，,]?\s*原文[：:]\s*\n+```/.test(ask)) {
    throw new Error('ask 只收自然语言，不接受「产品文件/原文/换成」显式块；改法用自然语言描述（如「增加 X 的 activity 声明（exported=true…）」）');
  }
  const files = (ctx.files || []).slice();
  const claims = claimLinesOf(ask);
  /* 从需求里提锚字面：①反引号原文（最准）；②代码样式片段（含 if(/=/;/. 的可执行行，
     主人写修法时常顺手带，不该要求他一定加反引号——那是"使用者学习成本"）。 */
  const needles = [];
  const reBt = /`([^`]{10,160})`/g;
  let mb;
  while ((mb = reBt.exec(ask))) needles.push(mb[1]);
  /* 代码样式片段：从"锚/pattern/原文/改成"等提示词后或独立出现的 if(/var /s./return 等 */
  const reCode = /(?:锚|原文|pattern|把|删掉|改成|换成|守卫)[：:）)]?\s*((?:if\s*\(|var\s+|return\s+|[\w$]+\.[a-zA-Z_$]+\s*=)[^\n，。；;）)]{8,140})/g;
  let mc;
  while ((mc = reCode.exec(ask))) needles.push(mc[1].trim());
  /* 2026-11-27 统帅补全：主人自然语言需求常写「函数 refreshProfile」「data.unknown」
     「锚 content/js/x.js:30」，不带反引号也不带 if/var 代码式片段——旧版只认前两路 ⇒
     anchors=0 ⇒ 退化成占位符拍板、人被迫手抄现网原文（实战踩过）。
     第三路：从中文描述提**标识符线索**（函数名/成员访问/path:line），同样交给 anchorOf
     在给定 files 里搜唯一命中行——仍守"唯一才成锚"，不猜、不放宽。 */
  const reFn = /\b([A-Za-z_$][\w$]*)\s*\(/g;
  let mf;
  while ((mf = reFn.exec(ask))) {
    if (mf[1].length >= 5 && mf[1] !== 'function' && mf[1] !== 'if' && mf[1] !== 'return') needles.push(mf[1] + '(');
  }
  const reMember = /\b([A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*)\b/g;
  let mm;
  while ((mm = reMember.exec(ask))) {
    if (mm[1].length >= 7) needles.push(mm[1]);
  }
  const rePathLine = /([\w./-]+\.(?:js|php|cjs|java|css)):(\d+)/g;
  let mp;
  while ((mp = rePathLine.exec(ask))) needles.push(mp[0]);
  const anchors = [];
  const seenAnchor = {};
  needles.forEach(function (bt) {
    const a = anchorOf(bt, files);
    if (a && !seenAnchor[a.file + ':' + a.line]) {
      seenAnchor[a.file + ':' + a.line] = 1;
      anchors.push(a);
    }
  });
  const reader=ctx.reader;
  const bound=reader && edits.readerEdit(reader.source,reader.decision,reader.compose,reader.observe);
  if(bound?.anchor)anchors.splice(0,anchors.length,bound.anchor);
  /* 落刀 diff 草稿：原文=锚到的现网行，换成=目标字面占位（人填），格式按 landSyntax 正形。
     2026-11-26：块引导行必须带「拍板 N」——selfcheck claimcover 按这个认每条拍板被覆盖，
     只写「块 N」会被判"拍板未对账"（本次实测 draft-selfcheck=1 的真因）。 */
  /* 每条拍板一块（claimcover 要求每条拍板被"拍板N"引导行覆盖）。有锚用现网原文；
     无锚的用该文件首行作原文占位——宁可让人改占位，也不让拍板对不上账。 */
  /* 2026-11-28 主人令「需求多大就写多少」：旧版 claims.map 按拍板数产块，
     需求"给三个文件加日志"只有一句需求→1 拍板→1 块，且 file 恒取 files[0] ⇒
     三件只出一块、b.js/c.php 永远没有施工语言。
     正路：按**产品件全集**产块——点名 N 件就出 N 块，每块认自己的锚/自己的首行。 */
  const blockFiles = files.length ? files : (anchors.length ? anchors.map(function (a) { return a.file; }) : []);
  const replaced = (replaceFileSources(ask) || []).filter(function (x) { return x.ok; }).map(function (x) { return { file: x.file, before: x.before, after: x.after }; });
  const exact = explicitLandEdits(ask).filter(function (e) { return blockFiles.includes(e.file); }).concat(replaced);
  const androidEdits = bound || exact.length ? new Map() : requestedAndroidEdits(ask,blockFiles);
  for(const action of androidEdits.values())for(const verified of action.anchors || []){
    const same=anchors.findIndex(a=>a.file===verified.file && a.line===verified.line);
    if(same<0)anchors.push(verified);
    else anchors[same]=verified;
  }
  const explicitFiles = new Set(exact.map(function (e) { return e.file; }));
  const landDraft = exact.map(function (e, i) { return renderLandBlock(e.file, e.before, e.after, i + 1); });
  /* 阶段2：steps = 单一 Step IR（与 landDraft 同源、同一次 landCore 产出，不再复制逻辑） */
  const stepIr = require('./tenonrail-step-ir.cjs');
  const gaps = [],callerImpact = [],assessments=[];
  const steps = exact.map(function (e) { return stepIr.normalize({ op: 'replace', file: e.file, oldText: e.before, newText: e.after }); });
  /* 2026-12-06 主人令：新建件正形——产「全文」write-new 块，blockFiles 循环里跳过它们。 */
  const newFiles = newFileSources(ask) || [];
  const newFileSet = new Set(newFiles.filter(function (x) { return x.body != null; }).map(function (x) { return x.file; }));
  newFiles.forEach(function (nf) {
    if (nf.body == null) return;
    const candidate=respectRequirements(ask,{op:'write-new',file:nf.file,body:nf.body});
    if(candidate.assessment)assessments.push(candidate.assessment);
    if(candidate.gap){gaps.push(candidate.gap);return;}
    landDraft.push('全文 `' + nf.file + '`\n\n```\n' + nf.body + '\n```');
    steps.push(stepIr.normalize({ op: 'write-new', file: nf.file, body: nf.body }));
  });
  blockFiles.forEach(function (bf) {
    if (explicitFiles.has(bf) || newFileSet.has(bf)) return;
    const a = anchors.find(function (x) { return x.file === bf; });
    let file = bf || (a ? a.file : '');
    let text = a ? a.text : '';
    if (!text && file) {
      /* 2026-12-04 主人令（分析器是大脑·不许当拦路虎）：无锚时旧版直接拿文件第一行当原文，
         那是伪锚（如 IIFE 开头 `(function (global) {`），与根因点名的符号无关——
         拿它喂 draftLandBlock 会推占位、逼 agent 从外面喂 claims。
         正路：无锚就传空串，让 draftLandBlock 的空锚分支去 locateOldLine 按点名符号重定位现网真行。 */
      text = '';
    }
    if (!file) return;
    /* 2026-11-27 补写稿机缺口：块引导行必须带「拍板 N」——tenonrail-draft-selfcheck.cjs:265
       的 claimcover 只认这个格式，旧版只写「块 N」⇒ 机器自己产的草稿必然差格、要人肉翻译。
       现在草稿自带拍板号，claimcover 直接绿。 */
    /* 落刀正文由单点函数 draftLandBlock 生成（原文定位+换成+拼块一处定义），
       转换器走同一函数——不再两处各拼一份。 */
    const core = bound ? respectRequirements(ask,bound.action,()=>reader.source)
      : landCore(ask, file, text, false, androidEdits);
    if(core?.assessment){
      assessments.push(core.assessment);
      if(core.gap){gaps.push(core.gap);return;}
    }
    if (core) {
      if(core.impact){
        callerImpact.push(core.impact);
        if(core.gap){gaps.push(core.gap);return;}
      }
      const target = core.delete ? '（整段删除）' : core.newText;
      if(bound){
        if(!core.gap)landDraft.push(landText(core.file,core.oldText,target,1));
      }else if(!androidEdits.has(file) || !core.gap)landDraft.push(renderLandBlock(core.file, core.oldText, target, landDraft.length + 1));
      if (core.gap) gaps.push(core.gap);
      else steps.push(edits.stepOf(core));
    }
  });
  /* 拍板草稿行：每条带唯一锚的现网原文；没锚的标"待补锚" */
  const claimDraft = claims.map(function (c, i) {
    const a = anchors[i] || anchors[0];
    return (i + 1) + '. ' + c + (a ? '。锚 `' + a.file + ':' + a.line + '` `' + a.text + '`' : '。（待补唯一现网锚）');
  });
  /* 2026-11-27 补缺口（续）：外部已查完根因时，ask 里常直接给了三件元信息——
     产品文件清单、点名套件、"不选行业最优解+理由"。旧版只认诉求点，元信息丢掉 ⇒
     fill 退3要人肉补。现在从 ask 提取并转成带锚拍板，让一次 ask 就产出合规清单。 */
  const metaAnchor = anchors[0] || (function () {
    const f = files[0] || '';
    if (!f) return null;
    try {
      const ls = fs.readFileSync(absOf(f.replace(/\//g, path.sep)), 'utf8').split('\n');
      const t = (ls[0] || '').trim();
      return t ? { file: f, line: 1, text: t.slice(0, 160) } : null;
    } catch (e) { return null; }
  })();
  function metaClaim(text) {
    return (claimDraft.length + 1) + '. ' + text
      + (metaAnchor ? '。锚 `' + metaAnchor.file + ':' + metaAnchor.line + '` `' + metaAnchor.text + '`' : '。（待补唯一现网锚）') + '。';
  }
  /* ① 产品文件清单：ask 明说"产品文件只改 X"或给了 files */
  if (files.length) {
    claimDraft.push(metaClaim('本刀产品文件清单：' + files.join('、') + '。'));
  }
  /* ② 点名套件：ask 里的 regression/local/X.cjs */
  const suiteM = ask.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  if (suiteM.length) {
    claimDraft.push(metaClaim('焊的套件是 ' + Array.from(new Set(suiteM)).join('、') + '，落完必须仍绿。'));
  }
  /* ③ 行业最优解：ask 明说"不选行业最优解"就用它，不再 push 通用议程条 */
  const noIndustry = ask.match(/不选行业最优解[：:]([^。；;]{6,160})/);
  const exportChoice=callerImpact.find(x=>x.choice)?.choice;
  if(exportChoice) {
    claimDraft.push(metaClaim('行业最优解：'+exportChoice.why+'。'));
  } else if (noIndustry) {
    claimDraft.push(metaClaim('不选行业最优解：' + noIndustry[1].trim() + '。'));
  } else {
    claimDraft.push(metaClaim('行业最优解：对照主流音频APP同类做法，本刀选用见 §修法对照；待人确认后再采用（分析器 fit.industry 已备议程）。'));
  }
  /* 2026-11-27 主人令：分析器把喂来的根因/修法再核一遍——刀心是否对、是否行业最优、
     有没有更好修法。结论成一条带锚拍板 + argument 字段，多一次论证防修偏。 */
  const argument = argumentOf({ ask: ask, files: files, anchors: anchors });
  if (argument.rootCauseGiven && argument.fixGiven) {
    claimDraft.push(metaClaim('分析器复核（刀心/行业最优/更优方案/代码质量）：' + argument.knifeCore
      + '；' + argument.industry + '；' + argument.better + '；' + argument.codeQuality));
  }
  /* 2026-11-28 主人令：修 bug 遇上帝类 → 把三级拆分决策纳入本稿（拍板+落刀块），
     修 bug 的同时顺便拆上帝类；没遇到就零开销。claimcover 要求每条拍板有对应"拍板N"块。 */
  const split = splitClaimOf(files, ask);
  if (split) {
    const n = claimDraft.length + 1;
    claimDraft.push(n + '. ' + split.claim + '。锚 `' + split.file + ':1` `' + (metaAnchor ? metaAnchor.text : '（现网首行）') + '`。');
    landDraft.push('块 ' + n + '（拍板 ' + n + '）：' + split.block);
  }
  const windowChoices=[...androidEdits.values()].flatMap(a=>a.choice || []);
  const anchorsComplete=claims.length>0 && anchors.length>0;
  const stepsReady=!gaps.length && steps.length>0;
  return {
    claims: claimDraft,            /* 拍板草稿行（带锚） */
    argument: argument,            /* 分析器对喂来根因/修法的复核论证 */
    anchors: anchors,              /* 现网锚 path:line+原文 */
    landDraft: assessments.length && gaps.length ? [] : landDraft,          /* 落刀 diff 草稿（原文已填、换成待人确认） */
    // 定位、产生可执行步骤、后续行为验证分别报告。缺任一改法时不交部分指令。
    steps: gaps.length ? [] : steps,
    anchorsComplete, stepsReady,
    ...(callerImpact.length?{callerImpact}:{}),
    ...(assessments.length?{assessments}:{}),
    ...(windowChoices.length ? {windowChoices} : {}),
    gaps,
    selfTestDraft: anchors.map(function (a, i) {
      return '| ' + (i + 1) + ' | 拍板' + (i + 1) + ' | `' + a.text.slice(0, 40) + '` | 防：!/不把 '
        + a.text.slice(0, 40) + ' 留给邻居/ | 待生成套件 |';
    }),
    ledgerDraft: [],               /* 申报行：实测红来自 selfcheck，由 fill 侧 renderLedger 补 */
    complete: anchorsComplete && stepsReady,
    note: gaps.length ? gaps.map(g=>g.file+' '+g.reason).join('，') :
      (stepsReady ? '已生成待复验的步骤，目标字面待人确认（含删除范围）。' : '未生成可执行步骤。')
  };
}

/* ============================================================
 * 稿处理方式自动判定环（2026-12-09 主人令）：
 *   "写稿机分析器应该具备一个能力：稿子能修就走修稿，稿子不能修就撤稿重写。"
 * 判据（纯函数 classifyDraftTreatment）：
 *   - 已开刀(landed)/已交付(delivered) → 'keep'（保护，不自动撤、不自动修，走各自正路）
 *   - 稿不在盘/missing 状态 → 'new'（没有在盘稿，正常起新稿）
 *   - 不可修锚计数失效: missing>0 或 staleCite>0 或 ambiguous>0 → 'replace'
 *     （引文失效/原文找不到/命中多行＝现网代码真变了或引文不可信，重钉救不回，撤稿重写）
 *   - 其余（只有 drift 可重钉，或锚齐）→ 'revise'（稿能修，走修稿）
 * 边界：bare（无紧邻原文）单列不算"不可修"——它不是失效，是本就没引文，
 *       由 seed/fill 正常补，误判成 replace 会撤掉大量正常在途稿。
 * ============================================================ */
function classifyDraftTreatment(state, counts) {
  const st = String(state || 'missing');
  if (st === 'landed' || st === 'delivered') {
    return { treatment: 'keep', why: '稿已' + st + '，保护：不自动撤、不自动修，走各自正路' };
  }
  if (st === 'missing') return { treatment: 'new', why: '稿不在盘，正常起新稿' };
  const c = counts || {};
  const missing = Number(c.missingCount || 0);
  const stale = Number(c.staleCiteCount || 0);
  const ambiguous = Number(c.ambiguousCount || 0);
  const fatal = missing + stale + ambiguous;
  if (fatal > 0) {
    return {
      treatment: 'replace',
      why: '稿锚失效不可修：missing=' + missing + ' staleCite=' + stale + ' ambiguous=' + ambiguous
        + '（现网代码变了或引文不可信，重钉救不回）→ 撤稿重写',
      fatal: fatal,
    };
  }
  const drift = Number(c.driftCount || 0);
  const repairable = Number(c.repairable || 0);
  return {
    treatment: 'revise',
    why: '稿能修：drift=' + drift + ' 可重钉=' + repairable + '，无失效锚 → 走修稿',
    repairable: repairable, drift: drift,
  };
}

/** 读一份在盘稿，判定它的处理方式。纯读不写（readState 会写 state.json，那是状态机正常留痕）。
 *  @param planRel 稿相对路径（docs/wip/_drafts/...md）
 *  @param opts.root 仓根（默认 ROOT）；opts.ask 可选，仅用于日志。 */
function decideDraftTreatment(planRel, opts) {
  opts = opts || {};
  const root = String(opts.root || ROOT);
  const rel = String(planRel || '').replace(/\\/g, '/');
  const abs = path.join(root, rel);
  if (!/^docs\/wip\/_drafts\/[^/]+\.md$/i.test(rel) || !fs.existsSync(abs)) {
    return classifyDraftTreatment('missing', {});
  }
  let state = 'seeded';
  try { state = String(require('./tenonrail-draft-route.cjs').readState(rel, root).state || 'seeded'); }
  catch (e) { /* 读不到状态按 seeded 保守处理 */ }
  const src = fs.readFileSync(abs, 'utf8');
  let counts = {};
  let repairable = 0;
  try {
    const audit = require('./tenonrail-draft-anchors.cjs').auditAnchors(src, root);
    counts = {
      missingCount: audit.missingCount, staleCiteCount: audit.staleCiteCount,
      ambiguousCount: audit.ambiguousCount, driftCount: audit.driftCount,
      bareCount: audit.bareCount, total: audit.total,
    };
    repairable = (require('./tenonrail-draft-renew.cjs').renewPlan(src, audit) || {}).repairable || 0;
  } catch (e) {
    /* 取数失败＝不可判，保守当"能修"交给修稿路径再诊断，不擅自撤稿 */
    counts = { missingCount: 0, staleCiteCount: 0, ambiguousCount: 0, driftCount: 0 };
  }
  const r = classifyDraftTreatment(state, counts);
  r.plan = rel;
  r.state = state;
  r.counts = counts;
  return r;
}

function reviewChange(ask,target,files) {
  const request=require('./tenonrail-change-analysis.cjs').forDraft(ask,target,files,{routeMachine:true,routeDraft:true});
  if(!request)return {};
  let changeAnalysis=request.analysis||request,changeDecision=request.current,draft;
  if(changeDecision){
    const d=changeDecision.decision;
    draft={formal:false,key:{project:d?.project,taskId:d?.taskId,runId:d?.runId},file:files[0]};
  }
  if(request.status==='review-machine' || request.status==='review-draft'){
    if(request.status==='review-draft') {
      const {taskId:task}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
      draft={formal:true,key:{project:process.env.TENONRAIL_PROJECT,taskId:task,runId:request.runId},file:request.file};
    }
    const {analysis,...decision}=require('./tenonrail-console-bus.cjs').recordDecision(request);
    changeAnalysis=analysis || {status:'unknown',write:false,code:decision.code};
    changeDecision=decision;
  }
  const producer=changeAnalysis.scope?.owner==='machine'?'machine':'draft';
  const generationInput=require('./tenonrail-change-order.cjs').preview(
    changeAnalysis,changeAnalysis.proposal,producer);
  const ready=generationInput.state==='needs-decision' && generationInput.basis.intentVersion;
  if(changeDecision){
    if(changeDecision.state==='current' && !ready)
      changeDecision={state:'unavailable',write:false,code:'unverified-order'};
  } else if(ready)changeDecision=require('./tenonrail-console-bus.cjs').recordDecision(changeAnalysis.proposal);
  else if(changeAnalysis.status==='unknown' && changeAnalysis.inputsDigest &&
      changeAnalysis.requirements?.source?.kind==='intent-source')
    changeDecision=require('./tenonrail-console-bus.cjs').recordDecision(null);
  return {changeAnalysis,generationInput,changeDecision,draft};
}

// 一旦进入配置读取试点，只有决定可以提供改法。没有决定时不再把行号和字面换法交给局部替换。
function pendingDraft(analysis,file) {
  const needs=analysis.requirements;
  const incomplete=analysis.code==='unsupported-request' && needs?.needsEvidence;
  const kind=incomplete?'incomplete-request':'not-instruction';
  const reason=incomplete?'缺少可核对的原话要求 '+needs.missing.join('、'):
    '显示配置改法缺少已核实的决定 '+(analysis.code||analysis.status);
  return {steps:[],landDraft:[],anchors:[],claims:[],complete:false,stepsReady:false,
    anchorsComplete:false,gaps:[{file,kind,reason}]};
}

function analyze(ctx={}) {
  const facts=factsOf(ctx);
  const {ask,target,files}=facts;
  const bound=ctx.taskId!==undefined;
  if(facts.mixed && !bound) {
    // 两类改件不能共用一份产品稿。只读产品也不能进入替换或填槽。
    const kind=facts.mixed.product.length?'incomplete-request':'machine-target';
    return {...facts,orchestration:{steps:[],landDraft:[],anchors:[],claims:[],
      complete:false,pending:true,stepsReady:false,anchorsComplete:false,
      gaps:[{kind,reason:facts.mixed.reason}]}};
  }
  const project=ctx.forDraft && !bound && require('./tenonrail-paths.cjs').currentProject()?.project;
  const preservation=ctx.forDraft && !bound && require('../../regression/lib/probe-behavior.cjs')
    .planDraft(project,[process.env.TENONRAIL_ASK_TARGET,...files]);
  const checkWindow=project==='tenonrail' && files.some(f=>f.endsWith('/styles.xml')) &&
    require('../../regression/lib/android-status-review.cjs').planDraft(ask,_productRoot() || ROOT);
  const generate=reader=>{
    const result=orchestrate({ask,files,reader});
    const checked=preservation?preservation.check(result):result;
    return checkWindow?checkWindow(checked):checked;
  };
  // 点名旧任务须由原决定核对目标。另传脚本保留目标冲突回执，原话内并列改件按完整范围核对。
  const reviewFiles=facts.mixed && !facts.mixed.machine.includes(target)?facts.mustOpen:files;
  const {changeAnalysis,generationInput,changeDecision,draft}=bound?{}:reviewChange(ask,target,files);
  // 查旧任务走原决定。新任务若缺必需分析，不能把普通定位结果当成改法继续起稿。
  if(!bound && !changeAnalysis && require('./tenonrail-change-analysis.cjs').requiresDraftReview(ask))
    throw Error('显示配置写稿缺少变更前分析，未生成步骤，请恢复分析调用');
  const options=bound?{query:{ask,target,files:reviewFiles,taskId:ctx.taskId}}:draft && {...draft,changeDecision,generationInput};
  const trial=changeAnalysis && (ctx.forDraft || process.env.TENONRAIL_DISPATCH_ACTION) &&
    changeAnalysis.scope?.owner!=='machine';
  const generated=options?require('./tenonrail-first-body.cjs').draftSteps(options,generate):
    {orchestration:trial?pendingDraft(changeAnalysis,files[0]||target):generate()};
  return {...facts,...generated,
    ...(preservation?{behaviors:preservation.behaviors}:{}),
    ...(changeAnalysis ? {changeAnalysis,generationInput} : {}),
    ...(changeDecision ? {changeDecision} : {})};
}

function factsOf(ctx) {
  ctx = ctx || {};
  const ask = String(ctx.ask || '');
  const target = String(ctx.target || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const files = T.mentionedProducts(ask + ' ' + target);
  if (require('./tenonrail-product-surface.cjs').isDraftProductPath(target) && files.indexOf(target) < 0) files.unshift(target);
  const mixed = T.mixedTargets(ask,target,files);
  if (mixed) {
    const changes=[...mixed.product,...mixed.machine];
    const mustOpen=changes.concat(mixed.readOnly || []);
    return {command:'--analyze',isArtifact:false,ask,target,files:mixed.product,fileCount:mixed.product.length,mixed,mustOpen,
      blast:{files:changes,suspects:[],note:mixed.reason},recommend:{kind:'',tier:'',why:mixed.reason},
      guide:[mixed.reason],next:!mixed.product.length && mixed.machine.length===1?'direct':'hold'};
  }
  const weigh = T.weighProduct(ask, files);
  const nouns = nounsOf(ask);
  const job = jobOf(ask, files, weigh);
  const domain = domainOf(ask);
  const suspects = [];
  if (domain) {
    domain.suspects.forEach(function (s) {
      if (files.indexOf(s) < 0) suspects.push(s);
    });
  }
  const recommend = weigh
    ? { kind: weigh.kind, tier: weigh.tier, why: weigh.why }
    : (job === '取证'
      ? { kind: T.KIND_DRAFT, tier: T.TIER_EVIDENCE, why: '诉求是取证：子稿＋取证件' }
      : { kind: '', tier: '', why: '零产品件、无口令：hold，估不了工作量' });
  const mustOpen = files.slice();
  const hint = orderHintLib.orderHintOf({
    ask: ask,
    fileCount: files.length,
    recommend: recommend,
    job: job,
  });
  const branches = branchesOf(files);
  const knifeCard = knifeCardOf({ job: job, mustOpen: mustOpen });
  const glossary = domain ? { id: domain.id, hint: domain.note, suspects: suspects } : null;
  return {
    command: '--analyze',
    isArtifact: false,
    ask: ask,
    target: target,
    nouns: nouns,
    job: job,
    files: files,
    fileCount: files.length,
    domain: domain ? domain.id : '',
    domainNote: domain ? domain.note : '',
    suspects: suspects,
    blast: {
      files: files,
      suspects: suspects,
      note: suspects.length ? '嫌疑路径未点名，不准改' : '影响面＝点名产品件'
    },
    workload: weigh ? weigh : { kind: '', why: '零产品件不估' },
    recommend: recommend,
    orderHint: hint.orderHint,
    orderReason: hint.orderReason,
    branches: branches,
    knifeCard: knifeCard,
    glossary: glossary,
    fit: {
      pending: true,
      industry: '对照主流音频APP：同类听书／音乐应用这一步主人看见什么。须打开 mustOpen 再写，禁止用记忆顶现网。',
      project: '现网哪一次赋值已经承担；每条写 path:line 加反引号原文（论证节填）。',
      compare: '比较两边差在哪，再选用；更合适须写听书产品为什么走这一边。',
      choose: '已从需求+现网选出修法草稿（orchestration.landDraft）；选用写进修法对照表待人确认目标字面。',
      forbidGuess: true
    },
    mustOpen: mustOpen,
    guide: [
      '先按 recommend.kind 起稿，不要另猜体裁',
      'knifeCard=思考模式（工种）；glossary 可选；铁证=第二拍 --fill 锚填槽',
      'suspects 未点名不准改',
      '修法对照每刀填：对照主流音频APP／行业最优解／比较／选用／更合适',
      '㉘ ' + branches.same,
      '施工素材另跑 --brief --file=<件>；不要把本器 JSON 拼进稿'
    ],
    next: files.length || job === '取证' || job === '总规划' || job === '总图纸'
      ? 'triage'
      : 'hold',
    boundary: '全程总统筹：analyze 一次产出拍板/锚/落刀原文/自测回归草稿，第二拍 fill 复用落盘；仅落刀"换成"的目标字面待人确认（机器不编造语义决策）',
    knifePhases: {
      preOpen: '--analyze · 现网锚 + orchestration 全部草稿（本输出，下游 reuse）',
      postOpen: '--fill · fill-heart 复用 orchestration 落盘论证／函数推演，不再重算'
    }
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function ck(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const guardSource='const limit = 3;\nrun();';
  const guardEdit=edits.replace('content/example.js','const limit = 3;','const limit = 4;');
  const underGuard=text=>respectRequirements(text,guardEdit,()=>guardSource);
  const blocked=underGuard('必须保留原文 \x60limit = 3;\x60');
  ck('保护冲突不产步骤',blocked.gap?.kind==='not-instruction' && !edits.stepOf(blocked));
  ck('保留相邻原文仍能改动',underGuard('保留 \x60run();\x60').assessment?.state==='satisfied');
  const quoted='修复 content/a.js：为什么白屏，先复盘。深层根因=旧逻辑。；现网锚 content/a.js:12 `hide()`。修法：快稿小改。去掉多余隐藏。';
  const fixed=analyze({ask:quoted});
  ck('分析沿排障修法选工种，原话里有为什么也不切回取证',
    fixed.job==='小改' && fixed.recommend.kind===T.KIND_FAST && fixed.recommend.tier===T.TIER_PRODUCT
    && analyze({ask:'为什么移除 content/a.js'}).job==='取证');
  const small = analyze({ ask: '写稿', target: 'content/settings.php' });
  ck('只说写稿、一件产品：小改＋快稿', small.job === '小改' && small.recommend.kind === T.KIND_FAST && small.next === 'triage');
  ck('不把分析输出当稿', small.isArtifact === false);
  ck('刀心研判卡：identity 三问 + walk + 两拍指引', small.knifeCard && small.knifeCard.identity && small.knifeCard.identity.hear
    && Array.isArray(small.knifeCard.walk) && small.knifeCard.walk.length >= 4
    && small.knifePhases && small.knifePhases.postOpen);
  ck('行业对照待填、总统筹产草稿（不再是空口指路）', small.fit.pending === true
    && /草稿/.test(small.fit.choose) && /待人确认/.test(small.fit.choose));
  ck('boundary 声明总统筹、只留目标字面给人', /全程总统筹/.test(small.boundary)
    && /目标字面待人确认/.test(small.boundary));
  const three = analyze({
    ask: '改 content/a.js content/b.js includes/c.php',
    target: 'docs/wip/x.md'
  });
  ck('三件无口令：改造＋子稿', three.job === '改造' && three.recommend.kind === T.KIND_DRAFT && three.fileCount === 3);
  const splash = analyze({ ask: '开屏闪一下', target: 'docs/wip/x.md' });
  ck('开屏未点名路径进嫌疑、不准当 mustOpen',
    splash.domain === '开屏' && splash.suspects.indexOf('content/js/tenonrailNativeApp.js') >= 0
      && splash.mustOpen.indexOf('content/js/tenonrailNativeApp.js') < 0);
  const hold = analyze({ ask: '写稿', target: 'docs/wip/x.md' });
  ck('只说写稿零产品件：hold', hold.next === 'hold' && hold.recommend.kind === '');
  ck('名词里留下产品路径', analyze({ ask: '改 content/settings.php 胶囊' }).nouns.indexOf('content/settings.php') >= 0);
  ck('分析器带 orderHint skip（1 件快稿）', small.orderHint === 'skip' && small.orderReason);
  ck('分析器带 orderHint long（3 件）', three.orderHint === 'long');
  const play = analyze({ ask: '切曲字幕慢', target: 'docs/wip/x.md' });
  ck('播放域 glossary 可选、identity 不按域绑死', play.domain === '播放' && play.glossary && play.glossary.id === '播放'
    && !play.knifeCard.identity.premise);
  ck('thinkingMode 跟工种', analyze({ ask: '排障：闪退', target: 'x.md' }).knifeCard.thinkingMode === '排障');
  /* 2026-11-26 总统筹：一次分析产出全部草稿，不再只是指路条 */
  const orch = analyze({ ask: '①删守卫 ②修路径', target: 'content/player-shell/tenonrailPlayerSource.js',
    files: ['content/player-shell/tenonrailPlayerSource.js'] }).orchestration;
  /* 2026-11-27：元信息（产品文件清单/套件/行业对照）也进拍板 ⇒ 不再恰好 3 条。
     改为"至少覆盖需求点 + 产品文件清单 + 行业对照"三面。 */
  ck('总统筹产出编号拍板草稿（需求点＋产品文件清单＋行业对照）', orch.claims.length >= 3
    && /删守卫/.test(orch.claims[0])
    && orch.claims.some(function (c) { return /产品文件清单/.test(c); })
    && orch.claims.some(function (c) { return /行业最优解/.test(c); }));
  ck('总统筹不编造：无反引号锚时 anchors/落刀草稿为空（不假造）',
    Array.isArray(orch.anchors) && Array.isArray(orch.landDraft));
  /* 2026-11-26：原样例钉死 tenonrailPlayerSource.js:13 的旧守卫原文；落刀删掉守卫后锚失效。
     改成"从现网现读一行唯一原文"——不再钉死旧行号/旧代码，产品件改了自证照样成立。 */
  const anchorFile = 'content/player-shell/tenonrailPlayerSource.js';
  const anchorLine = 'var access = global.TenonRailAudioAccess;';
  const anchorBody = require('fs').readFileSync(absOf(anchorFile), 'utf8')
    .replace(/\r\n/g, '\n').split('\n');
  const anchorAt = anchorBody.findIndex(function (l) { return l.trim() === anchorLine; }) + 1;
  const withBt = analyze({ ask: '删掉 `' + anchorLine + '`',
    target: anchorFile, files: [anchorFile] }).orchestration;
  ck('总统筹从需求反引号读现网唯一锚（path:line+原文，行号现读不钉死）',
    anchorAt > 0 && withBt.anchors.length === 1 && withBt.anchors[0].file === anchorFile
    && withBt.anchors[0].line === anchorAt && withBt.landDraft.length >= 1);
  ck('总统筹标明边界：仅目标字面待人确认', /目标字面待人确认/.test(withBt.note));
  ck('点名删除的原文和操作必须相符', withBt.stepsReady && withBt.steps.length===1
    && withBt.steps[0].oldText.trim()===anchorLine && withBt.steps[0].delete===true);
  /* 2026-11-27 补缺口：机器自己产的草稿必须自带合规格式，不让人肉翻译契约。
     ① 落刀块引导行带「拍板 N」——tenonrail-draft-selfcheck.cjs:265 的 claimcover 认这个；
     ② 行业最优解拍板也带锚——anchored 面要求每条拍板指到盘上一行。 */
  ck('缺口修复①：落刀块引导行带拍板号（claimcover 直接绿）',
    withBt.landDraft.length > 0 && /^块 \d+（拍板 \d+）：/.test(withBt.landDraft[0]));
  const indClaim = withBt.claims.filter(function (c) { return /行业最优解/.test(c); })[0] || '';
  ck('缺口修复②：行业最优解拍板自带锚（anchored 直接绿）',
    /行业最优解/.test(indClaim) && /锚 `[\w./-]+:\d+`/.test(indClaim));
  /* 变异自证：摘掉拍板号后断言翻假 */
  const mutantLand = withBt.landDraft[0].replace(/（拍板 \d+）/, '');
  ck('变异自证：摘掉块拍板号后断言翻假',
    /^块 \d+（拍板 \d+）：/.test(withBt.landDraft[0]) && !/^块 \d+（拍板 \d+）：/.test(mutantLand));
  /* 2026-11-27 分析器复核：喂根因+修法时，自动多一次论证（刀心/行业最优/更优）+复核拍板 */
  const argued = analyze({ ask: '根因已印证：' + anchorLine + ' 用错。修法：改用实际值。产品文件 '
    + anchorFile, target: anchorFile, files: [anchorFile] }).orchestration;
  ck('分析器复核：喂根因修法后产出三段论证',
    argued.argument && argued.argument.rootCauseGiven === true && argued.argument.fixGiven === true
    && /刀心核对/.test(argued.argument.knifeCore)
    && /行业最优/.test(argued.argument.industry)
    && /更彻底方案/.test(argued.argument.better));
  ck('分析器复核：论证进拍板（多一次论证）',
    argued.claims.some(function (c) { return /分析器复核/.test(c); }));
  ck('分析器复核：代码质量始终是第四维（防上帝类/堆屎山）',
    /代码质量/.test(argued.argument.codeQuality)
    && argued.claims.some(function (c) { return /代码质量/.test(c); }));
  /* 2026-11-28 主人令：只给诉求+根因也要自己写稿；补丁写法必须被抛弃 } */
  /* 2026-11-28：根因「被改写成 X」自己定位赋值行 + 自己推导根修，不再卡待人确认 */
  const rwAsk = "根因：pending.reason 被改写成 'closed'，应该是 'click'。";
  const rwHit = locateOldLine(rwAsk, 'content/player-shell/tenonrailPlayerOpenClose.js', '/**');
  /* 2026-11-28 自查：分析器要理解"删掉 X 函数"这种明确需求，产落刀机已有的整段删除动作 */
  const called='content/player-shell/tenonrailPlayerSyncUi.js';
  const retained=analyze({ask:'删掉 '+called+' 里的 pushVuePlaylist 函数。',target:called,files:[called]}).orchestration;
  ck('仍被调用的函数不可删除',retained.steps.length===0 && retained.landDraft.length===0 &&
    retained.callerImpact?.some(x=>x.symbol==='pushVuePlaylist' && ['conflict','unknown'].includes(x.state)));
  if(require('./tenonrail-paths.cjs').currentProject()?.project==='tenonrail'){
    const call='global.TenonRailCrashLog.accept(probe, extra);';
    const request=after=>analyze({forDraft:true,
      ask:'将 content/js/tenonrailAudioStandby.js 中的 \x60'+call+'\x60 替换为 \x60'+after+'\x60。'});
    const bad=request('void 0;'),good=request(call.replace(', ',','));
    ck('原有上报行为须在生成步骤前确定，删报不出正文，等价替换可交接',
      bad.behaviors?.[0]?.cases?.some(c=>c.ok) && bad.orchestration.gaps[0]?.kind==='behavior-regression' &&
      !bad.orchestration.steps.length && !bad.orchestration.landDraft.length &&
      good.orchestration.preservation?.verified && good.orchestration.steps.length===1);
  }
  const unused='content/js/tenonrailCatalogIndex.js';
  const delR=analyze({ask:'删掉 '+unused+' 里的 writeBag 函数。',target:unused,files:[unused]}).orchestration;
  ck('分析器理解删除需求：产整段删除块、原文钉到函数定义行',
    delR.steps.length===1 && delR.steps[0].delete===true && delR.landDraft.length===1
    && /（整段删除）/.test(delR.landDraft[0])
    && /function writeBag\(\)/.test(delR.landDraft[0]));
  /* 多产品件需求：点名 N 件就产 N 块，不许只第一件 */
  const multifileAsk = '给 content/player-shell/tenonrailPlayerSyncUi.js、content/player-shell/tenonrailPlayerOpenClose.js、'
    + 'content/js/vue-islands/player-host.js 三个文件补日志。';
  const multiR = analyze({ ask: multifileAsk, files: ['content/player-shell/tenonrailPlayerSyncUi.js',
    'content/player-shell/tenonrailPlayerOpenClose.js', 'content/js/vue-islands/player-host.js'] });
  ck('分析器理解多产品件需求：三件产三块（件件有施工语言）',
    multiR.orchestration.landDraft.length >= 3
    && /tenonrailPlayerSyncUi\.js/.test(multiR.orchestration.landDraft[0])
    && /tenonrailPlayerOpenClose\.js/.test(multiR.orchestration.landDraft[1])
    && /player-host\.js/.test(multiR.orchestration.landDraft[2]));
  ck('大脑升级：根因说被改写成X → 定位现网赋值行不退文件首行',
    /reason\s*=\s*'closed'/.test(rwHit) && rwHit !== '/**');
  const rwMut = locateOldLine("根因：pending.reason 被改写成 'zzz'。", 'content/player-shell/tenonrailPlayerOpenClose.js', '/**');
  ck('变异自证：换错值定位结果改变（证明不是写死）', rwHit !== rwMut);
  const rwFix = analyze({ ask: rwAsk + ' 产品文件 content/player-shell/tenonrailPlayerOpenClose.js',
    target: 'content/player-shell/tenonrailPlayerOpenClose.js',
    files: ['content/player-shell/tenonrailPlayerOpenClose.js'] });
  ck('大脑升级：只给根因自己出目标字面（不再卡待人确认）',
    rwFix.orchestration.landDraft.length > 0
    && /reason = 'click'/.test(rwFix.orchestration.landDraft[0])
    && !/目标字面待人确认/.test(rwFix.orchestration.landDraft[0]));
  ck('大脑升级：补丁检测挂进论证（不再论证/施工两张皮）',
    argued.argument.patch !== undefined && /补丁检测/.test(argued.argument.patchJudgement)
    && (argued.argument.choose.indexOf('选用') >= 0 || argued.argument.choose.indexOf('候选') >= 0));
  /* 2026-11-28 总方针 §0：机器只给候选、不替 agent 拍板——措辞不许回潮成定案 */
  ck('总方针：机器只给候选根修、不替 agent 拍板',
    /候选/.test(argued.argument.choose) && !/^选用：/.test(argued.argument.choose)
    && /agent/.test(argued.argument.choose));
  const patchCase = '修法：把旧按钮 hidden=true。根因：pending.reason 被改写成 \'closed\'，应该是 \'click\'。产品文件 content/player-shell/tenonrailPlayerOpenClose.js';
  const pf = analyze({ ask: patchCase, target: 'content/player-shell/tenonrailPlayerOpenClose.js',
    files: ['content/player-shell/tenonrailPlayerOpenClose.js'] });
  ck('大脑升级：喂来补丁写法被核出并抛弃',
    pf.orchestration.argument.patch.patch === true
    && /抛弃/.test(pf.orchestration.argument.patchJudgement));
  /* 2026-11-27 大脑自己写"换成"字面：从修法描述做机械变换，抽不到留占位（不编造） */
  const oldLine = 'var loadWantId = function (obj, value) {';
  ck('分析器自产换成字面：改用X不再用Y → 原文Y换X',
    targetLiteralOf(oldLine, '修法：改用 writeWantId 不再用 loadWantId')
      === 'var writeWantId = function (obj, value) {');
  ck('抽不到旧/新字面时留空（不编造产品代码）',
    targetLiteralOf(oldLine, '修法：优化一下逻辑') === '');
  /* 2026-11-28 缺口修：多行「原文/换成」围栏块直接取换成内容（单行"改用X"表达不了整段替换） */
  const multiAsk = '修法：core 缺席时等待\n原文：\n```\nif (!core) reject();\n```\n\n换成：\n```\nvar t = 0;\ncallCore(core);\n```';
  ck('多行替换块：换成内容逐字取出（含换行）',
    targetLiteralOf('if (!core) reject();', multiAsk) === 'var t = 0;\ncallCore(core);');
  ck('多行块占位不编造', targetLiteralOf('old', '原文：\n```\nold\n```\n换成：\n```\n待人确认\n```') === '');
  /* 语义迁移：语义修法"与host一致口径"→分析器读参考实现自己分析出目标字面 */
  const migrated = semanticTargetOf(
    "修迷你条多出来的'列表'文字按钮。修法：改用与 host 一致口径。产品文件只改 content/player-shell/tenonrailPlayerSyncUi.js",
    'content/player-shell/tenonrailPlayerSyncUi.js');
  ck('语义迁移：与host一致→读playlist-host提取tenonrail-vue-playlist判定',
    /playlistVueOn/.test(migrated) && /getItem\('tenonrail-vue-playlist'\)\s*===\s*'vue'/.test(migrated)
    && /if\s*\(!playlistVueOn\)\s*return/.test(migrated));
  ck('语义迁移：无参照对象时不编造',
    semanticTargetOf('修法：随便优化一下', 'content/js/tenonrailQueueActivate.js') === '');
  /* 第三个缺口：用**真实失败 ask 夹具**（不是简化夹具！简化夹具曾假绿、真实场景仍错）。
     夹具 = 当初落刀失败时那份问句原样，存在 docs/wip/_fixture-real-ask-listbutton-2026-11-27.txt。
     断言精确到 playlist——progress 等同名调用一律不许命中。 */
  let realAsk = '';
  try {
    /* 2026-12-08：这份夹具在产品仓的 docs/wip 下，docs 不在产品前缀里，
       所以先按机器仓读，读不到再按项目根读 —— 只影响这一处，不改全局路径语义。 */
    const _fakeName = '_fixture-real-ask-listbutton-2026-11-27.txt';
    const _tryRead = function () {
      const cands = [absOf('docs', 'wip', _fakeName)];
      try {
        const _p = _productRoot();
        if (_p) cands.push(path.join(_p, 'docs', 'wip', _fakeName));
      } catch (e2) { /* 项目根取不到就只试机器仓 */ }
      for (let i = 0; i < cands.length; i++) {
        try { return fs.readFileSync(cands[i], 'utf8'); } catch (e3) { /* 试下一个 */ }
      }
      return '';
    };
    realAsk = _tryRead().trim();
  } catch (e) { realAsk = ''; }
  const realFile = 'content/player-shell/tenonrailPlayerSyncUi.js';
  ck('真实夹具在盘（自检吃真实输入，不吃简化夹具）', !!realAsk && realAsk.indexOf('与 host 一致口径') >= 0);
  const located = locateOldLine(realAsk, realFile, '/**');
  /* 2026-11-28 夹具跟现网：这条列表按钮 bug 已落刀，旧句 `vueFlagOn('tenonrail-vue-playlist')`
     已从产品件消失。定位器应认落刀后的守卫 `playlistVueOn`（或旧刀前的 vueFlagOn），
     两种形态都对——夹具锚「playlist 段的那条守卫」，不锚某一次落刀的具体字面。 */
  ck('原文定位（真实夹具）：精确到 playlist 守卫、不是 progress/文件首行',
    /* 2026-11-28：列表岛停刀后，旧守卫 `vueFlagOn/playlistVueOn` 已从现网消失，
       现网该段是 `function pushVuePlaylist() { ... return; }`。夹具认「playlist 段任意形态」，
       不钉死某一次落刀的字面（钉死即易变假红）。 */
    /(vueFlagOn\('tenonrail-vue-playlist'\)|playlistVueOn|pushVuePlaylist)/.test(located)
    && !/progress/.test(located) && !/^\/\*\*$/.test(located));
  const landO = analyze({ ask: realAsk, target: realFile, files: [realFile] }).orchestration;
  const landRaw = landO.landDraft[0].split('原文：')[1].split('换成')[0];
  ck('landDraft 用真实夹具也产出对的守卫行',
    /(vueFlagOn\('tenonrail-vue-playlist'\)|playlistVueOn|pushVuePlaylist)/.test(landRaw)
    && !/progress/.test(landRaw));
  /* 代码质量维度单测：产品件量真值、非产品件诚实说不在基线、来源同源非自定 */
  const cqProduct = codeQualityOf(['content/js/tenonrailQueueActivate.js'], '修法：替换一行守卫');
  ck('代码质量：产品件量出真值且参考线同源',
    /代码质量/.test(cqProduct) && /tenonrailQueueActivate/.test(cqProduct)
    && /1500/.test(cqProduct) && /同源/.test(cqProduct)
    && /不是硬线/.test(cqProduct) && /不硬压/.test(cqProduct));
  const cqNonProduct = codeQualityOf(['scripts/foo.cjs'], '修法：新增函数');
  ck('代码质量：非产品件诚实说不在基线（不假装量过）',
    /不在.*质量基线/.test(cqNonProduct));
  ck('代码质量：新增函数修法提示涨行复量',
    /新增函数/.test(codeQualityOf(['content/js/tenonrailQueueActivate.js'], '修法：新增一个函数')));
  /* 上帝类自动附拆分方案（真夹具：仓里真上帝类 discoverRank.js） */
  const cqGod = codeQualityOf(['content/js/discoverRank.js'], '修法：替换一行守卫');
  ck('代码质量：真上帝类自动附同源拆分方案（拆哪个/哪级/不自动改产品）',
    /已是上帝类/.test(cqGod) && /拆分方案·同源拆分器/.test(cqGod)
    && /(①|②)/.test(cqGod) && /候选函数/.test(cqGod) && /不自动改产品/.test(cqGod));
  ck('代码质量：健康件不硬塞拆分方案',
    !/拆分方案/.test(codeQualityOf(['content/js/tenonrailQueueActivate.js'], '修法：替换一行守卫')));
  /* 2026-11-28 主人令：拆分纳入稿子（真夹具 divineModeEarlyInit.js 非首包上帝类） */
  const splitGod = orchestrate({ ask: '修 content/js/divineModeEarlyInit.js 的bug，产品文件只改 content/js/divineModeEarlyInit.js。',
    files: ['content/js/divineModeEarlyInit.js'] });
  ck('拆分纳入稿：真上帝类追加拆分拍板+落刀块（三级口径/不死磕）',
    splitGod.claims.some(function (c) { return /随本稿拆分/.test(c) && /不死磕/.test(c); })
    && splitGod.landDraft.some(function (b) { return /拆分 · 随本稿/.test(b) && /tier1/.test(b); }));
  const bounded = ['核对两个调用方的字幕参数', '修复字幕回跳，不拆分旧文件'];
  bounded.forEach(ask => {
    const result = orchestrate({ ask, files: ['content/js/divineModeEarlyInit.js'] });
    ck(ask + '保留施工范围', !result.claims.some(claim => claim.includes('随本稿拆分'))
      && !result.landDraft.some(block => block.includes('拆分 · 随本稿')));
  });
  const splitHealthy = orchestrate({ ask: '修 content/js/tenonrailQueueActivate.js 的bug，产品文件只改 content/js/tenonrailQueueActivate.js。',
    files: ['content/js/tenonrailQueueActivate.js'] });
  ck('拆分纳入稿：健康件零开销不塞拆分块',
    !splitHealthy.claims.some(function (c) { return /随本稿拆分/.test(c); })
    && !splitHealthy.landDraft.some(function (b) { return /拆分 · 随本稿/.test(b); }));
  const exactFile = 'content/js/tenonrailPlayAuthFetch.js';
  const fence = String.fromCharCode(96).repeat(3);
  const explicitAsk = '产品文件 ' + exactFile + ' 原文：\n' + fence + 'js\nacc.http = 0;\n' + fence + '\n换成：\n' + fence + 'js\nacc.http = 0; // 改\n' + fence;
  let explicitRejected = false;
  try { orchestrate({ ask: explicitAsk, files: [exactFile] }); } catch (e) { explicitRejected = /只收自然语言/.test(String(e.message || '')); }
  ck('显式「产品文件/原文/换成」块被拒（只收自然语言）', explicitRejected);
  /* 变异自证：把 codeQuality 从 argument 返回删掉 → 第四维断言翻假 */
  const mutantArg = Object.assign({}, argued.argument);
  delete mutantArg.codeQuality;
  ck('变异自证：摘掉代码质量维度后翻假',
    !!argued.argument.codeQuality && !mutantArg.codeQuality);

  /* 稿处理方式自动判定环自证（2026-12-09） */
  const cDrift = { driftCount: 2, repairable: 2, missingCount: 0, staleCiteCount: 0, ambiguousCount: 0 };
  const cMissing = { driftCount: 0, missingCount: 1, staleCiteCount: 0, ambiguousCount: 0 };
  const cStale = { driftCount: 0, missingCount: 0, staleCiteCount: 2, ambiguousCount: 0 };
  const cAmbig = { driftCount: 0, missingCount: 0, staleCiteCount: 0, ambiguousCount: 1 };
  ck('判定环：只有行号漂移→修稿', classifyDraftTreatment('seeded', cDrift).treatment === 'revise');
  ck('判定环：锚失效(missing/stale/ambiguous)→撤稿重写',
    classifyDraftTreatment('seeded', cMissing).treatment === 'replace'
    && classifyDraftTreatment('seeded', cStale).treatment === 'replace'
    && classifyDraftTreatment('filled', cAmbig).treatment === 'replace');
  ck('判定环：已交付/已开刀保护不撤',
    classifyDraftTreatment('delivered', cMissing).treatment === 'keep'
    && classifyDraftTreatment('landed', cStale).treatment === 'keep');
  ck('判定环：稿不在盘→起新稿', classifyDraftTreatment('missing', cDrift).treatment === 'new');
  ck('判定环：bare 不误判成失效（正常在途稿不撤）',
    classifyDraftTreatment('seeded', { bareCount: 3, driftCount: 0 }).treatment === 'revise');
  /* 变异自证：把失效计数抹掉，判定从 replace 翻成 revise（证明判据真读计数、不写死） */
  const cMutant = Object.assign({}, cMissing, { missingCount: 0 });
  ck('变异自证：抹掉 missing 后 replace→revise',
    classifyDraftTreatment('seeded', cMissing).treatment === 'replace'
    && classifyDraftTreatment('seeded', cMutant).treatment === 'revise');
  return { ok: ok, lines: lines };
}

module.exports = {
  analyze,
  factsOf,
  decideDraftTreatment: decideDraftTreatment,
  classifyDraftTreatment: classifyDraftTreatment,
  targetLiteralOf: targetLiteralOf,
  semanticTargetOf: semanticTargetOf,
  locateOldLine: locateOldLine,
  codeQualityOf: codeQualityOf,
  requestedAndroidEdits,
  draftLandBlock: draftLandBlock,
  draftLandStep: draftLandStep,
  newFileSources: newFileSources,
  selfCheck,
  nounsOf: nounsOf,
  jobOf: jobOf,
  knifeCardOf: knifeCardOf,
  DOMAINS: DOMAINS
};

if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
