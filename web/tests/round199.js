/* 第199轮：三个聚合接口全失败标记 + cachedList 拒收 _allFailed 的一致性 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第199轮 聚合接口失败缓存一致性');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // cachedList 拦截器必须拒收 _allFailed（这是全源失败不缓存的落地点）
  const interceptor = src.slice(src.indexOf('function cachedList'), src.indexOf('// 插件变更时清空所有派生缓存'));
  ck.ok(/!data\._allFailed/.test(interceptor), 'cachedList 拒收 _allFailed');

  // 前端 cacheWrite 也必须拒收（双端一致）
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const cw = app.slice(app.indexOf('function cacheWrite'), app.indexOf('function cacheRead') > 0 ? app.indexOf('function cacheRead') : app.length);
  // cacheWrite 在 cacheRead 之后，改用精确片段
  const cw2 = app.slice(app.indexOf('function cacheWrite'), app.indexOf('function cacheWrite') + 600);
  ck.ok(/data\._allFailed/.test(cw2), '前端 cacheWrite 拒收 _allFailed');

  // 三个聚合路由各自带 _allFailed
  for (const [marker, label] of [
    ['app.get("/api/recommend-tags"', 'recommend-tags'],
    ['app.get("/api/latest"', 'latest'],
    ['app.get("/api/all-toplists"', 'all-toplists'],
  ]) {
    const s = src.indexOf(marker);
    const seg = src.slice(s, s + 3500);
    ck.ok(seg.includes('_allFailed'), label + ' 含 _allFailed 标记');
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
