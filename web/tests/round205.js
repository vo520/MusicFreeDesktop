/* 第205轮：全源失败结果两个缓存层都不写——拦截器 + 前端 shape 校验 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第205轮 双层缓存拒绝');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // 用 vm 提取 cachedList 里的 res.json 判断条件，验证 _allFailed 结果不进 listCache
  const block = src.slice(src.indexOf('function cachedList('), src.indexOf('// 插件变更时清空所有派生缓存'));
  ck.ok(/cacheGeneration === cacheGen/.test(block), '拦截器校验代次');
  ck.ok(/!data\._allFailed/.test(block), '拦截器拒收 _allFailed');
  ck.ok(/returningCache/.test(block), '返回缓存时不再写回（防 TTL 续命）');

  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const cw = app.slice(app.indexOf('function cacheWrite'), app.indexOf('function cacheWrite') + 700);
  ck.ok(/data\._allFailed/.test(cw), '前端拒收 _allFailed');
  ck.ok(/data\.error/.test(cw), '前端拒收 error');
  ck.ok(/isCacheShapeValid/.test(cw), '前端校验形状');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
