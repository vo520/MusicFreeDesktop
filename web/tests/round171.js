/* 第171轮：候选全失败的结果两端都不缓存（故障恢复后立即可重试） */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, sleep, resetState } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第171轮 全失败结果不缓存');
  const start = SERVER.indexOf('app.post("/api/url-alt"');
  const block = SERVER.slice(start, SERVER.indexOf('/** 获取歌词 */', start));
  ck.ok(/const allFailed = candidates\.length > 0 && data\.length === 0/.test(block),
    '服务端识别「有候选但全失败」');
  ck.ok(/if \(!allFailed && cacheGeneration === altGen\)/.test(block), '全失败不写服务端缓存');
  ck.ok(/_allFailed: true/.test(block), '全失败带标记返回前端');
  ck.ok(/data\._allFailed/.test(APP), '前端 cacheWrite 拒绝 _allFailed 结果');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const key = 'mf_api_/api/url-alt';
  await cdp.evaluate(`(() => {
    localStorage.removeItem(${JSON.stringify(key)});
    cacheWrite('/api/url-alt', {}, { data: [], _allFailed: true });
  })()`);
  ck.ok(await cdp.evaluate(`localStorage.getItem(${JSON.stringify(key)}) === null`),
    '前端未把全失败结果落盘');

  // 对照：正常结果仍可缓存，不能因修复把缓存整个关掉
  await cdp.evaluate(`cacheWrite('/api/url-alt', {}, { data: [{ url: 'https://example.com/a.mp3' }] })`);
  ck.ok(await cdp.evaluate(`!!localStorage.getItem(${JSON.stringify(key)})`), '正常候选结果仍写缓存');

  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
