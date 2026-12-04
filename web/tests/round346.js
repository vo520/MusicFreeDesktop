/* 第346轮：播放条与音量/倍速的持久化（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第346轮 播放条持久化回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 音量
  ck.ok(/const savedVolume = Number\(loadJSON\("mf_volume", 0\.8\)\)/.test(app), '音量加载');
  ck.ok(/Number\.isFinite\(savedVolume\)/.test(app), '音量校验数值');
  ck.ok(/Math\.min\(1, Math\.max\(0, savedVolume\)\)/.test(app), '音量夹在 0..1');
  ck.ok(/rememberVolume && Number\.isFinite/.test(app), '不记住音量时用默认值');
  // 记住音量开关
  ck.ok(/let rememberVolume = loadJSON\("mf_remember_volume", true\) !== false/.test(app), '记住音量开关');
  // 倍速
  ck.ok(/mf_speed|playbackRate/.test(app), '有倍速持久化或应用');
  ck.ok(/playbackRate/.test(app), '倍速应用到 audio');
  // 播放条按钮状态
  ck.ok(/function syncPlayBtn\(/.test(app), '有播放按钮同步');
  ck.ok(/function syncVolumeIcon\(/.test(app), '有音量图标同步');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
