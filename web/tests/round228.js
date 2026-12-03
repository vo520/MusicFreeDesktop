/* 第228轮：init() 必须用 fresh 拉插件列表，绕过前端缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第228轮 启动即取最新插件');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function init()');
  const seg = app.slice(s, s + 1200);
  ck.ok(/api\("\/api\/plugins", undefined, \{ fresh: true \}\)/.test(seg), 'init 用 fresh 拉插件列表');
  ck.ok(!/await api\("\/api\/plugins"\)/.test(seg), '不再用默认（走缓存）的拉取');
  // fresh 会同时绕过服务端缓存（加时间戳）
  ck.ok(/if \(opts\.fresh\)/.test(app), 'api() 的 fresh 分支存在');
  ck.ok(/_t=\$\{Date\.now\(\)\}/.test(app), 'fresh 加时间戳绕开服务端缓存');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
