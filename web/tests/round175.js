/* 第175轮：前端缓存结构校验与刷新键不被绕过 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, resetState } = require('./cdp-lib');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const LIB = fs.readFileSync(path.join(__dirname, 'cdp-lib.js'), 'utf8');

(async () => {
  const ck = new Checks('第175轮 前端缓存自愈');
  ck.ok(/const sep = fetchUrl\.includes\("\?"\) \? "&" : "\?";/.test(APP), 'fresh 请求追加 _t 参数');
  ck.ok(/delete q\._t;/.test(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8')),
    '服务端缓存键忽略 _t');
  ck.ok(/startsWith\('mf_api_'\)/.test(LIB), '测试归零清除全部 API 缓存键，而非单个固定键');
  ck.ok(/Array\.isArray\(d\.plugins\)/.test(APP), '插件缓存做结构校验');
  ck.ok(/case "\/api\/comment"/.test(APP) === false, '评论不写长 TTL 缓存（保持实时）');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  ck.ok(await cdp.evaluate(`isCacheShapeValid('/api/search?x=1', { data: [] })`) === true,
    '搜索空数组是合法结构');
  ck.ok(await cdp.evaluate(`isCacheShapeValid('/api/search?x=1', { plugins: [] })`) === false,
    '搜索结果缺 data 判为坏缓存');
  ck.ok(await cdp.evaluate(`isCacheShapeValid('/api/plugins', { data: [] })`) === false,
    '插件结果缺 plugins 判为坏缓存');

  const key = 'mf_api_/api/plugins';
  await cdp.evaluate(`(() => {
    localStorage.removeItem(${JSON.stringify(key)});
    cacheWrite('/api/plugins', {}, { data: [1] });
  })()`);
  ck.ok(await cdp.evaluate(`localStorage.getItem(${JSON.stringify(key)}) === null`),
    '结构不对的数据不落盘');
  await cdp.evaluate(`cacheWrite('/api/plugins', {}, { plugins: [] })`);
  ck.ok(await cdp.evaluate(`!!localStorage.getItem(${JSON.stringify(key)})`), '合法数据正常落盘');

  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
