/* 第198轮：recommend-tags 全源失败打 _allFailed，不再被长缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第198轮 推荐分类全失败语义');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // 静态守卫：recommend-tags 路由里出现 _allFailed，且判据为 results.every(r => r.error)
  const route = src.slice(src.indexOf('app.get("/api/recommend-tags"'), src.indexOf('/** 按标签获取推荐歌单'));
  ck.ok(route.includes('_allFailed'), 'recommend-tags 返回 _allFailed');
  ck.ok(/results\.every\(\(r\) => r\.error\)/.test(route), '判据为全部音源都 error');
  ck.ok(/results\.length > 0/.test(route), '无音源时不误判为失败');

  // 正常请求：成功路径不应带 _allFailed
  const r = await fetch(BASE + '/api/recommend-tags');
  const d = await r.json();
  ck.ok(r.status === 200 && Array.isArray(d.data), '正常请求返回 200 + data 数组', String(r.status));
  ck.ok(d._allFailed === undefined || d._allFailed === false, '正常请求不带 _allFailed=true');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
