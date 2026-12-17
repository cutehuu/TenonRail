#!/usr/bin/env node
/**
 * ota-only 开打前：当前 version_code 的 OSS APK 必须已经在。
 * 只升号不传包会让站长 latest>local，反复「必须安装」却仍是旧壳。
 */
'use strict';

const { headOssApk, readOssApkBytes } = require('./upload-tenonrail-apk-oss.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./deploy-local-env.cjs');

const MIN = 5000000;
const verPhp = fs.readFileSync(path.join(repoRoot, 'includes', 'tenonrail_app_version.php'), 'utf8');
const code = parseInt((verPhp.match(/'version_code'\s*=>\s*(\d+)/) || [])[1] || '0', 10);

headOssApk(0)
  .then(async function (head) {
    const len = head && head.len ? Number(head.len) : 0;
    if (!code || len < MIN) {
      console.error(
        '[tenonrail] OSS 没有 version_code=' +
          code +
          ' 的 APK（HEAD ' +
          len +
          '）。禁止 ota-only 先把 latest 写成这个号。'
      );
      process.exit(1);
    }
    const expected = process.env.TENONRAIL_EXPECT_APK_SHA256;
    const bytes = Number(process.env.TENONRAIL_EXPECT_APK_BYTES || 0);
    if (expected || bytes) {
      const actual = await readOssApkBytes(bytes,code);
      if (actual.sha256 !== expected || actual.bytes !== bytes) throw Error('既有 OSS APK 正文摘要与入库凭据不同');
      console.log('[OK] 既有 OSS APK 读回 sha256='+actual.sha256+' bytes='+actual.bytes);
    }
    console.log('[tenonrail] OSS apk HEAD ok code=' + code + ' bytes=' + len);
  })
  .catch(function (e) {
    console.error('[tenonrail] OSS apk HEAD failed — ' + (e && e.message ? e.message : e));
    process.exit(1);
  });
