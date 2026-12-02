/* 第79轮：搜索底部加载状态对齐桌面端 BottomLoadingState */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第79轮 底部加载状态');
  ck.ok(/function bottomLoadingState\(/.test(APP), '底部状态由统一函数生成');
  ck.ok(/reached-end/.test(APP) && /正在加载第/.test(APP), '已到底与加载中文案存在');
  ck.ok(/st\.error = e\.message/.test(APP), '翻页失败写入状态而非只弹 toast');
  ck.ok(/\.bottom-spinner/.test(CSS), '加载动画有样式');
  ck.ok(/\.bottom-loading-state\.error/.test(CSS), '失败态有独立样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      window.__bottomState = {kw:'测试',page:1,type:'music',sources:'test',groups:[
        {platform:'test',isEnd:true,data:[{title:'歌1',artist:'甲',platform:'test',id:'1'}]}
      ]};
      searchMoreState = window.__bottomState;
      renderSearchResult(window.__bottomState);
    })()`);
    ck.ok(await cdp.evaluate(`/已到底/.test(document.querySelector('.bottom-loading-state.reached-end')?.textContent||'')`), '无下一页时显示已到底');
    ck.ok(await cdp.evaluate(`!document.querySelector('.load-more-btn')`), '已到底不显示加载更多按钮');

    await cdp.evaluate(`(() => {
      window.__bottomState.groups[0].isEnd = false;
      renderSearchResult(window.__bottomState);
    })()`);
    ck.ok(await cdp.evaluate(`!!document.querySelector('.load-more-btn')`), '有下一页时显示加载更多按钮');

    await cdp.evaluate(`(() => {
      window.__bottomState.loading = true;
      renderSearchResult(window.__bottomState);
    })()`);
    ck.ok(await cdp.evaluate(`!!document.querySelector('.bottom-spinner')`), '加载中显示转圈');
    ck.ok(await cdp.evaluate(`!document.querySelector('.load-more-btn')`), '加载中按钮不可重复点击');

    await cdp.evaluate(`(() => {
      window.__bottomState.loading = false;
      window.__bottomState.error = '上游超时';
      renderSearchResult(window.__bottomState);
    })()`);
    ck.ok(await cdp.evaluate(`!!document.querySelector('.bottom-loading-state.error')`), '失败态常驻显示');
    ck.ok(await cdp.evaluate(`!!document.querySelector('.bottom-loading-state.error .retry-btn')`), '失败态提供重试按钮');

    // 真实调用翻页：失败应写入 st.error 并渲染常驻错误态
    await cdp.evaluate(`(() => {
      window.__bottomState.error = null;
      window.api = async () => { const e=new Error('模拟翻页失败'); e.status=502; throw e; };
      window.__bottomState.loading = false;
    })()`);
    await cdp.evaluate(`loadMoreSearch()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`window.__bottomState.error`) === '模拟翻页失败', '翻页失败写入状态对象');
    ck.ok(await cdp.evaluate(`window.__bottomState.loading`) === false, '失败后释放 loading 锁');

    // 成功翻页：状态清空并显示已到底
    await cdp.evaluate(`(() => {
      window.api = async () => ({data:[{platform:'test',isEnd:true,data:[
        {title:'歌2',artist:'乙',platform:'test',id:'2'}
      ]}]});
      window.__bottomState.error = null;
      window.__bottomState.loading = false;
    })()`);
    await cdp.evaluate(`loadMoreSearch()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`window.__bottomState.page`) === 2, '成功翻页推进页码');
    ck.ok(await cdp.evaluate(`!!document.querySelector('.bottom-loading-state.reached-end')`), '翻到最后一页显示已到底');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
