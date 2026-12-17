'use strict';

/**
 * 深层漏因（规范 §4.2-556 / §4.2-557 · 文档≥2026-10-11n）。
 * 556：未开刀也要执行记录+预修改后 SHA；新方案须对照节清单必有节。
 * 557：维修方案窗内点名行须归 刀/探针/不是故障，禁止只写观察。
 * 闸不理解语义。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const { statusIsOpened, needsPreAudit } = require('./tenonrail-plan-l2.cjs');
const fs = require('fs');
const path = require('path');

const MUST_HEADS = [
  '执行记录',
  '术语词典',
  '探针合同',
  '闸挂口',
  '窗内归类',
  '节清单对照',
  'SHA 关系',
  '回滚与旧壳',
  '函数推演',
  '自测回归',
  '开工前查漏'
];

/**
 * 体裁身份（两轴）＋ 子稿档（DRAFT-GENRE-TIER · 规范 §4.2-724）。
 *
 * 轴一 · 层 `体裁：`：总规划／总图纸／子稿／快稿。总规划、总图纸不是落刀子稿。
 * 轴二 · 通道 `通道：`：特区／日常。快稿是层，不是通道；日常稿和快稿不能混成一档。
 * 轴三 · 档 `档：`（只子稿／快稿）：**产品刀／取证件**。旧稿 `体裁：产品刀`＝子稿＋日常＋产品刀。
 *
 * **2026-11-19 闸面刀档下线**（主人拍板）：闸面／工具面（`scripts/`、`regression/`、`tools/`）
 * 的改动从来不需要"稿"——直接改、跑闸、提交。把它当成一个"档"去起稿，产出的是
 * 「一份描述改 scripts 的 md」而不是改动本身，纯属多一道工序还多一处漂移源。
 * 处置：**读兼容、写禁止**。存量历史稿仍被 `parseIdentity` 读成 `tier='闸面刀'`（老判据不重判、
 * 不涂改历史档案），但凡**写路**（`--seed`／`--shell --genre=`／`--triage`）一律拒。
 *
 * **没有体裁行＝子稿＋产品刀＝今日行为，一格不省**。
 * 分档只省「对现网产品代码取证」那一类必需节；判据类一格不减；
 * 三审三核、五件套、preflight 完全不接体裁——`scripts/tenonrail-plan-preflight.cjs` 与
 * `scripts/tenonrail-knife-postflight.cjs` 正文里不得出现本档任何标识（反锁①由在册锁件钉）。
 */
const GENRE_PRODUCT = '产品刀';
/** 已下线的档：只用于读存量历史稿，**不许进任何写路**（`WRITABLE_TIERS` 里没有它）。 */
const GENRE_GATEKNIFE = '闸面刀';
const GENRE_EVIDENCE = '取证件';
const KIND_PLAN = '总规划';
const KIND_DRAWING = '总图纸';
const KIND_DRAFT = '子稿';
const KIND_FAST = '快稿';
/** 测试器派生的维修续刀稿；禁止人手 --seed（tenonrail-repair-draft.cjs） */
const KIND_REPAIR = '维修稿';
const LANE_ZONE = '特区';
const LANE_DAILY = '日常';
const KIND_LIST = [KIND_PLAN, KIND_DRAWING, KIND_DRAFT, KIND_FAST, KIND_REPAIR];
const LANE_LIST = [LANE_ZONE, LANE_DAILY];
/** 可写档（写路唯一准入集合）。闸面刀不在其中——它已下线，见头注。 */
const WRITABLE_TIERS = [GENRE_PRODUCT, GENRE_EVIDENCE];
/** 只读档（读兼容）：历史稿形如 `体裁：闸面刀`。写路见到即拒。 */
const LEGACY_TIERS = [GENRE_GATEKNIFE, '纯闸刀'];
/** 读面全集＝可写＋只读。判据按这个认，不因下线让历史档案翻红。 */
const TIER_LIST = WRITABLE_TIERS.concat(LEGACY_TIERS);
/**
 * 体裁×档 合法组合（**唯一一处表**，第二处即红）。
 *
 * 空数组＝该层不接受 `档：` 行。`体裁：总图纸` + `档：闸面刀` 这种组合之所以不该存在，
 * 是因为层（写什么）和档（改不改现网产品件）是两根轴：总规划／总图纸根本不是落刀子稿，
 * 给它写档等于把两根轴混成一格，闸读哪个都能过、也都能错。
 */
const GENRE_COMBOS = (function () {
  const t = {};
  t[KIND_PLAN] = [];
  t[KIND_DRAWING] = [];
  t[KIND_DRAFT] = [GENRE_PRODUCT, GENRE_EVIDENCE];
  t[KIND_FAST] = [GENRE_PRODUCT];
  t[KIND_REPAIR] = [GENRE_PRODUCT];
  return t;
})();
/** 闸面刀可省的取证节（只从下面两张名单里减，绝不往里加新节名） */
const GATE_DROP_HEADS = [
  '函数推演'
];
const GATE_DROP_EXTRA = [
  '现网零件',
  '审读摘录',
  '漏因类',
  '穷举设闸'
];
/** 取证件·处置件唯一要求的四格（替代双门，不是放松判据） */
const EVIDENCE_HEADS = [
  '现网缺口清单',
  '三态表',
  '判据去向',
  '未达终点'
];
/**
 * 判据硬节（§4.2-725 · 文档≥2026-11-16j）：闸自己按「这一节必须在」判红的节名全集。
 *
 * 由来：`--shell` 的节名由 `printShell` 一张手写数组决定，判据散在几十个库里。
 * 2026-11-16 实测：`实现审计` 是硬判据（`tenonrail-impl-audit.cjs` checkImplAudit，§4.2-116），
 * 骨架却不出这一节 —— 按骨架写出来的稿，`--check` 必红。骨架比判据窄，就是
 * 「写的时候没给凹槽、写完了才挑错」，正是写稿机器要灭的那类返工。
 *
 * 三条钉（闸 `--self-test` 的「--shell 覆盖判据硬节」逐条跑）：
 *   ① 源码字面扫出的硬节 ⊆ 本表：新增硬节忘了登记 ⇒ 红；
 *   ② 本表 ⊆ 产品刀骨架出的节：表里有而骨架不吐 ⇒ 红（本刀治的那个病）；
 *   ③ 闸面刀少出的那些必须显式登记在 GATE_DROP_HEADS／GATE_DROP_EXTRA：
 *      分档可以省，但「省掉哪条判据」不许是隐式的。
 *
 * 表可以比扫描结果多（`实现细节`／`原句对照` 的判据措辞是「必须有…四列／三列」，
 * 字面口径扫不到，但它们是必填节，同样必须进骨架）——钉①只要求下界，不要求相等。
 */
const JUDGE_HEADS = [
  '论证',
  '覆盖已有优化',
  '逻辑链',
  '实现细节',
  '原句对照',
  '活路',
  '函数推演',
  '已知漏类',
  '穷举设闸',
  '禁止项清单',
  '查漏补缺译闸',
  '现网缺口清单',
  '实现审计',
  '变更日志',
  '发版前全面检查',
  '自测回归',
  '开工前查漏'
];

/** 骨架文里出了哪些 `## 节`（与 drafts 机器 parseHeads 同形，但只取节名、不判顺序）。 */
function shellHeadList(shellText) {
  const out = [];
  const text = Array.isArray(shellText) ? shellText.join('\n') : String(shellText || '');
  text.split(/\r?\n/).forEach(function (line) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m && out.indexOf(m[1]) < 0) out.push(m[1]);
  });
  return out;
}

/**
 * 骨架没覆盖的判据硬节。取证件走 `--evidence` 四格独立校验（`headsForGenre` 对它返回 []），
 * 不套这十七节 —— 但那是另一套判据，不是「省掉」。
 */
function judgeHeadGaps(shellText, genre) {
  const got = shellHeadList(shellText);
  const g = genre || GENRE_PRODUCT;
  if (g === GENRE_EVIDENCE || g === KIND_PLAN || g === KIND_DRAWING) return [];
  const exempt = g === GENRE_GATEKNIFE ? GATE_DROP_HEADS.concat(GATE_DROP_EXTRA) : [];
  return JUDGE_HEADS.filter(function (h) {
    if (exempt.indexOf(h) >= 0) return false;
    return got.indexOf(h) < 0;
  });
}

/** 只读扫仓内脚本，取「判据硬节」字面（`必须` + `独立节` + 引号节名）。 */
function scanJudgeHeads(root) {
  const names = [];
  (function walk(d) {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (ent) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) {
        if (ent.name !== 'node_modules' && ent.name.slice(0, 1) !== '.') walk(p);
        return;
      }
      if (!/\.cjs$/.test(ent.name)) return;
      let s = '';
      try { s = fs.readFileSync(p, 'utf8'); } catch (e) { return; }
      const re = /必须有独立节「([^」()\[\]\\]{1,20})」/g;
      let m;
      while ((m = re.exec(s))) if (names.indexOf(m[1]) < 0) names.push(m[1]);
    });
  })(root || path.join(__dirname, '..'));
  return names;
}

const GATE_EXTRA_OWNER = 'scripts/tenonrail-plan-gate.cjs';
const PREFLIGHT_FILE = 'scripts/tenonrail-plan-preflight.cjs';
const POSTFLIGHT_FILE = 'scripts/tenonrail-knife-postflight.cjs';

function headField(md, name) {
  const re = new RegExp('^' + name + '：\\s*(.+?)\\s*$', 'm');
  const m = re.exec(String(md || ''));
  return m ? m[1] : '';
}

function firstToken(s) {
  return String(s || '').split(/[\s。．|（(；;，,、]/)[0];
}

function head14(md) {
  return String(md || '').split(/\r?\n/).slice(0, 14).join('\n');
}

/**
 * 文首身份。判定只此一家：写稿机、落刀机、编排层都转调这里，不许自写第二份。
 * @returns {{ok, kind, lane, tier, fast, raw}}
 */
function parseIdentity(md) {
  const src = String(md || '');
  const rawGenre = firstToken(headField(src, '体裁'));
  const rawLane = firstToken(headField(src, '通道'));
  const rawTier = firstToken(headField(src, '档'));
  const head = head14(src);
  const fastSmall = head.indexOf('快稿：小改') >= 0;
  const fastBlock = head.indexOf('快稿：发版阻断') >= 0;

  let kind = '';
  let lane = '';
  let tier = '';
  let fast = '';

  if (rawGenre === KIND_PLAN) kind = KIND_PLAN;
  else if (rawGenre === KIND_DRAWING) kind = KIND_DRAWING;
  else if (rawGenre === KIND_DRAFT) kind = KIND_DRAFT;
  else if (rawGenre === KIND_FAST) kind = KIND_FAST;
  else if (rawGenre === KIND_REPAIR) kind = KIND_REPAIR;
  else if (rawGenre === GENRE_PRODUCT || rawGenre === GENRE_GATEKNIFE) {
    kind = KIND_DRAFT;
    tier = rawGenre;
  } else if (rawGenre === GENRE_EVIDENCE || rawGenre === '处置件' || rawGenre === '取证') {
    kind = KIND_DRAFT;
    tier = GENRE_EVIDENCE;
  } else if (!rawGenre) {
    kind = KIND_DRAFT;
  } else {
    kind = 'X';
  }

  if (fastSmall || fastBlock || kind === KIND_FAST) {
    if (kind === KIND_DRAFT || kind === KIND_FAST || kind === '') kind = KIND_FAST;
    fast = fastBlock ? '发版阻断' : (fastSmall ? '小改' : '');
  }

  if (rawLane === LANE_ZONE || rawLane === LANE_DAILY) lane = rawLane;
  else if (kind === KIND_PLAN || kind === KIND_DRAWING) {
    const lead = src.slice(0, 800);
    lane = /^##\s+围墙(?:\s|$|[（(])/m.test(src) || /特区/.test(lead) ? LANE_ZONE : LANE_DAILY;
  } else {
    lane = LANE_DAILY;
  }

  if (!tier) {
    if (rawTier === GENRE_PRODUCT || rawTier === GENRE_GATEKNIFE || rawTier === GENRE_EVIDENCE) {
      tier = rawTier;
    } else if (rawTier === '处置件' || rawTier === '取证') {
      tier = GENRE_EVIDENCE;
    } else if (kind === KIND_DRAFT || kind === KIND_FAST) {
      tier = GENRE_PRODUCT;
    } else {
      tier = '';
    }
  }

  return {
    ok: kind !== 'X',
    kind: kind === 'X' ? rawGenre : kind,
    lane: lane,
    tier: tier,
    fast: fast,
    raw: rawGenre,
  };
}

function isCutDraft(kind) {
  return kind === KIND_DRAFT || kind === KIND_FAST || kind === KIND_REPAIR;
}

/**
 * 必须机改的体裁（编辑器 Write／StrReplace 一律拦）。
 * 只认文首写明的层：总规划／总图纸／子稿／快稿，或文首「快稿：小改／发版阻断」。
 * ★ 不准用 parseIdentity.kind：无体裁行会默认成子稿，会把手册也锁死。
 */
function mustMachineGenre(md) {
  const src = String(md || '');
  const raw = firstToken(headField(src, '体裁'));
  if (KIND_LIST.indexOf(raw) >= 0) return true;
  const head = head14(src);
  return head.indexOf('快稿：小改') >= 0 || head.indexOf('快稿：发版阻断') >= 0;
}

/** 总规划／总图纸不许进 --shell／--fill／六项（套错模板＝2026-11-16d）。子稿／快稿／未知放行给上层再判。 */
function refuseShellGenre(md) {
  const id = parseIdentity(md);
  if (id.kind === KIND_PLAN || id.kind === KIND_DRAWING) return id.kind;
  return '';
}

function planGenre(md) {
  const id = parseIdentity(md);
  if (!id.ok) return 'X:' + (id.raw || id.kind || '');
  if (id.kind === KIND_PLAN || id.kind === KIND_DRAWING) return id.kind;
  return id.tier || GENRE_PRODUCT;
}

function headsForGenre(heads, genre) {
  const list = Array.isArray(heads) ? heads : MUST_HEADS;
  if (genre === KIND_PLAN || genre === KIND_DRAWING) return [];
  if (genre === GENRE_GATEKNIFE) {
    return list.filter(function (h) { return GATE_DROP_HEADS.indexOf(h) < 0; });
  }
  if (genre === GENRE_EVIDENCE) {
    // 取证件·处置件：判据面只认 EVIDENCE_HEADS 四格（§4.2-724），十一节不套——不是放松，是换一套独立校验
    return [];
  }
  return list.slice();
}

function extraForGenre(extra, genre) {
  const list = Array.isArray(extra) ? extra : [];
  if (genre === KIND_PLAN || genre === KIND_DRAWING) return [];
  if (genre === GENRE_GATEKNIFE) {
    return list.filter(function (h) { return GATE_DROP_EXTRA.indexOf(h) < 0; });
  }
  if (genre === GENRE_EVIDENCE) return EVIDENCE_HEADS.slice();
  return list.slice();
}

/** 产品清单路径集合（与 fill-heart 同一函数，禁止两套前缀表） */
function productScopePaths(md) {
  return require('./tenonrail-draft-fill-heart.cjs').productScopePathsFromPlan(md);
}

/** 档是否可写（写路唯一准入）。闸面刀／纯闸刀 一律 false。 */
function writableTier(t) {
  return WRITABLE_TIERS.indexOf(String(t || '').trim()) >= 0;
}

/** 组合表的一行（usage／分诊器打印用）：`子稿 → 产品刀／取证件`，无档的层写「（不写档）」。 */
function comboTable() {
  return KIND_LIST.map(function (k) {
    const c = GENRE_COMBOS[k] || [];
    return { kind: k, tiers: c.slice(), acceptsTier: c.length > 0 };
  });
}

/**
 * 体裁×档 组合校验（§4.2-763）：**起笔前**在写路上跑，不只写完才判。
 *
 * 三条红：
 *   ① 层（总规划／总图纸）写了 `档：` —— 层不是刀，档只给子稿／快稿；
 *   ② 档是已下线的闸面刀 —— 闸面改动直接改，不该有稿；
 *   ③ 子稿／快稿 的档不在这层的合法组合里（如 快稿×取证件：快稿必有 diff，取证件零 hunk）。
 *
 * 不报「层表外」那种红：那是 `matchGenre`／`checkGenreMismatch` 的活，双报会让人以为两处都要改。
 */
function combosCheck(md) {
  const fails = [];
  const src = String(md || '');
  const id = parseIdentity(src);
  if (!id.ok) return fails;
  const rawTier = firstToken(headField(src, '档'));
  const tier = id.tier || '';
  const combos = GENRE_COMBOS[id.kind] || [];
  if (!combos.length) {
    if (rawTier) {
      fails.push('体裁：' + id.kind + ' 不接受 档：' + rawTier
        + '——' + id.kind + ' 是层不是刀，档只给子稿／快稿（规范 §4.2-763）');
    }
    return fails;
  }
  if (!tier) return fails; // 缺省档＝产品刀，合法（历史行为）
  if (!writableTier(tier)) {
    fails.push('体裁：' + id.kind + ' 不接受 档：' + tier
      + '——闸面刀档已于 2026-11-19 下线：scripts／regression／tools 这类闸面改动直接改、跑闸、提交，不起稿（规范 §4.2-763）');
    return fails;
  }
  if (combos.indexOf(tier) < 0) {
    fails.push('体裁：' + id.kind + ' × 档：' + tier + ' 不是合法组合（' + id.kind + ' 可用：'
      + combos.join('／') + '）（规范 §4.2-763）');
  }
  return fails;
}

/** 反锁②：体裁选错就红。判据＝稿内有无 diff 块／有无产品件点名（不靠作者自述）。 */
function checkGenreMismatch(md) {
  const fails = [];
  const src = String(md || '');
  const id = parseIdentity(src);
  if (!id.ok) {
    fails.push('体裁：\'' + (id.raw || id.kind) + '\' 不在层表内（总规划／总图纸／子稿／快稿）也不在两档内（产品刀／取证件；闸面刀 2026-11-19 已下线）（规范 §4.2-724／§4.2-763）');
    return fails;
  }
  if (id.kind === KIND_PLAN || id.kind === KIND_DRAWING) return fails;
  const genre = id.tier || GENRE_PRODUCT;
  const hasBlocks = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(src);
  const productList = (src.match(/^本刀产品文件清单：([^\n]*)/m) || ['', ''])[1];
  const namedProduct = /(?:content|api|includes|mobile|pay)\/[\w./-]+\.(?:js|cjs|mjs|php|java)/.test(productList);
  if (genre === GENRE_EVIDENCE && hasBlocks) {
    fails.push('体裁：取证件 却有 diff 块（该走产品刀或闸面刀；分档不许用来躲双门）（规范 §4.2-724）');
  }
  if (genre === GENRE_EVIDENCE && namedProduct) {
    fails.push('体裁：取证件 却点名产品件（' + productList.slice(0, 60) + '）（规范 §4.2-724）');
  }
  if (genre === GENRE_GATEKNIFE && namedProduct) {
    fails.push('体裁：闸面刀 却点名产品件（闸面刀＝零产品件；要动产品就写产品刀）（规范 §4.2-724）');
  }
  return fails;
}

/** 取证件·处置件的独立校验（`--evidence`）：四格必须在、必须有实质内容，缺一格就红。
 *  2026-12-05 主人令「拆掉凑格式的闸」：旧版对三态表卡「≥3 行表格」、判据去向卡
 *  「regression/local 路径正则」、未达终点卡「标签行 + 未改/须刀等字样」——这些只验
 *  排版符号、不验论证真伪，需求写得再准也会因标点不合正则进不了刀，是本末倒置。
 *  现在只守一条底线：每格存在且有料（≥12 字符，防空洞稿）。措辞、行数、是否带路径
 *  由写稿人/机器按论证需要自决——严谨靠"说出真东西"，不靠"凑够格式"。 */
function checkEvidence(md) {
  const fails = [];
  const src = String(md || '');
  EVIDENCE_HEADS.forEach(function (h) {
    const sec = extractSection(src, new RegExp('^' + h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$')) ||
      extractSection(src, new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    if (!sec || sec.replace(/[\s\-|:：#>*]/g, '').length < 12) {
      fails.push('取证件缺格或空转：「' + h + '」须成节且有料（写清实测/结论，不凑格式）');
      return;
    }
  });
  return fails;
}

function checkGenreLeak() {
  const fails = [];
  const mark = ['GENRE_', 'planGenre', '体裁'];
  [PREFLIGHT_FILE, POSTFLIGHT_FILE].forEach(function (rel) {
    const abs = path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    const body = fs.readFileSync(abs, 'utf8');
    mark.forEach(function (k) {
      if (body.indexOf(k) >= 0) {
        fails.push('体裁分档不得进 ' + rel + '（三审三核／五件套／preflight 一项不减，规范 §4.2-724）');
      }
    });
  });
  return fails;
}

/**
 * §4.2-633：自报清单与实物做集合差。
 * 「节清单对照」是作者手写勾选，MUST_HEADS 只强制其中 11 项，其余勾项过去无人核对——
 * 本仓 2026-10-16 实测：一份方案勾了「修法对照 ✓」而整节没写，--check 与 plan-impl-audit 双双放行。
 * 只判「勾了却没写」，不把该节升级成必填长表（不给每份方案加必读节）。版本门同 §4.2-630。
 */
function checkSelfDeclaredHeads(md) {
  const fails = [];
  const src = String(md || '');
  if (!needsPreAudit(planDocVer(src))) return fails;
  const inv = extractSection(src, /节清单对照/) || '';
  const names = [];
  const re = /([^\s、，,：:；;()（）\n|]{1,14}(?: [^\s、，,：:；;()（）\n|]{1,10})?)\s*✓/g;
  let m;
  while ((m = re.exec(inv))) {
    const name = String(m[1] || '').replace(/\*+/g, '').trim();
    if (!name) continue;
    // 「禁止项清单（九条 ✓）」「漏因类（六类 ✓）」里的计数词是注解，不是节名
    if (/^[一二两三四五六七八九十百千\d]+[条类项环把支处个]$/ .test(name)) continue;
    if (names.indexOf(name) < 0) names.push(name);
  }
  names.forEach(function (n) {
    const re = new RegExp('^#{2,3}\\s+' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm');
    if (!re.test(src)) {
      fails.push('节清单对照勾了「' + n + ' ✓」但正文没有该节（规范 §4.2-633；勾项须与实物一致）');
    }
  });
  return fails;
}

function needsDeepRoot(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-11') return true;
  return day === '2026-10-11' && letter >= 'n';
}

function checkDeepRoot(md, fails) {
  const bag = fails || [];
  const ver = planDocVer(md);
  if (!needsDeepRoot(ver)) return bag;
  const src = String(md || '');
  const genre = planGenre(src);

  checkGenreMismatch(src).forEach(function (f) { bag.push(f); });

  if (genre === GENRE_EVIDENCE) {
    EVIDENCE_HEADS.forEach(function (h) {
      if (!new RegExp('^#{2,3}\\s+' + h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm').test(src)) {
        bag.push('取证件·处置件须有独立节「' + h + '」（规范 §4.2-724）');
      }
    });
  } else {
    const heads = headsForGenre(MUST_HEADS, genre);
    heads.forEach(function (h) {
      if (!new RegExp('^#{2,3}\\s+' + h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm').test(src)) {
        bag.push('文档≥2026-10-11n 须有独立节「' + h + '」（规范 §4.2-556）');
      }
    });

    const inv = extractSection(src, /节清单对照/) || '';
    heads.forEach(function (h) {
      if (inv.indexOf(h) < 0) {
        bag.push('节清单对照须点名必有节「' + h + '」（规范 §4.2-556）');
      }
    });
  }

  if (!statusIsOpened(src)) {
    if (genre !== GENRE_EVIDENCE) {
      const exec = extractSection(src, /执行记录/) || '';
      if (!/尚未开刀|无本方案产品 SHA/.test(exec)) {
        bag.push('未开刀执行记录须写「尚未开刀」且无本方案产品 SHA（规范 §4.2-556）');
      }
    }
    if (!/预修改后 SHA/.test(src) || !/[0-9a-f]{7,}/i.test(src)) {
      bag.push('未开刀须写预修改后 SHA 短号（规范 §4.2-556）');
    }
  }

  if (/维修实施方案|近窗/.test(src.slice(0, 800))) {
    const win = extractSection(src, /窗内归类/) || '';
    ['disk-zero', 'likeW', 'listing_free', 'showToast', 'wrapY', 'progressInline'].forEach(function (k) {
      if (win.indexOf(k) < 0) {
        bag.push('窗内归类须点名 ' + k + '（规范 §4.2-557）');
      }
    });
    if (!/刀|探针|不是故障/.test(win)) {
      bag.push('窗内归类每行须归 刀/探针/不是故障（规范 §4.2-557）');
    }
    if (/只观察|再观察/.test(win) && !/不是故障|探针/.test(win)) {
      bag.push('窗内禁止只观察（规范 §4.2-557）');
    }
  }

  if (/hour-log-repair/.test(src)) {
    const suite = path.join(__dirname, '..', '..', 'regression', 'local', 'hour-log-repair.cjs');
    const body = fs.existsSync(suite) ? fs.readFileSync(suite, 'utf8') : '';
    if (!/翻正锁/.test(body) || !/persist:\s*false|listing_free/.test(body)) {
      bag.push('hour-log-repair 须写翻正锁字面（规范 §4.2-556）');
    }
  }
  return bag;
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
  const bare = '文档版本：2026-10-11n\n# 近窗维修实施方案\n状态：未开刀\n';
  const f = [];
  checkDeepRoot(bare, f);
  pass('缺节红', f.some(function (x) { return /执行记录/.test(x); }));
  pass('旧文档不追溯', checkDeepRoot('文档版本：2026-10-11m\n', []).length === 0);

  const heads = MUST_HEADS.filter(function (h) { return h !== '节清单对照'; }).map(function (h) {
    return '## ' + h + '\n' + (h === '执行记录' ? '尚未开刀，无本方案产品 SHA。\n' : '内容不空至少十二个字符够判\n');
  }).join('\n') + '\n## 节清单对照\n' + MUST_HEADS.join('、') + '\n';
  const sha = '文档版本：2026-11-04a\n状态：未开刀\n预修改后 SHA：`deadbeef`\n';
  const full = sha + heads;
  pass('产品刀（无体裁行）全骨架绿', checkDeepRoot(full, []).length === 0);
  const gateDoc = full.replace('体裁：', '') + '\n体裁：闸面刀\n';
  const gateFails = checkDeepRoot(gateDoc, []);
  pass('闸面刀省掉函数推演（该节缺席不再红）',
    !gateFails.some(function (x) { return /函数推演/.test(x); }));
  pass('闸面刀仍要求执行记录等十节（分档不省判据节）',
    checkDeepRoot(sha + MUST_HEADS.filter(function (h) { return h !== '函数推演'; })
      .map(function (h) { return h === '执行记录' ? '' : '## ' + h + '\n内容不空至少十二个字符够判\n'; }).join('\n')
      + '## 节清单对照\n' + MUST_HEADS.join('、') + '\n体裁：闸面刀\n', [])
      .some(function (x) { return /执行记录/.test(x); }));
  const evDoc = sha + '体裁：取证件\n' + EVIDENCE_HEADS.map(function (h) {
    return '## ' + h + '\n' + (h === '三态表'
      ? '| 1 | 写作态 | 主树门2 八枚红 |\n| 2 | 打块态 | 六块全过 |\n| 3 | 落刀态 | 待开刀轮 |\n'
      : h === '判据去向' ? '本刀不新增判据；锁件 regression/local/plan-gate-semantics.cjs。\n'
        : h === '未达终点' ? '未达终点：未改 —— 开刀轮落锁件行。\n'
          : '| 1 | 现状 | 实测读数在此 | 动作 |\n');
  }).join('\n');
  pass('取证件四格齐＝不红（且不套十一节）',
    !checkDeepRoot(evDoc, []).some(function (x) { return /须有独立节|§4\.2-556/.test(x); }));
  pass('取证件缺格＝红',
    checkEvidence(evDoc.replace('## 三态表', '## 别的表')).length > 0);
  pass('反锁②：取证件却有 diff 块＝红',
    checkGenreMismatch(evDoc + '\n@@ -1,2 +1,3 @@\n').some(function (x) { return /diff 块/.test(x); }));
  pass('反锁②：取证件点名产品件＝红',
    checkGenreMismatch(evDoc + '\n本刀产品文件清单：content/js/config.js\n').some(function (x) { return /点名产品件/.test(x); }));
  pass('反锁②：闸面刀点名产品件＝红',
    checkGenreMismatch(gateDoc + '\n本刀产品文件清单：api/index.php\n').some(function (x) { return /闸面刀＝零产品件/.test(x); }));
  pass('反锁②：体裁值不在两档内＝红',
    checkGenreMismatch(sha + '体裁：随手写\n').some(function (x) { return /不在两档内/.test(x); }));
  const idPlan = parseIdentity('体裁：总规划。方法论、顺序\n');
  pass('身份：总规划不进三档、句号后不吞进体裁',
    idPlan.ok && idPlan.kind === KIND_PLAN && planGenre('体裁：总规划。方法论\n') === KIND_PLAN
      && checkGenreMismatch('体裁：总规划\n').length === 0);
  const idDraw = parseIdentity('# 设置特区总图纸\n体裁：总图纸\n\n## 围墙\n');
  pass('身份：总图纸＋围墙＝特区通道',
    idDraw.ok && idDraw.kind === KIND_DRAWING && idDraw.lane === LANE_ZONE
      && planGenre('体裁：总图纸\n') === KIND_DRAWING);
  const idDaily = parseIdentity('体裁：总图纸\n通道：日常\n## 分格表\n');
  pass('身份：通道日常压过标题推断', idDaily.lane === LANE_DAILY && idDaily.kind === KIND_DRAWING);
  const idOld = parseIdentity('体裁：闸面刀\n本刀产品文件清单：无\n');
  pass('身份：旧体裁行产品刀／闸面刀＝子稿＋该档＋日常',
    idOld.kind === KIND_DRAFT && idOld.tier === GENRE_GATEKNIFE && idOld.lane === LANE_DAILY
      && planGenre('体裁：闸面刀\n') === GENRE_GATEKNIFE);
  const idChild = parseIdentity('体裁：子稿\n档：闸面刀\n通道：特区\n');
  pass('身份：新三行＝子稿＋档＋通道',
    idChild.kind === KIND_DRAFT && idChild.tier === GENRE_GATEKNIFE && idChild.lane === LANE_ZONE
      && planGenre(idChild.kind === KIND_DRAFT ? '体裁：子稿\n档：闸面刀\n' : '') === GENRE_GATEKNIFE);
  const idFast = parseIdentity('体裁：产品刀\n快稿：小改\n');
  pass('身份：快稿标记把日常产品刀升成快稿层',
    idFast.kind === KIND_FAST && idFast.fast === '小改' && idFast.tier === GENRE_PRODUCT
      && idFast.lane === LANE_DAILY && isCutDraft(idFast.kind) && !isCutDraft(KIND_DRAWING));
  pass('必须机改：文首写明的四层都拦，无体裁行不拦（手册不是子稿）',
    mustMachineGenre('体裁：子稿\n通道：日常\n') === true
      && mustMachineGenre('体裁：快稿\n') === true
      && mustMachineGenre('体裁：总图纸\n通道：特区\n') === true
      && mustMachineGenre('体裁：总规划\n') === true
      && mustMachineGenre('快稿：小改\n档：产品刀\n') === true
      && mustMachineGenre('文档版本：2026-11-18\n性质：**总纲**\n') === false
      && mustMachineGenre('通道：日常\n档：产品刀\n') === false);
  pass('必须机改：parseIdentity 无体裁默认子稿，拦截不准跟着默认',
    parseIdentity('档：产品刀\n').kind === KIND_DRAFT
      && mustMachineGenre('档：产品刀\n') === false);
  pass('总规划／总图纸拒进 --shell 子稿闸，子稿与拼错档不拦',
    refuseShellGenre('体裁：总图纸\n通道：特区\n') === KIND_DRAWING
      && refuseShellGenre('体裁：总规划\n') === KIND_PLAN
      && !refuseShellGenre('体裁：子稿\n档：产品刀\n')
      && !refuseShellGenre('体裁：随手写\n'));
  pass('分档只减不增（各档名单都是 MUST_HEADS 的子集）',
    [GENRE_PRODUCT, GENRE_GATEKNIFE, GENRE_EVIDENCE].every(function (g) {
      return headsForGenre(MUST_HEADS, g).every(function (h) { return MUST_HEADS.indexOf(h) >= 0; });
    }));
  pass('默认（无体裁行）＝产品刀＝十一节一格不省',
    headsForGenre(MUST_HEADS, planGenre(full)).length === MUST_HEADS.length);

  // §4.2-725：判据硬节表与源码字面互钉（钉①），表与骨架覆盖在 gate --self-test 钉（钉②③）。
  const scanned = scanJudgeHeads(path.join(__dirname, '..'));
  const unscanned = scanned.filter(function (h) { return JUDGE_HEADS.indexOf(h) < 0; });
  pass('判据硬节：源码字面扫出的节全部在表里（新增硬节忘登记即红）',
    unscanned.length === 0);
  if (unscanned.length) lines.push('    未登记硬节：' + unscanned.join('、'));
  pass('判据硬节：表内至少覆盖「实现审计」与「函数推演」（2026-11-16 实测缺口）',
    JUDGE_HEADS.indexOf('实现审计') >= 0 && JUDGE_HEADS.indexOf('函数推演') >= 0);
  pass('判据硬节：取证件不套这十七节（走 --evidence 四格独立校验）',
    judgeHeadGaps('## 现网缺口清单\n## 三态表\n', GENRE_EVIDENCE).length === 0);
  const shellOf = function (drop) {
    return JUDGE_HEADS.filter(function (h) { return drop.indexOf(h) < 0; })
      .map(function (h) { return '## ' + h; }).join('\n');
  };
  pass('判据硬节：闸面刀省掉 GATE_DROP_* 那几个不算漏（函数推演、穷举设闸在 DROP 名单里）',
    judgeHeadGaps(shellOf(GATE_DROP_HEADS.concat(GATE_DROP_EXTRA)), GENRE_GATEKNIFE).join() === '');
  pass('判据硬节：闸面刀省掉不在 DROP 名单里的节照样报（实现审计不许悄悄省）',
    judgeHeadGaps(shellOf(['实现审计']), GENRE_GATEKNIFE).join() === '实现审计');
  pass('判据硬节：产品刀骨架缺实现审计必报（本刀补的就是这条）',
    judgeHeadGaps(shellOf(['实现审计']), GENRE_PRODUCT).join() === '实现审计');
  return { ok: ok, lines: lines };
}

module.exports = {
  needsDeepRoot: needsDeepRoot,
  checkSelfDeclaredHeads: checkSelfDeclaredHeads,
  checkDeepRoot: checkDeepRoot,
  MUST_HEADS: MUST_HEADS,
  GENRE_PRODUCT: GENRE_PRODUCT,
  GENRE_GATEKNIFE: GENRE_GATEKNIFE,
  GENRE_EVIDENCE: GENRE_EVIDENCE,
  GATE_DROP_HEADS: GATE_DROP_HEADS,
  GATE_DROP_EXTRA: GATE_DROP_EXTRA,
  EVIDENCE_HEADS: EVIDENCE_HEADS,
  JUDGE_HEADS: JUDGE_HEADS,
  shellHeadList: shellHeadList,
  judgeHeadGaps: judgeHeadGaps,
  scanJudgeHeads: scanJudgeHeads,
  planGenre: planGenre,
  parseIdentity: parseIdentity,
  isCutDraft: isCutDraft,
  mustMachineGenre: mustMachineGenre,
  refuseShellGenre: refuseShellGenre,
  KIND_PLAN: KIND_PLAN,
  KIND_DRAWING: KIND_DRAWING,
  KIND_DRAFT: KIND_DRAFT,
  KIND_FAST: KIND_FAST,
  KIND_REPAIR: KIND_REPAIR,
  LANE_ZONE: LANE_ZONE,
  LANE_DAILY: LANE_DAILY,
  KIND_LIST: KIND_LIST,
  LANE_LIST: LANE_LIST,
  TIER_LIST: TIER_LIST,
  WRITABLE_TIERS: WRITABLE_TIERS,
  LEGACY_TIERS: LEGACY_TIERS,
  GENRE_COMBOS: GENRE_COMBOS,
  comboTable: comboTable,
  writableTier: writableTier,
  combosCheck: combosCheck,
  headsForGenre: headsForGenre,
  extraForGenre: extraForGenre,
  checkGenreMismatch: checkGenreMismatch,
  productScopePaths: productScopePaths,
  checkEvidence: checkEvidence,
  checkGenreLeak: checkGenreLeak,
  selfCheck: selfCheck
};
