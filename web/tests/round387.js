/* 第387轮：错误态的 404 分流与返回出口（浏览器实测） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第387轮 错误态 404 分流与返回出口');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigateReady(cdp, URL);

    // 拦截接口：可切换 404 / 502
    // 注意匹配要精确：/api/toplists 也包含 "/api/toplist" 子串，
    // 用 includes 会把榜单广场列表接口一起拦掉（那是本测试要用的）。
    await cdp.evaluate(`(() => {
      window.__mode = '404';
      const orig = window.fetch;
      window.__origFetch = orig;   // 存原始引用：撤拦截时直接还原，别再包一层
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/toplist(\\?|&|$)/.test(url)) {
          if (window.__mode === '404') {
            return Promise.resolve(new Response(JSON.stringify({ error:'内容不存在或已被删除', status:404 }), { status:404, headers:{'Content-Type':'application/json'} }));
          }
          if (window.__mode === 'ok') {
            return Promise.resolve(new Response(JSON.stringify({
              data: [{ id:'t1', title:'榜一', artist:'甲', platform:'Z·网易云' }],
              isEnd: true
            }), { status:200, headers:{'Content-Type':'application/json'} }));
          }
          return Promise.resolve(new Response(JSON.stringify({ error:'上游服务暂时不可用，请稍后再试', status:502 }), { status:502, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // ── 1. 404：不该有重试按钮，但要有返回出口 ──────────────
    await cdp.evaluate(`loadToplistDetail({ id:'x', title:'失效榜' }, 'Z·网易云')`);
    await sleep(1200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === true, '404 显示错误态');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .retry-btn')`) === false, '404 不给重试按钮');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .back-bar')`) === true, '404 有返回出口');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .back-bar .text-btn').textContent`)).includes('返回'), '返回按钮有文案');
    ck.ok(await cdp.evaluate(`(window.__songs||[]).length`) === 0, '404 清空播放队列');

    // ── 2. 502：应该有重试按钮 ────────────────────────────
    await cdp.evaluate(`window.__mode = '502'`);
    await cdp.evaluate(`loadToplistDetail({ id:'y', title:'故障榜' }, 'Z·网易云')`);
    await sleep(1200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === true, '502 显示错误态');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .retry-btn')`) === true, '502 给重试按钮');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .back-bar')`) === true, '502 也有返回出口');

    // ── 3. 重试按钮真的能触发重新加载 ──────────────────────
    // 拦截器切到「成功」模式：重试后应渲染出歌曲。
    // 不用真实接口 —— 外网慢或被限流时这条断言会偶发失败（与被测逻辑无关）。
    const realList = { id: '3778678', platform: 'Z·网易云', title: '热歌榜' };
    await cdp.evaluate(`window.__mode = '502'`);
    await cdp.evaluate(`loadToplistDetail(${JSON.stringify(realList)}, 'Z·网易云')`);
    await sleep(1200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .retry-btn')`) === true, '502 给重试按钮');
    // 切到成功模式再点重试
    await cdp.evaluate(`window.__mode = 'ok'`);
    await cdp.evaluate(`document.querySelector('#content .retry-btn').click()`);
    await sleep(1500);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === false, '重试后错误态消失');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) > 0, '重试后渲染出歌曲');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
