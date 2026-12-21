'use strict';

/**
 * 短字幕 chrome 坐标。数字来自原生正在跑的赋值，不是自估。
 *
 * cssClampPx: SdyNativePlayerPage.java:3531
 *   cssVh = (screenPx / density) / 100
 *   css = clamp(loCss, vhMul * cssVh, hiCss)
 *   return css * density
 *
 * applyShortChromeMetrics: SdyPlayerChrome.java:369-453
 * applyCockpitChrome 显隐: SdyPlayerChrome.java:162-175
 * JIAOHU_IDS: SdyNativePlayerPage.java:93-101
 * bindLyricChrome 沉浸短无拼音数据: SdyPlayerLyrics.java:499-511
 * sizeChromeRow / spreadChromeRow: SdyNativePlayerPage.java:3696-3774
 * applyWebSeekBar: SdyNativePlayerPage.java:3608-3645
 * lyricBodySp 沉浸: SdyPlayerLyrics.java:1325-1326  return 40f
 * lyricInk 沉浸: SdyNativePlayerPage.java:1348  0xFFFFFFFF
 * chromeIconInk 沉浸: SdyNativePlayerPage.java:1355  0xFFFFFFFF
 */

function cssClampPx(screenPx, density, loCss, vhMul, hiCss) {
  const cssVh = screenPx / density / 100;
  const css = Math.max(loCss, Math.min(hiCss, vhMul * cssVh));
  return Math.round(css * density);
}

function dp(density, value) {
  return Math.round(value * density);
}

/**
 * 画布 = 短字幕竖屏视口，比例 3:4（卡片）。
 * 默认 720×960、density=2，等于 CSS 360×480。
 */
function layoutShortChrome(outW, outH, density) {
  const W = outW;
  const H = outH;
  const jiaohuH = cssClampPx(H, density, 22, 4, 30);
  const gap = cssClampPx(H, density, 6, 1.2, 10);
  const sleepH = dp(density, 36);
  const padX = cssClampPx(W, density, 16, 6, 30);
  const padTop = cssClampPx(H, density, 2, 0.4, 4);
  let btn = cssClampPx(H, density, 36, 6.5, 50);
  let loop = cssClampPx(H, density, 32, 5, 40);
  let play = cssClampPx(H, density, 64, 10.5, 86);
  const transportH = Math.max(cssClampPx(H, density, 56, 9, 72), play);
  const transportBox = transportH + sleepH;

  const transportIds = ['loop', 'lyricPrev', 'prev', 'play', 'next', 'lyricNext', 'queue'];
  const iconCount = transportIds.filter(function (id) {
    return id !== 'loop' && id !== 'play';
  }).length;
  const inner = Math.max(0, W - padX * 2);
  const buttons = loop + play + iconCount * btn;
  if (buttons > inner && buttons > 0) {
    const s = inner / buttons;
    btn = Math.max(1, Math.round(btn * s));
    loop = Math.max(1, Math.round(loop * s));
    play = Math.max(1, Math.round(play * s));
  }

  const playIcon = Math.max(1, Math.round(play * 0.58));
  const skipIcon = Math.max(1, Math.round(btn * 0.7));
  const loopIcon = Math.max(1, Math.round(loop * 0.7));

  const progressH = Math.max(dp(density, 12) + dp(density, 8), Math.round(13 * density) + dp(density, 4));
  const actionsH = jiaohuH;
  const transportTop = H - transportBox;
  const progressTop = transportTop - progressH;
  const actionsTop = progressTop - gap - actionsH;

  const jiaohuIds = ['mode', 'fav', 'tingdan', 'comment', 'share'];
  const jiaohuWidth = jiaohuIds.length * jiaohuH + (jiaohuIds.length - 1) * gap;
  const jiaohuLeft = Math.round((W - jiaohuWidth) / 2);

  const transportSizes = {
    loop: loop,
    lyricPrev: btn,
    prev: btn,
    play: play,
    next: btn,
    lyricNext: btn,
    queue: btn,
  };
  const glyph = {
    loop: loopIcon,
    lyricPrev: skipIcon,
    prev: skipIcon,
    play: playIcon,
    next: skipIcon,
    lyricNext: skipIcon,
    queue: skipIcon,
  };
  let x = padX;
  const transportItems = transportIds.map(function (id, i) {
    const box = transportSizes[id];
    const item = {
      id: id,
      box: box,
      glyph: glyph[id],
      x: 0,
      y: transportTop + Math.round((transportBox - box) / 2),
    };
    return item;
  });
  const extra = inner - transportIds.reduce(function (n, id) {
    return n + transportSizes[id];
  }, 0);
  const slots = transportIds.length - 1;
  const spread = slots > 0 ? extra / slots : 0;
  transportIds.forEach(function (id, i) {
    transportItems[i].x = Math.round(x);
    x += transportSizes[id] + spread;
  });

  const seekPad = dp(density, 6);
  const timeW = Math.round(36 * density);
  const seekX = padX + timeW + dp(density, 8);
  const seekW = W - padX * 2 - timeW * 2 - dp(density, 16);
  const thumb = dp(density, 12);
  const trackH = dp(density, 8);

  const lyricSp = 40 * density;
  const lyricPadX = dp(density, 28);
  const lyricAreaH = actionsTop;
  const lyricMid = Math.round(lyricAreaH / 2);
  const lineGap = Math.round(8 * density);

  return {
    W: W,
    H: H,
    density: density,
    jiaohuH: jiaohuH,
    gap: gap,
    padX: padX,
    padTop: padTop,
    btn: btn,
    loop: loop,
    play: play,
    transportH: transportH,
    sleepH: sleepH,
    transportBox: transportBox,
    actionsTop: actionsTop,
    actionsH: actionsH,
    progressTop: progressTop,
    progressH: progressH,
    transportTop: transportTop,
    jiaohuIds: jiaohuIds,
    jiaohuLeft: jiaohuLeft,
    jiaohuItems: jiaohuIds.map(function (id, i) {
      return {
        id: id,
        x: jiaohuLeft + i * (jiaohuH + gap),
        y: actionsTop,
        box: jiaohuH,
      };
    }),
    transportItems: transportItems,
    time: {
      x: padX,
      y: progressTop,
      w: timeW,
      h: progressH,
      size: Math.round(13 * density),
    },
    duration: {
      x: W - padX - timeW,
      y: progressTop,
      w: timeW,
      h: progressH,
      size: Math.round(13 * density),
    },
    seek: {
      x: seekX,
      y: progressTop + Math.round((progressH - trackH) / 2),
      w: seekW,
      h: trackH,
      pad: seekPad,
      thumb: thumb,
      fill: 0.34,
    },
    lyric: {
      size: lyricSp,
      padX: lyricPadX,
      line1Y: lyricMid - Math.round(lyricSp / 2) - lineGap,
      line2Y: lyricMid + Math.round(lyricSp / 2) + lineGap,
    },
  };
}

module.exports = { cssClampPx, dp, layoutShortChrome };
