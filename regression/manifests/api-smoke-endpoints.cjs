'use strict';

/** 鲁班锁 · 线上 API 冒烟端点 */
const API_SMOKE_ENDPOINTS = [
  {
    id: 'content-health',
    name: 'Content health',
    path: '/api/content/health.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true,
  },
  {
    id: 'content-works',
    name: 'Content works',
    path: '/api/content/works.php?page=1&per_page=3',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'content-catalog-types',
    name: 'Catalog types',
    path: '/api/content/catalog.php?kind=types',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'content-catalog-random',
    name: 'Catalog random',
    path: '/api/content/catalog.php?kind=random',
    expectJson: true,
    assertJson: (j) => j && j.success === true && j.work && j.work.id,
  },
  {
    id: 'random-pool',
    name: 'Random pool',
    path: '/api/random/pool.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items)
      && String(j.empty || '').indexOf('还没有可播的随机作品') >= 0,
  },
  {
    id: 'listen-pref',
    name: 'Listen pref likes',
    path: '/api/listen-pref.php',
    expectJson: true,
    assertJson: (j) => j && Array.isArray(j.items)
      && String(j.empty || '').indexOf('还没有喜欢数据') >= 0,
  },
  {
    id: 'content-categories',
    name: 'Content categories',
    path: '/api/content/categories.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true,
  },
  {
    id: 'bootstrap',
    name: 'App bootstrap',
    path: '/api/app_bootstrap.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && j.api_base,
  },
  {
    id: 'library-comments',
    name: 'Library comments',
    path: '/api/library/comments.php?id=1',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.comments),
  },
  {
    id: 'library-home-tingdan',
    name: 'Library home tingdan',
    path: '/api/library/home-tingdan.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-home-guji',
    name: 'Library home guji',
    path: '/api/library/home-guji.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-home-author',
    name: 'Library home author',
    path: '/api/library/home-author.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-home-heji',
    name: 'Library home heji',
    path: '/api/library/home-heji.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-home-type',
    name: 'Library home type',
    path: '/api/library/home-type.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-home-foryou',
    name: 'Library home foryou',
    path: '/api/library/home-foryou.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && Array.isArray(j.items),
  },
  {
    id: 'library-unauth',
    name: 'Library playlists unauth',
    path: '/api/library/playlists.php',
    expectJson: true,
    allow401: true,
    assertJson: (j) => j && j.success === false,
  },
  {
    id: 'crash-log-unauth',
    name: 'Crash log GET unauth',
    path: '/api/crash-log.php',
    expectJson: true,
    allow401: true,
    assertJson: (j) => j && j.success === false,
  },
  {
    id: 'get-audio-unauth',
    name: 'Get audio unauth',
    path: '/api/get_audio.php?id=1',
    expectJson: true,
    allow403: true,
    assertJson: (j) => j && j.success === false && j.code === 'LOGIN_REQUIRED',
  },
  {
    id: 'ota-manifest',
    name: 'OTA manifest API',
    path: '/api/native-ota-manifest.php',
    expectJson: true,
    assertJson: (j) => {
      if (!j || j.success !== true || !j.revision || !Array.isArray(j.files) || !j.files.length) {
        return false;
      }
      return !j.files.some((f) => /zhuokai/i.test(String((f && (f.path || f.name)) || '')));
    },
  },
  {
    id: 'version',
    name: 'Version API',
    path: '/version_tenonrail.php',
    expectJson: true,
    assertJson: (j) => j && j.success === true && (j.apk_url || j.apk_url_oss),
  },
  {
    id: 'content-web',
    name: 'Content Web',
    path: '/content/index.php',
    expectJson: false,
    timeout: 45000,
    // 15w 换锁：旧正锁 body.includes('tenonrailSync') 钉的是单文件 <script> 名，
    // 本刀 500→12 后 tenonrailSync 进 bundle 内部、不再出现在页面 HTML → 升级成新契约「bundle 端点已启用」。
    assertBody: (body) => body.includes('听单') && body.includes('随机') && body.includes('serve-bundle.php?list='),
  },
  {
    id: 'pay-check',
    name: 'Pay check JSON not HTML',
    path: '/pay/check.php',
    expectJson: true,
    /** 免费频道 listingRefuse → 404；付费态须 JSON paid */
    freeExpect404: true,
    assertJson: (j) => j && Object.prototype.hasOwnProperty.call(j, 'paid') && j.paid === false,
  },
  {
    id: 'pay-vip',
    name: 'Pay VIP page',
    path: '/pay/vip.php',
    expectJson: false,
    allow302: true,
    freeExpect404: true,
    assertBody: (body, res) => {
      if (res && res.status === 302) {
        const loc = String(res.headers && res.headers.location || '');
        return loc.includes('tab=profile') || loc.includes('need_login');
      }
      return body.includes('鲁班锁高级会员');
    },
  },
  {
    id: 'download-page',
    name: 'Download page',
    path: '/download/index.html',
    expectJson: false,
    assertBody: (body) => body.includes('tenonrail.apk'),
  },
];

module.exports = { API_SMOKE_ENDPOINTS };
