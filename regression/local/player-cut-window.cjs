'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 切曲真无缝补强 + 播放列表邻窗居中。
 * 未开刀：锁方案自测回归写满 + 本套件已备 !/ L2（开刀后生效）。
 * 已开刀：产品赋值 L2（目标 + 禁止错赋值）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { analyzeSuiteL2 } = require('../../scripts/lib/tenonrail-plan-l2.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const plan = read('docs/鲁班锁-切曲无缝与列表窗实施方案.md');
  const contracts = read('regression/domains/player-cut-window/contracts.json');
  const prophecy = read('regression/domains/player-cut-window/prophecy.md');
  const suiteSelf = read('regression/local/player-cut-window.cjs');
  const l2meta = analyzeSuiteL2(suiteSelf);

  pass('对照标准行', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('自测回归节', /## 17\. 自测回归|自测回归/.test(plan) && /目标赋值/.test(plan) && /禁止的错赋值/.test(plan));
  pass('严格把关节', /严格把关/.test(plan));
  pass('论证节', /## 16\. 论证|论证/.test(plan));
  pass('发版前全面检查', /发版前全面检查/.test(plan));
  pass('只改不发版与最后一轮', /只改不发版/.test(plan) && /最后一轮/.test(plan));
  pass('同一套视觉规格', /同一套视觉规格/.test(plan));
  pass('行为同一套或非枝特性', /行为同一套|非枝特性/.test(plan));
  pass('开层揭页结算', /开层\/揭页|揭页后结算|结算在开层后|开层完成后再/.test(plan));
  pass('层字段不得互斥', /层字段不得互斥|不得互斥/.test(plan));
  pass('空文案进 contracts', /邻居未预签仍整首 prepare/.test(contracts)
    && /随机连播预签失败仍可下一首/.test(contracts)
    && /切曲出声空档已写入 gapMs/.test(contracts)
    && /列表邻窗为空仍显示加载或暂无内容/.test(contracts)
    && /当前曲不在邻窗已回退扩窗/.test(contracts)
    && /旧接口无 around 回退首包/.test(contracts));
  pass('prophecy 指向方案', /切曲无缝与列表窗/.test(prophecy));
  pass('DEPLOY works.php', /'api\/content\/works\.php'/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('web-hotfiles works', /api\/content\/works\.php/.test(read('regression/manifests/web-hotfiles.cjs')));

  // 方案自测回归必须写满禁止列（未开刀也要写足，不准开刀再编）
  pass('方案禁止 D depth:0', /depth:\s*0/.test(plan) && /earlySeq = !pf\.live/.test(plan));
  pass('方案禁止 E 无 gapMs/heardMs', /gapMs|heardMs/.test(plan) && /didPrepare/.test(plan));
  pass('方案禁止 F miss 不 prepare', /miss/.test(plan) && /hitPrep/.test(plan));
  pass('方案禁止 G 仅 per_page=100', /around_id/.test(plan) && /per_page=100/.test(plan));
  pass('方案禁止 H 渲染中 scrollIntoView 当完工', /scrollIntoView/.test(plan) && /开层/.test(plan));
  pass('方案禁止 I 滚动 ≥100', /per_page≤20|per_page.*20/.test(plan) && /≥100|一次拉/.test(plan));
  pass('方案要求 strongForbid≥6', /strongForbid≥6|strongForbid>=6/.test(plan));
  pass('方案 L2 写出 !/ 形式', /!\//.test(plan));

  // 套件源码已备齐禁止断言（开刀后才对产品生效；未开刀也不得缺闸）
  pass('套件已备 L2 禁止≥6', l2meta.strongForbid >= 6);
  pass('套件含 L2 D/E/F/G/H/I 名', /L2 D：/.test(suiteSelf) && /L2 E：/.test(suiteSelf)
    && /L2 F：/.test(suiteSelf) && /L2 G：/.test(suiteSelf)
    && /L2 H：/.test(suiteSelf) && /L2 I：/.test(suiteSelf));

  const unopened = /状态：\*\*未开刀\*\*/.test(plan) || /状态：未开刀/.test(plan);
  pass('开刀状态可识别', /已开刀/.test(plan) || unopened);

  const skip = read('content/js/tenonrailRandomSkip.js');
    const seek = read('content/player-shell/nativePlaylistSeek.js')
      + read('content/player-shell/nativePlaylistSeekHit.js')
      + read('content/js/tenonrailAheadProbeExtra.js');
    const mini = read('content/player-shell/miniPlayerBar.js')
      + read('content/player-shell/miniPlaylistWindow.js');
    const works = read('api/content/works.php') + read('includes/media/works_around.php');
    const worksQ = read('includes/media/works_query.php');
    const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');

  // —— 下列 L2：已开刀才对产品红；未开刀时仍解析进 strongForbid 计数 ——
  if (unopened) {
    pass('未开刀：产品赋值待开刀后锁', true);
  } else {
    // D · 随机 live 预签
    pass('L2 D：禁止 live early depth:0', !/live: true, depth: 0, kind: 'ended'/.test(skip));
    pass('L2 D：禁止 earlySeq=!live 独活', !/earlySeq = !pf\.live &&/.test(seek));
    pass('L2 D：live 须 depth≥1 枝', /depth:\s*[1-9]|depth\s*>=\s*1|depth >= 1/.test(skip) || /depth:\s*1/.test(skip));

    // E · seek-wait 结算
    pass('L2 E：须有 gapMs 或 heardMs', /gapMs|heardMs/.test(seek));
    pass('L2 E：seek-wait 须回退 runPrepCut/doPrepare', /reason: 'seek-wait'[\s\S]{0,500}runPrepCut|runPrepCut[\s\S]{0,200}seek-wait/.test(seek));
    pass('L2 E：禁止 seek 已切 tid 仍空等 ready', /tidFast/.test(seek)
      && /tidNow === wantId/.test(seek));
    pass('L2 E：禁止 seek-wait 无 gapMs/heardMs',
      !(/reason: 'seek-wait'/.test(seek) && !/gapMs|heardMs/.test(seek)));

    pass('L2 F：miss 后须 runPrepCut', /reason: 'miss'[\s\S]{0,200}runPrepCut|runPrepCut[\s\S]{0,200}miss/.test(seek));
    pass('L2 F：禁止 miss 无 gapMs', !(/reason: 'miss'/.test(seek) && !/gapMs|heardMs/.test(seek)));
    pass('L2 F：miss 结算须带 gapMs 枝', /gapMs/.test(seek));
    pass('L2 F：禁止 miss 后 addThenSeek 当前曲', !/addThenSeek/.test(seek));
    pass('L2 F：禁止 addNext 满队静默丢', !/getMediaItemCount\(\) >= 3/.test(eng)
      && /removeMediaItem/.test(eng));
    pass('L2 D：earlySeq 播起即预签', /earlySeq = !!core\._nativePlaying/.test(seek)
      || /t >= 0\.4/.test(seek));
    pass('L2 D：live soft 预签', /kind: 'soft'/.test(skip)
      && (/depth: depth/.test(skip) || /depth:\s*[1-9]/.test(skip)));
    pass('L2 D：早切 primeEngineNext', /primeEngineNext/.test(skip));
    pass('L2 D：AheadBuffer 填窗', /SdyAheadBuffer\.fillNative/.test(seek) || /fillNative/.test(read('content/js/tenonrailAheadBuffer.js')));
    pass('L2 F：ready===true 才跳过 prepare', /st\.ready === true/.test(read('content/player-shell/nativePlaylist.js')));
    pass('L2 F：命中未就绪先短等再 prepare', /tidNow === wantId && readyNow[\s\S]{0,240}waitUntilNativeTrack/.test(seek));

    // G · works 邻窗
    pass('L2 G：works 认 around_id', /around_id/.test(works) || /around_id/.test(worksQ));
    pass('L2 G：禁止大体裁仅 per_page=100 无 around',
      !( /works\.php\?[^"'`]*per_page=100/.test(mini) && !/around_id/.test(mini) ));

    // H · 开层后居中
    pass('L2 H：首屏邻窗 around/before/after', /around_id|before=10|after=10|before:\s*10|after:\s*10/.test(mini));
    pass('L2 H：禁止仅 foreach scrollIntoView 当居中',
      !/li\.scrollIntoView\(\{ block: 'center' \}\)/.test(mini)
      || /is-open|afterOpen|centerCurrent|scrollTop/.test(mini));
    pass('L2 H：playlist.window 探针', /playlist\.window/.test(mini));
    pass('L2 H：开层顶底夹紧 scrollTop 中间才居中', /paddingTop/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /_tenonrailPad/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /offsetTop/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /maxSt/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /edge/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js')));

    // I · 滚动 ≤20
    pass('L2 I：滚动 per_page≤20', /per_page=20|per_page':\s*20|per_page:\s*20|per_page',\s*20/.test(mini));
    pass('L2 I：禁止滚动追加 per_page=100',
      !/loadMore[\s\S]{0,120}per_page=100|dir[\s\S]{0,80}per_page=100|anchor_id[\s\S]{0,80}per_page=100/.test(mini)
      || /per_page=20/.test(mini));

    // 否决 / 互斥
    pass('L2 否决：禁止 prepareStandby', !/prepareStandby\(/.test(eng));
    pass('L2 否决：禁止 takeStandby', !/takeStandby\(/.test(eng));
    pass('L2 互斥：保留 seek-prep-both', /seek-prep-both/.test(seek));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-cut-window', run };
