#!/usr/bin/env node
'use strict';
const storage=require('./upload-tenonrail-apk-oss.cjs');
module.exports=storage.site;
if (require.main===module) storage.runUpload('site',process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
