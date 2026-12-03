/* 第287轮：MSE/HLS 加载也有超时兜底（不让音频源挂死） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第287轮 音频加载超时');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // MSE 的 fetch 有 signal
  ck.ok(/fetch\(proxy\(url, referer\), \{ signal: ac\.signal \}\)/.test(app), 'MSE fetch 带 signal');
  // HLS watchdog
  ck.ok(/hlsDegrade/.test(app), '有 HLS 统一降级函数');
  ck.ok(/10s|10000/.test(app), 'HLS 有 10 秒兜底');
  // setAudioSource 的 token 守卫
  const s = app.indexOf('function setAudioSource(');
  const seg = app.slice(s, s + 1200);
  ck.ok(/audioSrcToken = playToken/.test(seg), 'audio.src 记录 playToken');
  ck.ok(/audioSrcToken/.test(app), '错误回调校验 audioSrcToken');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
