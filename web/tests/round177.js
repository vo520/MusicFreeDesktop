/* 第177轮：搜索顶层 allEnd 信号控制「加载更多」三态 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, resetState } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

(async () => {
  const ck = new Checks('第177轮 搜索分页终止信号');
  const block = SERVER.slice(SERVER.indexOf('app.get("/api/search"'), SERVER.indexOf('/**\n * 抓取 URL 文本'));
  ck.ok(/const allEnd = results\.every/.test(block), '服务端计算顶层分页信号');
  ck.ok(/r\.error \|\| r\.isEnd !== false/.test(block), '失败音源不计入 allEnd');
  ck.ok(/allEnd \}\)/.test(block) || /, allEnd/.test(block), 'allEnd 随响应返回');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const setup = (allEnd) => `(() => {
    searchMoreState = { kw:'x', page:1, sources:'P', type:'music', allEnd:${JSON.stringify(allEnd)},
      groups:[{ platform:'P', isEnd:false, data:[{ id:'1', title:'歌一', artist:'甲' }] }] };
    renderSearchResult(searchMoreState);
  })()`;

  await cdp.evaluate(setup(true));
  ck.ok(!(await cdp.evaluate(`!!document.querySelector('.load-more-btn')`)),
    'allEnd=true 时不再显示加载更多');
  ck.ok((await cdp.evaluate(`document.querySelector('.bottom-loading-state.reached-end')?.textContent||''`)).includes('已到底'),
    'allEnd=true 显示已到底');

  await cdp.evaluate(setup(false));
  ck.ok(await cdp.evaluate(`!!document.querySelector('.load-more-btn')`),
    'allEnd=false 且仍有分组未结束时显示加载更多');

  await cdp.evaluate(`(() => {
    searchMoreState.allEnd = true;
    renderSearchResult(searchMoreState);
  })()`);
  ck.ok(!(await cdp.evaluate(`!!document.querySelector('.load-more-btn')`)),
    '翻页过程中收到 allEnd 后按钮收敛');

  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
