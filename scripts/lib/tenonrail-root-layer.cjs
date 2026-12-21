'use strict';
/**
 * 日常排障 · 定层（真根因入口）。对照提示 ≠ 层判定。
 * 闸不理解赋值语义：只定 layer / open / forbid / allowLedger。
 * L3 硬锚（§4.2-648）：行号落点 + 层关键词 + 反引号原文落附近 + 路径∈open。
 */

const fs = require('fs');
const path = require('path');

function num(v, d) {
  const n = Number(v);
  return isFinite(n) ? n : d;
}

/** 各听感层：硬锚附近须命中之一 */
const LAYER_KEYS = {
  auth: ['signedUrlStillFresh', 'playback_url', 'urlOf', 'resolveTrackUrl', '_audioExpiresAt'],
  prep: ['runPrepCut', 'doPrepare', 'hitPrep', 'prepMiss', 'mark.prep'],
  lane: ['laneMs', 'SdyFetchLane', 'holdFly', 'abortStale', 'lanePri'],
  identity: ['_loadWantId', 'seekToTrack', 'tidMis', '_cutPending', 'plugTid'],
  playlist:['curId','around_id','scrollTop','scheduleCenter','requestAnimationFrame','acceptWin'],
  transport:['authMs','trackId','_nativeUrl','playback_url','AbortController','buffered','cutN','_wantPlaying','seekHit'],
  presentation:['panel.hidden','panelHidden','overlay','openMs','pendingMini','__tenonrailMiniExpandPending','nativePlat'],
  'hear-other': ['_resolvePlayUrl', 'settlePlayWorkAccept', 'function load'],
  /* vue 岛宿主显隐（2026-11-26 实战）：mini 走 run() 绕过 mount 守卫那类。
     关键词全是代码真实标识，硬锚仍须贴原文，不是放宽判据。 */
  'vue-island': ['hostEl', 'SdyIslandHost.run', 'el.hidden', 'createElement', 'player-mini-vue', 'o.mount', 'function run', 'insertBefore'],
  unknown: [],
};

const CITE_RE =
  /((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)/g;
const PAIR_RE =
  /((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)[ \t]+`([^`]{6,240})`/g;

function fileLines(root, rel) {
  const abs = path.join(root, String(rel || '').replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8').split(/\r?\n/);
}

function windowText(lines, line1, pad) {
  const i = line1 - 1;
  if (!lines || i < 0 || i >= lines.length) return '';
  const a = Math.max(0, i - pad);
  const b = Math.min(lines.length, i + pad + 1);
  return lines.slice(a, b).join('\n');
}

/**
 * 逼走到头的证据核：至少一对 路径:行号 `原文`，路径∈open，行在文件内，
 * 附近有层关键词，原文落在该行±5。
 */
function checkWalkCite(claimText, hear, root) {
  const src = String(claimText || '');
  const repo = root || path.join(__dirname, '..', '..');
  const openSet = {};
  hear.forEach(function (h) {
    (h.open || []).forEach(function (f) {
      openSet[f] = h.layer;
    });
  });
  const pairs = [];
  PAIR_RE.lastIndex = 0;
  let m;
  while ((m = PAIR_RE.exec(src))) {
    pairs.push({ rel: m[1], line: Number(m[2]), tick: m[3].trim() });
  }
  if (!pairs.length) {
    return {
      bad: true,
      why: '听感层须至少一对「路径:行号」紧邻反引号原文（逼打开文件粘贴）',
    };
  }
  let okPair = 0;
  const okByLayer = {};
  const errs = [];
  pairs.forEach(function (p) {
    if (!openSet[p.rel]) {
      errs.push('硬锚不在层 open 列表：' + p.rel + ':' + p.line);
      return;
    }
    const lines = fileLines(repo, p.rel);
    if (!lines) {
      errs.push('路径不存在：' + p.rel);
      return;
    }
    if (p.line < 1 || p.line > lines.length) {
      errs.push('行号越界：' + p.rel + ':' + p.line + '（文件 ' + lines.length + ' 行）');
      return;
    }
    const win = windowText(lines, p.line, 5);
    const layer = openSet[p.rel];
    const keys = LAYER_KEYS[layer] || LAYER_KEYS.unknown;
    if (keys.length) {
      const hit = keys.some(function (k) {
        return win.indexOf(k) >= 0;
      });
      if (!hit) {
        errs.push(
          '附近无层关键词（' +
            layer +
            ' 须 ' +
            keys.slice(0, 3).join('/') +
            '…）：' +
            p.rel +
            ':' +
            p.line
        );
        return;
      }
    }
    if (win.indexOf(p.tick) < 0) {
      errs.push('原文不在 ' + p.rel + ':' + p.line + ' 附近±5：`' + p.tick.slice(0, 48) + '`');
      return;
    }
    okPair += 1;
    okByLayer[layer] = (okByLayer[layer] || 0) + 1;
  });
  if (!okPair) {
    return {
      bad: true,
      why: errs[0] || '无有效走到头硬锚',
    };
  }
  const missLayer = hear.filter(function (h) {
    return !okByLayer[h.layer];
  });
  if (missLayer.length) {
    return {
      bad: true,
      why:
        '听感层 ' +
        missLayer
          .map(function (h) {
            return h.layer;
          })
          .join(',') +
        ' 缺少落到 open 文件且关键词+原文齐的硬锚（' +
        (errs[0] || '错行/错原文') +
        '）',
    };
  }
  // 另核：证伪第二文件也要有路径:行号（可无原文），且与主锚不同文件
  CITE_RE.lastIndex = 0;
  const cites = [];
  while ((m = CITE_RE.exec(src))) {
    cites.push(m[1]);
  }
  const uniq = {};
  cites.forEach(function (c) {
    uniq[c] = 1;
  });
  if (Object.keys(uniq).length < 2) {
    return {
      bad: true,
      why: '须两个不同文件的路径:行号（证伪第二枝；可只一行号）',
    };
  }
  return { bad: false, okPair: okPair, warns: errs };
}

function classify(probe, reason, extra) {
  const p = String(probe || '');
  const r = String(reason || '');
  const ex = extra && typeof extra === 'object' ? extra : {};

  // 对照实际引擎与目标。超时上报不能单凭名字当成慢，也不能用 seek 返回值认定已经出声。
  if ((p==='native-play.cut' && ['cut-timeout','cut-stuck','engine-other','flush-nat-miss'].includes(r))
      || (p==='playlist.pick' && ['fail','seek-miss'].includes(r))
      || (p==='native-play.prefetch' && r==='eng-lag') || (p==='queue.activate' && r==='defer-cut')) {
    const same=!!ex.engTid && !!ex.wantId && String(ex.engTid)===String(ex.wantId);
    const old=!!ex.engTid && !!ex.cutFromId && String(ex.engTid)===String(ex.cutFromId);
    return {layer:'identity',class:'hear',allowLedger:false,
      open:['content/player-shell/tenonrailPlayerNative.js','content/js/tenonrailLoadCut.js',
        'content/player-shell/nativePlaylistSeekHit.js','content/js/tenonrailContentPlay.js','content/js/tenonrailQueueActivate.js',
        'content/js/tenonrailPlaylistPickCut.js','content/js/tenonrailCutMissHit.js'],
      forbid:['persist-only','reason-as-root','hide-slow'],
      passWhen:'手选曲目、实际音频地址、引擎与画面在同一次切曲中一致。逆序回包和续播均不能覆盖新选择',
      note:(same?'采样已到目标，核对超时判定与对齐顺序':old?'采样仍在原曲，追到取址和原生切换':'沿点选、取址、引擎和标题逐层核实')+'。只判排查方向，不按探针名断定播错。'};
  }

  if(p==='playlist.window' && ['pin','around-miss','around-retry','busy','no-act'].includes(r)){
    return {layer:'playlist',class:'hear',allowLedger:false,
      open:['content/player-shell/miniPlaylistWindow.js','content/player-shell/tenonrailPlaylistPadCenter.js',
        'content/player-shell/tenonrailPlaylistOpenPinProbe.js','content/player-shell/tenonrailPlaylistEdgeScroll.js'],
      forbid:['reason-as-root','persist-only'],passWhen:'同一次点选的可见行、选中行和高亮一致，旧响应和双帧回调不拉回',
      note:'对照 curId、相邻窗口、滚动和重试先后。重试与定位不单独证明播错。'};
  }
  if((p==='native-play.cut' && r==='yp403-reload') || (p==='player-start.load' && r==='load-fail')
    || (p==='exoplayer' && ex.error_code_name==='ERROR_CODE_IO_BAD_HTTP_STATUS' && num(ex.http,0)>=400)
    || (p==='player-start.work' && r==='work-fail' && num(ex.cutN,0)!==1)
    || (p==='native-play.buffer' && r==='rebuf' && num(ex.pos??ex.currentTime,-1)>0)
    || (p==='player-keep.play' && r==='halted')){
    const keep=p==='player-keep.play',buffer=p==='native-play.buffer';
    const files=keep?['player-shell/tenonrailPlayerKeepPlay','js/tenonrailKeepPlay','player-shell/tenonrailPlayerNative']
      :buffer?['js/nativePlayDiagProbe','player-shell/tenonrailPlayerNative','player-shell/playerCore']
      :['js/tenonrailPlayAuthFetch','js/tenonrailAudioAccess','js/tenonrailLoadCut','player-shell/tenonrailPlayerNative',
        'player-shell/nativePlaylistTimeout','js/tenonrailPlayWorkSettle'];
    return {layer:'transport',class:'hear',allowLedger:false,open:files.map(f=>'content/'+f+'.js'),
      forbid:['reason-as-root','hide-slow','persist-only'],passWhen:'本次目标与引擎一致，出声与进度推进均有证据',
      note:keep?'对照 want、playing、主动暂停和自然曲终':buffer?'核验非零进度下的缓冲和恢复':
        '从本次取址追到超时、重试和原生切换。过往 HTTP 成功不能代替本次结果。'};
  }
  if((p==='full-player.open'||p==='mini-bar.expand') && ['blank','slow'].includes(r)){
    return {layer:'presentation',class:'hear',allowLedger:false,
      open:['content/js/tenonrailOpenSheetDefer.js','content/player-shell/miniPlayerBar.js','content/player-shell/tenonrailPlayerOpenClose.js'],
      forbid:['reason-as-root','hide-slow','persist-only'],passWhen:'核对同帧实际挂载、可见内容和标题，区别延迟探针与持续空白',
      note:'按所有者、面板可见性和打开时间对照，瞬时 blank 不能证明最终画面空白。'};
  }

  if (p === 'player-start.work' && (r === 'slow' || r === 'seek-miss')) {
    const auth = num(ex.authMs, -1);
    const prep = num(ex.prepMs, -1);
    const seek = num(ex.seekHit, -1);
    const lane = num(ex.laneMs, -1);
    const fetch = num(ex.fetchMs, -1);
    if (auth < 0 && prep < 0) {
      return {
        layer: 'unknown',
        class: 'hear',
        allowLedger: false,
        open: ['content/js/tenonrailPlayWorkSettle.js'],
        forbid: ['hide-slow', 'persist-only'],
        passWhen: '补齐 authMs/prepMs/seekHit 后再定层',
        note: 'slow 缺拆层字段 → 先补探针，禁止改 settle 门槛',
      };
    }
    if (auth >= 500) {
      return {
        layer: 'auth',
        class: 'hear',
        allowLedger: false,
        open: [
          'content/js/tenonrailAudioAccess.js',
          'content/js/tenonrailAudioAccessFresh.js',
          'content/js/tenonrailPrefetchArm.js',
        ],
        forbid: ['hide-slow', 'persist-only', 'settle-threshold'],
        passWhen: 'authMs→近 0（按下预取后短回）',
        note:
          'authMs=' +
          auth +
          ' prepMs=' +
          prep +
          ' seekHit=' +
          seek +
          ' laneMs=' +
          lane +
          ' fetchMs=' +
          fetch +
          ' → 慢在鉴权拿地址，禁止藏 slow',
      };
    }
    if (prep >= 500) {
      return {
        layer: 'prep',
        class: 'hear',
        allowLedger: false,
        open: [
          'content/player-shell/nativePlaylistSeekHit.js',
          'content/js/tenonrailMissWait.js',
        ],
        forbid: ['hide-slow', 'persist-only'],
        passWhen: 'prepMs 降到正常 prepare',
        note: 'prepMs=' + prep + ' → 慢在 Exo/prepare',
      };
    }
    if (lane >= 200) {
      return {
        layer: 'lane',
        class: 'hear',
        allowLedger: false,
        open: ['content/js/tenonrailFetchLane.js', 'content/js/tenonrailPlayDirectFetch.js'],
        forbid: ['hide-slow'],
        passWhen: 'laneMs→0',
        note: 'laneMs=' + lane + ' → 慢在车道排队',
      };
    }
    return {
      layer: 'hear-other',
      class: 'hear',
      allowLedger: false,
      open: ['content/js/tenonrailPlayWorkSettle.js', 'content/player-shell/playerCore.js'],
      forbid: ['hide-slow'],
      passWhen: 'totalMs 降且拆层字段说明变快层',
      note: 'slow 但不在 auth/prep/lane 主阈，继续穷扫 load 链',
    };
  }

  if (r === 'tid-mis' || (p === 'player-start.work' && r === 'tid-mis')) {
    const cutP = num(ex.cutP, 0);
    if (cutP === 1) {
      return {
        layer: 'ledger-cut-window',
        class: 'ledger',
        allowLedger: true,
        open: ['content/js/tenonrailCutTimeStale.js'],
        forbid: [],
        passWhen: '切窗 cutP=1 时不记 tid-mis',
        note: 'cutP=1 过渡窗 → 允许只改结算；cutP=0 真身份错另层',
      };
    }
    return {
      layer: 'identity',
      class: 'hear',
      allowLedger: false,
      open: [
        'content/player-shell/nativePlaylistSeekHit.js',
        'content/js/tenonrailCutTimeStale.js',
        'content/js/tenonrailLoadCut.js',
      ],
      forbid: ['persist-only'],
      passWhen: '听见 id === 要点 id',
      note: 'cutP=0 仍 tid-mis → 须打开引擎 id 写入，禁止只 persist',
    };
  }

  if (r === 'work-fail' && num(ex.cutN, 0) === 1) {
    return {
      layer: 'ledger-cut-cancel',
      class: 'ledger',
      allowLedger: true,
      open: ['content/js/tenonrailPlayWorkSettle.js'],
      forbid: [],
      passWhen: 'cutN=1 不 work-fail',
      note: '被下一刀切走 → 允许结算早退',
    };
  }

  if (r === 'seek-stale-exp') {
    return {
      layer: 'ledger-stale-probe',
      class: 'ledger',
      allowLedger: true,
      open: [
        'content/player-shell/nativePlaylistSeekHit.js',
        'content/js/tenonrailCutMissHit.js',
      ],
      forbid: [],
      passWhen: 'seek-stale-exp 不入库；产品仍走 afterMiss 现签',
      note: '产品枝已 missPrepareWant；本层可只改 persist',
    };
  }

  if (r === 'miss' && p === 'native-play.cut') {
    return {
      layer: 'ledger-prep-reason',
      class: 'ledger',
      allowLedger: true,
      open: ['content/player-shell/nativePlaylistSeekHit.js'],
      forbid: [],
      passWhen: 'prepare ok 时 reason≠miss',
      note: 'prepare 成功仍 miss → 记账；不加快出声',
    };
  }

  if (r === 'rebuf' && num(ex.pos != null ? ex.pos : ex.currentTime, -1) === 0) {
    return {
      layer: 'ledger-rebuf-start',
      class: 'ledger',
      allowLedger: true,
      open: ['content/js/nativePlayDiagProbe.js'],
      forbid: [],
      passWhen: 'pos=0 不起播当 rebuf',
      note: '起播缓冲分桶',
    };
  }

  if (r === 'ui-miss' && /home\.(type|ticai|heji)-rec/.test(p)) {
    return {
      layer: 'ledger-strip-scroll',
      class: 'ledger',
      allowLedger: true,
      open: ['content/js/tenonrailHomeRecStripVis.js'],
      forbid: [],
      passWhen: '滚动态不 ui-miss；贴顶半遮仍 miss',
      note: '横条滚动态误报',
    };
  }

  if (r === 'login-required') {
    return {
      layer: 'ledger-login',
      class: 'ledger',
      allowLedger: true,
      open: ['content/js/tenonrailCrashLog.js'],
      forbid: [],
      passWhen: 'login-required 不入库',
      note: '未登录引导 ≠ 崩溃',
    };
  }

  if (r === 'yi-not-700' || r === 'label-off-center') {
    return {
      layer: 'ledger-probe-contract',
      class: 'ledger',
      allowLedger: true,
      open: ['content/js/tenonrailNativeEnterColor.js'],
      forbid: [],
      passWhen: '探针对齐行为表合同',
      note: '探针合同，不改冻结字重对错',
    };
  }

  return {
    layer: 'unknown',
    class: 'unknown',
    allowLedger: false,
    open: [],
    forbid: ['reason-as-root'],
    passWhen: '穷扫到决定现象的那一次赋值',
    note: '未建层剧本：对照提示只是索引，禁止按 reason 改产品',
  };
}

function lineOf(c) {
  return (
    '层=' +
    c.layer +
    ' class=' +
    c.class +
    ' 允许记账刀=' +
    (c.allowLedger ? '是' : '否') +
    ' 打开：' +
    (c.open && c.open.length ? c.open.join(' ') : '（无）') +
    ' 禁止：' +
    (c.forbid && c.forbid.length ? c.forbid.join(',') : '无') +
    ' 修好判据：' +
    c.passWhen +
    '｜' +
    c.note
  );
}

/**
 * 内驱动剧本（§4.2-649/650）：闸拦错；本表指路。
 * 推进「打开 → 贴硬锚 → 结案前自审（是不是根因？）→ 改 → 复测」。
 */
const ASK_FOOT =
  '结案前自审（答不出=未结束 · §4.2-650）：自审·记账或赋值：赋值|记账；自审·谁让条件为真：调用方路径:行号；自审·四选一：失效|覆盖|删掉|没包住；自审·从→到能消：是|否；自审·是不是根因：是|否（否→再往前）';

const ASK_STEP = {
  do:
    '结案前自审：现在是不是根因？答五句写入 claim（记账或赋值 / 谁让条件为真 / 四选一 / 从→到能消 / 是不是根因）',
  also: '答「否」或停在 accept/reason → 再往上打开谁让条件成立；禁止结案',
  doneHint: '五句齐且「是不是根因：是」「从→到能消：是」「记账或赋值：赋值」',
};

const CHASE_STEP = {
  do:
    '脚本追问到函数尽头（§4.2-651）：按卡片「本轮追问」答一轮 → 再跑 settle；须 追问·1/·2 + 函数尽头 + 下一层还有：无 + 追问·尽头：是',
  also: '停在 if 条件不算尽头；须落到 `=`/`return` 那一次赋值；下一层还有：有 → 继续贴追问·N',
  doneHint: 'checkRootChase 绿',
};

const DRIVE = {
  auth: {
    total: 7,
    neverStop: [
      'reason=slow / 对照提示当根因',
      'persist / 藏 slow / 只改 settle 门槛',
      '只写路径:行号字样、不打开文件粘原文',
      '分桶「修过没修好」当已查完',
      '贴硬锚就结案、不问是不是根因',
    ],
    steps: [
      {
        do:
          '打开 `content/js/tenonrailAudioAccess.js` → `resolveTrackUrl` / `signedUrlStillFresh`（Fresh 假那一枝写到 return）',
        also: '还可：Fresh 真仍慢 → 查 get_audio/网络；Fresh 假 → 记下过期 `playback_url`',
        doneHint: 'claim 已有该文件 `路径:行号` + 反引号原文',
      },
      {
        do:
          '打开 `content/js/tenonrailPrefetchArm.js` → 装包读 `playback_url`/`urlOf`；对照 `tenonrailAudioAccessFresh.js`',
        also: '还可：清过期→arm.start→再 Fresh；禁止只改记账',
        doneHint: '证伪第二文件已有 `路径:行号`（可先无原文）',
      },
      {
        do:
          '两处硬锚贴进 `.workbuddy/tmp/root-claim.md`（路径∈open、行号落点、附近层关键词、原文±5）+ 深层根因四选一',
        also: '失效|覆盖|删掉|没包住；禁止 TODO 占位',
        doneHint: '`settle --layers --claim` 过 walk-cite',
      },
      ASK_STEP,
      CHASE_STEP,
      {
        do: '对着那一次赋值改产品（或写维修方案精确实现）；claim 写改完从→到与「复测状态：待复测」',
        also: '听感层禁止只 persist',
        doneHint: '产品已改且 claim 标待复测',
      },
      {
        do:
          '发版后再查库 → `--after-dump` → settle；`authMs≥500` 仍在则红，不准已验',
        also: '过了把「复测状态」改「已过」再回主人',
        doneHint: 'L4 `recheck-ok`',
      },
    ],
  },
  prep: {
    total: 6,
    neverStop: ['reason=slow 当根因', 'persist 冒充 prep 已修', '假硬锚', '不问是不是根因'],
    steps: [
      {
        do: '打开 `content/player-shell/nativePlaylistSeekHit.js` → prepare / hitPrep 那一枝',
        also: '对照 `tenonrailMissWait.js` 是否空等',
        doneHint: 'claim 已有 prepare 链 `路径:行号` + 原文',
      },
      {
        do: '打开 `content/js/tenonrailMissWait.js` 证伪第二枝；贴 claim',
        also: '深层根因四选一',
        doneHint: 'walk-cite 绿',
      },
      ASK_STEP,
      CHASE_STEP,
      {
        do: '改决定 prepMs 的那一次赋值；claim「复测状态：待复测」',
        also: '禁止藏 slow',
        doneHint: '待复测',
      },
      {
        do: 'after-dump：prepMs≥500 仍在 → 红',
        also: '已过才准已验',
        doneHint: 'L4 绿',
      },
    ],
  },
  lane: {
    total: 6,
    neverStop: ['掐邻居车道当修法', 'reason 当根因', '假硬锚', '不问是不是根因'],
    steps: [
      {
        do: '打开 `content/js/tenonrailFetchLane.js` → holdFly / abort 与 play 互杀边界',
        also: '先读 `docs/鲁班锁-全站车道说明.md`',
        doneHint: '车道赋值 `路径:行号` + 原文',
      },
      {
        do: '打开 `content/js/tenonrailPlayDirectFetch.js` 证伪；贴 claim',
        also: '深层根因四选一',
        doneHint: 'walk-cite 绿',
      },
      ASK_STEP,
      CHASE_STEP,
      {
        do: '改决定 laneMs 的赋值；待复测',
        also: '禁止因小废大掐推荐',
        doneHint: '待复测',
      },
      {
        do: 'after-dump：laneMs≥200 仍在 → 红',
        also: '已过才准已验',
        doneHint: 'L4 绿',
      },
    ],
  },
  identity: {
    total: 6,
    neverStop: ['只 persist tid-mis', 'cutP=1 过渡当真错', '假硬锚', '不问是不是根因'],
    steps: [
      {
        do: '打开 `content/player-shell/nativePlaylistSeekHit.js` → 引擎 id / seek 写入',
        also: '先写听见 id 与要点 id',
        doneHint: '写入方 `路径:行号` + 原文',
      },
      {
        do: '打开 `content/js/tenonrailLoadCut.js` 或 `tenonrailCutTimeStale.js` 证伪；贴 claim',
        also: 'tid-mis 核对 cutP。卡住、超时和点选失败另查旧请求的地址与新目标是否串用',
        doneHint: 'walk-cite 绿',
      },
      ASK_STEP,
      CHASE_STEP,
      {
        do: '改最后写入引擎 id 的那一次；待复测',
        also: '禁止只改 reason',
        doneHint: '待复测',
      },
      {
        do: 'after-dump 核对切曲身份、原故障和复测样本。仍有错配、超时、卡住或点选失败时继续追查',
        also: '已过才准已验',
        doneHint: 'L4 绿',
      },
    ],
  },
  'hear-other': {
    total: 5,
    neverStop: ['藏 slow', '对照提示当根因', '未穷扫就改 settle', '不问是不是根因'],
    steps: [
      {
        do: '打开 `content/js/tenonrailPlayWorkSettle.js` + `playerCore.js` load 链，拆哪一段吃时间',
        also: '对照 auth/prep/lane 字段是否漏报',
        doneHint: '点名慢段 `路径:行号` + 原文',
      },
      {
        do: '证伪第二文件；贴 claim；深层根因',
        also: 'walk-cite',
        doneHint: 'claim 过闸',
      },
      ASK_STEP,
      CHASE_STEP,
      {
        do: '改慢段赋值 → 待复测 → after-dump',
        also: '禁止只降门槛',
        doneHint: 'L4 绿或仍待复测',
      },
    ],
  },
  unknown: {
    total: 2,
    neverStop: ['按 reason 改产品', '对照提示当选用', '未穷扫挂探针'],
    steps: [
      {
        do: '未建层剧本：按分桶索引打开会走到的函数，穷扫到那一次赋值再归来源',
        also: '现网对上就改；对不上再补探针字段',
        doneHint: '能写出层或补齐 extra 后再跑定层',
      },
      {
        do: '定层成功后跟该层剧本；禁止本步就结案',
        also: '写 claim / falsify',
        doneHint: '层≠unknown 或探针已挂',
      },
    ],
  },
  _ledger: {
    total: 2,
    neverStop: ['把记账刀写成听感已修', '跳过打开 open 列表核对合同'],
    steps: [
      {
        do: '本层允许记账刀：打开 `打开：` 列表核对探针合同，只改 reason/persist',
        also: '禁止顺手改听感赋值',
        doneHint: '合同与改点写进回复',
      },
      {
        do: '回主人：来源=探针误报/记账；层=本 ledger；不写「出声已修」',
        also: '听感坏值另条走听感剧本',
        doneHint: '表有层列且未冒充听感',
      },
    ],
  },
};

const followPlayback={
  playlist:['核对旧高亮与新点选的曲目、索引和居中目标','先让旧请求迟到，再单独禁用双帧滚动对照。分别记录窗口、位置和实际引擎'],
  transport:['沿本笔取址、重试、装载与引擎状态时间线定位失败阶段','分别复演迟回、超时、续播和主动接管。核对地址来源与时间码，排除复用上次的读数'],
  presentation:['核对页面所有者、遮罩与内容可见的时刻','逐帧对照首帧上报与页面稳定时的实际显示']
};
for(const [name,[start,control]] of Object.entries(followPlayback)){
  DRIVE[name]={total:5,neverStop:['只看上报名称','沿用其他曲目回执','只改统计口径'],steps:[
    {do:start,also:'打开本组给出的生产文件，追到写入处',doneHint:'同一操作的先后与文件行号'},
    {do:control,also:'至少两处实际行锚并列出反例',doneHint:'证伪另一种解释'},
    ASK_STEP,CHASE_STEP,{do:'同场景用后续版本核验实际结果',also:'查无样本不能宣告已修',doneHint:'复测通过'}]};
}
function driveScript(layer, allowLedger) {
  if (allowLedger) return DRIVE._ledger;
  return DRIVE[layer] || DRIVE.unknown;
}

/**
 * 结案前自审（§4.2-650）：形态闸，不审语义对错。
 * 答「否」/「记账」= 未到尽头，逼再往前。
 */
function checkRootAsk(claimText) {
  const src = String(claimText || '');
  const checks = [
    {
      re: /自审·记账或赋值：\s*(赋值|记账)/,
      why: '缺「自审·记账或赋值：赋值|记账」',
    },
    {
      re: /自审·谁让条件为真：[^\n]*((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java):\d+)/,
      why: '缺「自审·谁让条件为真：」+ 调用方路径:行号',
    },
    {
      re: /自审·四选一：\s*(失效|覆盖|删掉|没包住)/,
      why: '缺「自审·四选一：」失效|覆盖|删掉|没包住',
    },
    {
      re: /自审·从→到能消：\s*(是|否)/,
      why: '缺「自审·从→到能消：是|否」',
    },
    {
      re: /自审·是不是根因：\s*(是|否)/,
      why: '缺「自审·是不是根因：是|否」',
    },
  ];
  for (let i = 0; i < checks.length; i++) {
    if (!checks[i].re.test(src)) {
      return { bad: true, why: checks[i].why + '（结案前自审 · §4.2-650）' };
    }
  }
  if (/自审·记账或赋值：\s*记账/.test(src)) {
    return {
      bad: true,
      why: '自审停在记账行 → 未到尽头，再往前打开决定现象的赋值',
    };
  }
  if (/自审·是不是根因：\s*否/.test(src)) {
    return {
      bad: true,
      why: '自审答「不是根因」→ 未到尽头，再往上打开谁让条件成立',
    };
  }
  if (/自审·从→到能消：\s*否/.test(src)) {
    return {
      bad: true,
      why: '自审答「从→到不能消」→ 未到尽头，换那一次赋值再问',
    };
  }
  return { bad: false };
}

function askOk(claimText) {
  return !checkRootAsk(claimText).bad;
}

const CHASE1_RE =
  /追问·1：[^\n]*((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)[ \t]+`([^`]{6,240})`/;
const CHASE2_RE =
  /追问·2：[^\n]*((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)[ \t]+`([^`]{6,240})`/;
const CHASE_END_RE =
  /函数尽头：[^\n]*((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)[ \t]+`([^`]{6,240})`/;

/**
 * 脚本追问（§4.2-651）：像对话一样一轮一问，逼到函数尽头赋值。
 * 不理解语义；只核形态 + 尽头行附近须像赋值（= 或 return）。
 */
function chaseProgress(claimText) {
  const src = String(claimText || '');
  const q1 = CHASE1_RE.exec(src);
  const q2 = CHASE2_RE.exec(src);
  const end = CHASE_END_RE.exec(src);
  const more = /下一层还有：\s*(有|无)/.exec(src);
  const done = /追问·尽头：\s*(是|否)/.exec(src);
  return {
    q1: q1 ? { rel: q1[1], line: Number(q1[2]), tick: q1[3].trim() } : null,
    q2: q2 ? { rel: q2[1], line: Number(q2[2]), tick: q2[3].trim() } : null,
    end: end ? { rel: end[1], line: Number(end[2]), tick: end[3].trim() } : null,
    more: more ? more[1] : '',
    doneFlag: done ? done[1] : '',
  };
}

/** 本轮只印一句追问（脚本↔Agent 对话） */
function formatChaseAsk(claimText) {
  const p = chaseProgress(claimText);
  const lines = [];
  lines.push('### 本轮追问（脚本问 · Agent 答进 claim · 再跑 settle · §4.2-651）');
  if (!p.q1) {
    lines.push(
      '问：错走法那一次在哪？打开函数写到 return/赋值，贴 `追问·1：路径:行号 `原文``'
    );
    return lines.join('\n');
  }
  if (!p.q2) {
    lines.push(
      '问：谁让「追问·1」那个条件成立？打开调用方，贴 `追问·2：路径:行号 `原文``（须另一文件）'
    );
    return lines.join('\n');
  }
  if (!p.end) {
    lines.push(
      '问：决定主人看见的那一次赋值在哪？贴 `函数尽头：路径:行号 `原文``（附近须有 = 或 return，禁止只停 if）'
    );
    return lines.join('\n');
  }
  if (!p.more) {
    lines.push(
      '问：函数尽头再往上还有决定这一枝的赋值吗？答 `下一层还有：有`（继续追问·N）或 `下一层还有：无`'
    );
    return lines.join('\n');
  }
  if (p.more === '有') {
    lines.push(
      '问：你写了「下一层还有：有」——再贴一层 `追问·3：路径:行号 `原文``，然后把「下一层还有」改成「无」或继续有'
    );
    return lines.join('\n');
  }
  if (p.doneFlag !== '是') {
    lines.push(
      '问：现在是不是已经走到决定现象的赋值尽头？确认后写 `追问·尽头：是`（仍怀疑写「否」并继续追问）'
    );
    return lines.join('\n');
  }
  lines.push('追问链形态已齐。闸不保证语义对；改产品前仍须你打开核对。');
  return lines.join('\n');
}

function checkRootChase(claimText, root) {
  const src = String(claimText || '');
  const repo = root || path.join(__dirname, '..', '..');
  const p = chaseProgress(src);

  if (!p.q1) {
    return { bad: true, why: '缺追问·1（错走法 路径:行号 `原文`）', ask: formatChaseAsk(src) };
  }
  if (!p.q2) {
    return { bad: true, why: '缺追问·2（调用方，另一文件）', ask: formatChaseAsk(src) };
  }
  if (p.q1.rel === p.q2.rel) {
    return {
      bad: true,
      why: '追问·1 与追问·2 须两个不同文件（调用方穷扫）',
      ask: formatChaseAsk(src),
    };
  }
  // 硬核原文落点
  function verifyPair(label, hit) {
    const lines = fileLines(repo, hit.rel);
    if (!lines) return label + ' 路径不存在：' + hit.rel;
    if (hit.line < 1 || hit.line > lines.length) {
      return label + ' 行号越界：' + hit.rel + ':' + hit.line;
    }
    const win = windowText(lines, hit.line, 5);
    if (win.indexOf(hit.tick) < 0) {
      return label + ' 原文不在附近±5：`' + hit.tick.slice(0, 48) + '`';
    }
    return '';
  }
  let err = verifyPair('追问·1', p.q1) || verifyPair('追问·2', p.q2);
  if (err) return { bad: true, why: err, ask: formatChaseAsk(src) };

  if (!p.end) {
    return { bad: true, why: '缺函数尽头：路径:行号 `原文`', ask: formatChaseAsk(src) };
  }
  err = verifyPair('函数尽头', p.end);
  if (err) return { bad: true, why: err, ask: formatChaseAsk(src) };

  const endLines = fileLines(repo, p.end.rel);
  const endLineText = endLines[p.end.line - 1] || '';
  const assignRe = /(?:^|[^=!<>])=(?!=)|\breturn\b/;
  // 只认「这一行」或粘贴原文本身像赋值；禁止用±5 里邻居 return 冒充尽头
  const looksAssign = assignRe.test(endLineText) || assignRe.test(p.end.tick);
  if (!looksAssign) {
    return {
      bad: true,
      why:
        '函数尽头这一行不像赋值（无 = 或 return）→ 再往下找到那一次赋值再贴',
      ask: [
        '### 本轮追问（脚本问 · Agent 答进 claim · 再跑 settle · §4.2-651）',
        '问：你贴的尽头行是条件/记账。打开同一函数找到 `=` 或 `return` 那一行，重写 `函数尽头：路径:行号 `原文``',
      ].join('\n'),
    };
  }

  if (!p.more) {
    return { bad: true, why: '缺「下一层还有：有|无」', ask: formatChaseAsk(src) };
  }
  if (p.more === '有') {
    const q3 = /追问·3：[^\n]*((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java)):(\d+)[ \t]+`([^`]{6,240})`/.exec(
      src
    );
    if (!q3) {
      return {
        bad: true,
        why: '下一层还有：有 → 须继续贴追问·3，或改成「无」',
        ask: formatChaseAsk(src),
      };
    }
    return {
      bad: true,
      why: '下一层还有：有 → 追问未收敛；把「下一层还有」改为「无」并确认函数尽头，或再往上',
      ask: formatChaseAsk(src),
    };
  }
  if (p.doneFlag === '否') {
    return {
      bad: true,
      why: '追问·尽头：否 → 继续往上打开，禁止结案',
      ask: formatChaseAsk(src.replace(/追问·尽头：\s*否/, '')),
    };
  }
  if (p.doneFlag !== '是') {
    return { bad: true, why: '缺「追问·尽头：是」', ask: formatChaseAsk(src) };
  }
  return { bad: false, ask: formatChaseAsk(src) };
}

function chaseOk(claimText, root) {
  return !checkRootChase(claimText, root).bad;
}

/** 根据 claim 文本推断当前步（1-based）；无 claim → 第 1 步 */
function inferDriveStep(layerName, claimText, openList, allowLedger) {
  const script = driveScript(layerName, allowLedger);
  const total = script.steps.length;
  const src = String(claimText || '');
  const opens = Array.isArray(openList) ? openList : [];

  if (/复测状态：\s*已过|复测状态：\s*已验/.test(src)) {
    return {
      n: total,
      total: total,
      done: true,
      label: '走完（已标复测已过——仍须 after-dump 真绿才准已验）',
    };
  }

  let pairOnOpen = 0;
  const filesCited = {};
  PAIR_RE.lastIndex = 0;
  let m;
  while ((m = PAIR_RE.exec(src))) {
    filesCited[m[1]] = 1;
    if (opens.indexOf(m[1]) >= 0) pairOnOpen += 1;
  }
  CITE_RE.lastIndex = 0;
  while ((m = CITE_RE.exec(src))) {
    filesCited[m[1]] = 1;
  }
  const uniqFiles = Object.keys(filesCited).length;
  const firstOpenHit = opens.some(function (f) {
    return src.indexOf(f) >= 0;
  });
  const walkMorph =
    pairOnOpen >= 1 && uniqFiles >= 2 && /深层根因|失效|覆盖|删掉|没包住/.test(src);
  const asked = askOk(src);
  const chased = asked && chaseOk(src);

  if (allowLedger) {
    if (/来源：|ledger|记账|不入库/.test(src) && firstOpenHit) {
      return { n: 2, total: total, done: false, label: '第 2/' + total + ' 步 · 回主人记账口径' };
    }
    return { n: 1, total: total, done: false, label: '第 1/' + total + ' 步 · 核对记账合同' };
  }

  if (chased && /复测状态：\s*待复测/.test(src) && walkMorph) {
    return {
      n: total,
      total: total,
      done: false,
      label: '第 ' + total + '/' + total + ' 步 · L4 待 after-dump',
    };
  }
  if (chased && walkMorph) {
    const n = Math.max(1, total - 1);
    return {
      n: n,
      total: total,
      done: false,
      label: '第 ' + n + '/' + total + ' 步 · 改赋值 / 写精确实现',
    };
  }
  if (asked && walkMorph && !chased) {
    let chaseN = Math.max(1, total - 2);
    for (let i = 0; i < script.steps.length; i++) {
      if (script.steps[i] === CHASE_STEP || /脚本追问到函数尽头/.test(script.steps[i].do || '')) {
        chaseN = i + 1;
        break;
      }
    }
    return {
      n: chaseN,
      total: total,
      done: false,
      label: '第 ' + chaseN + '/' + total + ' 步 · 脚本追问到函数尽头',
    };
  }
  if (walkMorph && !asked) {
    let askN = Math.max(1, total - 3);
    for (let i = 0; i < script.steps.length; i++) {
      if (script.steps[i] === ASK_STEP || /是不是根因/.test(script.steps[i].do || '')) {
        askN = i + 1;
        break;
      }
    }
    return {
      n: askN,
      total: total,
      done: false,
      label: '第 ' + askN + '/' + total + ' 步 · 结案前自审（是不是根因？）',
    };
  }
  if (uniqFiles >= 2 || pairOnOpen >= 1) {
    const n = Math.min(3, total);
    return {
      n: n,
      total: total,
      done: false,
      label: '第 ' + n + '/' + total + ' 步 · 补齐 claim 硬锚+深层根因',
    };
  }
  if (firstOpenHit) {
    const n = Math.min(2, total);
    return {
      n: n,
      total: total,
      done: false,
      label: '第 ' + n + '/' + total + ' 步 · 打开第二文件证伪',
    };
  }
  return {
    n: 1,
    total: total,
    done: false,
    label: '第 1/' + total + ' 步 · 打开第一文件走到赋值',
  };
}

/**
 * @param {object} c classify 结果
 * @param {string} [claimText]
 * @returns {string} 多行卡片
 */
function formatDrive(c, claimText) {
  if (!c || !c.layer) return '';
  const script = driveScript(c.layer, c.allowLedger);
  const inf = inferDriveStep(c.layer, claimText, c.open, c.allowLedger);
  const idx = Math.min(Math.max(inf.n, 1), script.steps.length) - 1;
  const step = script.steps[idx];
  const lines = [];
  lines.push(
    '### 内驱动 · 层=' + c.layer + ' · ' + inf.label + (inf.done ? '' : '（未走完）')
  );
  lines.push('须打开：' + step.do);
  lines.push('不能停：' + (script.neverStop || []).join('；'));
  lines.push('还可走：' + (step.also || '无'));
  lines.push('走完本步：' + (step.doneHint || ''));
  if (!inf.done && idx + 1 < script.steps.length) {
    lines.push('再下一步：' + script.steps[idx + 1].do);
  }
  lines.push('修好判据：' + (c.passWhen || ''));
  if (!c.allowLedger && c.class === 'hear') {
    lines.push(ASK_FOOT);
    if (askOk(claimText || '')) {
      lines.push(formatChaseAsk(claimText || ''));
    }
  }
  return lines.join('\n');
}

/** 多条定层 → 去重层后印内驱动块 */
function formatDriveBlock(layerRows, claimText) {
  const seen = {};
  const cards = [];
  (Array.isArray(layerRows) ? layerRows : []).forEach(function (row) {
    if (!row || !row.layer) return;
    const key = row.layer + '|' + (row.allowLedger ? '1' : '0');
    if (seen[key]) return;
    seen[key] = 1;
    const c = {
      layer: row.layer,
      class: row.class,
      allowLedger: row.allowLedger,
      open: row.open,
      forbid: row.forbid,
      passWhen: row.passWhen,
      note: row.note,
    };
    cards.push(formatDrive(c, claimText));
  });
  if (!cards.length) {
    return [
      '## 内驱动',
      '本窗无定层行。先跑 daily-debug 定层；未知层跟 `unknown` 剧本穷扫。',
      '',
    ].join('\n');
  }
  return ['## 内驱动（闸拦错；这里指路 · §4.2-649）', ''].concat(cards).join('\n\n') + '\n';
}

/** claim 文本是否用记账假修听感层 */
function ledgerAsHear(claimText, layers) {
  const src = String(claimText || '');
  const list = Array.isArray(layers) ? layers : [];
  const hear = list.filter(function (x) {
    return x && x.class === 'hear' && x.allowLedger === false;
  });
  if (!hear.length) return { bad: false };
  if (!/深层根因|失效|覆盖|删掉|没包住/.test(src)) {
    return { bad: true, why: '听感层须写深层根因（失效|覆盖|删掉|没包住）' };
  }
  if (!/(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java):\d+/.test(src)) {
    return { bad: true, why: '听感层须路径:行号硬锚' };
  }
  const hide =
    /藏慢|不记\s*slow|total\s*<\s*3000[^\n]{0,40}slow|playing\s*&&\s*total\s*<\s*3000|persist:\s*false[^\n]{0,80}听感|只改\s*reason/.test(
      src
    );
  const pointsOpen = hear.some(function (h) {
    return (h.open || []).some(function (f) {
      const base = String(f).split('/').pop().replace(/\.js$/, '');
      return src.indexOf(f) >= 0 || src.indexOf(base) >= 0;
    });
  });
  if (hide && !pointsOpen) {
    return { bad: true, why: '听感层禁止用藏 slow/只改 reason 结案且未点名打开文件' };
  }
  if (/只改\s*(persist|reason|settle)|结算门槛|不入库.*已修|探针从有到无.*出声/.test(src) && !pointsOpen) {
    return { bad: true, why: '听感层禁止只改记账冒充已修' };
  }
  return { bad: false };
}

function checkRootClaim(opts) {
  const layers = Array.isArray(opts && opts.layers) ? opts.layers : [];
  const claim = String((opts && opts.claim) || '');
  const hear = layers.filter(function (x) {
    return x && x.class === 'hear' && !x.allowLedger;
  });
  if (!hear.length) {
    return { ok: true, verdict: 'root-claim-skip', line: '无听感硬层，不逼 root-claim' };
  }
  if (!claim.trim() || /TODO|待填|（待填）/.test(claim)) {
    return {
      ok: false,
      verdict: 'root-claim-missing',
      line:
        '听感层已定（' +
        hear.map(function (h) {
          return h.layer;
        }).join(',') +
        '）。回主人前须填 .workbuddy/tmp/root-claim.md：层 / 路径:行号 `原文` / 深层根因 / 改完从→到。禁止只改记账。',
    };
  }
  const bad = ledgerAsHear(claim, layers);
  if (bad.bad) {
    return { ok: false, verdict: 'ledger-as-hear', line: '假修听感：' + bad.why };
  }
  const walk = checkWalkCite(claim, hear, (opts && opts.root) || path.join(__dirname, '..', '..'));
  if (walk.bad) {
    return { ok: false, verdict: 'walk-cite-miss', line: '未走到头：' + walk.why };
  }
  const ask = checkRootAsk(claim);
  if (ask.bad) {
    return {
      ok: false,
      verdict: 'root-ask-miss',
      line:
        '结案前自审未过：' +
        ask.why +
        '。再往前走一层，禁止把贴硬锚当成已查完（§4.2-650）',
    };
  }
  const chase = checkRootChase(claim, (opts && opts.root) || path.join(__dirname, '..', '..'));
  if (chase.bad) {
    return {
      ok: false,
      verdict: 'root-chase-miss',
      line:
        '脚本追问未到函数尽头：' +
        chase.why +
        '（§4.2-651）\n' +
        (chase.ask || formatChaseAsk(claim)),
    };
  }
  return {
    ok: true,
    verdict: 'root-claim-ok',
    line:
      'root-claim 已过听感层（硬锚 ×' +
      walk.okPair +
      ' + 自审 + 追问到函数尽头）',
  };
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

function probeOfMsg(msg) {
  return require('./tenonrail-crash-log-probe.cjs').probeName(msg);
}

/**
 * L4 改完复测：afterDump 里听感层不得仍是坏值。
 * claim 写「复测状态：已过」或「已验」时必须带 afterDump；写「待复测」可跳过。
 */
function checkRootRecheck(opts) {
  const layers = Array.isArray(opts && opts.layers) ? opts.layers : [];
  const claim = String((opts && opts.claim) || '');
  const after = opts && opts.afterDump;
  const hear = layers.filter(function (x) {
    return x && x.class === 'hear' && !x.allowLedger;
  });
  if (!hear.length) {
    return { ok: true, verdict: 'recheck-skip', line: '无听感硬层，L4 跳过' };
  }
  const wantsDone = /复测状态：\s*已过|已验|L4\s*过|复测：\s*过/.test(claim);
  const pending = /复测状态：\s*待复测|待复测|未发版|未改完/.test(claim);
  const hasAfter = after && Array.isArray(after.items);
  if (!hasAfter) {
    if (wantsDone) {
      return {
        ok: false,
        verdict: 'recheck-missing',
        line:
          'claim 写了已验/复测已过，但缺 --after-dump。发版后再查库写入 .tmp-crash-logs-after.json 再跑 settle --recheck',
      };
    }
    if (pending) {
      return {
        ok: true,
        verdict: 'recheck-pending',
        line: 'L4 待复测（claim 已标）。宣布已验前须 --after-dump 再跑',
      };
    }
    return {
      ok: true,
      verdict: 'recheck-pending',
      line:
        'L4 未跑：听感层 claim 已过，但未给 --after-dump。回主人写已改/已验前必须复测',
    };
  }

  const items = after.items;
  const fails = [];
  if(after.truncated || (after.windowCount!=null && after.windowCount!==items.length))
    fails.push('复测明细截断或数量不符');

  function rowsMatching(probe, reason) {
    return items.filter(function (it) {
      const p = probeOfMsg(it);
      const ex = parseExtra(it && it.extra);
      if (probe && p !== probe) return false;
      if (reason && String(ex.reason || '') !== reason) return false;
      return true;
    });
  }

  hear.forEach(function (h) {
    const layer = String(h.layer || '');
    if (layer === 'auth' || layer === 'hear-other') {
      const bad = rowsMatching('player-start.work', 'slow').filter(function (it) {
        const auth = Number(parseExtra(it.extra).authMs);
        return isFinite(auth) && auth >= 500;
      });
      if (bad.length) {
        fails.push(
          '层=auth 复测仍有 authMs≥500 ×' +
            bad.length +
            ' id=' +
            bad
              .slice(0, 3)
              .map(function (x) {
                return x.id;
              })
              .join(',')
        );
      }
    }
    if (layer === 'prep') {
      const bad = rowsMatching('player-start.work', 'slow').filter(function (it) {
        const prep = Number(parseExtra(it.extra).prepMs);
        return isFinite(prep) && prep >= 500;
      });
      if (bad.length) {
        fails.push('层=prep 复测仍有 prepMs≥500 ×' + bad.length);
      }
    }
    if (layer === 'lane') {
      const bad = rowsMatching('player-start.work', 'slow').filter(function (it) {
        const lane = Number(parseExtra(it.extra).laneMs);
        return isFinite(lane) && lane >= 200;
      });
      if (bad.length) {
        fails.push('层=lane 复测仍有 laneMs≥200 ×' + bad.length);
      }
    }
    if(Object.hasOwn(followPlayback,layer)){
      const sample=rowsMatching(h.probe);
      if(!h.probe || !sample.length || !sample.some(it=>/^(?:ok|cut-ok|fast|overlay|web|aligned)$/.test(parseExtra(it.extra).reason)))
        fails.push('没有同场景正向记录 '+h.probe);
      if(!h.reason||sample.some(it=>parseExtra(it.extra).reason===h.reason ||
          (h.probe==='exoplayer' && num(parseExtra(it.extra).http,0)>=400)))fails.push('缺故障类别或同一异常仍在 '+h.probe);
    }
    if (layer === 'identity') {
      if(h.probe && h.probe!=='player-start.work'){
        const samples=rowsMatching(h.probe);
        const aligned=samples.some(it=>{
          const x=parseExtra(it.extra);
          return !!x.wantId && String(x.engTid)===String(x.wantId) && /^(?:ok|cut-ok|aligned)$/.test(x.reason);
        });
        if(!aligned) fails.push('缺少同探针目标与引擎已对齐的复测样本 '+h.probe);
        if(samples.some(it=>String(parseExtra(it.extra).reason||'')===h.reason))fails.push('原故障仍在 '+h.probe+':'+h.reason);
      }
      if(items.some(it=>probeOfMsg(it)==='native-play.cut' && ['cut-stuck','cut-timeout','engine-other','flush-nat-miss'].includes(parseExtra(it.extra).reason)))
        fails.push('复测仍有切曲卡住、超时或错配');
      const bad = rowsMatching('player-start.work', 'tid-mis').filter(function (it) {
        return Number(parseExtra(it.extra).cutP) === 0;
      });
      if (bad.length) {
        fails.push('层=identity 复测仍有 cutP=0 的 tid-mis ×' + bad.length);
      }
    }
  });

  if (fails.length) {
    return {
      ok: false,
      verdict: 'recheck-fail',
      line: 'L4 复测未过：' + fails.join('；') + '。禁止报已验。',
    };
  }
  return {
    ok: true,
    verdict: 'recheck-ok',
    line: 'L4 复测过：听感层 after-dump 无对应坏值',
  };
}

function selfTest() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const a = classify('player-start.work', 'slow', {
    authMs: 2442,
    prepMs: 27,
    seekHit: 0,
    laneMs: 0,
  });
  pass('slow auth layer', a.layer === 'auth' && a.allowLedger === false);
  const t = classify('player-start.work', 'tid-mis', { cutP: 1 });
  pass('tid-mis cutP1 ledger', t.layer === 'ledger-cut-window' && t.allowLedger === true);
  const t2 = classify('player-start.work', 'tid-mis', { cutP: 0, plugTid: '1', jsTid: '2' });
  pass('tid-mis cutP0 identity', t2.layer === 'identity' && t2.allowLedger === false);
  const cut=classify('native-play.cut','cut-stuck',{engTid:1,wantId:2,cutFromId:1});
  pass('按网络异常类型与 HTTP 状态定位，保留无明细的新异常',
    classify('exoplayer','other',{error_code_name:'ERROR_CODE_IO_BAD_HTTP_STATUS',http:403}).layer==='transport' &&
    classify('exoplayer','other',{}).layer==='unknown' && classify('playlist.window','no-act',{}).layer==='playlist');
  for(const [probe,reason,layer] of [['playlist.window','around-miss','playlist'],['player-start.load','load-fail','transport'],
      ['player-keep.play','halted','transport'],['mini-bar.expand','blank','presentation']]){
    const row={...classify(probe,reason,{}),probe,reason};
    const replay=names=>checkRootRecheck({layers:[row],claim:'复测状态：已过',
      afterDump:{items:names.map(reason=>({message:'[accept] '+probe,extra:{reason}}))}}).ok;
    pass(probe+' 分组定位与复验',row.layer===layer&&!row.allowLedger && row.open.length>=2
      && driveScript(layer)!==DRIVE.unknown && !replay([])&& !replay(['ok',reason]) && replay(['ok'])
      && classify(probe,'not-in-catalog',{}).layer==='unknown');
  }
  const replayCut=(items,truncated=false)=>checkRootRecheck({layers:[{...cut,probe:'native-play.cut',reason:'cut-stuck'}],
    claim:'复测状态：已过',afterDump:{items,truncated}}).ok;
  const mark=reason=>({message:'[accept] native-play.cut '+reason,extra:{reason,wantId:'2',engTid:'2'}});
  pass('切曲未到、已到和缺失分开。无样本、截断和换名超时不能验过',
    cut.layer==='identity' && !cut.allowLedger && cut.note.includes('仍在原曲')
    &&classify('native-play.cut','cut-stuck',{engTid:2,wantId:2}).note.includes('已到目标')
    &&classify('playlist.pick','fail',{}).layer==='identity'
    &&!replayCut([])&&!replayCut([mark('cut-stuck')])&&!replayCut([mark('cut-timeout')])
    &&!replayCut([mark('ok')],true)&&!replayCut([{...mark('ok'),extra:{reason:'ok'}}])&&replayCut([mark('ok')]));
  const missClaim = checkRootClaim({ layers: [a], claim: '' });
  pass('hear needs claim', !missClaim.ok && missClaim.verdict === 'root-claim-missing');
  const fake = checkRootClaim({
    layers: [a],
    claim: '深层根因：没包住。改 persist:false 探针从有到无。出声已修。content/js/tenonrailPlayWorkSettle.js:34',
  });
  pass('ledger as hear red', !fake.ok && fake.verdict === 'ledger-as-hear');
  /* §4.2-666：夹具不许写死现网行号。别人往被引文件里插一行，写死的坐标就失配，
     红话还指向一个不存在的缺陷（播放族刀落刀轮实测：resolveFresh 插在 resolveTrackUrl 之前，
     整件下移 19 行，`tenonrailAudioAccess.js:157` 与 `:153` 两处夹具一起假红）。
     按符号定位；找不到就 throw——不许退回写死行号，也不许返回 0 当成功。 */
  function lineOfSymbol(rel, needle) {
    const abs = path.join(__dirname, '..', '..', String(rel).split('/').join(path.sep));
    const src = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    for (let i = 0; i < src.length; i++) {
      if (src[i].indexOf(needle) >= 0) return i + 1;
    }
    throw new Error('夹具符号在现网找不到：' + rel + ' 的 `' + needle + '`（不许退回写死行号）');
  }
  /* 反向断言要用一个「±6 内确定没有该原文」的行号——写死偏移不行：被引文件里同一句可能出现两次
     （实测 `if (signedUrlStillFresh(track)) {` 在 tenonrailAudioAccess.js 就有 :157 与 :165 两处），
     偏 7 行仍落在另一处的容差窗里，反向断言就变成恒绿。 */
  function lineWithoutSymbol(rel, needle) {
    const abs = path.join(__dirname, '..', '..', String(rel).split('/').join(path.sep));
    const src = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    const hits = [];
    src.forEach(function (l, i) { if (l.indexOf(needle) >= 0) hits.push(i + 1); });
    for (let n = src.length; n >= 1; n--) {
      if (!hits.some(function (h) { return Math.abs(h - n) <= 6; })) return n;
    }
    throw new Error('找不到不含该原文的行：' + rel);
  }
  const AUTH_SRC = 'if (signedUrlStillFresh(track)) {';
  const ARM_SRC = "var cached = String(item.playback_url || urlOf(item.id) || '');";
  const AUTH_REL = 'content/js/tenonrailAudioAccess.js';
  const ARM_REL = 'content/js/tenonrailPrefetchArm.js';
  const AUTH_LINE = lineOfSymbol(AUTH_REL, AUTH_SRC);
  const ARM_LINE = lineOfSymbol(ARM_REL, ARM_SRC);
  const ARM_TICK = '`' + ARM_SRC + '`';
  const AUTH_TICK = '`' + AUTH_SRC + '`';
  const ASK_OK =
    '自审·记账或赋值：赋值\n自审·谁让条件为真：' + ARM_REL + ':' + ARM_LINE + '\n自审·四选一：没包住\n自审·从→到能消：是\n自审·是不是根因：是\n';
  const CHASE_OK =
    '追问·1：' + AUTH_REL + ':' + AUTH_LINE + ' ' + AUTH_TICK + '\n追问·2：' + ARM_REL + ':' + ARM_LINE + ' ' + ARM_TICK
    + '\n函数尽头：' + ARM_REL + ':' + ARM_LINE + ' ' + ARM_TICK + '\n下一层还有：无\n追问·尽头：是\n';
  const walkBody =
    '层=auth\n深层根因：没包住——过期 playback_url 挡 arm。\n错走法：' + AUTH_REL + ':' + AUTH_LINE + ' ' + AUTH_TICK
    + '\n证伪：' + ARM_REL + ':' + ARM_LINE + ' ' + ARM_TICK + '\n改完从→到：authMs 2442→近 0\n复测状态：待复测\n';
  const noAsk = checkRootClaim({ layers: [a], claim: walkBody });
  pass('walk without ask red', !noAsk.ok && noAsk.verdict === 'root-ask-miss');
  const askNo = checkRootClaim({
    layers: [a],
    claim:
      walkBody +
      '自审·记账或赋值：赋值\n自审·谁让条件为真：' + ARM_REL + ':' + ARM_LINE + '\n自审·四选一：没包住\n自审·从→到能消：是\n自审·是不是根因：否\n',
  });
  pass('ask no forces forward', !askNo.ok && askNo.verdict === 'root-ask-miss');
  const noChase = checkRootClaim({ layers: [a], claim: walkBody + ASK_OK });
  pass('ask without chase red', !noChase.ok && noChase.verdict === 'root-chase-miss');
  const endIf = checkRootClaim({
    layers: [a],
    claim:
      walkBody +
      ASK_OK +
      '追问·1：' + AUTH_REL + ':' + AUTH_LINE + ' ' + AUTH_TICK + '\n追问·2：' + ARM_REL + ':' + ARM_LINE + ' ' + ARM_TICK
      + '\n函数尽头：' + AUTH_REL + ':' + AUTH_LINE + ' ' + AUTH_TICK + '\n下一层还有：无\n追问·尽头：是\n',
  });
  pass('chase end on if red', !endIf.ok && endIf.verdict === 'root-chase-miss');
  const good = checkRootClaim({ layers: [a], claim: walkBody + ASK_OK + CHASE_OK });
  pass('good claim ok', good.ok && good.verdict === 'root-claim-ok');
  /* 反向断言：判据仍在对现网取证——把坐标挪离原文所在行，必须红（不红＝夹具被削成恒绿） */
  const drifted = checkRootClaim({
    layers: [a],
    claim: walkBody.replace(AUTH_REL + ':' + AUTH_LINE, AUTH_REL + ':' + lineWithoutSymbol(AUTH_REL, AUTH_SRC))
      .replace(ARM_REL + ':' + ARM_LINE, ARM_REL + ':' + lineWithoutSymbol(ARM_REL, ARM_SRC)),
  });
  pass('反向：夹具坐标漂离原文即红（判据仍对现网取证）',
    !drifted.ok && drifted.verdict === 'walk-cite-miss');
  const noTick = checkRootClaim({
    layers: [a],
    claim:
      '层=auth\n深层根因：没包住。\n错走法：' + AUTH_REL + ':' + AUTH_LINE + '\n证伪：' + ARM_REL + ':' + ARM_LINE + '\n改完从→到：authMs→0',
  });
  pass('no backtick tick red', !noTick.ok && noTick.verdict === 'walk-cite-miss');
  const wrongLine = checkRootClaim({
    layers: [a],
    claim:
      '层=auth\n深层根因：没包住。\n错走法：' + AUTH_REL + ':' + lineWithoutSymbol(AUTH_REL, AUTH_SRC) + ' ' + AUTH_TICK
      + '\n证伪：' + ARM_REL + ':' + lineWithoutSymbol(ARM_REL, ARM_SRC) + ' ' + ARM_TICK + '\n改完从→到：x',
  });
  pass('wrong line or tick red', !wrongLine.ok && wrongLine.verdict === 'walk-cite-miss');
  const led = checkRootClaim({ layers: [t], claim: '' });
  pass('ledger skip claim', led.ok && led.verdict === 'root-claim-skip');
  const pend = checkRootRecheck({
    layers: [a],
    claim: '复测状态：待复测\n深层根因：没包住\n' + AUTH_REL + ':' + AUTH_LINE,
  });
  pass('L4 pending ok', pend.ok && pend.verdict === 'recheck-pending');
  const missAfter = checkRootRecheck({
    layers: [a],
    claim: '复测状态：已过\n深层根因：没包住\n' + AUTH_REL + ':' + AUTH_LINE,
  });
  pass('L4 done needs after', !missAfter.ok && missAfter.verdict === 'recheck-missing');
  const stillSlow = checkRootRecheck({
    layers: [a],
    claim: '复测状态：已过',
    afterDump: {
      items: [
        {
          id: 9,
          message: '[accept] player-start.work',
          extra: { reason: 'slow', authMs: 3000, prepMs: 20, seekHit: 0, laneMs: 0 },
        },
      ],
    },
  });
  pass('L4 fail still auth', !stillSlow.ok && stillSlow.verdict === 'recheck-fail');
  const clean = checkRootRecheck({
    layers: [a],
    claim: '复测状态：已过',
    afterDump: {
      items: [
        {
          id: 10,
          message: '[accept] player-start.work',
          extra: { reason: 'slow', authMs: 40, prepMs: 20, seekHit: 1, laneMs: 0 },
        },
      ],
    },
  });
  pass('L4 ok auth low', clean.ok && clean.verdict === 'recheck-ok');
  const driveEmpty = formatDrive(a, '');
  pass(
    'drive auth step1',
    /内驱动 · 层=auth/.test(driveEmpty) &&
      /第 1\/7 步/.test(driveEmpty) &&
      /不能停：/.test(driveEmpty) &&
      /signedUrlStillFresh/.test(driveEmpty) &&
      /结案前自审|§4\.2-650/.test(driveEmpty)
  );
  const driveAsk = formatDrive(a, walkBody);
  pass('drive auth ask step', /结案前自审（是不是根因/.test(driveAsk));
  const driveChase = formatDrive(a, walkBody + ASK_OK);
  pass(
    'drive auth chase step',
    /脚本追问到函数尽头/.test(driveChase) && /本轮追问/.test(driveChase)
  );
  const driveClaim = formatDrive(a, walkBody + ASK_OK + CHASE_OK);
  pass('drive auth L4 pending', /L4 待 after-dump|第 7\/7 步/.test(driveClaim));
  const driveLed = formatDrive(t, '');
  pass('drive ledger step1', /允许记账|核对记账|第 1\/2 步/.test(driveLed));
  const block = formatDriveBlock(
    [{ layer: 'auth', class: 'hear', allowLedger: false, open: a.open, passWhen: a.passWhen }],
    ''
  );
  pass('drive block header', /## 内驱动/.test(block) && /§4\.2-649|内驱动/.test(block));
  return { ok: ok, lines: lines };
}

module.exports = {
  classify: classify,
  lineOf: lineOf,
  ledgerAsHear: ledgerAsHear,
  checkWalkCite: checkWalkCite,
  checkRootClaim: checkRootClaim,
  checkRootAsk: checkRootAsk,
  checkRootChase: checkRootChase,
  formatChaseAsk: formatChaseAsk,
  checkRootRecheck: checkRootRecheck,
  LAYER_KEYS: LAYER_KEYS,
  DRIVE: DRIVE,
  ASK_STEP: ASK_STEP,
  CHASE_STEP: CHASE_STEP,
  driveScript: driveScript,
  inferDriveStep: inferDriveStep,
  formatDrive: formatDrive,
  formatDriveBlock: formatDriveBlock,
  selfTest: selfTest,
};

if (require.main === module) {
  const r = selfTest();
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exit(r.ok ? 0 : 1);
}
