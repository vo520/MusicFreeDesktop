/* 第280轮：/api/url 的解析与探测必须各自有超时 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第280轮 /api/url 超时');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('app.post("/api/url"');
  const seg = src.slice(s, s + 3000);
  ck.ok(/withTimeout\(resolveMediaUrl\(result\), \d+\)/.test(seg), 'resolveMediaUrl 有超时');
  ck.ok(/withTimeout\(probeAudio(?:Info|Size)\(result\.url, result\.headers \|\| \{\}\), \d+\)/.test(seg), 'probeAudioSize 有超时');
  // 插件调用原有的超时不能被改掉
  ck.ok(/withTimeout\(plugin\.instance\.getMediaSource\(song, quality\)\)/.test(seg), '插件调用仍有超时');
  // 超时值要在合理范围：代理 8~20s，探测 5~15s
  const m = seg.match(/withTimeout\(resolveMediaUrl\(result\), (\d+)\)/);
  ck.ok(m && +m[1] >= 8000 && +m[1] <= 20000, '解析超时常量在合理区间', m && m[1]);
  const m2 = seg.match(/withTimeout\(probeAudio(?:Info|Size)\(result\.url, result\.headers \|\| \{\}\), (\d+)\)/);
  ck.ok(m2 && +m2[1] >= 5000 && +m2[1] <= 15000, '探测超时常量在合理区间', m2 && m2[1]);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
