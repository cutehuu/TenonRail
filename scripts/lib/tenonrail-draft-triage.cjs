'use strict';
/**
 * 分诊台（起笔前的分流器）· 2026-11-19
 *
 * 由来：写稿机的体裁／档一直是**人填参数**，于是出现两类反复：
 *   ① 该直接改的（`scripts/`、`regression/` 这类闸面）被起成稿，产出「一份描述改动的 md」
 *      而不是改动本身——多一道工序，还多一处与代码漂移的源头；
 *   ② 层与档乱配（`体裁：总图纸` + `档：闸面刀`），闸读哪个轴都能过、也都能错。
 *
 * 这个模块只做一件事：**给一份诉求，判它该走哪条路**。三路分流，命中即止，每条都给 why。
 * 2026-11-20：没写「快稿／小改」不等于默认子稿。点了产品件时按影响面估层——
 * 改造词或 ≥3 个产品件＝子稿；1–2 个产品件且无改造词＝快稿。
 * seed 选错档时拨到推荐层再起稿，不退 5。置信低仍 hold。
 *
 *   direct ─ 闸面／工具／反证／账本／记忆面：直接改 + 跑闸 + 提交，**不起稿**
 *   doc    ─ 方案／研判／规范／归档：直接 Write 一份 md（主人的长期规则），不套骨架、不进双门
 *   draft  ─ 真需要稿：给层（总规划／总图纸／子稿／快稿）＋档（产品刀／取证件）＋通道
 *
 * 边界：纯函数、零 IO、零写盘。推荐结果必然落在 `tenonrail-plan-deep-root.GENRE_COMBOS` 的合法格内，
 * 由 `selfCheck()` 用同一张表反查——推荐与判据不许各说一套。
 */

const path = require('path');
const fs = require('fs');

const KIND_PLAN = '总规划';
const KIND_DRAWING = '总图纸';
const KIND_DRAFT = '子稿';
const KIND_FAST = '快稿';
const TIER_PRODUCT = '产品刀';
const TIER_EVIDENCE = '取证件';
const LANE_ZONE = '特区';
const LANE_DAILY = '日常';

/** 直接改的面：这些路径下的改动从来不需要稿。顺序＝优先级，先命中先判。 */
const DIRECT_FACES = [
  { re: /^(?:\.\/)?scripts\//, face: '闸面／工具面', why: 'scripts/ 是闸与机器本体：直接改、跑闸、提交' },
  { re: /^(?:\.\/)?regression\//, face: '套件面', why: 'regression/ 是判据件：直接改，改完直跑那一把' },
  { re: /^(?:\.\/)?(?:tools|\.tools)\//, face: '工具面', why: 'tools/ 是外部工具链：直接改' },
  { re: /^(?:\.\/)?docs\/wip\/_int\//, face: '反证件', why: 'docs/wip/_int/ 是反证脚本：直接改' },
  { re: /^(?:\.\/)?(?:docs\/plan-exec|regression\/manifests)\//, face: '账本／清单', why: '账本由机器写，不手改、不起稿' },
  { re: /^(?:\.\/)?docs\/wip\/_机器写账\.jsonl$/, face: '机器写账', why: '机器账只由写稿机／落刀机追加' },
  { re: /^(?:\.\/)?\.workbuddy\//, face: '记忆／配置面', why: '.workbuddy/ 是记忆与配置：直接改' }
];

/** 文档面（强）：这些目录**本身就是文档**，路径即定性，压过诉求里的"改造／实现"这类字眼。 */
const DOC_STRONG = [
  { re: /^(?:\.\/)?docs\/(?:03-参考|04-研判|01-日常)-/, why: '参考／研判／日常类：直接 Write 成 md 就是交付' },
  { re: /^(?:\.\/)?docs\/(?:参考|机器|历史方案)\//, why: '参考／机器／归档目录：直接 Write' },
  { re: /^(?:\.\/)?docs\/[^/]*标准规范[^/]*\.md$/, why: '规范是契约正文：直接改条文并登记' }
];
/** 文档面（弱）：docs 根的 md。可能是方案（doc），也可能是总规划／总图纸（稿）——所以排在层意图之后。 */
const DOC_WEAK = [
  { re: /^(?:\.\/)?docs\/[^/]*\.md$/, why: 'docs 根下的方案／手册：直接 Write（层表里的总规划／总图纸除外）' }
];

/** 诉求关键词 → 层／档。只认明确词，不猜。 */
const INTENT = [
  {
    kind: KIND_PLAN, tier: '', re: /总规划|刀序|特区规划|特区排期|围墙规划|整体排期/,
    why: '诉求是"排期／刀序"层面的规划：层＝总规划，不写档'
  },
  {
    kind: KIND_DRAWING, tier: '', re: /总图纸|分格表|分格|围墙|格表|特区图纸/,
    why: '诉求是"一张图纸＋分格"：层＝总图纸，不写档'
  },
  {
    kind: KIND_DRAFT, tier: TIER_EVIDENCE, re: /归因|取证|三态|为什么|复盘|证据|没做到/,
    why: '诉求是"查为什么／取证"：子稿＋取证件（零 hunk，走 --evidence 四格）'
  },
  {
    kind: KIND_FAST, tier: TIER_PRODUCT, re: /快稿|小改|一行|改个字|文案|样式|微调|发版阻断|紧急修/,
    why: '诉求是"小范围改产品件"：层＝快稿，档＝产品刀'
  },
  {
    kind: KIND_DRAFT, tier: TIER_PRODUCT, re: /刀|改造|实现|新增|重构|抽出|下沉|补齐/,
    why: '诉求是"动产品件的落刀"：子稿＋产品刀'
  }
];

/**
 * 意图命中判定（2026-11-30 主人令修体裁判定）：纯 re.test 会把"不要拆成快稿"里的"快稿"
 * 当成快稿意图——否定词误命中。这里在命中位置前看 6 字内有无否定词，有则不算命中。
 * 这样"别用快稿/不是子稿/非取证件"不会被关键词绑架；正路交给 weighProduct 按改动面判。
 */
const NEGATE_RE = /不(要|用|能|是|许|拆|压)|别|非|无需|不必|禁止/;
function intentHit(text, re) {
  const src = String(text || '');
  const m = re.exec(src);
  if (!m) return false;
  // 全局找所有命中，只要有一个不在否定语境里就算命中
  let hit = false;
  const g = new RegExp(re.source, re.flags.indexOf('g') >= 0 ? re.flags : re.flags + 'g');
  let mm;
  while ((mm = g.exec(src))) {
    const before = src.slice(Math.max(0, mm.index - 6), mm.index);
    if (!NEGATE_RE.test(before)) { hit = true; break; }
  }
  return hit;
}

/** 诉求关键词里的"闸面面"：没有路径可判时（稿名在 docs/wip），靠这些话认出来。 */
const DIRECT_WORDS = /闸面|反证脚本|机器写账|落刀机|写稿机|编排层|发版机|套件|scripts\/|regression\//;
/** 诉求里已明说要动产品件：这时"顺便补套件"是落刀的配套，不判 direct。 */
const PRODUCT_HINT = /产品刀|落刀|产品件|diff|content\/|includes\/|api\//;

/** 产品件路径：落到这里的诉求默认是落刀子稿。 */
const {isDraftProductPath,draftProductPaths} = require('./tenonrail-product-surface.cjs');

function mentionedProduct(ask) {
  const hits = mentionedProducts(ask);
  return hits[0] || '';
}

function mentionedProducts(text) {
  const raw = String(text || '');
  if (!confirmedRepairAction(raw)) return draftProductPaths(raw);
  // 只移除已取证行的代码内容。行锚路径、修法和明确指定的额外改件仍照常计入。
  const begin = raw.indexOf('；现网锚 ', raw.indexOf('深层根因=')) + 5;
  const end = raw.indexOf('。修法：', begin);
  const anchors = raw.slice(begin, end).replace(/(^|、)([\w./-]+:[1-9]\d*) `[^`\r\n]+`/gu, '$1$2');
  return draftProductPaths(raw.slice(0, begin) + anchors + raw.slice(end));
}

// 只有整句明确只读、且同一路径没有被另行点名，才从改件中分出取材依据。
function productReferences(text,products,target) {
  const reads=new Set(),other=new Set([target]);
  for(const clause of text.split(/[，,。；;！!\r\n]/u)){
    const paths=mentionedProducts(clause);
    if(!paths.length)continue;
    const evidence=/^\s*(?:请)?(?:仅|只|只需|同时)?(?:参考|参照|查阅|读取|读一下|只读)\s*[:：]?\s*(.+?)\s*$/u.exec(clause);
    const list=evidence?.[1].split(/\s*(?:、|和|与|以及)\s*/u);
    const read=list?.length && list.every(entry=>{
      const match=/^([\w./-]+)(?:[:：][1-9]\d*)?$/u.exec(entry);
      return match && paths.includes(normTarget(match[1]));
    });
    for(const file of paths)(read?reads:other).add(file);
  }
  return products.filter(file=>reads.has(file) && !other.has(file));
}

// 只从改件动作取机器目标。证据引用、受保护字面和否定句不获得写入身份。
function mixedTargets(ask,target='',products) {
  target=normTarget(target);
  const raw=String(ask||'').replace(/\\/g,'/');
  if(!raw.includes('scripts/') && !target.startsWith('scripts/'))return null;
  const named=[...new Set(products || mentionedProducts(raw+' '+target))].sort();
  if(!named.length)return null;
  const machine=new Set();
  const script=/^scripts\/[\w./-]+\.cjs$/;
  if(script.test(target))machine.add(target);
  const text=raw.replace(/\x60{3}[\s\S]*?\x60{3}|“[^”]*”|「[^」]*」|"[^"\n]*"|\x60([^\x60\n]*)\x60/gu,
    (_,value)=>value && /^[\w./-]+$/.test(value)?value:'…');
  const tail=/(?:^|[\s。；;，,])目标\s+((?:\.\/)?scripts\/[\w./-]+\.cjs)\s*$/u.exec(text);
  if(tail)machine.add(normTarget(tail[1]));
  const list=text.replace(/[,，]\s*(?=(?:\.\/)?scripts\/)/gu,'、');
  const command=/(?:^|[，,。；;！!\n])\s*(?:请(?:帮我)?|帮我|麻烦(?:帮我)?)?\s*(?:同时|并且|并|再|还要|以及|顺便)?\s*(?:修改|调整|更新|改动|更改|新增|新建|删除|移除|目标)\s*([^，,。；;！!\n]+)/gu;
  for(const [,clause] of list.matchAll(command)) {
    for(const part of clause.split(/\s*(?:、|并且|同时|以及|和|与|并)\s*/u)) {
      const file=normTarget(/^(?:(?:修改|调整|更新|改动|更改|新增|新建|删除|移除)\s*)?([\w./-]+)(?=$|[\s:：])/u.exec(part.trim())?.[1]);
      if(!file || (!script.test(file) && !named.includes(file)))break;
      if(script.test(file))machine.add(file);
    }
  }
  if(!machine.size)return null;
  const scripts=[...machine].sort();
  const readOnly=productReferences(text,named,target);
  const product=named.filter(file=>!readOnly.includes(file));
  const reason=product.length?'同一需求点名两类改件。机器件由直写者处理 '+scripts.join('、')+
    '，产品件由写稿机处理 '+product.join('、')+'。两路都要核对，单路不能交齐':
    '机器件由直写者处理 '+scripts.join('、')+'，没有产品改件';
  return {machine:scripts,product,...(readOnly.length?{readOnly}:{}),
    reason:reason+(readOnly.length?'。只读取材，不写入 '+readOnly.join('、'):'')};
}

/** 没写口令时估层。改造／引擎／≥3 个产品件＝子稿；1–2 个产品件＝快稿。零产品件不估。 */
const HEAVY_RE = /刀|改造|实现|新增|重构|抽出|下沉|补齐|引擎|播放核|鉴权|车道/;
// 排障交接有症状、已确认根因、目标行锚和修法。判动作只读修法，
// 原话仍用于归档、拍板、发现文件与命中行锚。仅提问或证据不全时沿原分诊。
function confirmedRepairAction(raw) {
  const text=String(raw || '');
  const head=/^修复 ([\w./-]+)：/u.exec(text);
  if (!head || !isDraftProductPath(head[1]) || path.posix.normalize(head[1])!==head[1]) return '';
  const cause=text.indexOf('深层根因=',head[0].length);
  const anchors=text.indexOf('；现网锚 ',cause);
  const end=text.lastIndexOf('。修法：');
  if (cause<0 || anchors<=cause+5 || end<=anchors || end!==text.indexOf('。修法：')) return '';
  const action=text.slice(end+4).trim();
  if (!action || /只(?:做|需)?取证|仅(?:做|需)?取证|仅分析|只分析|不(?:得|要|用)?改(?:动|码|产品)|禁止落刀/.test(text.slice(0,cause)+'。'+action)) return '';
  const found=[...text.slice(anchors+5,end).matchAll(/(?:^|、)([\w./-]+):([1-9]\d*) `([^`\r\n]+)`/gu)];
  if (!found.some(m=>m[1]===head[1] && m[3].trim())) return '';
  return '修复 '+head[1]+'。'+action;
}

function weighProduct(ask, files) {
  const n = (files || []).length;
  if (n < 1) return null;
  if (HEAVY_RE.test(confirmedRepairAction(ask) || String(ask || ''))) {
    return { kind: KIND_DRAFT, tier: TIER_PRODUCT, why: '诉求含改造／引擎词：子稿＋产品刀（影响面大）' };
  }
  if (n >= 3) {
    return { kind: KIND_DRAFT, tier: TIER_PRODUCT, why: '点了 ' + n + ' 个产品件：子稿＋产品刀（跨件）' };
  }
  return {
    kind: KIND_FAST, tier: TIER_PRODUCT,
    why: '点了 ' + n + ' 个产品件、无改造词：快稿＋产品刀（小改）'
  };
}

function normTarget(t) {
  return String(t || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function hitFace(faces, target) {
  for (let i = 0; i < faces.length; i++) {
    if (faces[i].re.test(target)) return faces[i];
  }
  return null;
}

function seedCommand(kind, lane) {
  if (kind === KIND_PLAN || kind === KIND_DRAWING) {
    return 'node scripts/tenonrail-console.cjs 写稿 --exec --plan "<新图纸路径>" --lane=' + lane;
  }
  return 'node scripts/tenonrail-console.cjs 写稿 --exec "--ask=<含产品路径的原始需求>"';
}

function docResult(face, why, lane) {
  why.push('路径 → ' + face.why);
  return {
    ok: true, action: 'doc', kind: '', tier: '', lane: lane,
    why: why, face: '文档面', command: '',
    hint: '不起稿。直接 Write 一份 md 并告知路径；方案文档不带「体裁：」行（M2 会把它认成稿）。'
  };
}

/**
 * 分诊。
 * @param {{ask?:string, target?:string, lane?:string}} ctx
 * @returns {{ok, action, kind, tier, lane, why:string[], command:string, hint:string, face}}
 */
function triage(ctx) {
  ctx = ctx || {};
  const raw = String(ctx.ask || '');
  const ask = confirmedRepairAction(raw) || raw;
  const target = normTarget(ctx.target);
  const why = [];
  const lane = ctx.lane === LANE_ZONE || /特区/.test(ask) || /特区/.test(target) ? LANE_ZONE : LANE_DAILY;

  const mixed=mixedTargets(raw,target);
  if(mixed)return {ok:!mixed.product.length && mixed.machine.length===1,action:'direct',kind:'',tier:'',lane,
    face:mixed.product.length?'机器件与产品件':'机器件',mixed,
    why:[mixed.reason],command:'',hint:mixed.reason};
  const direct = hitFace(DIRECT_FACES, target);
  if (direct) {
    why.push('路径 ' + target + ' → ' + direct.face + '：' + direct.why);
    return {
      ok: true, action: 'direct', kind: '', tier: '', lane: lane,
      why: why, face: direct.face, command: '',
      hint: '按件查询分流器。机器件由 node scripts/tenonrail-console.cjs 改机器件 --exec 点名修改、自证和入库；派生账由登记的产生端更新。'
    };
  }

  /* 顺序＝优先级：路径 first（这条诉求到底动什么）＞产品件面＞诉求词＞层意图＞文档面＞兜底。
     产品件路径压过"闸面"字眼——「产品落刀，顺手补一套套件」是配套，不是闸面刀。 */
  let intent = null;  for (let i = 0; i < INTENT.length; i++) {
    if (intentHit(ask, INTENT[i].re) || intentHit(target, INTENT[i].re)) { intent = INTENT[i]; break; }
  }

  if (isDraftProductPath(target) || mentionedProducts(ask).length || (ctx.analysis && ctx.analysis.files && ctx.analysis.files.length)) {
    const files = mentionedProducts(raw + ' ' + target);
    if (ctx.analysis && Array.isArray(ctx.analysis.files)) {
      ctx.analysis.files.forEach(function (f) {
        if (f && files.indexOf(f) < 0) files.push(f);
      });
    }
    if (isDraftProductPath(target) && files.indexOf(target) < 0) files.unshift(target);
    const productHit = files[0] || target;
    let k = intent && intent.kind !== KIND_PLAN && intent.kind !== KIND_DRAWING ? intent : null;
    const payment = files.find(file => /^pay\/.+\.php$/i.test(file) || file === 'api/promoter-payout.php');
    if (payment && (!k || k.kind === KIND_FAST)) {
      k = { kind: KIND_DRAFT, tier: TIER_PRODUCT, why: '涉及支付服务端 ' + payment + '，走完整产品刀审查' };
    }
    const explicitFast = /快稿|小改|一行|改个字|微调|发版阻断|紧急修/;
    /* 快稿 intent 两道推翻（2026-11-30）：① HEAVY 改造词；② 点了 ≥3 个产品件——
       实测事故：7 个 bug 列了 10 个文件，intent 因"快稿"字样判快稿、跳过 weighProduct，
       快稿壳装不下跨件内容。多文件是客观改动面，压过主观"小改"词。 */
    if (k && k.kind === KIND_FAST && (!explicitFast.test(ask) || (raw!==ask && files.length>=3))
      && (HEAVY_RE.test(ask) || files.length >= 3)) k = null;
    const w = k ? null : weighProduct(ask, files);
    const kind = k ? k.kind : (w ? w.kind : KIND_DRAFT);
    const tier = k ? k.tier : (w ? w.tier : TIER_PRODUCT);
    why.push('路径 ' + productHit + ' → 产品件面：' + kind + (tier ? '＋' + tier : '（不写档）'));
    if (k) why.push(k.why);
    else if (w) why.push(w.why);
    return {
      ok: true, action: 'draft', kind: kind, tier: tier, lane: lane,
      why: why, face: '产品件面', confidence: 'high',
      command: seedCommand(kind, lane),
      hint: '落刀子稿；起笔后只用 --fill／--renew 改，别再手写。'
    };
  }

  const docStrong = hitFace(DOC_STRONG, target);
  if (docStrong) return docResult(docStrong, why, lane);

  if (DIRECT_WORDS.test(ask) && !PRODUCT_HINT.test(ask)) {
    why.push('诉求含闸面词（' + ask.slice(0, 40) + '）且未点名任何产品件：直接改，不写稿');
    return {
      ok: true, action: 'direct', kind: '', tier: '', lane: lane,
      why: why, face: '闸面诉求', command: '',
      hint: '按件查询分流器。机器件由 node scripts/tenonrail-console.cjs 改机器件 --exec 点名修改、自证和入库；派生账由登记的产生端更新。'
    };
  }

  /* 改已有在途总图纸／总规划＝口径修正，不是建新稿（2026-11-25 主人令＋收口实证）：
     AGENTS §141 与写稿机手册 §145 明定"改图纸与账本直接改"（单写者放行面），
     总图纸对 --fill/--check 停机不编。这里在 INTENT 层意图之前拦下——
     新建（文件不在盘）仍走 draft；改已有（在盘）指路单写者。 */
  if (/^(?:\.\/)?docs\/02-在途-[^/]*\.md$/.test(target)
      && fs.existsSync(path.resolve(target.replace(/^\.\//, '')))) {
    why.push('目标 ' + target + ' 已在盘：改在途图纸口径，按 AGENTS §141 走单写者放行面，不写稿');
    return {
      ok: true, action: 'doc', kind: '', tier: '', lane: lane,
      why: why, face: '在途图纸口径件', command: '',
      hint: '不起稿。改图纸与账本直接改 + 单写者 --check 自证 + 提交；总图纸 --fill/--check 停机不编。'
    };
  }

  if (intent) {
    why.push(intent.why);
    return {
      ok: true, action: 'draft', kind: intent.kind, tier: intent.tier, lane: lane,
      why: why, face: '稿面', confidence: 'high',
      command: seedCommand(intent.kind, lane),
      hint: '先 --triage 定层定档，再 --seed；起笔后只用 --fill／--renew 改，别手写。'
    };
  }

  const doc = hitFace(DOC_WEAK, target);
  if (doc) return docResult(doc, why, lane);

  why.push('路径与诉求都没命中分流规则：置信低，不许静默落成子稿');
  return {
    ok: true, action: 'hold', kind: '', tier: '', lane: lane,
    why: why, face: '兜底', confidence: 'low',
    command: '',
    hint: '只说「写稿」不够。补产品路径（机器按文件个数判「层＋档」）；写稿机不收 --genre，体裁一律由分析器定。不补就不起稿。'
  };
}

function askedAs(asked) {
  if (asked === KIND_FAST) return { kind: KIND_FAST, tier: TIER_PRODUCT };
  if (asked === '子稿' || asked === TIER_PRODUCT) return { kind: KIND_DRAFT, tier: TIER_PRODUCT };
  if (asked === TIER_EVIDENCE) return { kind: KIND_DRAFT, tier: TIER_EVIDENCE };
  return null;
}

/** seed 用这一份。高置信推荐和 --genre 打架时拨到推荐层再起稿，不退 5。
 *  置信低仍须显式 --genre。闸面／文档面仍不起稿。 */
function resolveSeedGenre(tri, genreArg) {
  const asked = String(genreArg || '');
  if (!tri || tri.action === 'direct' || tri.action === 'doc') {
    return { ok: false, why: '这条诉求不该起稿' };
  }
  if (tri.action === 'hold' || tri.confidence === 'low') {
    if (!asked) return { ok: false, why: '分诊置信低，不许静默落成子稿。' + (tri.hint || '') };
    const hit = askedAs(asked);
    if (!hit) return { ok: false, why: '--genre=' + asked + ' 不是可写档' };
    return { ok: true, kind: hit.kind, tier: hit.tier };
  }
  const want = { kind: tri.kind, tier: tri.tier || TIER_PRODUCT };
  const hit = asked ? askedAs(asked) : null;
  if (hit && (hit.kind !== want.kind || hit.tier !== want.tier)) {
    return {
      ok: true, kind: want.kind, tier: want.tier, redirected: true,
      from: asked, to: want.kind === KIND_FAST ? KIND_FAST : want.tier,
      why: '分诊推荐 ' + want.kind + (want.tier ? '＋' + want.tier : '')
        + '，--genre=' + asked + ' 已拨过去，不起更重或更轻的错档'
    };
  }
  return { ok: true, kind: want.kind, tier: want.tier };
}

/** 自检：推荐必须落在组合表内；三路分流各有一例；闸面路径必须 direct。 */
function selfCheck() {
  const lines = [];
  let ok = true;
  function ck(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  let deep = null;
  try { deep = require('./tenonrail-plan-deep-root.cjs'); } catch (e) { deep = null; }
  if (!deep) {
    lines.push('[FAIL] 读不到 tenonrail-plan-deep-root.cjs：组合表无从反查');
    return { ok: false, lines: lines };
  }

  const cases = [
    { ask: '修发版机 chain 灯', target: 'scripts/tenonrail-ship-machine.cjs', want: 'direct' },
    { ask: '改发版机的 chain 灯', target: 'docs/wip/快稿-发版机chain灯.md', want: 'direct' },
    { ask: '补一把套件', target: 'docs/wip/套件-反锁.md', want: 'direct' },
    { ask: '补一把套件', target: 'regression/local/x.cjs', want: 'direct' },
    { ask: '写本次改造方案', target: 'docs/03-参考-鲁班锁-x-2026-11-19.md', want: 'doc' },
    { ask: '给发现特区画总图纸、分格表', target: 'docs/02-在途-鲁班锁-发现特区总图纸-2026-11-19.md', want: 'draft' },
    { ask: '消息特区刀序排期', target: 'docs/02-在途-鲁班锁-绞杀特区总规划-2026-11-19.md', want: 'draft' },
    { ask: '个人中心先揭面板的落刀', target: 'content/js/tenonrailContentNav.js', want: 'draft' },
    { ask: '首页标题文案改个字', target: 'content/js/home.js', want: 'draft' },
    { ask: '为什么空岛白屏，取个证据', target: 'docs/wip/x.md', want: 'draft' }
  ];
  cases.forEach(function (c) {
    const r = triage({ ask: c.ask, target: c.target });
    ck('分流 ' + c.target.slice(0, 34) + ' → ' + c.want, r.action === c.want);
    if (r.action === 'draft') {
      const combos = deep.GENRE_COMBOS[r.kind] || [];
      ck('推荐组合合法 ' + r.kind + (r.tier ? '×' + r.tier : '（不写档）'),
        r.tier ? combos.indexOf(r.tier) >= 0 : combos.length === 0);
      ck('推荐档可写 ' + (r.tier || '（无档）'), !r.tier || deep.writableTier(r.tier));
    }
  });

  ck('闸面刀不在可写档内', !deep.writableTier('闸面刀'));
  ck('组合表：总图纸不接受档', (deep.GENRE_COMBOS['总图纸'] || []).length === 0);
  const why='修复 content/css/a.css：实测为什么没做到。深层根因=旧分支。；现网锚 content/css/a.css:8 `opacity: 1;`。修法：快稿小改。只改 content/css/a.css';
  const routeWhy=text=>triage({ask:text});
  const quoted=why.replace('opacity: 1;', "request('api/library/history.php');")
    .replace('。修法：','、content/js/b.js:2 `run();`。修法：');
  ck('排障引文中的接口不算改件，保留真实锚、目标、额外改件和支付分流',
    mentionedProducts(quoted).join(',')==='content/css/a.css,content/js/b.js'
    && routeWhy(quoted).kind===KIND_FAST && routeWhy(quoted+' 和 api/library/history.php').kind===KIND_DRAFT
    && triage({ask:quoted,target:'content/js/c.js'}).kind===KIND_DRAFT
    && triage({ask:quoted,analysis:{files:['content/js/c.js']}}).kind===KIND_DRAFT
    && routeWhy(quoted.replace('content/js/b.js','pay/a.php')).kind===KIND_DRAFT
    && mentionedProducts(quoted.split('。修法：')[0]).includes('api/library/history.php'));
  ck('已定位的排障交接按修法分诊，症状和引文不是动作指令',
    routeWhy(why).kind===KIND_FAST && routeWhy(why).tier===TIER_PRODUCT
    && routeWhy(why.replace('实测为什么没做到','取证复盘时看见总图纸')).tier===TIER_PRODUCT
    && routeWhy(why.replace('快稿小改','重构引擎')).kind===KIND_DRAFT
    && routeWhy(why.replaceAll('content/css/a.css','pay/a.php')).kind===KIND_DRAFT
    && routeWhy(why.split('。修法：')[0]).tier===TIER_EVIDENCE
    && routeWhy(why.replace('现网锚 content/css/a','现网锚 content/css/b')).tier===TIER_EVIDENCE
    && !confirmedRepairAction(why.replace('快稿小改','只取证'))
    && !confirmedRepairAction(why.replace('实测为什么没做到','不要改产品，为什么没做到')));
  ck('组合表：快稿不给取证件', (deep.GENRE_COMBOS['快稿'] || []).indexOf('取证件') < 0);
  const bad = deep.combosCheck('体裁：总图纸\n档：闸面刀\n通道：日常\n');
  ck('硬反例拦得住「总图纸＋闸面刀」', bad.length > 0 && /不接受 档/.test(bad.join('')));
  const saidFast = triage({ ask: '写个快稿', target: 'docs/wip/settings-capsule.md' });
  ck('「写个快稿」认成快稿', saidFast.action === 'draft' && saidFast.kind === KIND_FAST);
  const vague = triage({ ask: '设置页胶囊按钮', target: 'docs/wip/settings-capsule.md' });
  ck('听不懂不落成子稿', vague.action === 'hold' && vague.confidence === 'low' && vague.kind === '');
  const published = ['includes/tenonrail_release_channel.php','version_tenonrail.php','download/index.html','content/js/tenonrailContentProfile.js'];
  const request = '修复正式通道串入内测下载 '+published.join('、');
  const fill = require('./tenonrail-draft-fill-heart.cjs');
  const plan = ['## 已拍板','','| 1 | 本刀产品文件清单：'+published.join('、')+'。锚 includes/tenonrail_release_channel.php:151 |','','## 落刀正文',''].join('\n');
  const list = fill.renderList([{file:published[3],mark:'改'}],plan);
  ck('站点根入口与下载页从分诊到点名清单不漏件',
    JSON.stringify(mentionedProducts(request)) === JSON.stringify(published) &&
    triage({ask:request}).action === 'draft' &&
    published.every(file=>fill.productScopePathsFromPlan(list).includes(file)) &&
    mentionedProducts('说明 ../version_tenonrail.php ./index.php.bak').length === 0);
  const mentioned = triage({ ask: '改 content/settings.php 的样式', target: 'docs/wip/x.md' });
  ck('诉求里的产品路径也算产品件面', mentioned.action === 'draft' && mentioned.kind === KIND_FAST && mentioned.face === '产品件面');
  const justWrite = triage({ ask: '写稿', target: 'content/settings.php' });
  ck('只说写稿、一个产品件：快稿', justWrite.action === 'draft' && justWrite.kind === KIND_FAST);
  const three = triage({
    ask: '改 content/a.js content/b.js includes/c.php',
    target: 'docs/wip/x.md'
  });
  ck('三个产品件无口令：子稿', three.action === 'draft' && three.kind === KIND_DRAFT);
  const styleHeavy = triage({ ask: '样式改造', target: 'content/settings.php' });
  ck('样式但含改造词：子稿', styleHeavy.kind === KIND_DRAFT);
  const payment = triage({ ask: '小改 pay/app-order.php 单文件的订单状态' });
  ck('支付服务端单文件的小改仍走完整产品刀', payment.kind === KIND_DRAFT && payment.tier === TIER_PRODUCT);
  ck('产品件分诊指向可接受需求的中控入口', payment.command.includes('tenonrail-console.cjs 写稿 --exec') && !payment.command.includes('--genre'));
  const fastTri = triage({ ask: '按钮样式微调', target: 'content/settings.php' });
  ck('普通单文件的小改继续走快稿', fastTri.kind === KIND_FAST);
  const heavy = resolveSeedGenre(fastTri, '产品刀');
  const follow = resolveSeedGenre(fastTri, '');
  const held = resolveSeedGenre(vague, '');
  const explicit = resolveSeedGenre(vague, '产品刀');
  const rebuild = triage({ ask: '改造播放页', target: 'content/js/tenonrailPlayerNative.js' });
  const jumpDown = resolveSeedGenre(rebuild, '快稿');
  ck('推荐快稿时产品刀拨到快稿', heavy.ok === true && heavy.redirected === true && heavy.kind === KIND_FAST);
  ck('没写 genre 就用推荐的快稿', follow.ok === true && follow.kind === KIND_FAST);
  ck('置信低且没写 genre 不起稿', held.ok === false);
  ck('置信低但显式产品刀可以起', explicit.ok === true && explicit.kind === KIND_DRAFT);
  ck('推荐子稿时快稿拨到子稿', jumpDown.ok === true && jumpDown.redirected === true && jumpDown.kind === KIND_DRAFT);
  const m='scripts/lib/tenonrail-machine-edit.cjs', p='content/js/display.js';
  const combined=['修改 '+m+'，同时修改 '+p,'修改 '+p+'；更新 '+m,'调整 '+p+' 和 '+m,'修改 `'+m+'`、'+p];
  ck('混合改件保留两路，显式档也不能只起产品稿',combined.every(text=>{
    const route=triage({ask:text});
    return !route.ok && route.mixed?.machine.join()===m && route.mixed.product.join()===p &&
      !route.command && !resolveSeedGenre(route,'快稿').ok;
  }) && mixedTargets('修改 '+p,m)?.machine[0]===m);
  const win='.\\'+m.replace(/\//g,'\\');
  ck('Windows 相对路径、逗号并列与句尾点名保持同一机器根',
    [mixedTargets('修改 '+win+'，同时修改 '+p),mixedTargets('修改 '+p,win),
      mixedTargets('修改 '+p+', '+m),mixedTargets('修改 '+p+' 目标 '+m)]
      .every(x=>x?.machine.join()===m && x.product.join()===p));
  ck('只读产品不进改件，新增修改动作或显式目标不得被隐藏',(()=>{
    const request='修改 '+m+'，只参考 '+p+':1';
    const ref=triage({ask:request});
    return ref.ok && !resolveSeedGenre(ref,'快稿').ok && !ref.mixed.product.length &&
      ref.mixed.readOnly.join()===p && mixedTargets(request,p).product.join()===p &&
      mixedTargets(request+'，同时修改 '+p).product.join()===p &&
      mixedTargets(request+' 并修改标题').product.join()===p &&
      mixedTargets('请参考 '+p+'、content/js/b.js；修改 '+m).readOnly.length===2;
  })());
  ck('引用、否定、代码样本不冒领机器件', ['参考 '+m+':1','不要修改 '+m,'把 `old` 换成 `修改 '+m+'`','原话是“修改 '+m+'”']
    .every(note=>!mixedTargets('修改 '+p+'，'+note)));
  return { ok: ok, lines: lines };
}

module.exports = {
  triage: triage,
  resolveSeedGenre: resolveSeedGenre,
  selfCheck: selfCheck,
  mentionedProducts: mentionedProducts, mixedTargets,
  confirmedRepairAction, weighProduct: weighProduct,
  HEAVY_RE: HEAVY_RE,
  DIRECT_FACES: DIRECT_FACES,
  DOC_STRONG: DOC_STRONG,
  DOC_WEAK: DOC_WEAK,
  DIRECT_WORDS: DIRECT_WORDS,
  PRODUCT_HINT: PRODUCT_HINT,
  INTENT: INTENT,
  isDraftProductPath,
  KIND_PLAN: KIND_PLAN,
  KIND_DRAWING: KIND_DRAWING,
  KIND_DRAFT: KIND_DRAFT,
  KIND_FAST: KIND_FAST,
  TIER_PRODUCT: TIER_PRODUCT,
  TIER_EVIDENCE: TIER_EVIDENCE
};
