/**
 * §4.2-673：方案完美标准（刀心 / 真问题 / 行业最优 / 无漏洞）。
 * 闸只核节在、四维各有「结论：」、无漏洞维含「穷扫：」或「调用方穷扫：」。
 * 不审语义是否真完美（§4.3）。文档 ≥2026-10-20c 且「预修改：启动」的实施方案适用。
 */
'use strict';

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsPlanPerfection(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-20') return true;
  return day === '2026-10-20' && letter >= 'c';
}

function checkPlanPerfection(md, fails) {
  const ver = planDocVer(md);
  if (!needsPlanPerfection(ver)) return;
  if (!/预修改：启动/.test(String(md || '').slice(0, 1200))) return;
  const sec = extractSection(md, /方案完美标准/);
  if (!sec || sec.length < 80) {
    fails.push('文档≥2026-10-20c 预修改方案须独立节「方案完美标准」（规范 §4.2-673）');
    return;
  }
  const axes = [
    { label: '刀心：', hint: '正中刀心' },
    { label: '真问题：', hint: '能解决真问题' },
    { label: '行业最优：', hint: '行业最优解' },
    { label: '无漏洞：', hint: '无已知漏洞' },
  ];
  axes.forEach(function (ax) {
    if (!sec.includes(ax.label)) {
      fails.push('方案完美标准须「' + ax.label + '」行（' + ax.hint + '，§4.2-673）');
    }
  });
  axes.forEach(function (ax) {
    const i = sec.indexOf(ax.label);
    if (i < 0) return;
    const chunk = sec.slice(i, i + 1200);
    if (!/结论：/.test(chunk)) {
      fails.push('方案完美标准「' + ax.label + '」须同行或邻行写「结论：」（§4.2-673）');
    }
  });
  const hole = sec.indexOf('无漏洞：');
  if (hole >= 0) {
    const tail = sec.slice(hole, hole + 2500);
    if (!/穷扫：|调用方穷扫：/.test(tail)) {
      fails.push('方案完美标准「无漏洞：」须写「穷扫：」或「调用方穷扫：」闭合表（§4.2-673）');
    }
  }
}

/**
 * §4.2-680：同一新动作只许一个写入主人；新字段须有赋值；新函数须进回归先扫；
 * 形参现网不读必须写明不读。闸只核这些字面在稿里是否对得上，不审刀心对错。
 */
function checkSameActionOneWriter(md, fails) {
  const s = String(md || '');
  const ver = planDocVer(s);
  if (!ver) return;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (!(day > '2026-10-20' || (day === '2026-10-20' && letter >= 'd'))) return;
  if (!/预修改：启动/.test(s.slice(0, 1600))) return;
  if (/armModelAudio/.test(s) && /_nativeReady/.test(s)) {
    if (!/SdyPrefetchArmSync\.apply/.test(s)) {
      fails.push('预热写就绪旗必须点名既有 SdyPrefetchArmSync.apply，禁止第二写入主人（规范 §4.2-680）');
    }
    if (!/禁止[^。\n]{0,40}_nativeReady\s*=/.test(s) && !/禁止在 `tenonrailPlayerFollowArm\.js` 里写 `_nativeReady =`/.test(s)) {
      fails.push('须写明跟读预热件禁止直接赋值 _nativeReady（规范 §4.2-680）');
    }
  }
  if (/warmedFrom/.test(s) && !/ctx\.warmedFrom\s*=/.test(s)) {
    fails.push('新字段 warmedFrom 须写出赋值点 ctx.warmedFrom =（规范 §4.2-680）');
  }
  if (/resolveLatestTakeId/.test(s)) {
    if (!/items\[0\]\.id/.test(s)) {
      fails.push('新取号函数须写明 list 返回形状 items[0].id（规范 §4.2-680）');
    }
    const scan = extractSection(s, /回归先扫/) || '';
    if (!/follow-read\/list\.php/.test(scan)) {
      fails.push('新函数消费的 list.php 须进 §回归先扫（规范 §4.2-680）');
    }
  }
  if (/fromHomePlay\(w,\s*box\.player/.test(s) && !/第三参现网不读/.test(s)) {
    fails.push('fromHomePlay 第三参须写明现网读或不读（规范 §4.2-680）');
  }
}

/** §4.2-682：异步形参须写取数时机；空主键与空列表同一失败；原因档挂在真正会打的探针上。 */
function checkCallOrderCite(md, fails) {
  const s = String(md || '');
  const ver = planDocVer(s);
  if (!ver) return;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (!(day > '2026-10-20' || (day === '2026-10-20' && letter >= 'f'))) return;
  if (!/预修改：启动/.test(s.slice(0, 1600))) return;
  if (/SdyPrefetchArmSync\.apply/.test(s) && !/getState\(\)/.test(s)) {
    fails.push('写了 apply(st) 须写 prepare resolve 之后 plug.getState()（规范 §4.2-682）');
  }
  if (/follow-read\.enter[^\n]{0,80}ready-no-model/.test(s)) {
    fails.push('门挡住的原因档不得挂在 follow-read.enter 上（规范 §4.2-682）');
  }
  if (/resolveLatestTakeId/.test(s) && !/if \(!id\) return null/.test(s)) {
    fails.push('取号函数须写 if (!id) return null（规范 §4.2-682）');
  }
}

/** §4.2-683：返回空须写调用方是否停下；正文多做的一句须有站或写不在本刀；一种输入一条断言。 */
function checkCaseSplit(md, fails) {
  const s = String(md || '');
  const ver = planDocVer(s);
  if (!ver) return;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (!(day > '2026-10-20' || (day === '2026-10-20' && letter >= 'g'))) return;
  if (!/预修改：启动/.test(s.slice(0, 1600))) return;
  if (/resolveLatestTakeId/.test(s)) {
    const self = extractSection(s, /自测回归/) || '';
    if (!/不被调用/.test(self)) {
      fails.push('取号返回空的用例须写调用方不被调用（规范 §4.2-683）');
    }
  }
  if (/学习层展开时先调/.test(s) && !/不在本刀/.test(s)) {
    fails.push('提前再做的一句须有步骤站，或写明不在本刀（规范 §4.2-683）');
  }
  if (/HTML 枝/.test(s) && /audio\.paused/.test(s) && !/7a/.test(s)) {
    fails.push('同一用例里的多种输入须拆成各自断言（规范 §4.2-683）');
  }
}

module.exports = {
  needsPlanPerfection: needsPlanPerfection,
  checkPlanPerfection: checkPlanPerfection,
  checkSameActionOneWriter: checkSameActionOneWriter,
  checkCallOrderCite: checkCallOrderCite,
  checkCaseSplit: checkCaseSplit,
};
