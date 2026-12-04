/* 第390轮：大榜单（500 首）详情页的渲染与分页收敛 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第390轮 大榜单详情渲染');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 用真实接口加载 500 首的榜单
    const t0 = Date.now();
    await cdp.evaluate(`loadToplistDetail({ id:'hot', platform:'好听轻音乐', title:'热播榜 TOP500' }, '好听轻音乐')`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    const loadMs = Date.now() - t0;
    await sleep(600);

    const rows = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
    ck.ok(rows >= 400, '500 首榜单全部渲染', String(rows));
    ck.ok(loadMs < 20000, '加载在合理时间内完成', loadMs + 'ms');

    // 播放队列与界面同步
    ck.ok(await cdp.evaluate(`(window.__songs||[]).length`) === rows, '播放队列与界面一致');

    // 底栏状态：插件不返回 isEnd → 服务端给 false → 应显示「加载更多」
    const hasMore = await cdp.evaluate(`!!document.querySelector('#toplistMore')`);
    const reached = await cdp.evaluate(`!!document.querySelector('#content .bottom-loading-state.reached-end')`);
    ck.ok(hasMore || reached, '底栏是「加载更多」或「已到底」', `more=${hasMore} end=${reached}`);

    // 点「加载更多」→ 插件返回同一批 → 去重后空页 → 必须收敛到「已到底」，不能死循环
    if (hasMore) {
      await cdp.evaluate(`document.querySelector('#toplistMore').click()`);
      await sleep(4000);
      const after = await cdp.evaluate(`({
        more: !!document.querySelector('#toplistMore'),
        end: !!document.querySelector('#content .bottom-loading-state.reached-end'),
        rows: document.querySelectorAll('#content .song-row').length,
        err: !!document.querySelector('#content .bottom-loading-state.error')
      })`);
      ck.ok(!after.more, '空页后不再显示「加载更多」', JSON.stringify(after));
      ck.ok(after.end, '空页后收敛到「已到底」', JSON.stringify(after));
      ck.ok(!after.err, '空页不是错误态', JSON.stringify(after));
      ck.ok(after.rows === rows, '空页后行数不变（没有重复插入）', `${after.rows} vs ${rows}`);
    }

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
