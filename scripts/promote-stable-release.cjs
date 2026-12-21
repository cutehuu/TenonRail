#!/usr/bin/env node
'use strict';

/* 历史入口保留用于提示迁移。正式转版仅由站长经站内授权入口执行。 */
process.stderr.write('旧正式发版入口已停用。请使用站内的「转为正式版」，或查看 scripts/tenonrail-promote-stable.cjs --help。\n');
process.exitCode = 2;
