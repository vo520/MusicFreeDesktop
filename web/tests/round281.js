/* 第281轮：换源候选接口同样要有超时 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第281轮 换源接口超时');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('app.post("/api/url-alt"');
  const seg = src.slice(s, s + 3000);
  ck.ok(/withTimeout\(resolveMediaUrl\(result\), \d+\)/.test(seg), '换源 resolveMediaUrl 有超时');
  ck.ok(/withTimeout\(probeAudio(?:Info|Size)\(result\.url, result\.headers \|\| \{\}\), \d+\)/.test(seg), '换源 probeAudioSize 有超时');
  // 全站不得有裸调用的网络步骤
  ck.ok(!/await resolveMediaUrl\(result\);/.test(src), '没有裸调用 resolveMediaUrl');
  ck.ok(!/await probeAudioSize\(result\.url/.test(src), '没有裸调用 probeAudioSize');
  // withTimeout 实现正确：race + finally 清定时器
  const w = src.slice(src.indexOf('const withTimeout'), src.indexOf('const withTimeout') + 400);
  ck.ok(/Promise\.race/.test(w), 'withTimeout 用 race');
  ck.ok(/finally\(\(\) => clearTimeout\(timer\)\)/.test(w), 'withTimeout 清定时器');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
