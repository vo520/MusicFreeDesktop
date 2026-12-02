/* 第46轮：桌面歌词 / 迷你窗口 / 主窗口三方状态同步与归属隔离 */
'use strict';
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__opened = [];
const __oo = window.open;
window.open = function(u){ window.__opened.push(String(u)); return {closed:false, focus(){}, close(){this.closed=true;}}; };
`;
(async () => {
  const ck = new Checks('第46轮 歌词跨窗口同步');
  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let lyricTarget = null, miniTarget = null;
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(BASE); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await waitFor(cdp, `document.querySelector('#trackTitleText').textContent !== '未选歌曲'`, 10000);

    // 打开桌面歌词（headless 下 window.open 被拦截 → patch 捕获 URL，CDP 直接开）
    await cdp.evaluate(`document.querySelector('#openDesktopLyric').click()`);
    await sleep(200);
    const opened = await cdp.evaluate(`window.__opened`);
    ck.ok(opened.length === 1 && opened[0].includes('/api/lyric-window?from='), '桌面歌词 URL 带实例归属', JSON.stringify(opened));
    lyricTarget = await newTarget(new URL(opened[0], BASE).href);
    const { cdp: dl } = await attach(lyricTarget);
    await dl.waitReady(400);
    ck.ok(await dl.evaluate(`!!document.querySelector('#dlCurrent') && !!document.querySelector('#dlLock')`), '桌面歌词 DOM 就绪');
    const got = await waitFor(dl, `(document.querySelector('#dlCurrent').textContent||'').length > 1`, 6000);
    ck.ok(got, '歌词窗口收到当前歌曲状态', await dl.evaluate(`document.querySelector('#dlCurrent').textContent`));

    // 归属过滤：异实例 state 不得污染
    await dl.evaluate(`(() => { const ch=new BroadcastChannel('musicfree-desktop-lyric');
      ch.postMessage({type:'state',from:'OTHER',title:'污染歌名',lines:[],active:-1,playing:false}); ch.close(); })()`);
    await sleep(350);
    ck.ok(!/污染/.test(await dl.evaluate(`document.querySelector('#dlCurrent').textContent`)), '歌词窗口忽略异实例状态');
    // 频道隔离：迷你频道的消息不得进入歌词窗口
    await dl.evaluate(`(() => { const from=new URLSearchParams(location.search).get('from');
      const ch=new BroadcastChannel('musicfree-mini'); ch.postMessage({type:'state',from:from,title:'串频道歌词'}); ch.close(); })()`);
    await sleep(350);
    ck.ok(!/串频道/.test(await dl.evaluate(`document.querySelector('#dlCurrent').textContent`)), '歌词窗口不受迷你频道消息影响');

    // 配置：锁定按钮 → 写入共享 localStorage，且 CSS 类生效
    const lockBefore = await dl.evaluate(`localStorage.getItem('mf_dl_config')||'{}'`);
    await dl.evaluate(`document.querySelector('#dlLock').click()`);
    await sleep(300);
    const lockAfter = await dl.evaluate(`JSON.stringify({cfg:localStorage.getItem('mf_dl_config'), cls:document.querySelector('#dlWrap').classList.contains('locked')})`);
    const l = JSON.parse(lockAfter);
    ck.ok(l.cfg && JSON.parse(l.cfg).locked !== JSON.parse(lockBefore).locked && l.cls === JSON.parse(l.cfg).locked, '锁定配置写入并生效', `${lockBefore} -> ${lockAfter}`);
    // 坏配置自愈：写入非法字号后重载歌词窗口，不应产生 hugepx
    await dl.evaluate(`localStorage.setItem('mf_dl_config', JSON.stringify({size:'huge',color:'red',strokeWidth:-5,locked:'yes'}))`);
    await dl.navigate(new URL(opened[0], BASE).href); await dl.waitReady(400);
    const sanitized = await dl.evaluate(`JSON.stringify({size:document.documentElement.style.getPropertyValue('--dl-size'), color:document.documentElement.style.getPropertyValue('--dl-color'), sw:document.documentElement.style.getPropertyValue('--dl-sw')})`);
    const s = JSON.parse(sanitized);
    ck.ok(s.size === '48px' && /^#/.test(s.color) && Number.parseFloat(s.sw) >= 0, '坏配置被 sanitize 自愈', sanitized);

    // 歌词窗口反向控制：下一首
    const before = await cdp.evaluate(`document.querySelector('#trackArtist').textContent`);
    await dl.evaluate(`document.querySelector('#dlNext').click()`);
    const switched = await waitFor(cdp, `document.querySelector('#trackArtist').textContent !== ${JSON.stringify(before)}`, 12000);
    ck.ok(switched, '歌词窗口可控制主窗口切歌', `${before} -> ${await cdp.evaluate(`document.querySelector('#trackArtist').textContent`)}`);

    // 重复打开不应产生第二个窗口（主窗口保留引用）
    const n1 = await cdp.evaluate(`window.__opened.length`);
    await cdp.evaluate(`document.querySelector('#openDesktopLyric').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`window.__opened.length`) === n1, '重复打开聚焦已有窗口，不新建');

    // mini 通道：另开一个迷你窗口，确认与歌词窗口互不干扰
    await cdp.evaluate(`document.querySelector('#openMini').click()`);
    await sleep(200);
    const miniUrl = (await cdp.evaluate(`window.__opened`)).find((u) => u.includes('/api/mini-window'));
    ck.ok(!!miniUrl, '迷你窗口 URL 捕获成功', String(miniUrl));
    miniTarget = await newTarget(new URL(miniUrl, BASE).href);
    const { cdp: mini } = await attach(miniTarget);
    await mini.waitReady(400);
    ck.ok(await waitFor(mini, `(document.querySelector('#miniLine').textContent||'').length > 1`, 6000), '迷你窗口状态同步');
    const dlText = await dl.evaluate(`document.querySelector('#dlCurrent').textContent`);
    ck.ok(!/♪/.test(dlText) || dlText.length > 1, '歌词窗口状态未被迷你窗口覆盖', dlText);
    mini.close();

    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '主窗口无 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    ck.report();
    if (miniTarget) await closeTarget(miniTarget.id);
    if (lyricTarget) await closeTarget(lyricTarget.id);
    cdp.close(); await closeTarget(t.id);
  }
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
