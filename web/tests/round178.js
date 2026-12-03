/* 第178轮：搜索翻页零新增即终止，且 allEnd 从响应同步到状态 */
'use strict';
const { Checks, openPage, closeTarget, resetState, sleep } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第178轮 搜索翻页空页收敛');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async () => ({
      data: [{ platform:'P', isEnd:false, data:[{ id:'1', title:'歌一', artist:'甲' }] }],
      allEnd: undefined, // 上游漏报时靠零新增兜底
    });
    searchSeq = 1;
    searchMoreState = { kw:'x', page:1, sources:'P', type:'music', allEnd:false,
      groups:[{ platform:'P', isEnd:false, data:[{ id:'1', title:'歌一', artist:'甲' }] }] };
    loadMoreSearch();
  })()`);
  await sleep(500);

  ck.ok(await cdp.evaluate(`searchMoreState.allEnd === true`), '零新增页把 allEnd 置为 true');
  ck.ok(await cdp.evaluate(`searchMoreState.page === 2`), '页码仍正常推进');
  ck.ok(!(await cdp.evaluate(`!!document.querySelector('.load-more-btn')`)),
    '按钮消失，不会让用户无限点下去');
  ck.ok((await cdp.evaluate(`document.querySelector('.bottom-loading-state')?.textContent||''`)).includes('已到底'),
    '底部显示已到底');

  // 对照：有新增时不能误判结束
  await cdp.evaluate(`(() => {
    window.api = async () => ({
      data: [{ platform:'P', isEnd:false, data:[{ id:'2', title:'歌二', artist:'乙' }] }],
      allEnd: false,
    });
    searchSeq = 1;
    searchMoreState = { kw:'y', page:1, sources:'P', type:'music', allEnd:false,
      groups:[{ platform:'P', isEnd:false, data:[{ id:'1', title:'歌一', artist:'甲' }] }] };
    loadMoreSearch();
  })()`);
  await sleep(500);
  ck.ok(await cdp.evaluate(`searchMoreState.allEnd === false`), '有新增且 allEnd=false 时继续');
  ck.ok(await cdp.evaluate(`searchMoreState.groups[0].data.length === 2`), '新歌已追加');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
