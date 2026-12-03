/* 第297轮：播放失败后可以重试（retry 标志复位） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第297轮 失败重试');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/let playRetryDone = false/.test(app), '有重试标志');
  // 每次切歌都要复位
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 9000);
  ck.ok(/playRetryDone = false/.test(seg), '切歌时复位重试标志');
  // 失败后置位，避免无限重试
  ck.ok(/playRetryDone = true/.test(app), '失败后置位');
  // 重试次数有上限
  ck.ok(/altFailTries >= ALT_MAX_TRIES/.test(app), '换源尝试有上限');
  ck.ok(/const ALT_MAX_TRIES = \d+/.test(app), '上限常量');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
