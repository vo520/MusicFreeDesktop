/* 第296轮：播放态 UI 三态（idle / loading / error / playing）*/
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第296轮 播放态三态');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/let playerState = /.test(app), '有 playerState');
  ck.ok(/function setPlayLoading\(/.test(app), '有 setPlayLoading');
  ck.ok(/function syncPlayBtn\(/.test(app), '有 syncPlayBtn');
  const s = app.indexOf('function syncPlayBtn(');
  const seg = app.slice(s, s + 1800);
  for (const st of ['loading', 'error', 'playing', 'paused', 'buffering']) {
    ck.ok(seg.includes(st), '播放态含 ' + st);
  }
  ck.ok(/playerState = "none"/.test(app), '初始态是 none');
  // 状态通过 data-state 暴露给样式与测试
  ck.ok(/setAttribute\("data-state", playerState\)/.test(seg), '按钮暴露 data-state');
  ck.ok(/data-state/.test(app), '按钮暴露 data-state');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
