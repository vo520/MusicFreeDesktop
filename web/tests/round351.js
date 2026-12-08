/* 第351轮：搜索只用实际可用的音源（不发不存在的源名） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第351轮 搜索源过滤');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function doSearch(');
  const seg = app.slice(s, s + 3000);
  ck.ok(/const liveSources = \(only \|\| \[\.\.\.enabledSources\]\)\.filter/.test(seg), '算出生效的音源列表');
  ck.ok(/p\.name === n && p\.methods\.includes\("search"\)/.test(seg), '只保留存在且支持搜索的源');
  ck.ok(/if \(!liveSources\.length\)/.test(seg), '0 有效源时拦截');
  ck.ok(/liveSources\.map\(encodeURIComponent\)\.join\(","\)/.test(seg), '只发有效源名给服务端');
  ck.ok(!/\[...enabledSources\]\.map\(encodeURIComponent\)/.test(seg), '不再发全部 enabledSources');
  // loading 文案用有效数
  ck.ok(/liveSources\.length} 个音源/.test(seg), 'loading 显示有效源数');
  // 状态统计也用有效源
  ck.ok(/new Set\(\[\.\.\.liveSources, \.\.\.groups\.map\(\(g\) => g\.platform\)\]\)/.test(seg), '状态统计用有效源');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
