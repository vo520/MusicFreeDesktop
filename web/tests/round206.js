/* 第206轮：清缓存与代次——全失败修复后清缓存仍正常，代次守卫完整 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第206轮 清缓存与代次');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // clearApiCaches 必须清所有派生缓存，含榜单探测
  const cc = src.slice(src.indexOf('function clearApiCaches'), src.indexOf('/** 插件列表 */'));
  ck.ok(/cacheGeneration\+\+/.test(cc), '清缓存递增代次');
  for (const m of ['listCache', 'altCache', 'sheetCache', 'topListProbe', 'listFailCooldown', 'listRefreshing', 'topListProbing']) {
    ck.ok(cc.includes(m), '清缓存包含 ' + m);
  }

  // HTTP：清缓存接口正常（注意全局每窗口 3 次，只调一次）
  const r = await fetch(BASE + '/api/clear-cache', { method: 'POST' });
  const d = await r.json();
  ck.ok(r.status === 200 && d.ok === true, '清缓存接口成功', r.status + ' ' + JSON.stringify(d));
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '版本哈希正常', v.version);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
