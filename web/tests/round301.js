/* 第301轮：服务端所有外部网络调用都有超时 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第301轮 服务端超时覆盖');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // withTimeout 的调用点
  const wrapCount = (src.match(/withTimeout\(/g) || []).length;
  ck.ok(wrapCount >= 6, '有多处 withTimeout 保护', String(wrapCount));
  // 插件调用全部包了
  ck.ok(!/await p\.instance\.search\(/.test(src), '插件 search 都被包');
  ck.ok(!/await plugin\.instance\.getMediaSource\(/.test(src), '插件 getMediaSource 都被包');
  // 网络型工具函数的调用点
  // 匹配「未包裹的裸调用」：resolveMediaUrl( / probeAudioSize( 前面不是 withTimeout(
  const bare = [...src.matchAll(/(?<!withTimeout\()\b(resolveMediaUrl|probeAudioInfo|probeAudioSize)\(/g)]
    .filter((m) => !/function /.test(src.slice(Math.max(0, m.index - 20), m.index)));
  ck.ok(bare.length === 0, '没有裸调用的网络工具函数', bare.map((m) => m[1] + '@' + m.index).join(','));
  const toolWrapped = (src.match(/withTimeout\((resolveMediaUrl|probeAudioInfo|probeAudioSize)\(/g) || []).length;
  ck.ok(toolWrapped >= 4, '网络工具调用点都被 withTimeout 包裹', String(toolWrapped));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
