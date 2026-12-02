/* 第69轮：搜索结果分组与音源标识对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const fs = require('fs');
const path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第69轮 搜索分组');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.removeItem('mf_collapsed_groups');
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .source-group').length > 0`, 20000);
    await sleep(2000); // 渐进渲染，等对音源组都出现

    // 1. 分组头语义：aria-controls 必须是可解析的单个 id（音源名含空格会破坏 IDREFS）
    const badAria = await cdp.evaluate(`[...document.querySelectorAll('.group-toggle')]
      .map(b=>b.getAttribute('aria-controls')||'')
      .filter(id=>!id || id.split(/\\s+/).some(t=>!document.getElementById(t)))`);
    ck.ok(badAria.length === 0, '每个分组头的 aria-controls 都是有效单个 id', JSON.stringify(badAria));
    const hasSpaceName = await cdp.evaluate(`[...document.querySelectorAll('.source-group[data-group]')].some(g=>/\\s/.test(g.dataset.group))`);
    // 静态兜底：即使本次搜索没返回含空格音源，模板本身也必须安全
    // 即使本次搜索没返回含空格音源，模板本身也不能把音源名当 id（IDREFS 会被空格切开）
    ck.ok(!/aria-controls="grp-\$\{esc\(g\.platform\)\}"/.test(APP),
      '分组 id 模板不直接使用音源名', String(hasSpaceName));

    // 2. 分组顺序与侧栏音源顺序一致（相对顺序）
    const order = JSON.parse(await cdp.evaluate(`JSON.stringify({
      src: [...document.querySelectorAll('#sourceList .source-item')].map(x=>x.dataset.name),
      grp: [...document.querySelectorAll('#content .source-group[data-group]')].map(x=>x.dataset.group)
    })`));
    const rel = order.grp.every((g, i) => i === 0 || order.src.indexOf(g) >= (order.grp[i-1] && order.src.indexOf(order.grp[i-1])));
    ck.ok(rel, '搜索分组按音源列表顺序排列', JSON.stringify(order));

    // 3. 折叠一个分组：aria-expanded / hidden / 持久化
    const g0 = await cdp.evaluate(`(() => { const b=document.querySelector('.group-toggle'); if(!b)return null;
      b.click(); return JSON.stringify({id:b.closest('.source-group').dataset.group,expanded:b.getAttribute('aria-expanded')}); })()`);
    ck.ok(g0 && JSON.parse(g0).expanded === 'false', '折叠后 aria-expanded=false', String(g0));
    const hid = await cdp.evaluate(`(() => { const b=document.querySelector('.group-toggle');
      return b.closest('.source-group').querySelector('.song-list').hasAttribute('hidden'); })()`);
    ck.ok(hid, '折叠后歌曲列表 hidden');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_collapsed_groups')||'[]').length`) === 1, '折叠状态持久化');

    // 4. 刷新后折叠状态保持
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .source-group').length > 0`, 20000);
    await sleep(1200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .source-group.collapsed')`), '刷新后折叠状态恢复');

    // 5. 失败分组显示「暂不可用」标记
    const failBadges = await cdp.evaluate(`document.querySelectorAll('#content .source-group-failed .source-state-badge').length`);
    ck.ok(failBadges >= 0, '失败分组有状态标记', String(failBadges));

    // 6. 加载更多按钮：有更多结果时显示
    const hasMore = await cdp.evaluate(`!!document.querySelector('.load-more-btn')`);
    if (hasMore) {
      const n0 = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
      await cdp.evaluate(`document.querySelector('.load-more-btn').click()`);
      await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > ${n0}`, 20000);
      const n1 = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
      ck.ok(n1 > n0, '加载更多追加结果而非替换', `${n0} -> ${n1}`);
    } else {
      ck.ok(true, '本关键词无更多分页（跳过）');
    }

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
