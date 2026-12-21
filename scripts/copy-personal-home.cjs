'use strict';
/* 2026-12-08（拆耦合）：服务器域名读项目配置 server.host，不再写死；缺键即炸，不回退字面量。 */
const _HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');

const repo = path.resolve(__dirname, '..');
const tea = path.resolve(repo, '..', 'songduke');

function readTea(rel) {
  return fs.readFileSync(path.join(tea, rel), 'utf8');
}
function writeSdy(rel, text) {
  const dest = path.join(repo, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
  console.log('wrote', rel, Buffer.byteLength(text), 'bytes');
}

let css = readTea('css/personal-home.css');
css = css.replace(
  '.personal-home-page {\r\n    display: none;',
  '.personal-home-page {\r\n    display: block;'
);
css = css.replace(
  '.personal-home-page {\n    display: none;',
  '.personal-home-page {\n    display: block;'
);
writeSdy('content/css/personal-home.css', css);

let php = readTea('personal-home-container.php');
php = php.replace(/<script[\s\S]*?<\/script>\s*$/i, '');
php = php.replace('src="/avatar/default_ava.png"', 'src="https://' + _HOST + '/avatar/default_ava.png"');
php = php.replace(
  /<img src="\/images\/vips\.jpg"[^>]*>/,
  '<span class="vip-text">VIP</span>'
);
writeSdy('content/personal-home-container.php', php);

let js = readTea('js/personalHomeModule.js');
js = js.replace(/export async function /g, 'async function ');
js = js.replace(/export function /g, 'function ');
js = js.replace(
  /window\.location\.pathname\.includes\(['"]chazuo\.php['"]\) \|\| window\.location\.pathname === '\/'/g,
  'window.SdySocialSpa'
);
js = js.replace(
  /window\.location\.pathname\.includes\(['"]chazuo\.php['"]\)/g,
  'window.SdySocialSpa'
);
js = js.replace(
  "avaEl.src = targetInfo.avatar || '/avatar/default_ava.png';",
  "avaEl.src = window.SdySocialAvatar ? window.SdySocialAvatar(targetInfo.avatar) : (targetInfo.avatar || 'https://' + _HOST + '/avatar/default_ava.png');"
);
js = js.replace(
  /let avatarUrl = comment\.avatar \|\| 'default_ava\.png';\s*if \(avatarUrl\.indexOf\('\/avatar\/'\) !== 0\) \{\s*avatarUrl = '\/avatar\/' \+ avatarUrl;\s*\}/,
  "let avatarUrl = window.SdySocialAvatar ? window.SdySocialAvatar(comment.avatar) : (comment.avatar || 'https://' + _HOST + '/avatar/default_ava.png');"
);
js = js.replace(
  /<img src="' \+ moment\.image \+ '" alt="动态图片"/g,
  "<img src=\"' + (window.SdySocialMediaUrl ? window.SdySocialMediaUrl(moment.image) : moment.image) + '\" alt=\"动态图片\""
);
js = js.replace(
  /function playUserMomentTrack\(trackId\) \{[\s\S]*?window\.location\.href = '\/player\.php\?id=' \+ trackId;\s*\n\}/,
  `function playUserMomentTrack(trackId) {
    if (window.SdyPlayTrackFromMoment) {
        window.SdyPlayTrackFromMoment(trackId);
        return;
    }
    if (window.miniPlayerInstance) {
        window.miniPlayerInstance.shouldAutoPlay = true;
        window.miniPlayerInstance.loadTrack(trackId)
            .then(function() {
                if (window.miniPlayerInstance.currentTrackInfo) {
                    window.miniPlayerInstance.updateTrackInfo(window.miniPlayerInstance.currentTrackInfo);
                }
            })
            .catch(function(error) {
                console.error('播放失败:', error);
                alert('播放失败，请重试');
            });
    }
}`
);
js = js.replace(
  /function phEl\(id\) \{\s*return document\.getElementById\(id\);\s*\}/,
  ''
);
js =
  "/* 鲁班锁 · 个人主页；/api/ 由 tenonrailChazuoSocialAdapter 改写 */\n" +
  "(function() {\n'use strict';\n" +
  "function phEl(id) {\n" +
  "    var root = document.getElementById('personal-home-container');\n" +
  "    if (root) {\n" +
  "        var found = root.querySelector('#' + id);\n" +
  "        if (found) return found;\n" +
  "    }\n" +
  "    return document.getElementById(id);\n" +
  "}\n" +
  js.replace(/document\.getElementById\(/g, 'phEl(') +
  "\nwindow.initPersonalHomePage = initPersonalHomePage;\n" +
  "window.PersonalHomeModule = {\n" +
  "    initPersonalHomePage: initPersonalHomePage,\n" +
  "    expandUserMoment: expandUserMoment,\n" +
  "    toggleUserMomentLike: toggleUserMomentLike,\n" +
  "    toggleUserMomentComments: toggleUserMomentComments,\n" +
  "    sendUserMomentComment: sendUserMomentComment,\n" +
  "    playUserMomentTrack: playUserMomentTrack,\n" +
  "    updateUserGroup: updateUserGroup,\n" +
  "    toggleBlockUser: toggleBlockUser,\n" +
  "    showConfirmDialog: showConfirmDialog,\n" +
  "    hideConfirmDialog: hideConfirmDialog,\n" +
  "    showToast: showToast\n" +
  "};\n" +
  "})();\n";
writeSdy('content/js/personalHomeModule.js', js);

console.log('copy-personal-home done');
