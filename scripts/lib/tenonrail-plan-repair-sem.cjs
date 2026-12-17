'use strict';

/**
 * 鲁班锁 · 产品维修语义钉死（2026-10-07v / §4.2-500；07w API 已核；07x 写入时序/base 字段）
 *
 * 挡：闸绿但仍让开刀人猜「跟谁 id / 探针从哪读 / 再推后仍空 / 比较闸两侧同值 / 若动 Java」。
 * 07w 起：引用 Session/sceneNow 须「已核」形态与写入链。
 * 07x 起：primeUpdateTrack/clearOnTrackId 须钉死内调与是否空窗；探针读 base.want/openTid 须「现网已有」+行号或「本刀新加」。
 * 07y 起：clearOnTrackId 须分行写 clearTable / openTrackId=tid 行号；波形 openTrackId 空须写降级不画可接受。
 * 07z 起：字波跟随对象须一致（声源优先）；L1/page-stale 须保护 still-prev；eng0 空须写处置。
 * 只在文档≥07v 且活路有产品改时红。不给每份方案加必读新节。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer } = require('./tenonrail-impl-audit.cjs');

function extractSection(md, titleRe) {
  /* 标准化：节提取收拢到 tenonrail-plan-section.extractSection（含标题行），不再自带副本 */
  return require('./tenonrail-plan-section.cjs').extractSection(md, titleRe);
}

function needsRepairSem(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'v';
}

function needsApiCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'w';
}

function needsWritePathCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'x';
}

function needsEmptyDegradeCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'y';
}

function needsProductFollowCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'z';
}

function needsPackSrcCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter > 'z';
}

function needsTradeoffFile(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter > 'za';
}

function needsReuseCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter > 'zc';
}

function needsFinishCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter > 'zd';
}

function needsPackCueCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter > 'ze';
}

function hasProductKnives(md) {
  const sec = extractSection(md, /活路/) || '';
  return String(sec)
    .split(/\r?\n/)
    .some(function (ln) {
      if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return false;
      const cells = ln.split('|').map(function (c) {
        return c.trim();
      });
      const spec = cells[2] || '';
      const mark = cells[4] || '';
      if (mark !== '改') return false;
      return /(?:content|api|includes|mobile)\//.test(spec);
    });
}

function checkRepairSem(md, fails) {
  const ver = planDocVer(md);
  if (!needsRepairSem(ver)) return;
  if (!hasProductKnives(md)) return;

  const exact = extractSection(md, /精确实现/) || '';
  const how = extractSection(md, /实现细节/) || '';
  const knives = extractSection(md, /分刀/) || '';
  const risk = extractSection(md, /各刀风险|风险与降低/) || '';
  const body = md;

  // H1：blankOtherCue / untilEngine 超时须钉死跟引擎|跟要点|全清空
  if (/blankOtherCue|untilEngine|engineAheadBlank/.test(body)) {
    if (!/跟引擎|跟要点曲|跟 want|全清空/.test(body)) {
      fails.push(
        '产品维修：untilEngine/blankOtherCue 须钉死第 3 参语义（跟引擎 / 跟要点曲 / 全清空）（规范 §4.2-500）'
      );
    }
  }

  // H2：分层探针字段须写从哪读
  if (/cutWaveProbe|plugTid|waveTid/.test(exact + how) && /emitCut|native-play\.cut/.test(body)) {
    const hasSrc =
      /从哪读|读：|读取|getState|\.trackId|openTrackId|sceneNow|_nativeTrackId/.test(exact + how + body);
    const hasJs = /jsTid/.test(exact + how + body);
    if (!hasSrc || !hasJs) {
      fails.push(
        '产品维修：cutWaveProbe/emitCut 层字段须列 plugTid/jsTid/waveTid/sceneKey 及各从哪读（规范 §4.2-500）'
      );
    }
  }

  // H3：再推一次后仍空须写 reason，禁止谎 packLanded
  if (/packLandForce|再.*forceRepush|再推一次/.test(exact + how + body)) {
    if (!/仍空.*repush-nat-miss|repush-nat-miss.*仍空|仍.*packLanded\s*=\s*0/.test(body)) {
      fails.push(
        '产品维修：packLandForce 再推上限后仍空须写 reason=repush-nat-miss 且保持 packLanded=0（规范 §4.2-500）'
      );
    }
    if (!/liePackLanded|禁止.*谎.*packLanded|不得谎.*packLanded/.test(body)) {
      fails.push('产品维修：packLandForce 须明示禁止 liePackLanded（规范 §4.2-500）');
    }
  }

  // H4：比较闸两侧不得同源于引擎（sceneKey 若=snap 则恒真）
  if (/waveFollowEng|inkAtCue|SdyWaveBg/.test(body) && /sceneKey|openTrackId|trackId/.test(exact + how + body)) {
    if (!/openTrackId|页面要点|updateTrack.*trackId|rememberOpenTrackId/.test(body)) {
      fails.push(
        '产品维修：波形闸须用页面 openTrackId/要点曲，禁止只比 sceneKey=snap.trackId（恒真）（规范 §4.2-500）'
      );
    }
    if (/!equals\(sceneKey\)|!==\s*sceneKey|!.*equals\(sceneKey\)/.test(exact + how) && !/openTrackId/.test(exact + how)) {
      fails.push(
        '产品维修：精确实现不得只写 !equals(sceneKey) 而不点名 openTrackId（规范 §4.2-500）'
      );
    }
  }

  // H5：分刀通道禁「若动 Java」；须 APK 刀写死
  if (/分刀|须 APK|deploy:fast|ota-only/.test(knives + risk + body.slice(0, 2500))) {
    // 禁止文里写「禁止若动 Java」不算红；红的是未定通道「（若动 Java）」/「若动 Java）+」
    if (/（若动\s*Java）|若动\s*Java）\s*\+|须\s*APK[^\n]{0,48}若动\s*Java|如果[^。\n]{0,24}动\s*Java/.test(knives + risk)) {
      fails.push('产品维修：分刀通道禁止「若动 Java」——每刀写死纯 JS 或必须 Java（规范 §4.2-500）');
    }
  }

  // R1/R2（≥07w）：引用 Java API 须已核形态，禁止开口不闭合
  if (needsApiCite(ver)) {
    const citesSession =
      /SdyNativePlayerSession|Session\.current\(\)\.openTrackId/.test(body) ||
      (/openTrackId/.test(exact + how) && /SdyWaveBg|inkAtCue|waveFollowEng/.test(body));
    if (citesSession) {
      const shaped =
        /已核/.test(body) &&
        /current\(\)/.test(body) &&
        /(包内字段|实例字段|String openTrackId)/.test(body) &&
        /(rememberOpenTrackId|primeUpdateTrack)/.test(body);
      if (!shaped) {
        fails.push(
          '产品维修：引用 Session.openTrackId 须「已核」：current() + 字段形态 + 写入链 rememberOpenTrackId/primeUpdateTrack（规范 §4.2-500）'
        );
      }
    }
    if (/sceneNow\s*\(|SdyWaveBg\.sceneNow/.test(body)) {
      if (!/已核/.test(body) || !/(static String|静态)/.test(body)) {
        fails.push(
          '产品维修：引用 sceneNow() 须「已核」静态返回 String（规范 §4.2-500）'
        );
      }
      // waveTid 若提 sceneNow，须写清本刀不调 / 已有 JS 挂口
      if (
        /waveTid/.test(body) &&
        /sceneNow/.test(body) &&
        !/不调\s*`?sceneNow|不依赖.*sceneNow|本刀 D[^\n]{0,40}不|JS[^\n]{0,20}不调/.test(body)
      ) {
        fails.push(
          '产品维修：waveTid 提 sceneNow 须写「不调」或已有 JS 挂口，禁止默认新加 Plugin 字段（规范 §4.2-500）'
        );
      }
    }
    if (/SdyPlayerCore\.getCore/.test(body) && /player\._loadWantId/.test(body) && /core\._loadWantId/.test(body)) {
      if (!/已核/.test(body) || !/同一对象/.test(body)) {
        fails.push(
          '产品维修：getCore() 读 core._loadWantId 须已核与 player._loadWantId 是同一对象（规范 §4.2-500）'
        );
      }
    }
    if (/leadingLyricMetaCount/.test(body)) {
      if (!/已核/.test(body) || !/function leadingLyricMetaCount/.test(body) || !/lyrics-pinyin\.js/.test(body)) {
        fails.push(
          '产品维修：引用 leadingLyricMetaCount 须已核 function leadingLyricMetaCount 与 lyrics-pinyin.js（规范 §4.2-500）'
        );
      }
    }
  }

  // R1'/R2'（≥07x）：写入时序 + 探针 base 字段来源
  if (needsWritePathCite(ver)) {
    if (/primeUpdateTrack/.test(body) && /clearOnTrackId/.test(body)) {
      const timingOk =
        /内调/.test(body) &&
        /(同函数|不清成空|不会.*空串|只读当前值|只读.*最终)/.test(body);
      if (!timingOk) {
        fails.push(
          '产品维修：primeUpdateTrack/clearOnTrackId 须钉死「内调」与 openTrackId 是否空窗（同函数写 tid / 只读最终值）（规范 §4.2-500）'
        );
      }
    }
    if (/base\.want|base\.openTid/.test(exact + how + body) && /waveTid|cutWaveProbe|emitCut/.test(body)) {
      const srcOk =
        /(现网已有|本刀新加)/.test(body) &&
        /(settleCutBody|tenonrailLyricPaintAfter\.js:\d+|:\d{2,})/.test(body);
      if (!srcOk) {
        fails.push(
          '产品维修：探针读 base.want/openTid 须写「现网已有」或「本刀新加」并点名 settleCutBody/行号（规范 §4.2-500）'
        );
      }
    }
    if (/分刀依赖|发版通道/.test(body) && /必须 Java|SdyWaveBg/.test(body)) {
      if (!/实际工作/.test(body)) {
        fails.push(
          '产品维修：含 Java 刀时分刀依赖表须有「实际工作」列（改哪文件/升号/通道）（规范 §4.2-500）'
        );
      }
    }
  }

  // R1''/R2''（≥07y）：分行行号 + openTrackId 空降级
  if (needsEmptyDegradeCite(ver)) {
    if (/clearOnTrackId/.test(body) && /clearTable|openTrackId\s*=\s*tid/.test(body)) {
      const splitOk =
        /clearTable[^\n]{0,40}:\d+|:17[^\n]{0,40}clearTable/.test(body) &&
        /(openTrackId\s*=\s*tid[^\n]{0,40}:\d+|:\d+[^\n]{0,40}openTrackId\s*=\s*tid)/.test(body);
      if (!splitOk) {
        fails.push(
          '产品维修：clearOnTrackId 须分行写清 clearTable 在 :N 与 openTrackId=tid 在 :M（禁止只写 :16–18 糊块）（规范 §4.2-500）'
        );
      }
    }
    if (/waveFollowEng|inkAtCue/.test(body) && /openTrackId/.test(body) && /空.*return|空则\s*`?return/.test(body)) {
      if (!/(降级|不画)[^\n]{0,24}可接受|可接受[^\n]{0,24}(降级|不画)/.test(body)) {
        fails.push(
          '产品维修：openTrackId 空则 return 须写清「不画=降级，可接受」（规范 §4.2-500）'
        );
      }
    }
  }

  // 洞 1–3（≥07z）：跟随对象一致 + still-prev + eng0 空
  if (needsProductFollowCite(ver)) {
    if (/settleWantEqEng/.test(body) && /waveFollowEng/.test(body)) {
      if (!/声源优先|跟随对象一致|字[、和与]?波都跟/.test(body)) {
        fails.push(
          '产品维修：同时有 settleWantEqEng 与 waveFollowEng 须写「声源优先」或字波跟随对象一致（规范 §4.2-500）'
        );
      }
    }
    if (/still-prev/.test(body) && /page-stale|settleCutBody|L1/.test(body)) {
      if (!/reason !== 'still-prev'|!== 'still-prev'/.test(exact + how + body)) {
        fails.push(
          '产品维修：验收/方案点名 still-prev 时 L1 须排除 still-prev 不被改 page-stale（规范 §4.2-500）'
        );
      }
    }
    if (/settleWantEqEng|_loadWantId\s*=\s*eng0|eng0/.test(body) && /L4|runPaintEmpty|精确实现/.test(body)) {
      if (!/eng0\s*空|eng\s*空|不覆盖/.test(body)) {
        fails.push(
          '产品维修：L4/eng0 须写 eng0 空时不覆盖 _loadWantId 或等价处置（规范 §4.2-500）'
        );
      }
    }
    if (/updateTrack/.test(body) && /openTrackId|声源优先/.test(body)) {
      if (!/迷你标题/.test(body) || !/保持跟要点|跟要点|不写迷你|迷你标题.*跟 eng|跟 eng/.test(body)) {
        fails.push(
          '产品维修：updateTrack 对齐 openTrackId 须写明底边迷你标题是否被带动、超前时跟要点还是跟 eng（规范 §4.2-500）'
        );
      }
    }
    if (needsPackSrcCite(ver) && /_loadWantId\s*=\s*eng0/.test(body) && /pushWantCue/.test(body)) {
      if (!/先读\s*_loadWantId|先读 `_loadWantId`/.test(body)) {
        fails.push(
          '产品维修：_loadWantId=eng0 后 pushWantCue 须写明先读 _loadWantId（队列命中才是 eng 包）（规范 §4.2-500）'
        );
      }
      if (!/updateNativePlayerUi\(src0/.test(body)) {
        fails.push(
          '产品维修：装包须写 updateNativePlayerUi(src0)，禁止第一处仍传 track 导致 openTrackId 停在 want（规范 §4.2-500）'
        );
      }
      if (!/队列无|退回 track|退回 `track`/.test(body)) {
        fails.push(
          '产品维修：队列没有 eng0 时须写 pushWantCue 退回 track，禁止 want 包冒充 eng（规范 §4.2-500）'
        );
      }
    }
    if (needsTradeoffFile(ver) && /updateNativePlayerUi\(src0/.test(body)) {
      if (!/return Promise\.resolve\(app\.updateNativePlayerUi\(track, \{ forceRepush: true \}\)\)/.test(body)) {
        fails.push(
          '产品维修：L4 改 :13 前须贴现网原文 return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true }))（规范 §4.2-500）'
        );
      }
    }
    if (needsTradeoffFile(ver) && /迷你标题/.test(body) && /声源优先|跟要点/.test(body)) {
      const tablePath = require('./tenonrail-paths.cjs').behaviorTablePath();
      const table = fs.existsSync(tablePath) ? fs.readFileSync(tablePath, 'utf8') : '';
      if (!/docs\/鲁班锁-行为表\.md/.test(body) || !/迷你标题跟要点/.test(body) || !/字幕和波形跟正在响/.test(body)) {
        fails.push(
          '产品维修：引擎超前时迷你标题跟要点、字幕和波形跟正在响的那首须写入 docs/鲁班锁-行为表.md，禁止只口头认（规范 §4.2-500）'
        );
      } else if (!/迷你标题跟要点/.test(table) || !/字幕和波形跟正在响/.test(table)) {
        fails.push(
          '产品维修：行为表文件里没有「迷你标题跟要点，字幕和波形跟正在响」（规范 §4.2-500）'
        );
      } else if (needsReuseCite(ver) && (!/引擎超前（点 A、引擎已 B）/.test(body) || !/引擎超前（点 A、引擎已 B）/.test(table))) {
        fails.push(
          '产品维修：已写入行为表须贴可照抄原文「引擎超前（点 A、引擎已 B）」（规范 §4.2-500）'
        );
      }
    }
    if (needsReuseCite(ver) && /goFinish/.test(body) && /lyricsPack:\s*lyricsPack/.test(body)) {
      if (!/复用/.test(body) || !/:19/.test(body) || !/不新声明/.test(body)) {
        fails.push(
          '产品维修：L6 的 lyricsPack 须写明复用 :19 现网变量，不新声明（规范 §4.2-500）'
        );
      }
    }
    if (needsFinishCite(ver) && /goFinish/.test(body) && /finish\(/.test(body)) {
      if (!/var finish = function \(done\)/.test(body) || !/:38/.test(body) || !/同一作用域/.test(body)) {
        fails.push(
          '产品维修：L6 的 finish 须写明是 :38 局部函数，与 goFinish 同一作用域，不另写（规范 §4.2-500）'
        );
      }
    }
    if (needsFinishCite(ver) && /第 149 行/.test(body)) {
      if (!/切到另一首时，迷你条歌名和副文等引擎曲目 id 对齐再换/.test(body)) {
        fails.push(
          '产品维修：点名行为表第 149 行须贴原文「切到另一首时，迷你条歌名和副文等引擎曲目 id 对齐再换」（规范 §4.2-500）'
        );
      }
    }
    if (needsPackCueCite(ver) && /goFinish/.test(body) && /packCueN/.test(body)) {
      if (!/:21/.test(body) || !/复用/.test(body) || !/不新声明/.test(body)) {
        fails.push(
          '产品维修：L6 的 packCueN 须写明复用 :21（.then(function (info) 内），不新声明（规范 §4.2-500）'
        );
      }
    }
  }
}

function selfTest() {
  const fails = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07v',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '## 精确实现',
      '| # | 文件:行号 | 现网 | 目标 |',
      '| L3 | content/js/tenonrailLyricPaintWait.js:20 | empty | `blankOtherCue(player, eng, eng, null)` |',
      '| L7 | SdyWaveBg.java:181 | spawn | `!equals(sceneKey)` |',
      '| L6 | land | finish | 再推一次 |',
      '| L8 | after | accept | plugTid waveTid |',
      '## 分刀',
      '须 APK：刀 B（若动 Java）+ 刀 C → deploy:fast'
    ].join('\n'),
    fails
  );
  const need = [
    /跟引擎|跟要点/,
    /从哪读|jsTid/,
    /repush-nat-miss/,
    /liePackLanded|谎.*packLanded/,
    /openTrackId/,
    /若动 Java|写死纯 JS/
  ];
  const hit = need.filter(function (re) {
    return fails.some(function (f) {
      return re.test(f);
    });
  });
  if (hit.length < 5) {
    throw new Error('repair-sem selfTest expected ≥5 FAIL classes, got ' + fails.length + ': ' + fails.join('; '));
  }

  const ok = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07w',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | `clearShownCueTid`；跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | `openTrackId` 空 return；`!engTid.equals(openTrackId)` return |',
      '| L8 | emitCut | accept | plugTid 读 base.engine；jsTid 读 track.id；waveTid 读 base.want；不调 sceneNow |',
      '从哪读：plugTid/jsTid/waveTid/sceneKey',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      '## 分刀',
      '刀 B 纯 JS 不动 Java；刀 C 必须 Java；统一最后一轮发版'
    ].join('\n'),
    ok
  );
  if (ok.length) {
    throw new Error('repair-sem selfTest gold should be green: ' + ok.join('; '));
  }

  const apiFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07w',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | 跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | `SdyNativePlayerSession.current().openTrackId` |',
      '| L8 | emitCut | accept | waveTid 读 sceneNow()；从哪读 jsTid |',
      '## 分刀',
      '刀 B 纯 JS；刀 C 必须 Java'
    ].join('\n'),
    apiFail
  );
  if (!apiFail.some(function (f) { return /已核/.test(f) || /sceneNow/.test(f); })) {
    throw new Error('repair-sem selfTest 07w should FAIL uncited API: ' + apiFail.join('; '));
  }

  const pathFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07x',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | 跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | openTrackId |',
      '| L8 | emitCut | accept | waveTid←base.want；从哪读 jsTid |',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'primeUpdateTrack → clearOnTrackId',
      '## 分刀依赖与发版通道',
      '刀 B 纯 JS；刀 C 必须 Java SdyWaveBg'
    ].join('\n'),
    pathFail
  );
  if (
    !pathFail.some(function (f) {
      return /内调|空窗|现网已有|实际工作/.test(f);
    })
  ) {
    throw new Error('repair-sem selfTest 07x should FAIL write-path: ' + pathFail.join('; '));
  }

  const pathOk = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07x',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | 跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | openTrackId |',
      '| L8 | emitCut | accept | waveTid←base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86；从哪读 jsTid |',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack 内调 clearOnTrackId 同函数写 tid 不会空串；只读最终值',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'base.openTid 现网已有 tenonrailLyricPaintAfter.js:89',
      '## 分刀依赖与发版通道',
      '| 刀 | 产品树 | 实际工作 | 通道 |',
      '| C | 必须 Java SdyWaveBg | 改 inkAtCue；升号 | fast |'
    ].join('\n'),
    pathOk
  );
  if (pathOk.length) {
    throw new Error('repair-sem selfTest 07x gold should be green: ' + pathOk.join('; '));
  }

  const yFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07y',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | 跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | openTrackId 空则 return |',
      '| L8 | emitCut | accept | waveTid←base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86；从哪读 jsTid |',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack 内调 clearOnTrackId 同函数写 tid 不会空串；只读最终值',
      'clearOnTrackId ：:16–18 clearTable 再 openTrackId = tid',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'base.openTid 现网已有 tenonrailLyricPaintAfter.js:89',
      'waveFollowEng inkAtCue openTrackId 空则 return',
      '## 分刀依赖与发版通道',
      '| 刀 | 产品树 | 实际工作 | 通道 |',
      '| C | 必须 Java SdyWaveBg | 改 inkAtCue；升号 | fast |'
    ].join('\n'),
    yFail
  );
  if (
    !yFail.some(function (f) {
      return /分行|降级|可接受/.test(f);
    })
  ) {
    throw new Error('repair-sem selfTest 07y should FAIL line-split/degrade: ' + yFail.join('; '));
  }

  const yOk = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07y',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L3 | wait | empty | 跟引擎 `blankOtherCue(player, eng, eng, null)` |',
      '| L6 | land | finish | 再推一次；仍空 `repush-nat-miss`；`packLanded=0`；禁止 `liePackLanded` |',
      '| L7 | WaveBg | spawn | openTrackId 空则 return |',
      '| L8 | emitCut | accept | waveTid←base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86；从哪读 jsTid |',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack 内调 clearOnTrackId 同函数写 tid 不会空串；只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'base.openTid 现网已有 tenonrailLyricPaintAfter.js:89',
      'waveFollowEng inkAtCue openTrackId 空则 return；不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| 刀 | 产品树 | 实际工作 | 通道 |',
      '| C | 必须 Java SdyWaveBg | 改 inkAtCue；升号 | fast |'
    ].join('\n'),
    yOk
  );
  if (yOk.length) {
    throw new Error('repair-sem selfTest 07y gold should be green: ' + yOk.join('; '));
  }

  const zFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07z',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      '| L1 | after | page-stale | reason !== paint-empty && reason !== engine-other |',
      '| L3 | wait | empty | 跟引擎 blankOtherCue |',
      '| L4 | land | push | _loadWantId = eng0 |',
      '| L6 | land | finish | 再推一次；仍空 repush-nat-miss；packLanded=0；禁止 liePackLanded |',
      '| L7 | WaveBg | spawn | openTrackId 空则 return |',
      '| L8 | emitCut | accept | waveTid←base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86；从哪读 jsTid |',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack 内调 clearOnTrackId 同函数写 tid 不会空串；只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'base.openTid 现网已有 tenonrailLyricPaintAfter.js:89',
      'settleWantEqEng waveFollowEng still-prev page-stale L1',
      'waveFollowEng inkAtCue openTrackId 空则 return；不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| 刀 | 产品树 | 实际工作 | 通道 |',
      '| C | 必须 Java SdyWaveBg | 改 inkAtCue；升号 | fast |'
    ].join('\n'),
    zFail
  );
  if (
    !zFail.some(function (f) {
      return /声源优先|still-prev|eng0/.test(f);
    })
  ) {
    throw new Error('repair-sem selfTest 07z should FAIL follow/still-prev/eng0: ' + zFail.join('; '));
  }

  const zOk = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07z',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintWait.js:20 `if` | untilEngine | 改 | 待改 |",
      '超时枝：跟引擎；blankOtherCue(player, eng, eng, null)',
      '## 精确实现',
      "| L1 | after | page-stale | reason !== 'paint-empty' && reason !== 'engine-other' && reason !== 'still-prev' |",
      '| L3 | wait | empty | 跟引擎；eng 空不 blank |',
      '| L4 | land | push | eng0 空不覆盖 _loadWantId |',
      '| L6 | land | finish | 再推一次；仍空 repush-nat-miss；packLanded=0；禁止 liePackLanded |',
      '| L7 | WaveBg | spawn | openTrackId 空则 return |',
      '| L8 | emitCut | accept | waveTid←base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86；从哪读 jsTid |',
      '产品决策声源优先；settleWantEqEng waveFollowEng 字波都跟 eng',
      'updateTrack(trackId=eng) 对齐 openTrackId；底边迷你标题保持跟要点',
      '已核：SdyNativePlayerSession.current() 包内字段 openTrackId；rememberOpenTrackId；primeUpdateTrack 内调 clearOnTrackId 同函数写 tid 不会空串；只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核：SdyWaveBg.sceneNow() static String；本刀 D JS 不调 sceneNow',
      'base.openTid 现网已有 tenonrailLyricPaintAfter.js:89',
      'waveFollowEng inkAtCue openTrackId 空则 return；不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| 刀 | 产品树 | 实际工作 | 通道 |',
      '| C | 必须 Java SdyWaveBg | 改 inkAtCue；升号 | fast |'
    ].join('\n'),
    zOk
  );
  if (zOk.length) {
    throw new Error('repair-sem selfTest 07z gold should be green: ' + zOk.join('; '));
  }

  const miniFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07z',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎 blankOtherCue',
      '## 精确实现',
      "| L1 | after | page-stale | reason !== 'still-prev' |",
      '| L4 | land | push | eng0 空不覆盖 |',
      '| L6 | land | finish | 再推一次；仍空 repush-nat-miss；packLanded=0；禁止 liePackLanded |',
      '声源优先 settleWantEqEng waveFollowEng',
      'updateTrack(trackId=eng) openTrackId',
      '已核：current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数写 tid 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 改 ink | fast |'
    ].join('\n'),
    miniFail
  );
  if (!miniFail.some(function (f) { return /迷你标题/.test(f); })) {
    throw new Error('repair-sem selfTest mini-title should FAIL: ' + miniFail.join('; '));
  }

  const packFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07za',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎',
      '## 精确实现',
      '| L4 | land | push | player._loadWantId = eng0 |',
      'pushWantCue(player, track)',
      '声源优先 settleWantEqEng waveFollowEng',
      "reason !== 'still-prev'",
      'eng0 空不覆盖',
      '底边迷你标题保持跟要点 updateTrack openTrackId',
      '再推一次 仍空 repush-nat-miss packLanded=0 禁止 liePackLanded',
      '已核 current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'waveTid base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 | fast |'
    ].join('\n'),
    packFail
  );
  if (!packFail.some(function (f) { return /src0|先读 _loadWantId|退回 track/.test(f); })) {
    throw new Error('repair-sem selfTest pack-src should FAIL: ' + packFail.join('; '));
  }

  const tradeFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07zb',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎',
      '## 精确实现',
      '| L4 | land | push | player._loadWantId = eng0 |',
      'pushWantCue(player, track)',
      'updateNativePlayerUi(src0',
      '先读 _loadWantId',
      '队列无则退回 track',
      '声源优先 settleWantEqEng waveFollowEng',
      "reason !== 'still-prev'",
      'eng0 空不覆盖',
      '底边迷你标题保持跟要点 updateTrack openTrackId',
      '再推一次 仍空 repush-nat-miss packLanded=0 禁止 liePackLanded',
      '已核 current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'waveTid base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 | fast |'
    ].join('\n'),
    tradeFail
  );
  if (!tradeFail.some(function (f) { return /行为表/.test(f); })) {
    throw new Error('repair-sem selfTest tradeoff-file should FAIL: ' + tradeFail.join('; '));
  }
  if (!tradeFail.some(function (f) { return /现网原文/.test(f); })) {
    throw new Error('repair-sem selfTest live-:13 should FAIL: ' + tradeFail.join('; '));
  }

  const reuseFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07zd',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎',
      '## 精确实现',
      '| L4 | land | push | player._loadWantId = eng0 |',
      'pushWantCue(player, track)',
      'updateNativePlayerUi(src0',
      '先读 _loadWantId',
      '队列无则退回 track',
      'return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true }))',
      '声源优先 settleWantEqEng waveFollowEng',
      "reason !== 'still-prev'",
      'eng0 空不覆盖',
      '底边迷你标题保持跟要点 updateTrack openTrackId',
      'docs/鲁班锁-行为表.md 迷你标题跟要点，字幕和波形跟正在响',
      'var goFinish = function (done) {',
      'lyricsPack: lyricsPack',
      '再推一次 仍空 repush-nat-miss packLanded=0 禁止 liePackLanded',
      '已核 current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'waveTid base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 | fast |'
    ].join('\n'),
    reuseFail
  );
  if (!reuseFail.some(function (f) { return /lyricsPack/.test(f); })) {
    throw new Error('repair-sem selfTest lyricsPack-reuse should FAIL: ' + reuseFail.join('; '));
  }
  if (!reuseFail.some(function (f) { return /点 A、引擎已 B/.test(f); })) {
    throw new Error('repair-sem selfTest copy-row should FAIL: ' + reuseFail.join('; '));
  }

  const finFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07ze',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎',
      '## 精确实现',
      '| L4 | land | push | player._loadWantId = eng0 |',
      'pushWantCue(player, track)',
      'updateNativePlayerUi(src0',
      '先读 _loadWantId',
      '队列无则退回 track',
      'return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true }))',
      '声源优先 settleWantEqEng waveFollowEng',
      "reason !== 'still-prev'",
      'eng0 空不覆盖',
      '底边迷你标题保持跟要点 updateTrack openTrackId',
      'docs/鲁班锁-行为表.md 迷你标题跟要点，字幕和波形跟正在响',
      '引擎超前（点 A、引擎已 B）',
      '第 149 行不改',
      'lyricsPack 复用 :19 不新声明',
      'var goFinish = function (done) { return finish(done); }',
      'lyricsPack: lyricsPack',
      '再推一次 仍空 repush-nat-miss packLanded=0 禁止 liePackLanded',
      '已核 current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'waveTid base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 | fast |'
    ].join('\n'),
    finFail
  );
  if (!finFail.some(function (f) { return /局部函数/.test(f); })) {
    throw new Error('repair-sem selfTest finish-local should FAIL: ' + finFail.join('; '));
  }
  if (!finFail.some(function (f) { return /对齐再换/.test(f); })) {
    throw new Error('repair-sem selfTest line-149 should FAIL: ' + finFail.join('; '));
  }

  const cueFail = [];
  checkRepairSem(
    [
      '文档版本：2026-10-07zf',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      "| x | content/js/tenonrailLyricPaintLand.js:9 `if` | runPaintEmpty | 改 | 待改 |",
      '跟引擎',
      '## 精确实现',
      '| L4 | land | push | player._loadWantId = eng0 |',
      'pushWantCue(player, track)',
      'updateNativePlayerUi(src0',
      '先读 _loadWantId',
      '队列无则退回 track',
      'return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true }))',
      '声源优先 settleWantEqEng waveFollowEng',
      "reason !== 'still-prev'",
      'eng0 空不覆盖',
      '底边迷你标题保持跟要点 updateTrack openTrackId',
      'docs/鲁班锁-行为表.md 迷你标题跟要点，字幕和波形跟正在响',
      '引擎超前（点 A、引擎已 B）',
      '第 149 行',
      '切到另一首时，迷你条歌名和副文等引擎曲目 id 对齐再换',
      'lyricsPack 复用 :19 不新声明',
      'var finish = function (done)',
      ':38 同一作用域',
      'var goFinish = function (done) { return finish(done); }',
      'if (!done.packLanded && packCueN >= 1)',
      'lyricsPack: lyricsPack',
      '再推一次 仍空 repush-nat-miss packLanded=0 禁止 liePackLanded',
      '已核 current() 包内字段 rememberOpenTrackId primeUpdateTrack 内调 同函数 不会空串 只读最终值',
      ':17 clearTable() ；:18 openTrackId = tid',
      '已核 sceneNow static String 本刀 D JS 不调 sceneNow',
      'waveTid base.want 现网已有 settleCutBody tenonrailLyricPaintAfter.js:86 从哪读 jsTid',
      'openTrackId 空则 return 不画=降级，可接受',
      '## 分刀依赖与发版通道',
      '| C | 必须 Java SdyWaveBg | 实际工作 | fast |'
    ].join('\n'),
    cueFail
  );
  if (!cueFail.some(function (f) { return /packCueN/.test(f); })) {
    throw new Error('repair-sem selfTest packCueN should FAIL: ' + cueFail.join('; '));
  }

  const sameObj = [];
  checkRepairSem(
    [
      '文档版本：2026-10-08e',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      '| x | content/player-shell/lyricSplitMiss.js:9 `app.updateNativePlayerUi(track);` | repush | 改 | 待改 |',
      'SdyPlayerCore.getCore()',
      'player._loadWantId',
      'core._loadWantId',
      'leadingLyricMetaCount(texts, track)'
    ].join('\n'),
    sameObj
  );
  if (!sameObj.some(function (f) { return /同一对象/.test(f); })) {
    throw new Error('repair-sem selfTest same-object should FAIL: ' + sameObj.join('; '));
  }
  if (!sameObj.some(function (f) { return /leadingLyricMetaCount/.test(f); })) {
    throw new Error('repair-sem selfTest leadingLyricMetaCount should FAIL: ' + sameObj.join('; '));
  }

  const sameOk = [];
  checkRepairSem(
    [
      '文档版本：2026-10-08e',
      '## 活路',
      '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
      '|---|---|---|---|---|',
      '| x | content/player-shell/lyricSplitMiss.js:9 `app.updateNativePlayerUi(track);` | repush | 改 | 待改 |',
      '已核：SdyPlayerCore.getCore() 与 player 是同一对象',
      'player._loadWantId',
      'core._loadWantId',
      '已核：function leadingLyricMetaCount lyrics-pinyin.js:115 return n'
    ].join('\n'),
    sameOk
  );
  if (sameOk.some(function (f) { return /同一对象|leadingLyricMetaCount/.test(f); })) {
    throw new Error('repair-sem selfTest cited API should PASS: ' + sameOk.join('; '));
  }

  const skip = [];
  checkRepairSem('文档版本：2026-10-07u\n## 活路\n| a | content/js/x.js:1 | y | 改 | 待改 |\n若动 Java\n', skip);
  if (skip.length) {
    throw new Error('repair-sem should skip <07v');
  }
  return true;
}

module.exports = {
  checkRepairSem: checkRepairSem,
  needsRepairSem: needsRepairSem,
  needsApiCite: needsApiCite,
  needsWritePathCite: needsWritePathCite,
  needsEmptyDegradeCite: needsEmptyDegradeCite,
  needsProductFollowCite: needsProductFollowCite,
  needsPackSrcCite: needsPackSrcCite,
  needsTradeoffFile: needsTradeoffFile,
  needsReuseCite: needsReuseCite,
  needsFinishCite: needsFinishCite,
  needsPackCueCite: needsPackCueCite,
  selfTest: selfTest
};

if (require.main === module) {
  selfTest();
  console.log('tenonrail-plan-repair-sem selfTest OK');
}
