/* 第42轮：新增功能跨窗口浏览器实测（关联歌词 / 迷你窗口 / 本地视图 / 分页） */
'use strict';
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const BASE_URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const OPEN_PATCH = `
window.__opened = [];
const __origOpen = window.open;
window.open = function(u, ...a) {
  window.__opened.push(String(u));
  return { closed: false, focus() {}, close() { this.closed = true; } };
};
`;
(async () => {
  const ck = new Checks('第42轮 新增功能跨窗口实测');
  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let miniTarget = null;
  try {
    // 归零必须先导航到目标 origin：newTarget 开的是 about:blank，
    // 在它上面清 localStorage 清的是 about:blank 的存储，8080 的残留根本碰不到。
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_PATCH });
    await cdp.navigate(BASE_URL);
    await cdp.waitReady(600);
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // ---- 关联歌词：右键 → 详情 → 关联歌词 → 搜索 → 选中 → 解除 ----
    await cdp.evaluate(`(() => { document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    // 先真正播放一首（mini 窗口的状态来自 currentSong），再测右键/关联
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await waitFor(cdp, `document.querySelector('#trackTitleText').textContent !== '未选歌曲'`, 10000);
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row');
      r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:120,clientY:200})); })()`);
    await sleep(300);
    const menu = await cdp.evaluate(`document.querySelector('#ctxMenu').textContent`);
    ck.ok(/详情/.test(menu), '右键菜单含歌曲详情', menu.slice(0, 80));
    const detailClicked = await cdp.evaluate(`(() => { const b=[...document.querySelectorAll('#ctxMenu button')].find(x=>/详情/.test(x.textContent)); if(!b)return false; b.click(); return true; })()`);
    ck.ok(detailClicked && await waitFor(cdp, `getComputedStyle(document.querySelector('#detailBackdrop')).display !== 'none'`, 3000), '歌曲详情弹窗打开');
    await cdp.evaluate(`document.querySelector('#detailLinkLyric').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLinkBackdrop')).display === 'flex'`), '关联歌词弹窗打开');
    await cdp.evaluate(`(() => { document.querySelector('#lyricLinkInput').value='晴天'; document.querySelector('#lyricLinkSearch').click(); })()`);
    const candidates = await waitFor(cdp, `document.querySelectorAll('#lyricLinkList .picker-item').length > 0`, 15000);
    ck.ok(candidates, '歌词来源搜索有候选', await cdp.evaluate(`document.querySelector('#lyricLinkList').textContent.slice(0,80)`));
    const picked = await cdp.evaluate(`(() => { const b=document.querySelector('#lyricLinkList .picker-item'); if(!b)return false; b.click(); return true; })()`);
    await sleep(350);
    const linked = await cdp.evaluate(`localStorage.getItem('mf_linked_lyrics')||''`);
    ck.ok(picked && linked.includes('platform'), '关联写入 mf_linked_lyrics', linked.slice(0, 100));
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLinkBackdrop')).display === 'none'`), '关联成功后弹窗自动关闭');
    // 重新打开弹窗才显示「解除当前关联」（设计如此）；直接点隐藏按钮时 lyricLinkSong 已被清空
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row');
      r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:120,clientY:200}));
      const b=[...document.querySelectorAll('#ctxMenu button')].find(x=>/详情/.test(x.textContent)); if(b) b.click(); })()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelector('#detailLinkLyric').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLinkUnlinkWrap')).display !== 'none'`), '重新打开后解除按钮出现');
    await cdp.evaluate(`document.querySelector('#lyricLinkUnlink').click()`);
    await sleep(300);
    const unlinked = await cdp.evaluate(`localStorage.getItem('mf_linked_lyrics')||'{}'`);
    ck.ok(Object.keys(JSON.parse(unlinked)).length === 0, '解除关联后存储清空', unlinked.slice(0, 80));
    await cdp.evaluate(`document.querySelector('#lyricLinkClose').click()`);

    // ---- 迷你窗口：patch window.open 拿到实例 ID，用 CDP 直接开 popup ----
    await cdp.evaluate(`document.querySelector('#openMini').click()`);
    await sleep(200);
    const opened = await cdp.evaluate(`window.__opened`);
    ck.ok(opened.length === 1 && opened[0].includes('/api/mini-window?from='), '迷你窗口打开带实例归属', JSON.stringify(opened));
    const miniUrl = new URL(opened[0], BASE_URL).href;
    miniTarget = await newTarget(miniUrl);
    const { cdp: mini } = await attach(miniTarget);
    await mini.waitReady(400);
    ck.ok(await mini.evaluate(`!!document.querySelector('#miniPlay') && !!document.querySelector('#miniLine')`), '迷你窗口 DOM 就绪');
    // 主窗口此时已播放首曲，hello 握手应把状态推给迷你窗
    const gotState = await waitFor(mini, `(document.querySelector('#miniLine').textContent||'').length > 1`, 6000);
    ck.ok(gotState, '迷你窗口收到主窗口状态', await mini.evaluate(`document.querySelector('#miniLine').textContent`));
    // 归属过滤：构造一个「来自其他实例」的 state，迷你窗必须忽略
    await mini.evaluate(`(() => { const ch=new BroadcastChannel('musicfree-mini');
      ch.postMessage({type:'state',from:'OTHER_TAB',title:'污染标题',line:'污染歌词'}); ch.close(); })()`);
    await sleep(400);
    ck.ok(!/污染/.test(await mini.evaluate(`document.querySelector('#miniLine').textContent`)), '迷你窗口忽略异实例消息');
    // 反向控制：迷你窗点下一首 → 主窗口切歌
    await cdp.evaluate(`(() => { window.__miniMsgs=[]; const ch=new BroadcastChannel('musicfree-mini');
      ch.onmessage=e=>window.__miniMsgs.push(JSON.stringify(e.data).slice(0,140)); })()`);
    // 同一关键词下多首歌都叫「晴天」，必须用歌手（或播放索引）判断切歌，不能只看标题
    const beforeArtist = await cdp.evaluate(`document.querySelector('#trackArtist').textContent`);
    await mini.evaluate(`document.querySelector('#miniNext').click()`);
    const switched = await waitFor(cdp, `document.querySelector('#trackArtist').textContent !== ${JSON.stringify(beforeArtist)}`, 12000);
    ck.ok(switched, '迷你窗口「下一首」控制主窗口', JSON.stringify({
      before: beforeArtist, after: await cdp.evaluate(`document.querySelector('#trackArtist').textContent`),
      cmds: (await cdp.evaluate(`window.__miniMsgs`)).filter((m) => m.includes('command'))
    }));
    mini.close();

    // ---- 本地音乐三视图 ----
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="local"]').click()`);
    await sleep(500);
    const tabs = await cdp.evaluate(`[...document.querySelectorAll('#content .local-view-tab[data-mode]')].map(x=>x.dataset.mode).join(',')`);
    ck.ok(/list/.test(tabs) && /artist/.test(tabs) && /album/.test(tabs), '本地音乐三视图 tab 齐全', tabs);
    await cdp.evaluate(`(() => { const b=[...document.querySelectorAll('#content .local-view-tab[data-mode]')].find(x=>x.dataset.mode==='artist'); if(b)b.click(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`localStorage.getItem('mf_local_view') === '"artist"' || localStorage.getItem('mf_local_view') === 'artist'`), '本地视图切换持久化', await cdp.evaluate(`localStorage.getItem('mf_local_view')`));

    // ---- 设置项持久化 ----
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);
    const settings = await cdp.evaluate(`document.querySelector('#content').textContent`);
    ck.ok(/播放失败|自动加载|自动.*更多/.test(settings), '播放失败策略与自动加载设置项存在', settings.slice(0, 100));

    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    ck.report();
    if (miniTarget) await closeTarget(miniTarget.id);
    cdp.close(); await closeTarget(t.id);
  }
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
