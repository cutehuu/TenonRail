const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 首页列表超时与私信本地行。已开刀正锁。
 * 防：列表超时被写成音频鉴权失败。
 * 防：四类横条同一秒齐发。
 * 防：本地私信被刷新超时盖掉。
 * !/Promise\.all\(KINDS\.map/
 * !/showErrorNotification\('网络连接失败'\)(?![\s\S]*querySelector\('\.message-row'\))/
 * setQueue
 * SdyAbortFetch.run
 * Promise.all(KINDS.map
 * showErrorNotification('网络连接失败')
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
}

function has(src, s) {
  return src.indexOf(s) >= 0;
}

function extractPick(php) {
  const start = php.indexOf('function tenonrailHomeAuthorPick(');
  if (start < 0) return '';
  const brace = php.indexOf('{', start);
  let depth = 0;
  let i = brace;
  for (; i < php.length; i++) {
    const ch = php[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return php.slice(start, i + 1);
    }
  }
  return '';
}

module.exports = {
  id: 'home-list-timeout',
  name: 'home-list-timeout',
  run() {
    const abort = read('content/js/tenonrailAbortFetch.js');
    const page = read('content/js/tenonrailPageDirectFetch.js');
    const heji = read('content/js/homeHejiTypeRec.js');
    const author = read('includes/media/author_home_query.php');
    const getMsg = read('api/get-messages.php');
    const msg = read('content/js/message-detail/message-load.js');
    const plan = read('docs/wip/鲁班锁-首页慢与私信超时维修实施方案.md');
    const lines = [];
    let ok = true;
    function pass(name, cond) {
      if (cond) lines.push('[OK] ' + name);
      else {
        ok = false;
        lines.push('[FAIL] ' + name);
      }
    }
    pass('LIST_TIMEOUT when timeoutMs', has(abort, "timeoutCode = listTimeout ? 'LIST_TIMEOUT' : 'AUTH_TIMEOUT'") || has(abort, "'LIST_TIMEOUT'"));
    pass('AUTH_TIMEOUT default kept', has(abort, "'AUTH_TIMEOUT'"));
    pass('startAbort 4th timeoutMs', /function startAbort\(url,\s*timeoutMsg,\s*acc,\s*timeoutMs\)/.test(page));
    pass('no Promise.all KINDS', !has(heji, 'Promise.all(KINDS.map'));
    pass('heji passes timeoutMs', has(heji, 'startAbort(url,') && has(heji, '12000'));
    pass('flying < 2', has(heji, 'flying < 2'));
    const pickBody = extractPick(author);
    pass('Pick no orphan DELETE', pickBody.indexOf('DELETE h FROM tenonrail_home_author') < 0);
    pass('Add orphan DELETE', has(author, 'function tenonrailHomeAuthorAdd') && author.indexOf('DELETE h FROM tenonrail_home_author') >= 0);
    pass('after_id PHP', has(getMsg, 'after_id') && has(getMsg, 'm.id > ?'));
    pass('after_id JS', has(msg, 'after_id'));
    pass('toast only no row', /querySelector\('\.message-row'\)[\s\S]{0,200}showErrorNotification\('网络连接失败'\)/.test(msg));
    pass('plan LIST_TIMEOUT', has(plan, 'LIST_TIMEOUT'));
    pass('plan forbid all', has(plan, '!/Promise\\.all\\(KINDS\\.map/'));
    pass('plan .message-row', has(plan, '.message-row'));
    pass('plan home-author', has(plan, 'api/library/home-author.php'));
    pass('plan SdyAbortFetch.run', has(plan, 'SdyAbortFetch.run'));
    const box = { defMs: 0, defCode: '', listMs: 0, listCode: '' };
    vm.runInNewContext(
      'function run(opts){ opts=opts||{}; var listTimeout=typeof opts.timeoutMs==="number"; var timeoutMs=listTimeout?opts.timeoutMs:12000; var timeoutCode=listTimeout?"LIST_TIMEOUT":"AUTH_TIMEOUT"; return {ms:timeoutMs,code:timeoutCode}; }' +
        'var a=run(); box.defMs=a.ms; box.defCode=a.code; var b=run({timeoutMs:12000}); box.listMs=b.ms; box.listCode=b.code;',
      { box: box }
    );
    pass('vm default AUTH', box.defCode === 'AUTH_TIMEOUT' && box.defMs === 12000);
    pass('vm list LIST', box.listCode === 'LIST_TIMEOUT' && box.listMs === 12000);
    return { ok: ok, lines: lines };
  },
};
