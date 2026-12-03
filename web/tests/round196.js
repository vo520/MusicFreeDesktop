/* 第196轮：本批六项修复的静态守卫 + 跨视图巡检 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第196轮 修复总检');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/res\.setHeader\("Cache-Control", cacheable \? "public, max-age=600" : "no-store"\)/.test(server), '1. 错误响应 no-store');
  ck.ok(!/isEnd: r\?\.isEnd \?\? true/.test(server), '2. 分页缺省不再为 true');
  ck.ok(/let fetchOptions = \{ \.\.\.\(options \|\| \{\}\), cache: "no-store" \}/.test(app), '3. API fetch 统一 no-store');
  ck.ok(/seq !== searchSeq \|\| isViewStale\(vt\)/.test(app), '4a. 搜索带视图归属');
  ck.ok(/searchMoreState !== st \|\| isViewStale\(vt\)/.test(app), '4b. 翻页带视图归属');
  ck.ok(/status < 200 \|\| status >= 300/.test(server), '5. 错误状态不参与大小探测');
  ck.ok(/response\.statusCode === 206[\s\S]{0,120}no-store/.test(server), '6. 206 分段不缓存');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);
  for (const view of ['recommend', 'toplists', 'latest', 'favorites', 'settings', 'search']) {
    await cdp.evaluate(`switchView(${JSON.stringify(view)})`);
    await sleep(150);
  }
  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '跨视图巡检无异常', real.slice(0, 3).join(' | '));
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
