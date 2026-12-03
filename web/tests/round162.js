/* 第167轮：搜索加载更多时，同一页内部的重复歌曲也应去重 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, sleep, resetState } = require('./cdp-lib');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第167轮 加载更多页内去重');
  const src = APP.slice(APP.indexOf('async function loadMoreSearch()'), APP.indexOf('async function loadMoreSearch()') + 2400);
  ck.ok(/seen\.add\(/.test(src), '去重集合在追加时同步更新（页内重复也挡住）');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  await cdp.evaluate(`switchView('search')`);
  await sleep(150);

  // 构造第一页 + 第二页（第二页内部有重复：甲2 出现两次）
  await cdp.evaluate(`(() => {
    searchMoreState = {
      kw: '去重测试', page: 1, loading: false, error: null, type: 'music', sources: '音源甲',
      groups: [{ platform: '音源甲', isEnd: false, data: [
        {title:'甲1',id:'a1',artist:'x',platform:'音源甲'},
      ]}],
    };
    renderSearchResult(searchMoreState);
    // patch api 返回固定的第二页（含页内重复 + 与第一页重复）
    window.__origApi = api;
    window.api = async () => ({ data: [{ platform:'音源甲', isEnd:true, data:[
      {title:'甲1',id:'a1',artist:'x',platform:'音源甲'},
      {title:'甲2',id:'a2',artist:'x',platform:'音源甲'},
      {title:'甲2',id:'a2',artist:'x',platform:'音源甲'},
      {title:'甲3',id:'a3',artist:'x',platform:'音源甲'},
    ]}] });
  })()`);
  await cdp.evaluate(`loadMoreSearch()`);
  await sleep(300);

  const titles = await cdp.evaluate(`JSON.stringify(searchMoreState.groups[0].data.map(s=>s.title))`);
  ck.ok(titles === '["甲1","甲2","甲3"]', '页内重复与跨页重复都被去掉', titles);
  ck.ok(await cdp.evaluate(`searchMoreState.page`) === 2, '页码正常递增', String(await cdp.evaluate(`searchMoreState.page`)));

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

