'use strict';

/**
 * 方案先写对：闸只查漏，禁止用红项当大纲（规范 §4.2-601 · 文档≥2026-10-14l）。
 * ≥14m（§4.2-602）：填格即闸能核形态；根因不进闸，只核「根因确认：」表在不在。
 * ≥14o（§4.2-604）：记账刀与现象金路径不得同一句；读 extra.* 须写入：+类型：；预修改后 SHA≠基线 HEAD；不同行只许写补充。
 * ≥14p：拦漏因类（记账词族×看见词族、extra.\\w+），禁止只锁当轮 flush-nat-miss/lastAuth。
 * 闸仍不理解刀心语义（§4.3）。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const PRE_SHIP_SLOGAN = /认错主人|同一条链|半截成功|闸绿当完工|nativePlayerEnter|overlayLive|病毒库|持续成长/g;

function needsWriteShell(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'l';
}

function needsOrigin(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'n';
}

function needsLedgerSep(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'o';
}

function needsAcceptKind(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'r';
}

function needsFlagWindow(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'u';
}

function needsNineTenths(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'b';
}

function needsNineTenthsCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'c';
}

function needsLeakOnlyCheck(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'd';
}

/** 文档≥2026-10-21a：演练结果 / 跨窗认领 / 选中的证伪条件（规范 §4.2-687/688/689） */
function needsTwentyOneA(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'a';
}

/** 文档≥2026-10-21b：口径三要素 / key 赋值原文 / 未演练须开工前真演（规范 §4.2-688/690/691） */
function needsTwentyOneB(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'b';
}

/** 文档≥2026-10-21c：产品刀回滚须真演过闸（规范 §4.2-692） */
function needsTwentyOneC(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'c';
}

/** 文档≥2026-10-21d：文首须真演回滚汇报标签（规范 §4.2-693） */
function needsTwentyOneD(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'd';
}

function hitsProductRollback(src) {
  const s = String(src || '');
  if (!/回滚：/.test(s)) return false;
  if (/回滚：不适用/.test(s)) return false;
  const list = (s.match(/^本刀产品文件清单[：:][^\n]+/m) || [''])[0];
  if (/无（纯闸刀）/.test(list)) return false;
  return /content\/|api\/|includes\/|mobile\//.test(list) || /content\/js\//.test(s);
}

function checkRollbackDrilled(src, fails) {
  if (!needsTwentyOneC(planDocVer(src))) return;
  if (!hitsProductRollback(src)) return;
  if (!/通过（回读锚/.test(src)) {
    fails.push('产品刀回滚须真演并写通过（回读锚（规范 §4.2-692）');
  }
  const stuck = String(src).split(/\n/).some(function (ln) {
    if (/演练结果[：:][^\n]*未演练（未开刀）/.test(ln)) return true;
    if (/^\|/.test(ln) && /未演练（未开刀）/.test(ln) && !/\|\s*路径\s*\|/.test(ln)) return true;
    return false;
  });
  if (stuck) {
    fails.push('演练结果不得停在未演练（未开刀）（规范 §4.2-692）');
  }
}

function needsArgueSelf(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'e';
}

function needsKnifeFirst(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'f';
}

function needsCloseLoop(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'g';
}

/** 文档≥2026-10-18：出声慢 / player-start.work 须拆层，禁止藏慢（§4.2-645） */
function needsSlowLayer(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-18') return true;
  return day === '2026-10-18';
}

function hitsSlowTopic(src) {
  return /player-start\.work|出声慢|reason[=:\s]*slow/.test(String(src || ''));
}

/**
 * 维修方案点到出声慢时：须 authMs+prepMs+seekHit；须写对照提示不是根因；
 * 禁止用结算跳过/不入库藏 slow；须点 resolveTrackUrl 或 get_audio 或列表签。
 */
function checkSlowLayer(md) {
  const fails = [];
  const src = String(md || '');
  const ver = planDocVer(src);
  if (!needsSlowLayer(ver)) return fails;
  if (!/维修|排障/.test(src)) return fails;
  if (!hitsSlowTopic(src)) return fails;
  if (!/authMs/.test(src) || !/prepMs/.test(src) || !/seekHit/.test(src)) {
    fails.push(
      '出声慢/player-start.work 须同表写出 authMs、prepMs、seekHit（规范 §4.2-645）'
    );
  }
  if (!/对照提示不是根因|索引（非根因）|禁止把.*对照提示/.test(src)) {
    fails.push(
      '须写明对照提示/分桶索引不是根因（规范 §4.2-645）'
    );
  }
  if (
    /playing\s*&&\s*total\s*<\s*3000|total\s*<\s*3000[^\n]{0,40}不\s*slow|不记\s*slow|slow[^\n]{0,24}不入库|藏慢/.test(
      src
    ) &&
    !/不落地|禁止藏慢|禁止.*藏\s*slow|刀 J[^\n]{0,20}不落地/.test(src)
  ) {
    fails.push(
      '禁止用结算跳过/不入库藏 slow；若写到须标不落地或禁止藏慢（规范 §4.2-645）'
    );
  }
  if (!/resolveTrackUrl|get_audio|playback_url|列表签|signedUrlStillFresh/.test(src)) {
    fails.push(
      '出声慢须点到 resolveTrackUrl / get_audio / 列表签 / playback_url 之一（规范 §4.2-645）'
    );
  }
  if (/自证结论：\s*能消/.test(src) && /authMs/.test(src) && !/未达终点|刀 K|authMs→|authMs 近 0/.test(src)) {
    fails.push(
      '点了 authMs 仍只写能消：须写未达终点或点明 authMs→近 0 的刀（规范 §4.2-645）'
    );
  }
  return fails;
}

function needsShipState(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'j';
}

function needsRepro(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'h';
}

function needsReviewExcerpt(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 't';
}

function needsPreGate(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-14') return true;
  return day === '2026-10-14' && letter >= 'm';
}

function labelLine(src, label) {
  const raw = String(src || '');
  const fromSelf =
    /^(错走法|对的走法|证伪|改完从|自证结论|听见|要点|最后写入|未开完|发版|复现)/.test(label) &&
    raw.indexOf('自证：') >= 0
      ? raw.slice(raw.indexOf('自证：'))
      : raw;
  const re = new RegExp(label + '[^\\n]*');
  return (fromSelf.match(re) || [''])[0];
}

function citeNearProduct(line) {
  const cited = String(line || '').match(
    /((?:content|api|includes)\/[\w./-]+\.(?:js|cjs)):(\d+)/
  );
  const ticks = [];
  const tre = /`([^`]{6,160})`/g;
  let tm;
  while ((tm = tre.exec(String(line || '')))) ticks.push(tm[1]);
  const tick = ticks.filter(function (t) {
    return !/^(?:content|api|includes)\//.test(t) && !/\.(?:js|cjs|php)$/.test(t);
  })[0];
  if (!cited || !tick) return { ok: false, why: '缺路径:行号或反引号原文' };
  const fs = require('fs');
  const path = require('path');
  const abs = path.join(__dirname, '..', '..', cited[1].replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return { ok: false, why: '文件不存在 ' + cited[1] };
  const n = Number(cited[2]);
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  const slice = lines.slice(Math.max(0, n - 3), n + 2).join('\n');
  if (slice.indexOf(tick) < 0) {
    return { ok: false, why: '原文不在 ' + cited[1] + ':' + n + ' 附近' };
  }
  return { ok: true, file: cited[1] };
}

function unopened(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 14).join('\n');
  return /状态：[^\n]*未开刀/.test(head);
}

/** 快稿或文档≥2026-11-18i：空刀心不得盖「写作成稿：齐」。 */
function needsWriteHeart(ver, src) {
  const head = String(src || '').split(/\r?\n/).slice(0, 14).join('\n');
  if (/快稿：小改|快稿：发版阻断/.test(head)) return true;
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-11-18') return true;
  return day === '2026-11-18' && letter >= 'i';
}

function checkWriteHeart(src) {
  const missing = [];
  const km = require('./tenonrail-knife-machine.cjs');
  const land = km.parseLand(src, []);
  const hasLand = !!(land.steps && land.steps.length >= 1 && !(land.problems || []).length);
  const hasDiff = /```diff/.test(src);
  if (!hasLand && !hasDiff) {
    // 通用子稿与小改都保留未填状态。只有落刀解析器逐块确认的纯待填才可交回补字。
    const problems = land.problems || [];
    if (problems.length && problems.every(p => p === '换成栏还是哨兵（待补真字面），不许落刀：【待填】')) {
      missing.push(...problems);
    } else {
      missing.push('落刀正文可拆步或精确实现 diff');
    }
  }
  const list = (String(src).match(/^本刀产品文件清单[：:][^\n]+/m) || [''])[0];
  if (!/无（纯闸刀）/.test(list)
      && !/(content|api|includes|mobile|pay)\//.test(list)
      && !/(scripts|regression)\//.test(list)) {
    missing.push('本刀产品文件清单可解析');
  }
  const live = extractSection(src, /活路/) || '';
  if (!/\|\s*改\s*\|/.test(live) && !/\|[^|\n]*\|[^|\n]*\|[^|\n]*\|\s*改\s*\|/.test(live)) {
    missing.push('活路须有标改');
  }
  const chain = extractSection(src, /逻辑链/) || '';
  if (!/必改/.test(chain) || !/禁止岔路/.test(chain)) {
    missing.push('逻辑链必改与禁止岔路');
  } else {
    const data = String(chain).split(/\n/).filter(function (ln) {
      return /^\|/.test(ln) && !/---/.test(ln) && !/必改/.test(ln);
    });
    if (!data.length) missing.push('逻辑链空表');
  }
  return missing;
}

/** 写稿交付的两条快车道（体裁 → 检查）：检查 = 声明式数据，新增一条车道 = 加一项。 */
function docHeadOf(src) { return String(src).split(/\r?\n/).slice(0, 14).join('\n'); }
const DRAFT_LANES = [
  {
    id: 'repair-kind',
    match: function (src) { return require('./tenonrail-plan-repair-lane.cjs').isRepairKind(src); },
    run: function (src) { return require('./tenonrail-plan-repair-lane.cjs').checkRepairSubstance(src); },
  },
  {
    id: 'small',
    match: function (src) { return require('./tenonrail-plan-fast-lane.cjs').isSmallMark(src) && !/维修|排障/.test(docHeadOf(src)); },
    run: function (src) {
      const small = require('./tenonrail-plan-fast-lane.cjs');
      return small.checkSmallSubstance(src).concat(small.checkFastLane(src).fails);
    },
  },
  {
    id: 'general',
    match: function (src) { return !/维修|排障/.test(docHeadOf(src)); },
    run: function (src, steps) {
      const fails = [];
      if (!/## 活路/.test(src)) fails.push('活路节');
      const ver = planDocVer(src);
      if (needsWriteHeart(ver, src)) fails.push.apply(fails, checkWriteHeart(src));
      /* 产品预修改：交付前须焊套件过 ready，杜绝 deliver 绿后直接 kickoff 被 ready 拦（§4.2-522） */
      if (/^档：\s*产品刀/m.test(src) && /预修改：启动/.test(src)) {
        try {
          fails.push.apply(fails, require('./tenonrail-plan-live.cjs').checkWeld(src, steps).map(function (f) { return '开工前焊套件：' + f; }));
        } catch (eWeld) {
          fails.push('开工前焊套件：checkWeld 转调失败');
        }
      }
      return fails;
    },
  },
];

/** 版本驱动的检查表（版本够新才跑；检查 = 声明式数据，新增一条 = 加一项）。 */
const DRAFT_VERSION_CHECKS = [
  { id: 'argue-walk', need: needsArgueSelf, run: checkArgueWalk, repairOnly: false },
  { id: 'knife-first', need: needsKnifeFirst, run: checkKnifeFirst, repairOnly: true },
  { id: 'close-loop', need: needsCloseLoop, run: checkCloseLoop, repairOnly: true },
  { id: 'repro', need: needsRepro, run: checkRepro, repairOnly: true },
  { id: 'shelve-claim', need: needsShipState, run: checkShelveClaim, repairOnly: true },
];

/** 特例检查表（有分支逻辑；fail 返回标签或空串。检查 = 声明式数据）。 */
const DRAFT_COMPOSITE_CHECKS = [
  { label: '根因确认三列', fail: function (src) {
    if (!/根因确认：/.test(src)) return '根因确认三列';
    const zone = src.slice(src.indexOf('根因确认：'), src.indexOf('根因确认：') + 1200);
    if (!/现象/.test(zone) || !/extra/.test(zone) || !/(改完|→)/.test(zone)) return '根因确认三列未填';
    return '';
  } },
  { label: '金路径', fail: function (src) {
    const claims = extractSection(src, /已拍板/) || '';
    const goldLine = (src.match(/金路径：[^\n]+/) || [''])[0];
    if (/动态/.test(claims + src.slice(0, 2500)) && /动态/.test(claims) && !/动态/.test(goldLine)) return '金路径漏已拍板动态';
    if (/第二首|卡住/.test(claims) && !/第二首|动态列表|动态详情/.test(goldLine)) return '金路径漏第二首/动态';
    return '';
  } },
];

/** 修红体裁的固定文本检查表（检查 = 声明式数据，新增一条 = 加一行）。 */
const DRAFT_FIXED_CHECKS = [
  { label: '来源分桶', test: function (src) { return /来源：/.test(src) && /一直有|修过没修好|修坏|探针误报|未分桶|不是故障/.test(src); } },
  { label: '修法对照选用', test: function (src) { return /对照主流音频APP：/.test(src) && /行业最优解：/.test(src) && /选用：/.test(src); } },
  { label: '过闸前完善三问', test: function (src) { return /过闸前完善：/.test(src) && /无飞：/.test(src) && /空引擎：/.test(src) && /第二入口：/.test(src); } },
  { label: '能不能真正解决', test: function (src) { return /能不能真正解决：/.test(src) && /未达终点|能消|消不掉/.test(src); } },
  { label: '函数推演', test: function (src) { return /## 函数推演/.test(src) || /函数推演/.test(src); } },
  { label: '活路节', test: function (src) { return /## 活路/.test(src); } },
];

function checkWriteDraft(md, steps) {
  const missing = [];
  const src = String(md || '');
  // 共用一次稿面读数。所有车道先对照，再分别检查结构。
  const intent = require('../tenonrail-intent-map.cjs').assess(src);
  if (!intent?.checked || !intent.ok) missing.push(...(intent?.missing?.length ? intent.missing : ['原话对照未执行']));
  const result = () => ({ok:missing.length===0, missing, intent});
  /* 标准化：两条快车道（体裁 → 检查）改为表驱动（检查 = 声明式数据）。 */
  for (let li = 0; li < DRAFT_LANES.length; li++) {
    const lane = DRAFT_LANES[li];
    if (lane.match(src)) {
      lane.run(src, steps).forEach(function (f) { missing.push(f); });
      return result();
    }
  }
  const ver = planDocVer(src);
  /* 标准化：修红体裁的固定文本检查改为表驱动（检查 = 声明式数据）。 */
  DRAFT_FIXED_CHECKS.forEach(function (c) {
    if (!c.test(src)) missing.push(c.label);
  });
  /* 标准化：特例检查（有分支逻辑）改为表驱动。 */
  DRAFT_COMPOSITE_CHECKS.forEach(function (c) {
    const f = c.fail(src);
    if (f) missing.push(f);
  });
  /* 标准化：版本驱动检查改为表驱动（检查 = 声明式数据）。 */
  DRAFT_VERSION_CHECKS.forEach(function (c) {
    if (!c.need(ver)) return;
    if (c.repairOnly && !/维修|排障/.test(src)) return;
    c.run(src).forEach(function (m) { missing.push(m); });
  });
  return result();
}

function checkRepro(src) {
  const missing = [];
  const ln = labelLine(src, '复现：') || (src.match(/复现：[^\n]+/) || [''])[0];
  if (!/复现：/.test(src)) {
    missing.push('复现：须点名 regression/local 套件并写仍在或已不在');
    return missing;
  }
  if (!/regression\/local\/[\w.-]+\.cjs/.test(ln)) {
    missing.push('复现：须点名 regression/local/*.cjs');
  }
  if (!/仍在|已不在/.test(ln)) {
    missing.push('复现：须写错走法仍在或已不在');
  }
  return missing;
}

function checkCloseLoop(src) {
  const missing = [];
  const concl = labelLine(src, '自证结论：') + labelLine(src, '能不能真正解决：');
  const last = labelLine(src, '最后写入：');
  const undone = labelLine(src, '未开完：');
  const ship = labelLine(src, '发版：');
  if (/未达终点|消不掉/.test(concl)) {
    if (!/未开完：/.test(src) || !/(content|api)\//.test(undone)) {
      missing.push('未达终点须「未开完：」点名还没改的最后写入');
    }
    if (!/发版：不准/.test(src)) {
      missing.push('未达终点须「发版：不准」');
    }
  }
  const conclOnly = labelLine(src, '自证结论：');
  if (/能消/.test(conclOnly) && !/未达终点|消不掉/.test(conclOnly)) {
    if (/未改|待开工/.test(last)) {
      missing.push('能消时最后写入不得仍标未改');
    }
    if (/发版：不准/.test(src) || !/发版：准/.test(src)) {
      missing.push('能消须「发版：准」');
    }
  }
  return missing;
}

function checkShelveClaim(src) {
  const missing = [];
  if (/不落地/.test(src) && /金路径：/.test(src) && !/本轮不消/.test(src)) {
    missing.push('不落地的刀须在金路径写「本轮不消」（规范 §4.2-615）');
  }
  return missing;
}

function checkKnifeFirst(src) {
  const missing = [];
  const hear = labelLine(src, '听见：');
  const want = labelLine(src, '要点：');
  const last = labelLine(src, '最后写入：');
  if (!hear || !/extra\.|engine|heard|plugTid|jsTid|\d{2,}/.test(hear)) {
    missing.push('听见：须写出正在响的 id（extra.engine/plugTid/heard）');
  }
  if (!want || !/extra\.|want|jsTid|要点|\d{2,}/.test(want)) {
    missing.push('要点：须写出刚点的 id（extra.want/jsTid）');
  }
  if (!last) {
    missing.push('最后写入：未写谁写引擎 id');
  } else {
    const why = stepWalked(last);
    if (why) missing.push('最后写入：' + why);
    if (
      /accept\(|noteFlushMiss|reason\s*=/.test(last) &&
      !/loadCut|armNative|playWork|_nativeTrackId|seekToTrack/.test(last)
    ) {
      missing.push('最后写入不得只点记账行');
    }
  }
  return missing;
}

function ticksOn(line) {
  const ticks = [];
  const tre = /`([^`]{6,160})`/g;
  let tm;
  while ((tm = tre.exec(String(line || '')))) {
    if (
      !/^(?:content|api|includes)\//.test(tm[1]) &&
      !/\.(?:js|cjs|php)$/.test(tm[1])
    ) {
      ticks.push(tm[1]);
    }
  }
  return ticks;
}

function citesOn(line) {
  const out = [];
  const re = /((?:content|api|includes)\/[\w./-]+\.(?:js|cjs)):(\d+)/g;
  let m;
  while ((m = re.exec(String(line || '')))) {
    out.push({ file: m[1], n: Number(m[2]) });
  }
  return out;
}

function stepWalked(line) {
  const cites = citesOn(line);
  const ticks = ticksOn(line);
  if (!cites.length) return '缺路径:行号';
  if (!ticks.length) return '缺反引号原文';
  for (let i = 0; i < cites.length; i++) {
    const c = cites[i];
    const hit = ticks.some(function (t) {
      return citeNearProduct(c.file + ':' + c.n + ' `' + t + '`').ok;
    });
    if (!hit) return c.file + ':' + c.n + ' 附近无原文';
  }
  return '';
}

function checkArgueWalk(src) {
  const missing = [];
  if (!/自证：/.test(src)) {
    missing.push('自证：未写');
    return missing;
  }
  ['错走法：', '对的走法：', '证伪：'].forEach(function (lb) {
    const ln = labelLine(src, lb);
    if (!ln) {
      missing.push(lb + '未走');
      return;
    }
    const why = stepWalked(ln);
    if (why) missing.push(lb + why);
  });
  const falsify = labelLine(src, '证伪：');
  const files = {};
  citesOn(falsify).forEach(function (c) {
    files[c.file] = 1;
  });
  if (Object.keys(files).length < 2) {
    missing.push('证伪须两个不同文件');
  }
  const toLn = labelLine(src, '改完从→到：');
  if (!toLn || !/(→|从)/.test(toLn)) {
    missing.push('改完从→到未走');
  }
  if (!/自证结论：\s*(能消|消不掉|未达终点)/.test(src)) {
    missing.push('自证结论须能消或消不掉或未达终点');
  }
  const concl = labelLine(src, '自证结论：');
  const wrong = labelLine(src, '错走法：');
  if (/能消/.test(concl) && /未改|待开工/.test(wrong + concl)) {
    missing.push('自证结论写能消但错走法仍未改');
  }
  if (/消不掉|未达终点/.test(concl) && !/未改|待开工|须刀/.test(wrong + concl)) {
    missing.push('未达终点须写出还没改的入口');
  }
  return missing;
}

function checkWriteLeak(md) {
  const fails = [];
  const src = String(md || '');
  const ver = planDocVer(src);
  const ahead = extractSection(src, /回归先扫/) || '';
  if (ahead.length > 2800) {
    fails.push('回归先扫禁止贴 run.cjs 全表（规范 §4.2-610）');
  }
  if (/闸绿.{0,24}根因|根因.{0,24}(过闸|--check\s*绿|闸绿)/.test(src)) {
    fails.push('禁止把闸绿写成根因已确认（规范 §4.2-610）');
  }
  const baseM = src.match(/预修改基线 HEAD[^\n]*?([0-9a-f]{7,40})/i);
  const afterM = src.match(/预修改后 SHA：`([0-9a-f]{7,40})`/);
  if (baseM && afterM && baseM[1] === afterM[1]) {
    fails.push('预修改后 SHA 不得与基线同一哈希（规范 §4.2-610）');
  }
  if (needsCloseLoop(ver)) {
    const c = labelLine(src, '自证结论：');
    if (/未达终点|消不掉/.test(c) && /发版：准/.test(src) && !/发版：不准/.test(src)) {
      fails.push('未达终点还写发版：准（规范 §4.2-613）');
    }
  }
  if (needsShipState(ver)) {
    checkShelveClaim(src).forEach(function (m) {
      fails.push(m);
    });
  }
  if (needsNineTenthsCite(ver) || needsLeakOnlyCheck(ver)) {
    const cutPlan = /waitHit|loadCut|点作品|playWork/.test(src);
    ['无飞：', '空引擎：', '第二入口：'].forEach(function (lb) {
      const ln = labelLine(src, lb);
      if (!ln) return;
      if (/本条无/.test(ln)) {
        if (cutPlan && lb !== '第二入口：') {
          fails.push(lb + '不得空话本条无（规范 §4.2-610）');
        }
        return;
      }
      const near = citeNearProduct(ln);
      if (!near.ok) {
        fails.push('三问原文幻觉：' + lb + near.why + '（规范 §4.2-610）');
      }
    });
    const entryLn = labelLine(src, '第二入口：');
    const entryFile = (entryLn.match(/((?:content|api|includes)\/[\w./-]+\.(?:js|cjs))/) || [])[1];
    if (entryFile && !/本条无/.test(entryLn)) {
      const suiteHit = (src.match(/regression\/local\/[\w.-]+\.cjs/g) || []).some(function (rel) {
        const fs = require('fs');
        const path = require('path');
        const abs = path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep));
        return fs.existsSync(abs) && fs.readFileSync(abs, 'utf8').indexOf(entryFile.replace(/^.*\//, '')) >= 0;
      });
      if (!suiteHit) {
        fails.push('套件未读第二入口 ' + entryFile + '（规范 §4.2-610）');
      }
    }
    const sol = labelLine(src, '能不能真正解决：');
    if (/已修好/.test(sol) && /未达终点|消不掉/.test(src)) {
      fails.push('未达终点时禁止同一句已修好（规范 §4.2-610）');
    }
  }
  const listLine = src.match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
  if (listLine) {
    const listed = require('./tenonrail-plan-cut-guard.cjs').parseProductList(src);
    if (!listed.length && listLine[1].indexOf('无（纯闸刀）') < 0) {
      fails.push('本刀产品文件清单：同一行须写裸路径，或写无（纯闸刀）');
    }
  }
  if (needsTwentyOneA(ver)) {
    try {
      require('./tenonrail-plan-audio-best.cjs').checkPerKnife(src, fails);
    } catch (eBest) { /* 夹具可无 */ }
    if (/回滚：/.test(src) && !/演练结果/.test(src)) {
      fails.push('回滚须「演练结果」列（规范 §4.2-688）');
    }
    if (!/跨窗认领/.test(src)) {
      fails.push('须「跨窗认领」表或写跨窗认领：不适用（规范 §4.2-689）');
    }
  }
  if (needsTwentyOneB(ver)) {
    if (/未演练/.test(src) && !/开工前须真演/.test(src)) {
      fails.push('写了未演练须写开工前须真演（规范 §4.2-688）');
    }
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
  checkRollbackDrilled(src, fails);
  if (needsTwentyOneD(ver)) {
    if (!/真演回滚：/.test(src)) {
      fails.push('文首须真演回滚：三态之一（规范 §4.2-693）');
    } else if (!/真演回滚：[^\n]*(通过（回读锚|不适用（纯闸刀）|未演练（未开刀）)/.test(src)) {
      fails.push('真演回滚：须写通过（回读锚或不适用（纯闸刀）或未演练（未开刀）（规范 §4.2-693）');
    }
  }
  return fails;
}

function checkPlanLeakOnly(md) {
  const src = String(md || '');
  const repairLane = require('./tenonrail-plan-repair-lane.cjs');
  if (repairLane.isRepairKind(src)) {
    if (!/写作成稿：齐/.test(src)) {
      return ['维修稿须「写作成稿：齐」后再过闸（测试器只起骨架，续填走写稿机 --fill/--deliver）'];
    }
    const sub = repairLane.checkRepairSubstance(src);
    return sub.length ? sub : [];
  }
  const draft = checkWriteDraft(src);
  if (!/写作成稿：齐/.test(src) || !draft.ok) {
    return [
      '写作成稿未齐。先 node scripts/tenonrail-plan-gate.cjs --draft 本方案，按现网函数写完并写「写作成稿：齐」后再 --check。禁止用 --check 红项当提纲（规范 §4.2-610）'
    ];
  }
  const fails = checkWriteLeak(src);
  try {
    require('./tenonrail-plan-cite-verify.cjs').checkCiteVerify(src).forEach(function (f) {
      fails.push(f);
    });
  } catch (e) { /* 夹具可无 */ }
  try {
    require('./tenonrail-plan-live.cjs').checkWeld(src).forEach(function (f) {
      fails.push(f);
    });
    require('./tenonrail-plan-live.cjs').checkGodRoom(src).forEach(function (f) {
      fails.push(f);
    });
  } catch (e2) { /* */ }
  try {
    const sk = require('./tenonrail-plan-suite-keep.cjs');
    sk.checkSuiteKeep(src).forEach(function (f) { fails.push(f); });
    sk.checkOldSuiteClean().forEach(function (f) { fails.push(f); });
    sk.checkOldSuiteHash().forEach(function (f) { fails.push(f); });
    sk.checkPlanOldCouple().forEach(function (f) { fails.push(f); });
    sk.checkPlanOldConflict(src).forEach(function (f) { fails.push(f); });
  } catch (e3) { /* */ }
  try {
    require('./tenonrail-claim-verify.cjs').checkPlan(src, require('path').join(__dirname, '..', '..')).forEach(function (f) {
      fails.push(f);
    });
  } catch (e4) {
    fails.push('承袭复核判据没跑成（tenonrail-claim-verify 缺席或 require 失败）：' + String(e4.message || e4).slice(0, 80));
  }
  return fails;
}

function checkWriteShell(md) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsWriteShell(ver)) return fails;
  const src = String(md || '');
  const repairLane = require('./tenonrail-plan-repair-lane.cjs');
  if (repairLane.isRepairKind(src)) {
    return repairLane.checkRepairSubstance(src);
  }
  if (needsLeakOnlyCheck(ver)) return checkPlanLeakOnly(md);
  const ahead = extractSection(src, /回归先扫/) || '';
  if (ahead.length > 2800) {
    fails.push(
      '回归先扫禁止把 run.cjs 全表贴进方案；只写「邻居套件须仍绿」点名（规范 §4.2-601）'
    );
  }
  if (unopened(src)) {
    const ship = extractSection(src, /发版前全面检查/) || '';
    const n = (ship.match(PRE_SHIP_SLOGAN) || []).length;
    if (n >= 6) {
      fails.push(
        '未开刀禁止把发版终检口号段当正文；空壳该格只写开刀后打开哪些文件（规范 §4.2-601）'
      );
    }
  }
  if (needsPreGate(ver)) {
    if (/闸绿.{0,24}根因|根因.{0,24}(过闸|--check\s*绿|闸绿)/.test(src)) {
      fails.push('禁止把闸绿写成根因已确认（规范 §4.2-602）');
    }
    if (/维修|排障/.test(src)) {
      if (!/根因确认：/.test(src)) {
        fails.push(
          '维修/排障须「根因确认：」三列（现象 / extra / 改完从→到）；闸只核表在不在（规范 §4.2-602）'
        );
      } else {
        const i = src.indexOf('根因确认：');
        const zone = src.slice(i, i + 1200);
        if (!/现象/.test(zone) || !/extra/.test(zone) || !/(改完|从.{0,40}到|→)/.test(zone)) {
          fails.push(
            '根因确认须三列现象、extra、改完从→到；闸不审对错（规范 §4.2-602）'
          );
        }
      }
    }
    if (needsOrigin(ver) && /维修|排障/.test(src)) {
      if (!/来源：/.test(src) || !/一直有|修过没修好|修坏|探针误报|未分桶|不是故障/.test(src)) {
        fails.push(
          '维修须「来源：」一直有没发现 / 修过没修好 / 修坏 / 探针误报（规范 §4.2-603）'
        );
      }
      if (!/对照主流音频APP：/.test(src) || !/行业最优解：/.test(src) || !/选用：/.test(src)) {
        fails.push(
          '维修须对照主流音频APP：与行业最优解：并写选用：（规范 §4.2-603）'
        );
      }
    }
  }
  checkSlowLayer(src).forEach(function (f) {
    fails.push(f);
  });
  if (needsLedgerSep(ver)) {
    const LEDGER = /flush-nat-miss|tid-mis|ui-miss|paint-empty|noteFlushMiss|accept\(|reason\s*=/;
    const SEEN = /声须停|配新题字|旧歌声|字幕空到对齐|出声|推包/;
    const gold = src.match(/金路径：[^\n]+/);
    if (
      gold &&
      LEDGER.test(gold[0]) &&
      SEEN.test(gold[0]) &&
      !/本刀不改/.test(gold[0])
    ) {
      fails.push(
        '金路径不得把记账探针与主人看见的现象写在同一句且无「本刀不改」（规范 §4.2-604）'
      );
    }
    if (
      /extra\.\w+|lastAuth\.|hasPaint/.test(src) &&
      (!/写入：/.test(src) || !/类型：/.test(src))
    ) {
      fails.push(
        '读 extra.* / lastAuth / hasPaint 须写写入：路径与类型：（规范 §4.2-604）'
      );
    }
    const baseM = src.match(/预修改基线 HEAD[^\n]*?([0-9a-f]{7,40})/i);
    const afterM = src.match(/预修改后 SHA：`([0-9a-f]{7,40})`/);
    if (baseM && afterM && baseM[1] === afterM[1]) {
      fails.push(
        '预修改后 SHA 不得与预修改基线 HEAD 同一哈希（规范 §4.2-604）'
      );
    }
    const keepSec = extractSection(src, /覆盖已有优化/) || '';
    if (
      /被覆盖/.test(keepSec) &&
      /只收紧/.test(keepSec) &&
      !/补充/.test(keepSec)
    ) {
      fails.push(
        '改同一函数不同行须写补充，禁止把记账门写成覆盖（规范 §4.2-604）'
      );
    }
    if (
      needsAcceptKind(ver) &&
      /维修|排障/.test(src) &&
      /验收表/.test(src) &&
      LEDGER.test(src) &&
      !/探针从有到无/.test(src)
    ) {
      fails.push(
        '维修验收表记账刀须标明探针从有到无（规范 §4.2-604）'
      );
    }
  }
  if (needsFlagWindow(ver) && /维修|排障/.test(src)) {
    if (/清零点/.test(src) && /abort/.test(src) && !/成功不复位/.test(src)) {
      fails.push(
        '失败标志有清零点时须写成功路径会不会清：成功不复位（规范 §4.2-604）'
      );
    }
    if (
      /hides\.join\(','\)/.test(src) &&
      /\/[^/\n]*\|/.test(src) &&
      !/词边界|同前缀/.test(src)
    ) {
      fails.push(
        '逗号串配正则须写词边界或当前无同前缀（规范 §4.2-604）'
      );
    }
  }
  if (needsReviewExcerpt(ver)) {
    const excerpt = extractSection(src, /审读摘录/) || '';
    if (!excerpt || !/按函数不按文件/.test(excerpt) || !/禁止全文/.test(excerpt)) {
      fails.push(
        '文档≥14t 须独立节「审读摘录」：按函数不按文件、禁止全文（规范 §4.2-569）'
      );
    } else {
      const n = (excerpt.match(/函数签名：/g) || []).length;
      if (n < 2) {
        fails.push(
          '审读摘录须至少两条「函数签名：」（规范 §4.2-569）'
        );
      }
    }
  }
  if (needsNineTenths(ver) && /维修|排障/.test(src)) {
    if (!/过闸前完善：/.test(src)) {
      fails.push(
        '维修须「过闸前完善：」；闸只核三问标签在，不审刀心（规范 §4.2-608）'
      );
    } else {
      if (!/无飞：/.test(src) || !/空引擎：/.test(src) || !/第二入口：/.test(src)) {
        fails.push(
          '过闸前完善须「无飞：」「空引擎：」「第二入口：」或该条写「本条无」（规范 §4.2-608）'
        );
      }
    }
    const claims = extractSection(src, /已拍板/) || '';
    const goldLine = (src.match(/金路径：[^\n]+/) || [''])[0];
    if (/动态/.test(claims) && !/动态/.test(goldLine)) {
      fails.push(
        '已拍板含动态时金路径须写出动态点作品（规范 §4.2-608）'
      );
    }
    if (
      /第二首|卡住/.test(claims) &&
      !/第二首|动态列表|动态详情/.test(goldLine)
    ) {
      fails.push(
        '已拍板含第二首/卡住时金路径须写出第二首或动态详情/列表（规范 §4.2-608）'
      );
    }
    if (
      /动态|第二首|卡住/.test(claims) &&
      /鉴权假死：本轮不涉及/.test(src) &&
      !/鉴权假死本条无/.test(src)
    ) {
      fails.push(
        '已拍板含动态/卡住时禁止链索引把鉴权假死写成不涉及，除非写「鉴权假死本条无」（规范 §4.2-608）'
      );
    }
    if (needsNineTenthsCite(ver)) {
      const cutPlan = /waitHit|loadCut|点作品|playWork/.test(src);
      ['无飞：', '空引擎：', '第二入口：'].forEach(function (lb) {
        const ln = labelLine(src, lb);
        if (!ln) return;
        if (/本条无/.test(ln)) {
          if (cutPlan && lb !== '第二入口：') {
            fails.push(
              lb + '在点作品/切曲方案不得只写本条无，须路径:行号+现网原文（规范 §4.2-609）'
            );
          }
          return;
        }
        const near = citeNearProduct(ln);
        if (!near.ok) {
          fails.push(
            '过闸前完善' + lb + '须现网路径:行号加反引号且落在该行附近（' + near.why + '）（规范 §4.2-609）'
          );
        }
      });
      if (!/能不能真正解决：/.test(src)) {
        fails.push(
          '维修须「能不能真正解决：」并写未达终点或能消或消不掉（规范 §4.2-609）'
        );
      } else {
        const sol = labelLine(src, '能不能真正解决：');
        if (!/未达终点|能消|消不掉/.test(sol + src.slice(src.indexOf('能不能真正解决：'), src.indexOf('能不能真正解决：') + 400))) {
          fails.push(
            '能不能真正解决须写未达终点或能消或消不掉（规范 §4.2-609）'
          );
        }
        if (/已修好/.test(sol) && /未达终点|消不掉/.test(src)) {
          fails.push(
            '写了未达终点或消不掉时禁止同一句报已修好（规范 §4.2-609）'
          );
        }
      }
      const entryLn = labelLine(src, '第二入口：');
      const entryFile = (entryLn.match(/((?:content|api|includes)\/[\w./-]+\.(?:js|cjs))/) || [])[1];
      if (entryFile && !/本条无/.test(entryLn)) {
        const suiteHit = (src.match(/regression\/local\/[\w.-]+\.cjs/g) || []).some(function (rel) {
          const fs = require('fs');
          const path = require('path');
          const abs = path.join(__dirname, '..', '..', rel.replace(/\//g, path.sep));
          return fs.existsSync(abs) && fs.readFileSync(abs, 'utf8').indexOf(entryFile.replace(/^.*\//, '')) >= 0;
        });
        if (!suiteHit) {
          fails.push(
            '第二入口文件须被点名套件读到（' + entryFile + '）（规范 §4.2-609）'
          );
        }
      }
    }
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
  {
    const block=(n,what)=>['块 '+n+'（拍板 '+n+'）：`content/js/example'+n+'.js`。原文：','','```','example('+n+');','```','','换成：','','```',what,'```',''].join('\n');
  const pair='## 落刀正文\n\n'+block(1,'【待填】')+'\n'+block(2,'【待填】');
    const pending = checkWriteHeart(pair);
    pass('子稿保留两个待填原因且交付仍红', pending.filter(p=>p.endsWith('：【待填】')).length===2);
    const mixed = checkWriteHeart(pair.replace('【待填】','example(1);'));
    pass('待填混入相同替换或没有代码块仍为正文错误',
      mixed.includes('落刀正文可拆步或精确实现 diff') && !mixed.some(p=>p.endsWith('：【待填】'))
      && checkWriteHeart('## 落刀正文\n').includes('落刀正文可拆步或精确实现 diff'));
  }
  const blob = new Array(400).join('release-channel,');
  pass(
    '14l 全表回归先扫红',
    checkWriteShell(
      '文档版本：2026-10-14l\n状态：未开刀\n## 回归先扫\n' + blob + '\n## 活路\n'
    ).some(function (f) {
      return /run\.cjs 全表/.test(f);
    })
  );
  pass(
    '14k 不追溯',
    checkWriteShell('文档版本：2026-10-14k\n状态：未开刀\n## 回归先扫\n' + blob).length === 0
  );
  const slogans =
    '认错主人 同一条链 半截成功 闸绿当完工 nativePlayerEnter overlayLive 病毒库 持续成长';
  pass(
    '14l 未开刀终检口号红',
    checkWriteShell(
      '文档版本：2026-10-14l\n状态：未开刀\n## 发版前全面检查\n' + slogans + '\n## 活路\n'
    ).some(function (f) {
      return /终检口号/.test(f);
    })
  );
  pass(
    '14m 闸绿当根因红',
    checkWriteShell(
      '文档版本：2026-10-14m\n状态：未开刀\n## 论证\n根因已过闸确认。\n## 活路\n'
    ).some(function (f) {
      return /闸绿写成根因/.test(f);
    })
  );
  pass(
    '14m 维修无根因确认红',
    checkWriteShell(
      '文档版本：2026-10-14m\n状态：未开刀\n维修实施方案\n## 论证\n可修。\n## 活路\n'
    ).some(function (f) {
      return /根因确认/.test(f);
    })
  );
  pass(
    '14m 维修三列绿',
    checkWriteShell(
      '文档版本：2026-10-14m\n状态：未开刀\n维修\n## 论证\n根因确认：现象 extra.aheadHit=0 改完从 0 到 >0\n## 活路\n'
    ).length === 0
  );
  pass(
    '14l 不追溯 602',
    checkWriteShell('文档版本：2026-10-14l\n状态：未开刀\n维修实施方案\n## 论证\n可修。').every(
      function (f) {
        return !/§4\.2-602/.test(f);
      }
    )
  );
  pass(
    '14n 维修无来源红',
    checkWriteShell(
      '文档版本：2026-10-14n\n状态：未开刀\n维修\n## 论证\n根因确认：现象 extra.a=0 改完从 0 到 1\n## 活路\n'
    ).some(function (f) {
      return /来源：/.test(f);
    })
  );
  pass(
    '14n 来源与选用绿',
    checkWriteShell(
      '文档版本：2026-10-14n\n状态：未开刀\n维修\n## 论证\n根因确认：现象 extra.a=0 改完从 0 到 1\n来源：修过没修好\n对照主流音频APP：当前屏优先\n行业最优解：先画缓存\n选用：主流音频APP\n## 活路\n'
    ).length === 0
  );
  pass(
    '14m 不追溯 603',
    checkWriteShell(
      '文档版本：2026-10-14m\n状态：未开刀\n维修\n## 论证\n根因确认：现象 extra.aheadHit=0 改完从 0 到 >0\n## 活路\n'
    ).every(function (f) {
      return !/§4\.2-603/.test(f);
    })
  );
  pass(
    '14o 金路径记账混现象红',
    checkWriteShell(
      '文档版本：2026-10-14o\n状态：未开刀\n维修\n金路径：②鉴权超时后声须停、字幕空到对齐，不得旧歌声配新题字 flush-nat-miss\n## 论证\n根因确认：现象 extra.a=0 改完从 0 到 1\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n## 活路\n'
    ).some(function (f) {
      return /§4\.2-604/.test(f);
    })
  );
  pass(
    '14n 不追溯 604',
    checkWriteShell(
      '文档版本：2026-10-14n\n状态：未开刀\n维修\n金路径：不得旧歌声配新题字 flush-nat-miss\n## 论证\n根因确认：现象 extra.a=0 改完从 0 到 1\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n## 活路\n'
    ).every(function (f) {
      return !/§4\.2-604/.test(f);
    })
  );
  const base14p =
    '状态：未开刀\n维修\n## 论证\n根因确认：现象 extra.a=0 改完从 0 到 1\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n## 活路\n';
  pass(
    '14p 记账词族混看见词无本刀不改红',
    checkWriteShell(
      '文档版本：2026-10-14p\n' + base14p + '金路径：②出声 tid-mis\n'
    ).some(function (f) {
      return /§4\.2-604/.test(f);
    })
  );
  pass(
    '14p extra.字段无写入红',
    checkWriteShell(
      '文档版本：2026-10-14p\n' + base14p + '金路径：①连点\n精确实现 extra.fooBar\n'
    ).some(function (f) {
      return /写入：/.test(f);
    })
  );
  pass(
    '14r 验收表无探针从有到无红',
    checkWriteShell(
      '文档版本：2026-10-14r\n' +
        base14p +
        '金路径：①连点\n## 验收表\n| 1 | flush-nat-miss |\n'
    ).some(function (f) {
      return /探针从有到无/.test(f);
    })
  );
  pass(
    '14q 不追溯验收种类',
    checkWriteShell(
      '文档版本：2026-10-14q\n' +
        base14p +
        '金路径：①连点\n## 验收表\n| 1 | flush-nat-miss |\n'
    ).every(function (f) {
      return !/探针从有到无/.test(f);
    })
  );
  pass(
    '14t 无审读摘录红',
    checkWriteShell(
      '文档版本：2026-10-14t\n' +
        base14p +
        '金路径：①连点\n写入：x\n类型：int\n## 验收表\n探针从有到无\n'
    ).some(function (f) {
      return /审读摘录/.test(f);
    })
  );
  pass(
    '14u 清零点无成功不复位红',
    checkWriteShell(
      '文档版本：2026-10-14u\n' +
        base14p +
        '金路径：①连点\n写入：x\n类型：int\n## 验收表\n探针从有到无\n## 审读摘录\n按函数不按文件。禁止全文。\n函数签名：a\n函数签名：b\n清零点 abort=0\n'
    ).some(function (f) {
      return /成功不复位/.test(f);
    })
  );
  pass(
    '14t 不追溯成功不复位',
    checkWriteShell(
      '文档版本：2026-10-14t\n' +
        base14p +
        '金路径：①连点\n写入：x\n类型：int\n## 验收表\n探针从有到无\n## 审读摘录\n按函数不按文件。禁止全文。\n函数签名：a\n函数签名：b\n清零点 abort=0\n'
    ).every(function (f) {
      return !/成功不复位/.test(f);
    })
  );
  pass(
    '14s 不追溯审读摘录',
    checkWriteShell(
      '文档版本：2026-10-14s\n' +
        base14p +
        '金路径：①连点\n写入：x\n类型：int\n## 验收表\n探针从有到无\n'
    ).every(function (f) {
      return !/审读摘录/.test(f);
    })
  );
  pass(
    '15b 过闸前完善缺标签红',
    checkWriteShell(
      '文档版本：2026-10-15b\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n'
    ).some(function (f) {
      return /过闸前完善/.test(f);
    })
  );
  pass(
    '15 不追溯过闸前完善',
    checkWriteShell(
      '文档版本：2026-10-15\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n'
    ).every(function (f) {
      return !/过闸前完善/.test(f);
    })
  );
  const base15 =
    '状态：未开刀\n维修实施方案\nwaitHit loadCut\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n金路径：①\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n';
  pass(
    '15c 切曲三问本条无红',
    checkWriteShell('文档版本：2026-10-15c\n' + base15).some(function (f) {
      return /§4\.2-609/.test(f);
    })
  );
  pass(
    '15b 不追溯 609',
    checkWriteShell('文档版本：2026-10-15b\n' + base15).every(function (f) {
      return !/§4\.2-609/.test(f);
    })
  );
  pass(
    '15d 缺写作成稿红一条',
    checkWriteShell(
      '文档版本：2026-10-15d\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n## 函数推演\n## 活路\n'
    ).some(function (f) {
      return /写作成稿未齐/.test(f);
    }) &&
      checkWriteShell(
        '文档版本：2026-10-15d\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n'
      ).filter(function (f) {
        return /过闸前完善须/.test(f);
      }).length === 0
  );
  pass(
    '15c 不追溯写作成稿',
    checkWriteShell(
      '文档版本：2026-10-15c\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n'
    ).every(function (f) {
      return !/写作成稿未齐/.test(f);
    })
  );
  pass(
    '15e --draft 无自证未齐且 --check 不因自证红',
    checkWriteDraft(
      '文档版本：2026-10-15e\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n## 函数推演\n## 活路\n'
    ).ok === false &&
      checkWriteShell(
        '文档版本：2026-10-15d\n写作成稿：齐\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n## 函数推演\n## 活路\n'
      ).every(function (f) {
        return !/自证五步/.test(f);
      })
  );
  const slowBad =
    '文档版本：2026-10-18a\n状态：未开刀\n维修实施方案\n出声慢 player-start.work reason=slow\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n自证结论：能消\n';
  const slowOk =
    slowBad +
    'authMs prepMs seekHit\n对照提示不是根因\nresolveTrackUrl\n禁止藏慢\n自证结论：未达终点 authMs→近 0 刀 K\n';
  pass(
    '18a 出声慢缺拆层红',
    checkSlowLayer(slowBad).some(function (f) {
      return /authMs/.test(f) || /§4\.2-645/.test(f);
    })
  );
  pass(
    '18a 出声慢齐则绿',
    checkSlowLayer(slowOk).length === 0
  );
  pass(
    '17q 不追溯 645',
    checkSlowLayer(slowBad.replace('2026-10-18a', '2026-10-17q')).length === 0
  );
  pass(
    '15e 自证无路径算未走完',
    checkWriteDraft(
      '文档版本：2026-10-15e\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n自证：\n错走法：口头\n对的走法：口头\n证伪：口头\n改完从→到：从 0 到 1\n自证结论：未达终点 须刀 E\n## 函数推演\n## 活路\n'
    ).missing.some(function (m) {
      return /缺路径/.test(m);
    })
  );
  pass(
    '15f 无听见未走完刀心第一问',
    checkWriteDraft(
      '文档版本：2026-10-15f\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n自证：\n错走法：口头\n对的走法：口头\n证伪：口头\n改完从→到：从 0 到 1\n自证结论：未达终点 须刀 E\n## 函数推演\n## 活路\n'
    ).missing.some(function (m) {
      return /听见/.test(m);
    })
  );
  pass(
    '15g 未达终点无发版不准未走完',
    checkWriteDraft(
      '文档版本：2026-10-15g\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n自证：\n听见：extra.engine=1\n要点：extra.want=2\n最后写入：口头未改\n错走法：口头\n对的走法：口头\n证伪：口头\n改完从→到：从 0 到 1\n自证结论：未达终点 须刀 E\n## 函数推演\n## 活路\n'
    ).missing.some(function (m) {
      return /发版：不准/.test(m);
    })
  );
  pass(
    '15h 无复现套件未走完',
    checkWriteDraft(
      '文档版本：2026-10-15h\n状态：未开刀\n维修实施方案\n## 论证\n根因确认：\n| 现象 | extra | 改完从→到 |\n来源：修过没修好\n对照主流音频APP：x\n行业最优解：y\n选用：主流音频APP\n过闸前完善：\n无飞：本条无\n空引擎：本条无\n第二入口：本条无\n能不能真正解决：未达终点\n自证：\n听见：extra.engine=1\n要点：extra.want=2\n最后写入：口头未改\n错走法：口头\n对的走法：口头\n证伪：口头\n改完从→到：从 0 到 1\n自证结论：未达终点 须刀 E\n发版：不准\n未开完：content/js/a.js\n## 函数推演\n## 活路\n'
    ).missing.some(function (m) {
      return /复现/.test(m);
    })
  );
  pass(
    '15j 不落地无本轮不消红',
    checkShelveClaim(
      '金路径：偶发字幕不滚动。刀 D 不落地。'
    ).some(function (m) {
      return /本轮不消/.test(m);
    })
  );
  pass(
    '15i 不追溯本轮不消',
    checkWriteLeak(
      '文档版本：2026-10-15i\n金路径：偶发字幕不滚动。刀 D 不落地。'
    ).every(function (f) {
      return !/本轮不消/.test(f);
    })
  );
  pass(
    '21a 回滚无演练结果红',
    checkWriteLeak(
      '文档版本：2026-10-21a\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n'
    ).some(function (f) {
      return /688/.test(f);
    })
  );
  pass(
    '21a 无跨窗认领红',
    checkWriteLeak(
      '文档版本：2026-10-21a\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：未演练\n'
    ).some(function (f) {
      return /689/.test(f);
    })
  );
  pass(
    '21 无字母不追溯演练列',
    checkWriteLeak(
      '文档版本：2026-10-21\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n'
    ).every(function (f) {
      return !/688/.test(f) && !/689/.test(f);
    })
  );
  pass(
    '21b 未演练无开工前须真演红',
    checkWriteLeak(
      '文档版本：2026-10-21b\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：未演练\n跨窗认领：不适用\n'
    ).some(function (f) {
      return /开工前须真演/.test(f);
    })
  );
  pass(
    '21b 从有到无无分母红',
    checkWriteLeak(
      '文档版本：2026-10-21b\n写作成稿：齐\n回滚：x\n演练结果：未演练\n开工前须真演\n跨窗认领：不适用\n从有到无\n'
    ).some(function (f) {
      return /690/.test(f);
    })
  );
  pass(
    '21b 探针合同 key 无赋值原文红',
    checkWriteLeak(
      '文档版本：2026-10-21b\n写作成稿：齐\n回滚：x\n演练结果：未演练\n开工前须真演\n跨窗认领：不适用\n## 探针合同\n| probe | 失败判据 | key |\n| home.recommend | reason foo.js:107 | p1 |\n'
    ).some(function (f) {
      return /691/.test(f);
    })
  );
  pass(
    '21c 产品回滚未真演红',
    checkWriteLeak(
      '文档版本：2026-10-21c\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：未演练（未开刀）\n开工前须真演\n跨窗认领：不适用\n本刀产品文件清单：content/js/tenonrailFetchLane.js\n'
    ).some(function (f) {
      return /692/.test(f);
    })
  );
  pass(
    '21c 真演通过绿',
    checkWriteLeak(
      '文档版本：2026-10-21c\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：通过（回读锚 `a.js:1` `x`）\n跨窗认领：不适用\n本刀产品文件清单：content/js/tenonrailFetchLane.js\n不得停在「未演练（未开刀）」\n'
    ).every(function (f) {
      return !/692/.test(f);
    })
  );
  pass(
    '21d 文首无真演回滚红',
    checkWriteLeak(
      '文档版本：2026-10-21d\n写作成稿：齐\n回滚：不适用\n演练结果：不适用\n跨窗认领：不适用\n本刀产品文件清单：无（纯闸刀）\n'
    ).some(function (f) {
      return /693/.test(f);
    })
  );
  pass(
    '21d 文首真演回滚绿',
    checkWriteLeak(
      '文档版本：2026-10-21d\n写作成稿：齐\n真演回滚：通过（回读锚 `a.js:1` `x`）\n回滚：git checkout HEAD -- a.js\n演练结果：通过（回读锚 `a.js:1` `x`）\n跨窗认领：不适用\n本刀产品文件清单：无（纯闸刀）\n'
    ).every(function (f) {
      return !/693/.test(f);
    })
  );
  pass(
    '21c 不追溯汇报标签',
    checkWriteLeak(
      '文档版本：2026-10-21c\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：通过（回读锚 `a.js:1` `x`）\n跨窗认领：不适用\n本刀产品文件清单：content/js/tenonrailFetchLane.js\n'
    ).every(function (f) {
      return !/693/.test(f);
    })
  );
  pass(
    '18i 快稿空刀心不得齐',
    checkWriteDraft(
      '文档版本：2026-11-18i\n快稿：小改\n状态：未开刀\n## 活路\n## 逻辑链\n## 落刀正文\n本刀产品文件清单：待填\n'
    ).ok === false
      && checkWriteDraft(
        '文档版本：2026-11-18i\n快稿：小改\n状态：未开刀\n## 活路\n## 逻辑链\n## 落刀正文\n本刀产品文件清单：待填\n'
      ).missing.some(function (m) { return /可拆的落刀正文|落刀正文可拆步/.test(m); })
  );
  pass(
    '18i 非快稿旧档不收紧',
    checkWriteDraft(
      '文档版本：2026-11-18\n状态：未开刀\n## 活路\n'
    ).ok === true
  );
  pass(
    '21b 不追溯真演过闸',
    checkWriteLeak(
      '文档版本：2026-10-21b\n写作成稿：齐\n回滚：git checkout HEAD -- a.js\n演练结果：未演练（未开刀）\n开工前须真演\n跨窗认领：不适用\n本刀产品文件清单：content/js/tenonrailFetchLane.js\n'
    ).every(function (f) {
      return !/692/.test(f);
    })
  );
  for (const lane of ['快稿：小改','快稿：发版阻断','体裁：子稿']) {
    const draft=checkWriteDraft('文档版本：2026-12-15\n'+lane+'\n## 已拍板\n| 1 | 整页从距顶部30%同步淡入上升 |\n');
    pass(lane+' 缺原话对照均不得写完',!draft.ok && draft.intent?.checked && draft.missing.some(m=>m.includes('原话对照')));
  }
  return { ok: ok, lines: lines };
}

module.exports = {
  needsWriteShell: needsWriteShell,
  needsPreGate: needsPreGate,
  needsOrigin: needsOrigin,
  needsLedgerSep: needsLedgerSep,
  needsAcceptKind: needsAcceptKind,
  needsFlagWindow: needsFlagWindow,
  needsReviewExcerpt: needsReviewExcerpt,
  needsNineTenths: needsNineTenths,
  needsNineTenthsCite: needsNineTenthsCite,
  needsLeakOnlyCheck: needsLeakOnlyCheck,
  needsTwentyOneA: needsTwentyOneA,
  needsTwentyOneB: needsTwentyOneB,
  needsTwentyOneC: needsTwentyOneC,
  needsTwentyOneD: needsTwentyOneD,
  checkRollbackDrilled: checkRollbackDrilled,
  needsArgueSelf: needsArgueSelf,
  needsKnifeFirst: needsKnifeFirst,
  needsCloseLoop: needsCloseLoop,
  needsRepro: needsRepro,
  needsShipState: needsShipState,
  checkRepro: checkRepro,
  checkCloseLoop: checkCloseLoop,
  checkShelveClaim: checkShelveClaim,
  checkKnifeFirst: checkKnifeFirst,
  needsWriteHeart: needsWriteHeart,
  checkWriteHeart: checkWriteHeart,
  checkWriteDraft: checkWriteDraft,
  checkArgueWalk: checkArgueWalk,
  checkWriteLeak: checkWriteLeak,
  checkPlanLeakOnly: checkPlanLeakOnly,
  checkWriteShell: checkWriteShell,
  checkSlowLayer: checkSlowLayer,
  needsSlowLayer: needsSlowLayer,
  selfCheck: selfCheck
};
