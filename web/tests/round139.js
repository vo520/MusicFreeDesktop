/* 第143轮：搜索结果分组折叠与加载更多的状态联动 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第143轮 搜索分组折叠');
  ck.ok(/const collapsed = new Set\(loadArrJSON\("mf_collapsed_groups"\)\)/.test(APP), '折叠状态从持久化读取（加载更多后保持）');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    // 造一个两分组的搜索结果
    await cdp.evaluate(`(() => {
      searchMoreState = {
        kw: '测试', page: 1, loading: false, error: null, type: 'music', sources: 'p1,p2',
        groups: [
          { platform: '音源甲', data: [{title:'甲1',id:'a1',artist:'x',platform:'音源甲'},{title:'甲2',id:'a2',artist:'x',platform:'音源甲'}], isEnd: true },
          { platform: '音源乙', data: [{title:'乙1',id:'b1',artist:'y',platform:'音源乙'}], isEnd: false },
        ],
      };
      searchSeq = searchSeq;
      renderSearchResult(searchMoreState);
    })()`);
    await sleep(200);

    ck.ok(await cdp.evaluate(`document.querySelectorAll('.source-group[data-group]').length`) === 2, '两个分组已渲染');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('.group-toggle').length`) === 2, '折叠头是按钮');

    // 折叠第一组
    await cdp.evaluate(`document.querySelector('.source-group[data-group="音源甲"] .group-toggle').click()`);
    await sleep(150);
    const col = await cdp.evaluate(`JSON.stringify((() => {
      const g = document.querySelector('.source-group[data-group="音源甲"]');
      const body = g.querySelector('.song-list');
      const btn = g.querySelector('.group-toggle');
      return { collapsed: g.classList.contains('collapsed'), hidden: body.hasAttribute('hidden'),
        expanded: btn.getAttribute('aria-expanded'), caret: btn.querySelector('.group-caret').textContent,
        saved: JSON.parse(localStorage.getItem('mf_collapsed_groups') || '[]') };
    })())`);
    const c = JSON.parse(col);
    ck.ok(c.collapsed === true, '分组标记为折叠', col);
    ck.ok(c.hidden === true, '内容被 hidden', col);
    ck.ok(c.expanded === 'false', 'aria-expanded 同步', col);
    ck.ok(c.caret === '▸', '箭头翻转', col);
    ck.ok(c.saved.includes('音源甲'), '折叠状态已持久化', col);

    // 加载更多后折叠状态要保持
    await cdp.evaluate(`(() => { window.__origApi = api; api = async () => ({ data: [{platform:'音源乙',data:[{title:'乙2',id:'b2',artist:'y',platform:'音源乙'}],isEnd:true}], isEnd:true }); })()`);
    await cdp.evaluate(`loadMoreSearch()`);
    await sleep(250);
    const after = await cdp.evaluate(`JSON.stringify((() => {
      const g = document.querySelector('.source-group[data-group="音源甲"]');
      return { exists: !!g, collapsed: g ? g.classList.contains('collapsed') : null,
        hidden: g ? g.querySelector('.song-list').hasAttribute('hidden') : null,
        expanded: g ? g.querySelector('.group-toggle').getAttribute('aria-expanded') : null,
        caret: g ? g.querySelector('.group-caret').textContent : null };
    })())`);
    const a = JSON.parse(after);
    ck.ok(a.exists && a.collapsed === true, '加载更多后仍保持折叠', after);
    ck.ok(a.hidden === true, '加载更多后内容仍隐藏', after);
    ck.ok(a.expanded === 'false', '加载更多后 aria-expanded 一致', after);
    ck.ok(a.caret === '▸', '加载更多后箭头一致', after);
    await cdp.evaluate(`api = window.__origApi`);

    // 展开后能恢复
    await cdp.evaluate(`document.querySelector('.source-group[data-group="音源甲"] .group-toggle').click()`);
    await sleep(150);
    const exp = await cdp.evaluate(`JSON.stringify((() => {
      const g = document.querySelector('.source-group[data-group="音源甲"]');
      return { collapsed: g.classList.contains('collapsed'), hidden: g.querySelector('.song-list').hasAttribute('hidden'),
        expanded: g.querySelector('.group-toggle').getAttribute('aria-expanded') };
    })())`);
    const e = JSON.parse(exp);
    ck.ok(e.collapsed === false && e.hidden === false && e.expanded === 'true', '再次点击展开并同步', exp);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
