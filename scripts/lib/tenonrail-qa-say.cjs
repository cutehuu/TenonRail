'use strict';

const COPY = {
  empty: '口令是空的',
  miss: '口令对不上质检域',
};
const ACCEPT_NODES = ['scan.say.empty', 'scan.say.miss'];

function parseQaSay(text, map) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, copy: COPY.empty, argv: [] };

  if (/全量|整个产品|发版前|全产品/.test(raw)) {
    return { ok: true, copy: '', argv: ['--all', '--strict'], kind: 'all' };
  }
  if (/本轮|改了什么|这次改/.test(raw)) {
    return { ok: true, copy: '', argv: ['--changed'], kind: 'changed' };
  }

  const domains = (map && map.domains) || [];
  let best = null;
  let bestLen = -1;
  domains.forEach(function (d) {
    if (!d || !d.id) return;
    const label = String(d.label || '');
    const id = String(d.id);
    let hit = 0;
    if (label && raw.indexOf(label) >= 0) hit = label.length;
    else if (raw.indexOf(id) >= 0) hit = id.length;
    if (hit > bestLen && hit > 0) {
      bestLen = hit;
      best = id;
    }
  });

  const aliases = [
    { re: /个人中心|我的页/, id: 'profile' },
    { re: /播放页|网页播放/, id: 'player-web' },
    { re: /原生播放|通知栏/, id: 'player-native' },
    { re: /开屏/, id: 'splash-boot' },
    { re: /热更|OTA/, id: 'ota-hotupdate' },
    { re: /崩溃日志|排障台/, id: 'crash-obs' },
  ];
  if (!best) {
    for (let i = 0; i < aliases.length; i++) {
      if (aliases[i].re.test(raw)) {
        best = aliases[i].id;
        break;
      }
    }
  }

  if (!best) return { ok: false, copy: COPY.miss, argv: [] };
  return { ok: true, copy: '', argv: ['--domain=' + best], kind: 'domain', domain: best };
}

module.exports = { parseQaSay, COPY };
