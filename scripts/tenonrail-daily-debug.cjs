#!/usr/bin/env node
/**
 * 鲁班锁 · 日常排障
 *
 * 口令「排障：」和明确查日志走同一条取证路径，历史同例复演与查库互不替代。
 * 主人说「看哪个时段的日志 / 最近半小时日志 / 维修单」→ 带查库参数（如 --hours=0.5），查全窗。
 * 无参＝usage（整张命令面，不查库、不落盘）。
 *
 *   node scripts/tenonrail-daily-debug.cjs --hours=0.5
 *   node scripts/tenonrail-daily-debug.cjs --since="2026-10-14 13:04:00" --until="2026-10-14 13:34:00"
 *   参数与 query-crash-logs / tenonrail-repair-dan 相同：--user --users --ota --apk --dump
 *
 * 做的事：查全窗 → 维修单去重 → 按来源分桶
 * （不是故障 / 修过没修好 / 一直有没发现 / 疑修坏 / 探针误报 / 未分桶）
 * → 定层（tenonrail-root-layer）→ .tenonrail/debug/<日志摘要>/daily.md 与 .tmp-root-layers.json
 * → 证伪草稿 → settle --falsify。
 * 听感证据使用同轮的 claim.md，须核验现网引文。
 * 不改产品。不调用 tenonrail-plan-gate（写方案是另一条脚本）。
 * 交接须在同任务核实根因、代码位置和反例。
 */
'use strict';


const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const rootLayer = require('./lib/tenonrail-root-layer.cjs');

const REPO = path.join(__dirname, '..');
const DUMP = path.join(REPO, '.tmp-crash-logs.json');
function argVal(name) {
  const argv = process.argv.slice(2);
  const keys = [name, '--' + name];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (a === key && argv[i + 1]) return String(argv[i + 1]).trim();
      if (a.indexOf(key + '=') === 0) return a.slice(key.length + 1).trim();
    }
  }
  return '';
}

function parseExtra(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const j = JSON.parse(s);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch (e) {
    return {};
  }
}

function probeOf(it) {
  return require('./lib/tenonrail-crash-log-probe.cjs').probeName(it);
}
function telemetryOnly(probe,reason){
  return Object.hasOwn(TELEMETRY,probe+':'+reason) || Object.hasOwn(TELEMETRY,probe) || (probe==='apk-gate.purge' && !reason);
}

/** 已进维修单白名单或纯记账，主人看不见故障 */
const TELEMETRY = {
  'tab.data-first': 1,
  'lyric.split:miss': 1,
  'lyric.split:prefetch': 1,
  'lyric.split:exists': 1,
  'lyric.split:yuanwen-arrived': 1,
  'lyric.split:saved': 1,
  'lyric.split:load-cut-local': 1,
  'home.recommend:kick': 1,
  'home.rec-swipe:h-rec': 1,
  'playlist.book-tab:dot': 1,
  'playlist.book-tab:plain': 1,
  'native-play.cut:stale-drop': 1,
  'native-play.prefetch:added': 1,
  'mini-bar.loading:loading-on': 1,
  'mini-bar.loading:loading-off': 1,
  'splash.gif:skip-home': 1,
  'apk-gate.purge:': 1,
  'apk-gate.purge:ok': 1,
  'tenonrail.ptr:region': 1,
  'scroll.hold:stash-zero': 1
};

/**
 * 已发版刀仍用同一 reason 当「未修好」信号（OTA 号 = 该刀进包之后）。
 * 外厂不是现网。对照主流：失败不把已打开页打成失败；切曲引擎跟上再推字幕。
 */
const SHIPPED = [
  {
    name: 'flush 验 nat 须 engTid===want',
    ota: '1791950782',
    key: 'native-play.cut:flush-nat-miss',
    walk: '`content/js/tenonrailCutAlign.js` `verifyNatLanded` / `flushAfterAlign`；`content/js/tenonrailLyricRetry.js` `uiAfterPush`；`content/js/nativePlayCuePack.js` `cuePack`',
    best: '引擎 id 已是要点才推字幕；引擎还是上一首时记 engine-other，不要把上一首的空 cue 当成要点没落包。对照主流音频APP：当前屏优先。'
  },
  {
    name: '切曲声字',
    ota: '1791950782',
    key: 'native-play.cut:engine-other',
    walk: '`content/js/nativePlayCuePack.js` `cutReason`；`content/js/nativePlayerWebSheet.js` `enqueueSwitch`',
    best: '要点切走后引擎必须跟上 want；鉴权超时 abort 后禁止引擎停在旧 id。选用主流音频APP。'
  },
  {
    name: '时间轴 plugTid≠jsTid',
    ota: '1791950782',
    key: 'player-start.work:tid-mis',
    walk: '`content/player-shell` 时间探针；引擎 `getState().trackId` vs `_loadWantId`',
    best: '与 engine-other 同一层：先让引擎切到 5151，再对时间。不要改字幕解析。'
  }
];

const OPEN_WALK = {
  'native-play.cut:paint-empty': {
    bucket: 'probe-false',
    walk: '`nativePlayCuePack.js:38` nativeUi 且 getState 无 paintCue0 → paintEmpty=1',
    best: '原生 overlay 开着时网页 `.lyric-line.active` 本来就是空。切窗结算须等 flushAfterAlign，禁止 nativeUi 下把 web 空画当故障。'
  },
  'native-play.cut:flush-nat-miss': {
    bucket: 'unfixed',
    walk: '`tenonrailCutAlign.js:49` ok=!empty && tid===want；样例 packCueN≥1 afterNatEmpty=1',
    best: '先看同行 engine/plugTid。tid≠want → 归 engine-other。tid===want 且 nat 空 → 打开 `updateNativePlayerUi` 落 Java cue 表那一次赋值。'
  },
  'player-start.work:work-fail': {
    bucket: 'unfixed',
    walk: '`player-start.work` fetchMs≥12000 http=0 phase abort',
    best: 'get_audio 12s abort。失败须把引擎/要点收回一致，禁止 UI 要点 5151、引擎仍 7198。对照行业：读路径失败不整页打成失败。'
  },
  'player-start.load:auth-timeout': {
    bucket: 'unfixed',
    walk: '与 work-fail 同一次点播',
    best: '同 work-fail。A1 瞬时网错边界：abort 后可重试，不得串旧引擎。'
  },
  'home-chrome.close:bot-hidden': {
    bucket: 'probe-false',
    walk: '`tenonrailRepairDanRound.js:80` close 未跳过 catalog/moment',
    best: 'extra.navHide 为 `tenonrail-catalog-open` / `show-moment-detail` 时底栏本来该藏。close 探针跳过浮层。'
  },
  'home-chrome.close:bot-none': {
    bucket: 'probe-false',
    walk: '同 bot-hidden，navHide=show-moment-detail botDisp=none',
    best: '动态详情开着不当关页底栏丢了。'
  },
  'home.type-rec:ui-miss': {
    bucket: 'probe-false',
    walk: '`tenonrailHomeRecStripVis.js:28-31` titleAlign≠center 或 visH/height<0.5',
    best: '横条滑出分类条下半遮是滚动态，不是坏布局。只在首页顶且未开播放页时 visH<0.5 才算。'
  },
  'home.heji-rec:ui-miss': {
    bucket: 'probe-false',
    walk: '同 type-rec',
    best: '同 type-rec。'
  },
  'native-skin.bg:label-off-center': {
    bucket: 'open',
    walk: 'extra.labelDx=52 vinylTop 唱片标签',
    best: '纯色壳唱片标签偏移。对照现网 `paint` 标签圆心，不要改雾。'
  },
  'native-play.buffer:rebuf': {
    bucket: 'open',
    walk: 'pos=0 buffered=0 BUFFERING 起播缓冲',
    best: '起播缓冲不是播到一半卡住。补 isPlaying/pos 后 pos=0 不当 rebuf 故障。'
  },
  'pay.vip-intro:net': {
    bucket: 'open',
    walk: 'VIP 介绍拉页',
    best: '瞬时网错：失败文案保留，不把个人中心整页打成失败。'
  }
};

function passArgList() {
  const names = [
    'since', 'from', 'until', 'to', 'hours',
    'ota', 'rev', 'apk', 'ver', 'probe', 'source',
    'user', 'users', 'uid', 'dump'
  ];
  const out = [];
  names.forEach(function (k) {
    const v = argVal(k);
    if (v) out.push('--' + k + '=' + v);
  });
  return out;
}

function otaNum(s) {
  const n = parseInt(String(s || ''), 10);
  return isFinite(n) ? n : 0;
}

function codeFirstCard(text) {
  return [
    '档1 现网：取项目、症状、代码候选与历史复现依据。',
    '原句：' + String(text || '').trim(),
    '档2 日志：自动查库并按症状分组，未查、缺证、截断和无命中分别返回。',
    '档3 探针：函数里没有决定该现象的赋值，才加探针。',
    '不改产品。根因定了再交写稿机。'
  ].join('\n');
}

/** 无参 usage：整张命令面一次摊开（AGENTS §③ 工具纪律；2026-11-25 实战补） */
function usage() {
  return [
    '鲁班锁 · 排障机（日常排障入口；查根因，不改产品、不调方案闸）',
    '',
    'usage:',
    '  node scripts/tenonrail-daily-debug.cjs                          # 本页（无参＝usage，不查库）',
    '  node scripts/tenonrail-daily-debug.cjs --text "<症状原句>"  # 查库、按组取证、追踪代码和同例复演，输出摘要。',
    '  node scripts/tenonrail-daily-debug.cjs --self-check             # 自检（含行为验，不落盘）',
    '  node scripts/tenonrail-daily-debug.cjs --auto --symptom="<症状>"      # 自动驾驶：一条线查日志/抽锚/复现/落稿候选（不追问）',
    '  node scripts/tenonrail-daily-debug.cjs --navigate --symptom="<症状>"  # 导航仪：给思路/打开顺序/五句自审/召唤点（只读，不判根因）',
    '  node scripts/tenonrail-daily-debug.cjs --hours=0.5              # 查近 0.5h 库（分桶＋定层＋维修单）',
    '  node scripts/tenonrail-daily-debug.cjs --since="..." --until="..."  # 别名 --from / --to',
    '  node scripts/tenonrail-daily-debug.cjs --dump=<json>            # 用现成 dump 查（跳过 query）',
    '  可带：--ota --apk --user --users --probe --source --rev --ver --uid',
    '  node scripts/tenonrail-daily-debug.cjs --to-draft --target=<产品件> [--symptom="症状"] [--root-cause="根因"]  # 默认预览交接',
    '  写稿交接：node scripts/tenonrail-console.cjs "排障" --exec --to-draft --dispatch-draft --task-id=<原排障任务> --target=<产品件> --claim=<根因取证文件> [--fix=<修法>]。回执区分已受理和已交付。',
    '  只读核验：--to-draft --task-id=<原单> --target=<产品件> --claim=<补证文件>。只核证据，不受理写稿。',
    '  缺证须随 claim 给日志摘要、五句自审（听见、最后写入、错走法、对走法、证伪）和每个缺项的「补证：分组 路径:行号 原文及反例」。无分组用 diagnosis。查库失败不得交稿。',
    '  ── 分组与证据核验 ──',
    '  --bundle=<json>            证据压缩：去重+按因果价值排序',
    '  --fact-extract=<json>      事实/推导分层：带来源进事实层、无来源进推导层',
    '  --falsify-scan=<json>      假设证伪扫描：被事实证伪就丢弃；全灭自动给死胡同五招下一招',
    '  --uncertainty=<json>       不确定标注：证据不足标不确定+待补，不许出确定结论',
    '  --repro=<json>             复现打折：复现须命中真实现象强信号才认',
    '  --impact=<json>            影响面扩散：从根因沿依赖边BFS分层，不是从告警反猜',
    '  --probe-logs=<dump.json> [--user=9] [--probe-pattern=stale]  # 崩溃日志精细探针：按user筛/探针分桶/抠extra字段/时序',
    '  --navigate 还摆矩阵位(--hypotheses/--facts)、反证位(--falsify)、事实位(--lines)、确定位(--claim/--evidence)',
    '  --to-draft 带 --answer/--question/--resume-at 时校验召唤回填质量',
    '  开关：--usage / --guide（本页）；默认无参同本页',
    '',
    'genres:',
    '  档1 现网与档2 日志自动取证，档3 探针按缺证项定位。退出 0 仅代表取证齐，2 取数未完成，3 需要补证。',
    '  查库档收工写 _机器收工账.jsonl；未建层剧本(层=unknown) 作 debug-layer-gap 上报进化机（机器件缺口）。',
    '',
    'notice:',
    '  无参不查库。根因＝决定现象的那一次赋值，不是 reason/毫秒；禁止按 reason 改产品。',
    '  跨切曲/进页/关页写方案另跑 tenonrail-plan-gate.cjs --text → --shell → --check。',
  ].join('\n');
}

/** 有无"查库动作"参数。无参/只有 --usage 时不查库，改用 usage。 */
const QUERY_KEYS = ['since', 'from', 'until', 'to', 'hours', 'ota', 'rev', 'apk', 'ver', 'probe', 'source', 'user', 'users', 'uid', 'dump'];
function hasQueryArg() {
  return QUERY_KEYS.some(function (k) { return !!argVal(k); });
}

/**
 * 纯函数：从定层结果提取收工信号（未建层剧本 → debug-layer-gap，机器件缺口归 edit-guard）。
 * 自检/实验台可直接喂构造行，不写真账——这是"实战中进化"的证据面。
 */
function extractSignals(layerRows, opts) {
  const o = opts || {};
  const rows = Array.isArray(layerRows) ? layerRows : [];
  const sigs = [];
  const unknown = rows.filter(function (r) { return r && r.layer === 'unknown'; });
  const threshold = Number(o.unknownThreshold) || 3;
  if (unknown.length >= threshold) {
    const probes = unknown.slice(0, 6).map(function (r) {
      return String(r.probe || '') + (r.reason ? ':' + r.reason : '');
    });
    sigs.push({
      kind: 'debug-layer-gap',
      severity: 'blocking',
      target: 'scripts/lib/tenonrail-root-layer.cjs',
      text: '排障机本窗 ' + unknown.length + ' 类探针未建层剧本（层=unknown）：'
        + probes.join('、') + '；指路卡片只能写「未建层剧本」，缺层剧本零件',
      how: 'node scripts/tenonrail-evolution-machine.cjs --prescribe "排障机未建层剧本"',
      patched: false
    });
  }
  return sigs;
}

/** 查库档收工写账：成功也报；有缺口(part-gap)时 ok=false，进化机 --intake 才看得见。 */
function writeClose(data, layerRows, settleExit = 0) {
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const crypto = require('crypto');
    const sigs = extractSignals(layerRows);
    if (settleExit && settleExit!==3) sigs.push({kind:'tool-anomaly',target:'scripts/lib/tenonrail-log-auto-query.cjs',
      text:'排障日志取数未完成 exit=' + settleExit, how:'按原范围核实数据源、完整性与取数回执'});
    let head = '';
    try {
      const r = require('child_process').spawnSync('git', ['rev-parse', '--short', 'HEAD'],
        { cwd: REPO, encoding: 'utf8', timeout: 15000 });
      if (r.status === 0) head = String(r.stdout || '').trim();
    } catch (eHead) { head = ''; }
    /* runId 只编窗口、不编状态：缺口修好后重跑同窗写的是同一 runId+phase。
       end() 幂等按 runId+phase 留第一条——为避免旧 gap 账挡住 clean 账，
       gap 账的 phase 带 "-pending"，修好后 clean 账用 "daily" 独立收敛（L1 修）。 */
    const win = JSON.stringify([data?.since,data?.until,data?.apk,data?.ota,data?.probe,data?.items?.map(r=>[r.log_table,r.id]),...(data?.digest?[data.digest]:[])]);
    const runId = 'debug-' + crypto.createHash('sha1').update(win).digest('hex').slice(0, 10);
    const closed = wr.end({
      machine: 'debug',
      phase: sigs.length ? 'daily-pending' : 'daily-verified',
      ok: sigs.length === 0,
      head: head,
      runId: runId,
      signals: sigs,
      next: sigs.length ? sigs[0].how : '',
    }, {});
    // 收工主册只追加。待办读取时用同窗 daily-verified 对照原始失败。
    if(closed.ok && !closed.skipped && !closed.row) return {ok:false,why:'未取得收工原件'};
    return closed;
  } catch (eClose) {
    process.stderr.write('[排障机→收工账] 写账失败（不挡排障）：' + ((eClose && eClose.message) || eClose) + '\n');
    return { ok: false };
  }
}

function selfCheck() {
  const card = codeFirstCard('样例');
  /* 2026-12-08：缺仓外配置不崩也不冒充绿。 */
  const _rulePath = path.join(REPO, '.cursor', 'rules', 'triage-phrase.mdc');
  const rule = fs.existsSync(_rulePath) ? fs.readFileSync(_rulePath, 'utf8') : '';
  const checks = [];
  const skipped = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const sample={message:'[accept] native-play.cut cut-stuck',extra:{reason:'cut-stuck',wantId:'2',engTid:'1',cutFromId:'1'}};
  const trial=items=>diagnose('播放列表切曲漂移',{hours:2,query:()=>({ok:true,items,windowCount:items.length}),
    trace:()=>({cites:[{file:'content/js/fixture.js',line:10}]})});
  const partial=trial([sample]);
  const both=trial([sample,{message:'[accept] playlist.pick fail',extra:'{"reason":"fail"}'}]);
  t('走正式取证调用，卡住必须进入故障，列表缺证不报齐',!TELEMETRY['native-play.cut:cut-stuck'] &&
    partial.code===3 && partial.report.observations?.previous===1 && partial.report.missing?.includes('playlist'));
  t('同窗两组分别命中，取证与确认根因分开',both.code===0 && both.report.confirmed===false);
  t('取数失败不进入结案',diagnose('看日志',{query:()=>({ok:false,why:'offline'})}).code===2);
  const item={project:'p',taskId:'a',kind:'debug-evidence',sourceRunId:'r',source:'live',
    requestDigest:sha('症状'),report:{project:'p',phase:'evidence-collected',logs:{matched:1,digest:'1'.repeat(64)}}};
  const end={project:'p',taskId:'a',kind:'completed',intentId:'debug',runId:'r',exitCode:0};
  const start={...end,kind:'dry',exitCode:null};
  const accepted=rows=>matchingInvestigation(rows,'p','a',new Set(['r']),'症状');
  const valid=[start,item,end];
  t('交接核验同项取数和原话，拒绝旧指路、跨项目、回放、取消和新取数失败',
    accepted(valid)===item&&!accepted([end])&&!accepted([start,{...item,project:'q'},end])&&
    !accepted([start,{...item,source:'recorded'},end])&&!accepted([...valid,{...item,kind:'skill-cancelled'}])&&
    !accepted([start,{...item,requestDigest:'other'},end])&&!accepted([start,{...item,report:{phase:'query-incomplete'}},end]));
  t('旧成功不能盖新失败，不收乱序、重复、零命中或缺项的绿回执',
    !accepted([...valid,{...end,kind:'failed',runId:'s',exitCode:2}])&&!accepted([start,end,item])
    &&!accepted([start,item,item,end])&&!accepted([start,{...item,report:{...item.report,missing:['statusbar']}},end])
    &&!accepted([start,{...item,report:{...item.report,logs:{...item.report.logs,matched:0}}},end]));
  t('正式取证同步定层，未知故障转收工信号',
    partial.report.layers?.some(x=>x.probe==='native-play.cut' && x.layer==='identity') &&
    extractSignals(layersFor({evidence:[{items:['a','b','c'].map(p=>({message:'[accept] '+p+'.new fail',extra:{reason:'fail'}}))}]})).length===1);
  const playbackLayers=layersFor({evidence:[{items:[
    {log_table:'crash',source:'exoplayer',message:'Source error',extra:{http:403,error_code_name:'ERROR_CODE_IO_BAD_HTTP_STATUS'}},
    {message:'[accept] player-start.work fast',extra:{reason:'fast',totalMs:80,trackId:2}},
    {message:'[accept] player-start.work fast',extra:{reason:'fast',totalMs:600,trackId:3}}
  ]}]});
  t('播放来源、正常快样本和异常快样本保持可区分',playbackLayers.map(x=>x.layer).join()==='transport,comparison,unknown');
  const text='听见：content/js/a.js:3 判据\n最后写入：content/js/a.js:3 引文\n错走法：content/js/a.js:3 条件\n对走法：content/js/a.js:3 建议\n证伪：content/js/b.js:4 对照';
  const parsed={rootCause:'同值跳过',anchors:[{path:'content/js/a.js',line:3},{path:'content/js/b.js',line:4}]};
  t('交接进度读取原文五项，缺反例或行号不冒充齐备',claimProgress(text,parsed).done &&
    !claimProgress(text.replace('证伪：','猜测：'),parsed).done &&!claimProgress(text.replace('b.js:4','b.js:8'),parsed).done);
  t('档1 在档2 之前', card.indexOf('档1 现网') >= 0 && card.indexOf('档1 现网') < card.indexOf('档2 日志'));
  t('探针在日志之后', card.indexOf('档2 日志') < card.indexOf('档3 探针'));
  if (!rule) { skipped.push('口令断言：本机缺 .cursor/rules/triage-phrase.mdc'); }
  else {
    t('口令写在规则里', rule.indexOf('排障：') >= 0 && rule.indexOf('上排障机') >= 0);
    t('宽口令不认', rule.indexOf('不认「改bug」') >= 0);
  }
  /* 2026-12-07 实战补：档1 的**准头**行为验——中文症状要能定向到真正管事的文件。
     为什么必须有：下面几条只验流程顺序与文案；追踪器整段失明时它照样全绿。
     实测（修前）：症状「横版黑屏」扫 663 个文件只命中 1 行、播放器 0 命中，而文件里有 7 处 landscape。
     断言口径：播放器文件必须进前三（不写死第一，避免无关改动一抖就红）。 */
  let aimRank = -1;
  try {
    const trAim = require('./lib/tenonrail-code-tracer.cjs');
    const oAim = trAim.open({ symptom: '视频播放：竖版正常；播横版黑屏；之后连竖版也黑屏' }, { limit: 200 });
    const filesAim = Array.from(new Set((oAim.hits || []).map(function (h) { return h.file; })));
    aimRank = filesAim.indexOf('content/js/video-pager/video-pager-playback.js');
  } catch (eAim) { aimRank = -1; }
  t('档1 准头：中文症状「横版黑屏」能定向到 video-pager-playback.js 且进前三', aimRank >= 0 && aimRank < 3);
  /* 2026-11-25 实战补的行为验（不是字面验） */
  const u = usage();
  t('usage 摊开全命令面', ['--text', '--self-check', '--hours=', '--dump=', '--since=', '--until='].every(function (f) {
    return u.indexOf(f) >= 0;
  }));
  /* 导航仪（排障机大脑，2026-11-26）：接线真用＋自检全绿＋不判根因 */
  let navOk = false;
  try {
    const nav = require('./lib/tenonrail-debug-navigator.cjs');
    const src = fs.readFileSync(__filename, 'utf8');
    navOk = nav.selfCheck().ok === true
      && /indexOf\('--navigate'\)/.test(src)
      && nav.navigate({ symptom: 'x' }, { trace: { ok: false, cites: [] } }).card.verdict === '';
  } catch (eNav) { navOk = false; }
  t('导航仪大脑接线＋自检＋不判根因', navOk);
  /* 模块边界：require.main 守卫必须在（require 排障机不应触发查库/写盘） */
  t('require 无副作用守卫', /require\.main === module.*main\(\)/.test(fs.readFileSync(__filename, 'utf8')));
  t('usage 声明无参不查库', /无参不查库/.test(u));
  /* 直连写稿机（职责归位：产品根因不经进化机） */
  let handoffOk = false;
  try {
    const hdo = require('./lib/tenonrail-debug-handoff.cjs');
    const hr = hdo.handoff({ target: 'content/js/a.js', symptom: 'x', rootCause: '没包住' });
    handoffOk = hr.ok && hr.route === 'draft' && /--ask=/.test(hr.cmd)
      && hdo.handoff({ target: 'scripts/x.cjs' }).route === 'refuse' && hdo.selfCheck().ok;
  } catch (eH) { handoffOk = false; }
  t('产品根因直连写稿机（不经进化机）', handoffOk);
  const threeUnknown = [
    { probe: 'page.last', reason: 'fail', layer: 'unknown' },
    { probe: 'profile.init', reason: 'go', layer: 'unknown' },
    { probe: 'native-skin.bg', reason: 'color-ok', layer: 'unknown' }
  ];
  const sigs = extractSignals(threeUnknown);
  t('三处未建层→debug-layer-gap 上报', sigs.length === 1 && sigs[0].kind === 'debug-layer-gap'
    && sigs[0].target === 'scripts/lib/tenonrail-root-layer.cjs');
  t('不足阈值不上报（无噪声）', extractSignals(threeUnknown.slice(0, 2)).length === 0);
  t('已定层不上报（无噪声）', extractSignals([
    { probe: 'x', layer: 'auth' }, { probe: 'y', layer: 'prep' }, { probe: 'z', layer: 'unknown' }
  ]).length === 0);
  /* 行为验（非自指字面）：新 kind 真被收工账路由成机器件缺口，owner=edit-guard 而非产品稿 */
  let routeOk = false;
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const routed = wr.routeSignal({ kind: 'debug-layer-gap', text: sigs[0].text });
    routeOk = routed.owner === 'edit-guard' && routed.zone === 'gray' && routed.auto === false
      && wr.KNOWN_KINDS.indexOf('debug-layer-gap') >= 0
      && typeof wr.resolvePending === 'function';
  } catch (eRoute) { routeOk = false; }
  t('收工账路由：新 kind 属机器件缺口', routeOk);
  t('gap 文本含触发词', /未建层剧本|缺层剧本零件/.test(sigs[0] ? sigs[0].text : ''));
  /* 变异自证：把已定层的 unknown 改成已定层，信号必须从 1 变 0（证明上报不是恒绿） */
  const mutated = threeUnknown.map(function (r) { return { probe: r.probe, layer: 'auth' }; });
  t('变异自证：全定层则信号归零', sigs.length === 1 && extractSignals(mutated).length === 0);
  // 从总线产生真实的短任务首条记录，禁止用手写的长任务状态代替。
  const bus=require('./lib/tenonrail-console-bus.cjs'), oldBook=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'debug-run-'));
  const shadow=path.join(dir,'dispatch.jsonl');
  try {
    process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=shadow;
    const project='sample', taskId='trial', runId='console-test-debug';
    bus.dispatch({project,taskId,runId,input:'网页端首页预热',intentId:'debug'});
    const book=bus.inspect();
    t('调查只接同项目、同任务的当前排障派发',activeDispatch(book,project,taskId,runId)
      && !activeDispatch(book,'other',taskId,runId) && !activeDispatch(book,project,'other',runId)
      && !activeDispatch(book,project,taskId,'other'));
    bus.record({project,taskId,runId,intentId:'debug',kind:'completed',exitCode:0});
    t('已结束的排障无权补写调查',!activeDispatch(bus.inspect(),project,taskId,runId));
  } finally {
    if (oldBook===undefined) delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=oldBook;
    if (fs.existsSync(shadow)) fs.unlinkSync(shadow);
    fs.rmdirSync(dir);
  }
  const repeated=require('./lib/tenonrail-debug-recurrence.cjs').selfCheck();
  for (const row of repeated.checks) t('跨提交排障 '+row.name,row.ok);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks, skipped: skipped };
}

function recurrenceCard(symptom) {
  const report=require('./lib/tenonrail-debug-recurrence.cjs').review(symptom);
  if (report) process.stdout.write('[跨提交排障] '+JSON.stringify(report)+'\n');
  return report;
}

function activeDispatch(book,project,taskId,runId) {
  if (book.readError || book.damagedLines.length || !project || !taskId || !runId) return false;
  const rows=book.rows.filter(r=>r.project===project && r.taskId===taskId);
  const own=rows.filter(r=>r.runId===runId && r.intentId==='debug');
  // 短任务首条为 dry。它本身不授予写权，必须同时通过此进程的动作签名。
  return own.length===1 && own[0].kind==='dry' && own[0].machine==='tenonrail-daily-debug'
    && own[0].exitCode===null && !rows.some(r=>r.kind==='skill-cancelled');
}

// 普通 --text 仍可只读。只有经中控签发的正式诊断可以把调查写回原任务。
function rememberInvestigation(report) {
  if (!report?.escalations?.length || !process.env.TENONRAIL_DISPATCH_ACTION) return;
  const grant=require('./lib/tenonrail-console-gate.cjs').verifyAction(REPO,'tenonrail-daily-debug',process.argv.slice(2));
  if (!grant.ok) { process.exitCode=7;console.error('[跨提交排障] '+grant.why);return; }
  const {taskId}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
  if (!taskId) return;
  const paths=require('./lib/tenonrail-paths.cjs'),project=paths.currentProject()?.project;
  const bus=require('./lib/tenonrail-console-bus.cjs');
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(paths.projectHome(),'debug-recurrence-'+taskId,()=>{
    const book=bus.inspect();
    const ours=r=>r.project===project && r.taskId===taskId;
    if (project!==report.spec.project || !activeDispatch(book,project,taskId,process.env.TENONRAIL_CONSOLE_RUNID))
      throw Error('非当前排障派发、派发账不完整或任务已取消');
    for (const item of report.escalations) {
      if (book.rows.some(r=>ours(r) && r.kind==='debug-recurrence' && r.incident===item.id)) continue;
      bus.record({kind:'debug-recurrence',project,taskId,incident:item.id,sourceRunId:process.env.TENONRAIL_CONSOLE_RUNID,
        active:report.active && item===report.escalations.at(-1),current:report.current,investigation:item});
    }
  }).catch(e=>{console.error('[跨提交排障] '+e.message);process.exitCode=7;});
}

function sha(text){return require('crypto').createHash('sha256').update(text).digest('hex');}

function matchingInvestigation(rows,project,taskId,runs,original,current='') {
  const task=rows.filter(r=>r.taskId===taskId && r.project===project);
  if(!original || task.some(r=>r.kind==='skill-cancelled'))return null;
  const transfers=new Set(task.filter(r=>r.kind==='debug-transfer').map(r=>r.handoffRunId));
  if(current)transfers.add(current);
  const scope=task.filter(r=>r.intentId==='debug' && !transfers.has(r.runId));
  const latest=scope.at(-1);
  if(!latest||!runs.has(latest.runId))return null;
  const series=scope.filter(r=>r.runId===latest.runId);
  const candidates=task.filter(r=>r.kind==='debug-evidence');
  const row=candidates.at(-1);
  if(!row||row.source!=='live'||row.sourceRunId!==latest.runId||row.report?.project!==project||
    row.requestDigest!==sha(original.trim())||!original.trim()||
    !/^[0-9a-f]{64}$/.test(row.report.logs?.digest||'')||row.report.release?.current===false||
    candidates.filter(r=>r.sourceRunId===latest.runId).length!==1||series.length!==2||
    series[0].kind!=='dry'||task.indexOf(series[0])>=task.indexOf(row)||task.indexOf(row)>=task.indexOf(latest))return null;
  const good=row.report.phase==='evidence-collected' && latest.kind==='completed' && latest.exitCode===0
    && row.report.logs.matched>0 && !row.report.missing?.length;
  const supplement=['needs-evidence','reinvestigate'].includes(row.report.phase) && latest.kind==='failed'
    && latest.exitCode===3 && row.report.cites?.length>0 && ['matched','empty','no-match'].includes(row.report.logs.status);
  return good||supplement ? row : null;
}

// 走链和排障交稿共用。缺日志只能凭同轮、逐项、有现网反例的补证继续。
function liveInvestigation({project,taskId,original,current=''}) {
  const fail=why=>({ok:false,why});
  const paths=require('./lib/tenonrail-paths.cjs');
  if(!project || !taskId || project!==paths.currentProject()?.project)return fail('项目或原任务不符');
  const file=process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK
    ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.tasks' : undefined);
  const events=require('./tenonrail-continue.cjs').checkpointFor({taskId,project,file});
  const book=require('./lib/tenonrail-console-bus.cjs').inspect();
  if(!events?.checkpoint || events.readError||events.damagedLines.length||book.readError||book.damagedLines.length)
    return fail('原任务或排障账损坏、已取消');
  const origin=require('./tenonrail-intent-map.cjs').revisions({taskId,project}).at(-1)?.effective;
  if(!origin || original && original.trim()!==origin.trim())return fail('原话不存在或已经变化');
  const runs=new Set(events.history.filter(r=>r.kind==='result').map(r=>r.eventId));
  const row=matchingInvestigation(book.rows,project,taskId,runs,origin,current);
  if(!row)return fail('当前原话尚无唯一、完整的本轮在线取证回执');
  const report=row.report;
  const head=spawnSync('git',['rev-parse','HEAD'],{cwd:paths.projectHome(),encoding:'utf8',timeout:6000});
  if(head.status!==0 || !report.head || head.stdout.trim()!==report.head)return fail('产品提交变化，须重新核实同版证据');
  return {ok:true,row};
}

function claimProgress(claimText,claim,fix) {
  const nav=require('./lib/tenonrail-debug-navigator.cjs');
  const facts={};
  for(const item of nav.SELF_ASK){
    const name=item.ask.split('：')[0];
    const line=String(claimText||'').split(/\r?\n/).find(s=>s.startsWith(name+'：')||s.startsWith(name+':'));
    if(line && claim.anchors.some(a=>line.includes(a.path+':'+a.line+' ')))facts[item.id]=line;
  }
  return require('./lib/tenonrail-debug-progress.cjs').progress({selfAsk:nav.selfAskOf(facts),rootCause:claim.rootCause,
    fix:fix||facts.rightWalk,evidence:claim.anchors});
}

function investigationFor(input) {
  const {claimText,target}=input,fail=why=>({ok:false,why});
  const latest=liveInvestigation(input);
  if(!latest.ok)return latest;
  const {row}=latest,report=row.report;
  const claim=require('./lib/tenonrail-debug-handoff.cjs').parseClaim(claimText);
  if(!claim.rootCause||!claim.anchors.some(a=>a.path===target)||/TODO|待填/.test(claimText))
    return fail('缺目标文件、已确认根因或对应现网引文');
  const paths=require('./lib/tenonrail-paths.cjs');
  const home=fs.realpathSync(paths.projectHome());
  for(const a of claim.anchors){
    try {
      if(path.posix.normalize(a.path)!==a.path || a.line<1)throw Error();
      const file=fs.realpathSync(paths.absOf(a.path)),rel=path.relative(home,file);
      if(!rel || rel.startsWith('..') || path.isAbsolute(rel) || !a.quote.trim() ||
          !fs.readFileSync(file,'utf8').split(/\r?\n/)[a.line-1]?.includes(a.quote.trim()))throw Error();
    }catch{return fail('引文与当前产品文件不符 '+a.path+':'+a.line);}
  }
  const hashes=[...claimText.matchAll(/^日志摘要[：:][ \t]*([a-f0-9]{64})[ \t]*\r?$/gm)];
  if((hashes.length || /^日志摘要[：:]/m.test(claimText)) && (hashes.length!==1 || hashes[0][1]!==report.logs.digest))
    return fail('所引日志与最新取证不一致');
  if(report.phase!=='evidence-collected' || report.missing?.length) {
    if(!hashes.length || !require('./tenonrail-debug-settle.cjs').checkDailyFalsify(claimText).ok
      || new Set(claim.anchors.map(a=>a.path)).size<2)return fail('缺同轮日志摘要、两处现网原文及反例');
    const progress=claimProgress(claimText,claim,input.fix);
    if(!progress.done)return fail(progress.next);
    const supplements=[...claimText.matchAll(/^补证[：:][ \t]*([\w.-]+)[ \t]+(.+)$/gm)];
    const groups=report.missing?.length?report.missing:['diagnosis'];
    const proofs=new Set();
    for(const name of groups) {
      const match=supplements.filter(m=>m[1]===name);
      if(match.length!==1 || proofs.has(match[0][2]) || !claim.anchors.some(a=>match[0][2].includes(a.path+':'+a.line+' ')))
        return fail('缺此项独立补证和行锚 '+name);
      proofs.add(match[0][2]);
    }
  }
  const reportDigest=sha(JSON.stringify(report)),claimDigest=sha(claimText);
  return {ok:true,sourceRunId:row.sourceRunId,reportDigest,claimDigest,digest:sha(JSON.stringify([reportDigest,target,claimDigest]))};
}

function layersFor(out){
  const summary=new Map();
  for(const entry of out.evidence||[])for(const it of entry.items||[]){
    const probe=probeOf(it),ex=parseExtra(it.extra);
    const reason=/^[a-zA-Z][\w.-]{0,60}$/.test(ex.reason||'')?ex.reason:'other';
    if(telemetryOnly(probe,reason))continue;
    const control=probe==='player-start.work' && reason==='fast' && ex.trackId &&
      Number.isFinite(ex.totalMs) && ex.totalMs>=0 && ex.totalMs<500;
    const c=control?{layer:'comparison',class:'sample',open:['content/js/tenonrailPlayWorkSettle.js']}:rootLayer.classify(probe,reason,ex);
    const key=[probe,reason,c.layer].join(':');
    if(!summary.has(key))summary.set(key,{probe,reason,layer:c.layer,class:c.class,n:0,open:c.open});
    summary.get(key).n++;
  }
  return [...summary.values()];
}

function diagnose(symptom,opts={}) {
  const recurrence=recurrenceCard(symptom);
  const out=require('./lib/tenonrail-debug-autopilot.cjs').run(symptom,opts);
  const report=out.report;
  report.layers=layersFor(out);
  if (recurrence?.active) {
    report.phase=recurrence.route==='evolution'?'query-incomplete':'reinvestigate';
    out.lines.push('[排障] 复发调查未关闭，禁止直接沿用旧修法');
  }
  // 0 仅表示取证已齐，根因确认、写稿及复验始终另有回执。
  const code=report.phase==='evidence-collected'?0:report.phase==='query-incomplete'?2:3;
  if(out.lines[0]?.startsWith('[排障取证] '))out.lines[0]='[排障取证] '+JSON.stringify(report);
  return {...out,recurrence,code};
}

function main() {
  /* 2026-12-03 主人令：排障第一念——自动一条线推根因、全程不问人、不硬编。
     与其余节点同源于 tenonrail-first-thought-guide.cjs，排在所有动作之前。 */
  try {
    require('./lib/tenonrail-first-thought-guide.cjs').linesFor('debug').forEach(function (l) { console.log(l); });
  } catch (eFirst) { /* 灌输不挡排障 */ }
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.stdout.write('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）\n');
    process.exit(r.ok ? 0 : 1);
  }
  /* 导航仪（2026-11-26 主人令：排障机的大脑，给 agent 领路而非替它思考）：
     只读消费定层＋代码追踪器，产出"打开顺序/五句自审/召唤点"导航卡，不判根因、不写盘。 */
  /* 读 JSON 实参：既认 <json文件路径> 也认内联 JSON。navigate 与 5 个分析入口共用。 */
  const readJsonArg = function (flags) {
    for (let i = 0; i < flags.length; i += 1) {
      const raw = argVal(flags[i]);
      if (!raw) continue;
      try { return JSON.parse(fs.readFileSync(raw, 'utf8')); } catch (e1) { /* 路径读不到，试内联 */ }
      try { return JSON.parse(raw); } catch (e2) { console.error('[' + flags[i] + '] JSON 读不到/解析不了：' + raw); return null; }
    }
    return null;
  };
  // 原话与自动驾驶共用一条取证路径。只有无参用法、只读回放和正式交稿分开。
  const auto=process.argv.includes('--auto');
  const diagnostic=process.env.TENONRAIL_DISPATCH_ACTION && hasQueryArg() && !argVal('text') && !auto;
  const standalone=!process.argv.some(a=>/^--(?:navigate|bundle|probe-logs|to-draft)(?:=|$)/.test(a));
  const symptom=auto?argVal('symptom'):diagnostic?'看日志':standalone?argVal('text'):'';
  if (auto || symptom) {
    if (!symptom) { console.error('[排障] 缺少故障原话'); process.exitCode=2;return; }
    const opts={};
    for (const k of ['since','until','hours','ota','apk','dump']) if(argVal(k)) opts[k]=argVal(k);
    const grant=process.env.TENONRAIL_DISPATCH_ACTION
      ? require('./lib/tenonrail-console-gate.cjs').verifyAction(REPO,'tenonrail-daily-debug',process.argv.slice(2)) : null;
    if (grant&&!grant.ok) { console.error('[排障] '+grant.why);process.exitCode=7;return; }
    if (grant && opts.dump && (opts.dump!=='.tmp-crash-logs.json' || !fs.lstatSync(DUMP).isFile())) {
      console.error('[排障] 回放只读本项目诊断缓存');process.exitCode=7;return;
    }
    const taskId=grant && JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION).taskId;
    const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    const runId=process.env.TENONRAIL_CONSOLE_RUNID;
    const bus=require('./lib/tenonrail-console-bus.cjs');
    if(taskId && !activeDispatch(bus.inspect(),project,taskId,runId)){
      console.error('[排障] 当前项目、任务或派发身份不符');process.exitCode=7;return;
    }
    const result=diagnose(symptom,opts);
    const {recurrence,report,lines}=result;
    if(grant && taskId && !opts.dump && process.env.TENONRAIL_NO_WORK_REPORT!=='1') {
      const closed=writeClose({...report.logs,apk:report.release?.apk,ota:report.release?.ota,probe:report.logs?.probes,
        ...(!report.logs?.digest?{digest:runId}:{})},report.layers,result.code);
      if(!closed.ok)throw Error('排障收工账未签收：'+closed.why);
      report.close={runId:closed.row?.runId,phase:closed.row?.phase,signals:closed.row?.signals?.map(s=>s.kind)};
      if(lines[0]?.startsWith('[排障取证] '))lines[0]='[排障取证] '+JSON.stringify(report);
    }
    lines.forEach(l=>console.log(l));
    if(grant && taskId){
      if(!activeDispatch(bus.inspect(),project,taskId,runId)){
        console.error('[排障] 原单已变更，未签收');process.exitCode=7;return;
      }
      bus.record({kind:'debug-evidence',taskId,project,sourceRunId:runId,
        requestDigest:require('crypto').createHash('sha256').update(symptom).digest('hex'),
        source:opts.dump?'recorded':'live',report});
    }
    if(auto && process.argv.includes('--to-draft')) {
      const d=require('./lib/tenonrail-debug-autopilot.cjs').autoDraft(result,argVal('target'));
      console.log(d.ok?'[排障] 候选交接预览，未写稿：'+d.ask:'[排障] 未交接：'+d.why);
    }
    process.exitCode=result.code;
    return rememberInvestigation(recurrence);
  }
  if (process.argv.indexOf('--navigate') >= 0) {
    const nav = require('./lib/tenonrail-debug-navigator.cjs');
    const symptom = argVal('symptom') || argVal('text');
    const probe = argVal('probe');
    let tr = null;
    try {
      tr = require('./lib/tenonrail-code-tracer.cjs').trace({ probe: probe, symptom: symptom, reason: argVal('reason') });
    } catch (eTr) { tr = null; }
    const navOut = nav.navigate({ symptom: symptom, probe: probe, reason: argVal('reason') }, { trace: tr });
    /* 导航附加卡由独立零件拼（debug-extra-cards），main 只取参数、不堆摆卡逻辑——防上帝类。
       机器只算"齐没齐/强弱/下一步"，不判根因。 */
    let extra = '';
    try {
      const hyRaw = argVal('hypotheses'), factsRaw = argVal('facts'), falsifyRaw = argVal('falsify');
      const cards = {
        gate: require('./lib/tenonrail-debug-evidence-gate.cjs').evidenceGate(navOut.card),
        prog: require('./lib/tenonrail-debug-progress.cjs').progress({
          selfAsk: navOut.card.selfAsk, rootCause: argVal('root-cause'), fix: argVal('fix'),
          evidence: navOut.card.call && navOut.card.call.evidence,
        }),
        given: { hypotheses: !!(hyRaw && factsRaw), falsify: !!falsifyRaw, lines: !!argVal('lines'), claim: !!argVal('claim') },
      };
      if (cards.given.hypotheses) {
        cards.matrix = require('./lib/tenonrail-debug-hypothesis-matrix.cjs').hypothesisMatrix({
          hypotheses: hyRaw.split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean),
          facts: JSON.parse(factsRaw),
        });
      }
      if (cards.given.falsify) {
        cards.counter = require('./lib/tenonrail-debug-counter-proof.cjs').counterProof({
          rootCause: { file: argVal('target'), line: argVal('root-line') }, falsify: JSON.parse(falsifyRaw),
        });
      }
      if (cards.given.lines) cards.fact = require('./lib/tenonrail-fact-extract.cjs').factExtract(readJsonArg(['lines']));
      if (cards.given.claim) {
        cards.uncertain = require('./lib/tenonrail-uncertainty-flag.cjs').uncertaintyFlag({
          claim: argVal('claim'), evidence: readJsonArg(['evidence']) || [],
        });
      }
      extra = require('./lib/tenonrail-debug-extra-cards.cjs').debugExtraCards(cards);
    } catch (ePart) { extra = '\n[导航附加卡零件不可用] ' + String(ePart && ePart.message || ePart) + '\n'; }
    process.stdout.write(navOut.text + extra);
    return;
  }
  /* 2026-11-27：证据压缩入口——给一堆证据，机器去重+按因果价值排序裁成 bundle（不堆上下文）。 */
  if (process.argv.some(function (a) { return a.indexOf('--bundle') === 0; })) {
    const src = argVal('bundle') || argVal('text');
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(src, 'utf8')); }
    catch (eB) { console.error('[bundle] 读不到/解析不了证据 JSON：' + src); return 2; }
    const input = Array.isArray(parsed) ? { items: parsed } : parsed;
    const out = require('./lib/tenonrail-debug-evidence-bundle.cjs').evidenceBundle(input);
    console.log('[证据包] ' + out.bundle.length + ' 条（丢弃 ' + out.dropped + ' 条重复/空）');
    out.bundle.forEach(function (b, i) { console.log('  ' + (i + 1) + '. [' + b.kind + '] ' + b.text.slice(0, 120)); });
    return;
  }
  /* 崩溃日志精细探针（2026-11-27 今天手查 user9 崩溃日志的沉淀）：
     --probe-logs=<dump.json> [--user=9] [--probe-pattern=stale] 读 dump → 按user筛/探针分桶/抠extra字段/时序。
     机器只做结构性统计，根因判断仍是 agent 的活。 */
  if (process.argv.some(function (a) { return a.indexOf('--probe-logs') === 0; })) {
    const src = argVal('probe-logs') || argVal('dump') || DUMP;
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(src, 'utf8')); }
    catch (eL) { console.error('[probe-logs] 读不到 dump：' + src); return 2; }
    const out = require('./lib/tenonrail-crash-log-probe.cjs').crashLogProbe({
      items: Array.isArray(parsed) ? parsed : (parsed.items || []),
      userId: argVal('user') || argVal('uid'), probePattern: argVal('probe-pattern'),
    });
    console.log('[崩溃日志探针] 共 ' + out.total + ' 条，筛后 ' + out.filtered + ' 条');
    out.buckets.forEach(function (b) {
      console.log('  ' + b.probe + ' × ' + b.n);
      b.samples.slice(0, 3).forEach(function (s) {
        console.log('    ' + s.at + ' ' + JSON.stringify(s.fields));
      });
    });
    if (out.timeline.length) console.log('  时序（近 ' + out.timeline.length + ' 条）：' + JSON.stringify(out.timeline.slice(0, 5)));
    return;
  }
  /* 2026-11-27 行业顶尖能力：5 个分析入口 + 回填校验。都读 --<name>=<json文件>（内联 JSON 也认）。
     机器只做结构性计算（分层/证伪/打折/扩散/不确定），语义判断仍是 agent 的活。 */
  const analysisParts = [
    { flag: '--fact-extract', name: 'fact-extract', mod: 'tenonrail-fact-extract.cjs', fn: 'factExtract' },
    { flag: '--falsify-scan', name: 'hypothesis-falsify', mod: 'tenonrail-hypothesis-falsify.cjs', fn: 'hypothesisFalsify' },
    { flag: '--uncertainty', name: 'uncertainty-flag', mod: 'tenonrail-uncertainty-flag.cjs', fn: 'uncertaintyFlag' },
    { flag: '--repro', name: 'reproduction-discount', mod: 'tenonrail-reproduction-discount.cjs', fn: 'reproductionDiscount' },
    { flag: '--impact', name: 'impact-spread', mod: 'tenonrail-impact-spread.cjs', fn: 'impactSpread' },
  ];
  const hitPart = analysisParts.filter(function (p) {
    return process.argv.some(function (a) { return a.indexOf(p.flag) === 0; });
  })[0];
  if (hitPart) {
    const data = readJsonArg([hitPart.flag.replace(/^--/, '')]);
    if (data == null) return 2;
    /* 执行与死胡同联动交给独立零件（debug-analysis-dispatch），main 不堆调用逻辑 */
    const r = require('./lib/tenonrail-debug-analysis-dispatch.cjs').debugAnalysisDispatch({
      part: hitPart, data: data, wrapKey: hitPart.name === 'fact-extract' ? 'lines' : '',
    });
    console.log(r.line);
    return;
  }
  /* 根因定 → 中控派发写稿。保留原默认预览，实际派发须点名原任务与证据。 */
  if (process.argv.indexOf('--to-draft') >= 0) {
    const hd = require('./lib/tenonrail-debug-handoff.cjs');
    const input = {
      target: argVal('target'), symptom: argVal('symptom'), rootCause: argVal('root-cause'), fix: argVal('fix'),
      claimText: argVal('claim') ? (function () {
        try { return fs.readFileSync(argVal('claim'), 'utf8'); } catch (e) { return ''; }
      })() : '',
    };
    if (process.argv.includes('--dispatch-draft')) {
      const grant = require('./lib/tenonrail-console-gate.cjs').verifyAction(REPO, 'tenonrail-daily-debug', process.argv.slice(2));
      if (!grant.ok) { console.error('[排障→写稿] ' + grant.why); process.exitCode = 7; return; }
      const { taskId } = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
      const projectPaths = require('./lib/tenonrail-paths.cjs');
      const project = projectPaths.currentProject()?.project;
      const bus = require('./lib/tenonrail-console-bus.cjs');
      const handoffRunId=process.env.TENONRAIL_CONSOLE_RUNID;
      const child=/^product-[a-f0-9]{64}$/.test(taskId||'');
      return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(projectPaths.projectHome(), 'skill-task-'+taskId, () => {
        const evidence=bus.inspect();
        if(!activeDispatch(evidence,project,taskId,handoffRunId))throw Error('原单已变更或派发失效');
        const origin=child?input.symptom:require('./tenonrail-intent-map.cjs').revisions({taskId,project}).at(-1)?.effective;
        if(!origin || input.symptom && input.symptom.trim()!==origin.trim())throw Error('原任务与交接诉求不符');
        bus.record({kind:'debug-transfer',project,taskId,handoffRunId});
        const query={project,taskId,original:origin,target:input.target,claimText:input.claimText,fix:input.fix,current:handoffRunId};
        const verified=child?require('./tenonrail-chain-run.cjs').productDebugEvidence(query):investigationFor(query);
        if(!verified?.ok)throw Error(verified?.why||'原单取证核验失败');
        const {sourceRunId,digest,claimDigest,reportDigest}=verified;
        const probe=require('./lib/tenonrail-debug-recurrence.cjs');
        input.symptom=origin;
        const report=probe.review(origin || input.symptom);
        if (report?.active) {
          const incident=report.escalations?.at(-1);
          if (incident && !evidence.rows.some(r=>r.kind==='debug-recurrence' && r.project===project
              && r.taskId===taskId && r.incident===incident.id)) {
            bus.record({kind:'debug-recurrence',project,taskId,incident:incident.id,sourceRunId:process.env.TENONRAIL_CONSOLE_RUNID,
              current:report.current,investigation:incident});
          }
          if (!probe.allowHandoff(report,input)) {
            console.error('[跨提交排障] 暂停沿用原修法 '+JSON.stringify(report));process.exitCode=3;return;
          }
        }
        const prior = evidence.rows.findLast(row => row.kind==='draft-accepted' && row.taskId===taskId && row.project===project);
        if (prior) {
          const bound=evidence.rows.findLast(r=>r.kind==='debug-handoff' && r.project===project && r.taskId===taskId
            && r.target===input.target && r.sourceRunId===sourceRunId && r.digest===digest && r.runId===prior.runId && r.plan===prior.plan);
          if(!bound || evidence.rows.some(r=>r.project===project && r.taskId===taskId && r.kind==='draft-superseded'
              && evidence.rows.indexOf(r)>evidence.rows.indexOf(prior)))throw Error('先前受理稿未绑定本次取证或已撤稿');
          const safePlan = /^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(prior.plan) && fs.existsSync(path.join(REPO,prior.plan));
          if (!safePlan) { console.error('[排障→写稿] 原稿回执存在，稿件无法回读。'); process.exitCode=7; return; }
          process.stdout.write(JSON.stringify({ ...prior, ok:true, reused:true }) + '\n');
          return;
        }
        const receipt = hd.dispatchDraft(input, taskId);
        if(receipt.ok)bus.record({kind:'debug-handoff',project,taskId,handoffRunId,sourceRunId,digest,claimDigest,reportDigest,
          target:input.target,plan:receipt.plan,runId:receipt.runId});
        process.stdout.write(JSON.stringify(receipt) + '\n');
        process.exitCode = receipt.ok ? 0 : 3;
      }).catch(error => {
        console.error('[排障→写稿] '+error.message);process.exitCode=7;
      });
    }
    if(argVal('task-id')){
      const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
      const check=investigationFor({...input,project,taskId:argVal('task-id'),original:input.symptom});
      console.log('[排障补证核验] '+JSON.stringify({...check,preview:true,delivered:false}));
      return check.ok?0:3;
    }
    const res = hd.handoff(input);
    /* 2026-11-27：交接写稿时把「进度卡」一并摊给 agent——不齐就点名缺什么。
       不硬拦（agent 判断优先，机器不越权），但让"跑一半/抄近路"无处藏。 */
    let progressCard = '';
    try {
      const claim=hd.parseClaim(input.claimText);
      const prog=claimProgress(input.claimText,{...claim,rootCause:claim.rootCause||input.rootCause},input.fix);
      progressCard = '\n[排障进度] ' + prog.next + (prog.gaps.length ? '（缺：' + prog.gaps.join('、') + '）' : '') + '\n';
    } catch (eP) { progressCard = ''; }
    /* 2026-11-27：召唤回填校验——若本笔带 --answer（agent 回填），先校验质量再放行。
       不合格就点名缺什么（不硬拦，agent 判断优先），防"回填了但没回填到点上"。 */
    let handoffCard = '';
    if (argVal('answer')) {
      try {
        const hv = require('./lib/tenonrail-handoff-verify.cjs').handoffVerify({
          question: argVal('question'), answer: argVal('answer'), resumeAt: argVal('resume-at'),
        });
        handoffCard = '\n[回填校验] ' + hv.verdict + '\n';
      } catch (eH) { handoffCard = ''; }
    }
    process.stdout.write(hd.render(res) + progressCard + handoffCard);
    return;
  }
  /* 无参 / 只有开关没有查库动作参数 → usage（不查库、不落盘）。
     2026-11-25 实战坑：无参直接查了 2h 库，违反"先用无参 usage 读命令面"的工具纪律。 */
  if (process.argv.indexOf('--usage') >= 0 || process.argv.indexOf('--guide') >= 0 || !hasQueryArg()) {
    process.stdout.write(usage() + '\n');
    return;
  }
  const dumped = argVal('dump');
  const repair=require('./tenonrail-repair-table.cjs');
  const filters=Object.fromEntries(passArgList().map(a=>[a.slice(2,a.indexOf('=')),a.slice(a.indexOf('=')+1)]));
  const raw=dumped ? JSON.parse(fs.readFileSync(path.resolve(REPO,dumped),'utf8'))
    : require('./lib/tenonrail-log-auto-query.cjs').withQuery(passArgList().concat('--detail'),(_,data)=>data);
  const data=repair.selectRepairData(raw,filters);
  if(raw.truncated || (raw.windowCount && !raw.items.length)) throw Error('查询明细缺失或截断，不能形成完整分层');
  const danOut=repair.renderRepairTable(data);
  const digest=require('crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const directory=path.join(REPO,'.tenonrail','debug',digest);
  fs.mkdirSync(directory,{recursive:true});
  const OUT=path.join(directory,'daily.md'), LAYERS=path.join(directory,'.tmp-root-layers.json');
  const FALSIFY=argVal('falsify')||path.join(directory,'falsify.md');
  const CLAIM=argVal('claim')||path.join(directory,'claim.md');
  const items = data.items;
  const groups=Object.create(null);
  const otaSet = {};
  items.forEach(function (it) {
    const ex = parseExtra(it.extra);
    const probe = probeOf(it);
    const reason = String(ex.reason || '');
    const key = probe + ':' + reason;
    const ota = String(it.ota_revision || ex.ota || it.ota_raw || '');
    otaSet[ota] = (otaSet[ota] || 0) + 1;
    if (!groups[key]) {
      groups[key] = { probe: probe, reason: reason, n: 0, ids: [], otas: {}, apk: it.app_version || '', sample: it, extra: ex };
    }
    groups[key].n += 1;
    groups[key].otas[ota] = (groups[key].otas[ota] || 0) + 1;
    if (groups[key].ids.length < 3) groups[key].ids.push(it.id);
  });

  const telemetry = [];
  const unfixed = [];
  const latent = [];
  const broke = [];
  const probeFalse = [];
  const other = [];
  const shippedProbe = {};
  SHIPPED.forEach(function (s) {
    const k = String(s.key || '');
    const i = k.lastIndexOf(':');
    const p = i > 0 ? k.slice(0, i) : k;
    if (!shippedProbe[p] || otaNum(s.ota) < shippedProbe[p]) shippedProbe[p] = otaNum(s.ota);
  });
  Object.keys(groups).forEach(function (key) {
    const g = groups[key];
    const tel = telemetryOnly(g.probe,g.reason);
    const walk = OPEN_WALK[key];
    const shipped = SHIPPED.filter(function (s) { return s.key === key; })[0];
    const maxOta = Math.max.apply(null, Object.keys(g.otas).map(otaNum).concat([0]));
    if (tel) {
      telemetry.push(g);
      return;
    }
    if (walk && walk.bucket === 'probe-false') {
      probeFalse.push({ g: g, walk: walk });
      return;
    }
    if (shipped && maxOta >= otaNum(shipped.ota)) {
      unfixed.push({ g: g, shipped: shipped, walk: walk || shipped, origin: '修过没修好' });
      return;
    }
    if (walk && walk.bucket === 'unfixed') {
      unfixed.push({ g: g, walk: walk, origin: '修过没修好' });
      return;
    }
    if (walk && walk.bucket === 'open') {
      latent.push({ g: g, walk: walk, origin: '一直有没发现' });
      return;
    }
    const famOta = shippedProbe[g.probe];
    if (famOta && maxOta >= famOta) {
      broke.push({
        g: g,
        origin: '疑修坏',
        walk: { walk: '同探针族已有进包刀，本 reason 未进 SHIPPED/OPEN_WALK。先穷扫是否修坏旁路。', best: '禁止按 reason 改产品。对照现网赋值后再归来源。' }
      });
      return;
    }
    other.push(g);
  });

  function attachLayer(g) {
    const c = rootLayer.classify(g.probe, g.reason, g.extra || {});
    /* 代码追踪器（2026-11-26）：层剧本没覆盖的探针，不喂答案表，而是**自己去打开代码**：
       从症状/探针词 grep 候选文件 → 逐枝找赋值 → git blame → 把 `path:line` 填进 open 作候选。
       机器摆证据，是不是根因仍由内驱动的五句自审判——不是把已知路径抄给它。 */
    if (!c.open || !c.open.length) {
      try {
        const tracer = require('./lib/tenonrail-code-tracer.cjs');
        const tr = tracer.trace({ probe: g.probe, reason: g.reason,
          symptom: String((g.extra && (g.extra.symptom || g.extra.reason)) || '') }, { top: 8, maxCites: 6 });
        if (tr.ok && tr.cites.length) {
          /* open 必须是纯路径（root-layer 的 checkWalkCite 用 rel 查 openSet）——
             行号与原文放 note 给 agent 参照，不塞进 open 破坏 claim 校验。 */
          const paths = [];
          tr.cites.forEach(function (x) { if (paths.indexOf(x.file) < 0) paths.push(x.file); });
          c.open = paths;
          c.traced = { cites: tr.cites.length, words: tr.words, by: 'code-tracer' };
          c.note = (c.note ? c.note + '；' : '') + '代码追踪器打开 ' + paths.length + ' 文件/' + tr.cites.length
            + ' 处赋值候选：' + tr.cites.slice(0, 2).map(function (x) { return x.cite; }).join('；')
            + '（含 git），仍须五句自审判根因';
        }
      } catch (eTr) { /* 追踪失败不挡排障，保留原样 */ }
    }
    g.layer = c;
    return c;
  }

  function lineG(g, extra) {
    const c = g.layer || attachLayer(g);
    let claimPeek = '';
    try {
      if (fs.existsSync(CLAIM)) claimPeek = fs.readFileSync(CLAIM, 'utf8');
    } catch (ePeek) {
      claimPeek = '';
    }
    const driveCard = rootLayer.formatDrive(c, /TODO|待填/.test(claimPeek) ? '' : claimPeek);
    return '- `' + g.probe + '` `reason=' + g.reason + '` ×' + g.n +
      ' id=' + g.ids.join(',') +
      ' ota=' + Object.keys(g.otas).join('|') +
      '\n  **' + rootLayer.lineOf(c) + '**' +
      (driveCard ? '\n' + driveCard.split('\n').map(function (L) { return '  ' + L; }).join('\n') : '') +
      (extra ? '\n  ' + extra : '');
  }

  const faultBags = []
    .concat(unfixed.map(function (x) { return x.g; }))
    .concat(latent.map(function (x) { return x.g; }))
    .concat(broke.map(function (x) { return x.g; }))
    .concat(probeFalse.map(function (x) { return x.g; }))
    .concat(other);
  faultBags.forEach(attachLayer);
  const layerRows = faultBags.map(function (g) {
    return {
      probe: g.probe,
      reason: g.reason,
      n: g.n,
      ids: g.ids,
      layer: g.layer.layer,
      class: g.layer.class,
      allowLedger: g.layer.allowLedger,
      open: g.layer.open,
      forbid: g.layer.forbid,
      passWhen: g.layer.passWhen,
      note: g.layer.note,
    };
  });
  fs.writeFileSync(LAYERS, JSON.stringify({ since: data.since, until: data.until, rows: layerRows }, null, 2), 'utf8');

  const lines = [];
  lines.push('# 日常排障 ' + String(data.since || '') + ' → ' + String(data.until || ''));
  lines.push('');
  lines.push('窗内 ' + items.length + ' 行。OTA：' + JSON.stringify(otaSet));
  lines.push('');
  lines.push('两条脚本：本文件只排障。写方案另跑 `tenonrail-plan-gate.cjs --text` / `--shell` / `--check`。本脚本不调方案闸。');
  lines.push('定层依据 '+LAYERS+'。对照提示仅供查找，须分组核对。');
  lines.push('');
  lines.push('## 不是故障（记账/白名单） ' + telemetry.length);
  telemetry.forEach(function (g) { lines.push(lineG(g, '来源：不是故障。已进 TELEMETRY。')); });
  lines.push('');
  lines.push('## 来源：修过没修好 ' + unfixed.length);
  unfixed.forEach(function (x) {
    lines.push(lineG(x.g, '来源：修过没修好。索引（非根因）：' + (x.walk.walk || '') + ' 对照提示：' + (x.walk.best || (x.shipped && x.shipped.best) || '')));
  });
  lines.push('');
  lines.push('## 来源：一直有没发现 ' + latent.length);
  latent.forEach(function (x) {
    lines.push(lineG(x.g, '来源：一直有没发现。索引：' + x.walk.walk + ' 对照提示：' + x.walk.best));
  });
  lines.push('');
  lines.push('## 来源：疑修坏 ' + broke.length);
  broke.forEach(function (x) {
    lines.push(lineG(x.g, '来源：疑修坏。' + x.walk.walk));
  });
  lines.push('');
  lines.push('## 来源：探针误报 ' + probeFalse.length);
  probeFalse.forEach(function (x) {
    lines.push(lineG(x.g, '来源：探针误报。索引：' + x.walk.walk + ' 对照提示：' + x.walk.best));
  });
  lines.push('');
  lines.push('## 来源：未分桶（先穷扫再归） ' + other.length);
  other.forEach(function (g) { lines.push(lineG(g, '来源：未分桶。禁止按 reason 改产品。')); });
  lines.push('');
  lines.push('## 写方案前核对（脚本不判语义，Agent 填；闸只核字样）');
  lines.push('每条故障须写出：来源： / 层= / 深层根因（失效|覆盖|删掉|没包住） / 对照主流音频APP： / 行业最优解： / 选用： / 更合适： / 根因确认：现象 extra 改完从→到 / 改完能否消。');
  lines.push('核实根因后通过原排障任务交接写稿。');
  lines.push('');
  let claimForDrive = '';
  try {
    if (fs.existsSync(CLAIM)) claimForDrive = fs.readFileSync(CLAIM, 'utf8');
  } catch (eCd) {
    claimForDrive = '';
  }
  if (/TODO|待填/.test(claimForDrive)) claimForDrive = '';
  const driveBlock = rootLayer.formatDriveBlock(layerRows, claimForDrive);
  lines.push(driveBlock.trimEnd());
  lines.push('');
  lines.push('## Agent 下一步（跟内驱动当前步；闸只拦错）');
  lines.push('0. **先读上节「内驱动」卡片**：须打开 / 不能停 / 还可走 / 再下一步。未走完不准结案。');
  lines.push('1. 先看每条 **层=**（机器定层）。禁止把分桶「对照提示」当已选定最优解。对照提示=索引（非根因）。');
  lines.push('2. 打开该层 `打开：` 列表里的函数，走到那一次赋值。一两层且非跨域 → 当轮只改那一次。`允许记账刀=是` 才许只改 reason/persist。');
  lines.push('3. 出声慢 / `layer=auth`：拆 authMs/prepMs/seekHit；禁止藏慢（§4.2-645/646）。');
  lines.push('4. 按探针将已核验的证伪材料和日志摘要写入 '+FALSIFY);
  lines.push('5. 听感层须核验两处文件行锚和原文，写入 '+CLAIM);
  lines.push('5b. **结案前自审（§4.2-650）**：硬锚齐了先自问「现在是不是根因？」五句。答否或记账 → `root-ask-miss`。');
  lines.push('5c. **脚本追问（§4.2-651）**：自审过了读卡片「本轮追问」——一轮只答一句写进 claim（追问·1/·2 → 函数尽头须 `=`/`return` → 下一层还有：无 → 追问·尽头：是）→ 再跑 settle。像对话往上顶到函数尽头。`root-chase-miss` 红则按问句继续。');
  lines.push('6. **L4 复测**：发版后再查库 `--after-dump=`；坏值仍在 → 红。claim「复测状态：已过」才准已验（§4.2-647）。');
  lines.push('7. 回主人：来源 / 层 / 深层根因 / 复测 / `闸：`；内驱动步数；自审+追问尽头皆「是」。');
  lines.push('');

  const body = lines.join('\n');
  fs.writeFileSync(OUT, body, 'utf8');
  const DRIVE_OUT = path.join(directory,'drive.md');
  fs.writeFileSync(DRIVE_OUT, driveBlock, 'utf8');

  // 先生成本轮分组和所需证据，再验收。留空项，不拿范例或前次运行替代证伪。
  const next=path.join(directory,'evidence-needed.md');
  fs.writeFileSync(next,['日志摘要：'+digest,'每个探针单列一节，以「探针：完整探针名」开头。各列两个互不蕴含的候选、真实行锚及能区分它们的反例。证据核对通过不等于修复完成。','证伪材料文件 '+FALSIFY,'根因核验文件 '+CLAIM].join('\n'),'utf8');
  process.stdout.write(danOut+'\n[定层] '+OUT+'\n'+body+'\n');
  const settle=require('./tenonrail-debug-settle.cjs');
  const results=[...new Set(faultBags.map(g=>g.probe).filter(Boolean))].map(probe=>
    settle.assessEvidence({dump:data,digest,probe,falsifyPath:FALSIFY}));
  if(!results.length) results.push({ok:false,verdict:'no-fault',line:'本窗无已定位的故障探针，不作结案。'});
  for(const result of results) settle.printResult(result);
  const settleExit=results.every(r=>r.ok)?0:3;
  process.exitCode=settleExit;
  if(settleExit)console.error('[待取证] 见 '+next+'，本次尚未结案。');
  /* 收工写账：把本窗能力边界（未建层剧本）上报，进化机 --intake 才叫得醒。
     没有缺口也报（成功账），同一窗口 runId 幂等。 */
  if (process.env.TENONRAIL_NO_WORK_REPORT !== '1') {
    const closed = writeClose(data, layerRows, settleExit);
    if(!closed.ok) process.exitCode=2;
    process.stderr.write('[排障机→收工账] ' + (closed.ok ? okText(closed) : '未上报（' + (closed.why || '跳过') + '）') + '\n');
  }
}

function okText(r) {
  return r.skipped ? '幂等跳过' : '已写 ' + (r.row ? r.row.signals.length + ' 条信号' : '');
}

/* 只有直接运行才查库/写盘；被 require 时纯函数可用、无副作用（模块边界，审查机可维护维度）。 */
if (require.main === module) Promise.resolve().then(()=>main()).then(code=>{
  if(Number.isInteger(code)) process.exitCode=code;
}).catch(error=>{console.error('[排障未完成] '+error.message);process.exitCode=2;});

module.exports = { usage, hasQueryArg, extractSignals, selfCheck, diagnose, investigationFor, liveInvestigation };
