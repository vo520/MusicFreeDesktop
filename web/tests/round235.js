/* 第235轮：热重载后缓存代次与插件列表同步 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第235轮 热重载与缓存');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // 热重载必须清缓存
  const w = src.slice(src.indexOf('fs.watch(PLUGIN_DIR'), src.indexOf('const app = express()'));
  ck.ok(/clearApiCaches\(\)/.test(w), '热重载调用 clearApiCaches');
  ck.ok(/setTimeout/.test(w), '热重载有防抖');
  // clearApiCaches 清掉所有派生缓存
  const cc = src.slice(src.indexOf('function clearApiCaches'), src.indexOf('/** 插件列表 */'));
  for (const m of ['listCache', 'altCache', 'sheetCache', 'topListProbe', 'listFailCooldown', 'listRefreshing', 'topListProbing']) {
    ck.ok(cc.includes(m), 'clearApiCaches 清 ' + m);
  }
  ck.ok(/cacheGeneration\+\+/.test(cc), '递增代次');
  // 清缓存接口可用
  const r = await fetch(BASE + '/api/clear-cache', { method: 'POST' });
  const d = await r.json();
  ck.ok(r.status === 200 && d.ok === true, '清缓存接口可用', r.status + ' ' + JSON.stringify(d));
  // 清完缓存后插件列表仍正常
  const pl = await (await fetch(BASE + '/api/plugins')).json();
  ck.ok(Array.isArray(pl.plugins) && pl.plugins.length > 0, '清缓存后插件列表正常');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
