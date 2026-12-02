/* 第52轮：导航/视图切换与状态保持对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第52轮 导航与状态保持');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 逐个导航项：标题、高亮、hash 三者一致
    const views = await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].map(x=>x.dataset.view)`);
    ck.ok(views.length >= 10, '导航项数量合理', String(views.length));
    let bad = [];
    for (const v of views) {
      await cdp.evaluate(`document.querySelector('.nav-item[data-view="${v}"]').click()`);
      await sleep(140);
      const st = await cdp.evaluate(`JSON.stringify({
        title: document.querySelector('#viewTitle').textContent.trim(),
        active: document.querySelector('.nav-item.active')?.dataset.view,
        hash: location.hash.slice(1),
        view: ${JSON.stringify(v)}
      })`);
      const s = JSON.parse(st);
      if (!s.title || s.active !== v || s.hash !== v) bad.push(`${v}:${JSON.stringify(s)}`);
    }
    ck.ok(bad.length === 0, '每个导航项切换后 标题/高亮/hash 同步', bad.slice(0, 3).join(' | '));

    // 2. 快速连续切换：最终状态必须与最后一次点击一致（无旧请求覆盖）
    for (const v of ['toplists', 'recommend', 'favorites', 'local', 'settings']) {
      await cdp.evaluate(`document.querySelector('.nav-item[data-view="${v}"]').click()`);
    }
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelector('.nav-item.active')?.dataset.view === 'settings' && location.hash === '#settings'`), '快速连切后停在最后视图');

    // 3. 搜索关键词 + 结果，切走后浏览器后退应回到搜索且关键词还在
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await sleep(200);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(200);
    await cdp.evaluate(`history.back()`);
    await sleep(600);
    const afterBack = await cdp.evaluate(`JSON.stringify({hash:location.hash, active:document.querySelector('.nav-item.active')?.dataset.view, kw:document.querySelector('#searchInput').value})`);
    const b = JSON.parse(afterBack);
    ck.ok(b.hash === '#search' && b.active === 'search', '浏览器后退回到搜索视图', afterBack);
    ck.ok(b.kw === '晴天', '后退后搜索关键词保留', afterBack);

    // 4. 刷新恢复：设置页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(250);
    await cdp.navigate(URL);
    await waitFor(cdp, `document.querySelector('.nav-item.active')?.dataset.view === 'settings'`, 12000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .settings-group').length > 0`), '刷新后设置页内容恢复');

    // 5. 刷新恢复：搜索页关键词与结果
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await sleep(200);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.navigate(URL);
    const restored = await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    ck.ok(restored, '刷新后搜索结果自动恢复');
    ck.ok((await cdp.evaluate(`document.querySelector('#searchInput').value`)) === '晴天', '刷新后搜索关键词恢复');

    // 6. 未知 hash 不应清空界面
    const beforeHash = await cdp.evaluate(`document.querySelector('#viewTitle').textContent`);
    await cdp.evaluate(`location.hash = '#__unknown__'`);
    await sleep(300);
    ck.ok((await cdp.evaluate(`document.querySelector('#viewTitle').textContent`)) === beforeHash, '未知 hash 不清空界面');

    // 7. 修正后的 hash 再次刷新，界面与 hash 一致
    await cdp.evaluate(`location.hash = '#favorites'`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('.nav-item.active')?.dataset.view === 'favorites'`), '分享链接 hash 切到已打开页面生效');

    // 8. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
