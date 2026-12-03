/* 第158轮：前端各视图在源站报错时的用户可见表现 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第158轮 视图错误呈现');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    // 打桩：让所有源站接口返回 404，模拟「音源全部不可用」
    await cdp.evaluate(`(() => {
      window.__origFetch = window.fetch;
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.includes('/api/')) {
          return new Response(JSON.stringify({ error: '音源「测试源」不存在', status: 404 }), {
            status: 404, headers: { 'Content-Type': 'application/json' },
          });
        }
        return window.__origFetch(input, init);
      };
    })()`);
    await sleep(100);

    // 1) 推荐页：应显示内容（缓存兜底或错误页），不能空白
    await cdp.evaluate(`switchView('recommend')`);
    await sleep(1200);
    const rec = await text(cdp, '#content');
    ck.ok(rec.length > 0, '推荐页有内容', rec.slice(0, 90));
    // 有本地缓存兜底时显示缓存内容（合法行为）；没有缓存才该显示失败原因
    const hasCache = await cdp.evaluate(`JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('mf_api_') && k.includes('recommend-tags')).length)`);
    if (parseInt(hasCache, 10) > 0) {
      ck.ok(/情感|热血|场景/.test(rec), '推荐页用缓存兜底展示分类', rec.slice(0, 90));
    } else {
      ck.ok(/失败|不存在|不支持/.test(rec), '推荐页显示失败原因', rec.slice(0, 120));
    }

    // 2) 榜单页：同理
    await cdp.evaluate(`switchView('toplists')`);
    await sleep(1500);
    const top = await text(cdp, '#content');
    ck.ok(top.length > 0, '榜单页有内容', top.slice(0, 90));

    // 3) 最新页：同理
    await cdp.evaluate(`switchView('latest')`);
    await sleep(1500);
    const lat = await text(cdp, '#content');
    ck.ok(lat.length > 0, '最新页有内容', lat.slice(0, 90));

    // 4) 错误提示里不能出现英文技术堆栈
    const all = [rec, top, lat].join(' ');
    ck.ok(!/Cannot read properties of undefined|at Object\.|node_modules/.test(all), '错误提示无内部堆栈', all.slice(0, 150));

    // 5) 恢复网络后页面能恢复正常
    await cdp.evaluate(`window.fetch = window.__origFetch`);
    await cdp.evaluate(`switchView('recommend')`);
    await sleep(2500);
    const rec2 = await text(cdp, '#content');
    ck.ok(rec2.length > 0, '恢复后页面正常', rec2.slice(0, 90));

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
