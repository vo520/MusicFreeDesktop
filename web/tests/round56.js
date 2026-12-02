/* 第56轮：歌词/关联歌词/迷你窗交互对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第56轮 歌词与迷你窗交互');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await sleep(1300);

    // 1. 歌词面板打开与工具栏
    await cdp.evaluate(`document.querySelector('#lyricBtn').click()`);
    await sleep(500);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').classList.contains('open')`), '歌词面板打开');
    for (const id of ['lyricSmaller', 'lyricBigger', 'lyricCopy', 'openDesktopLyric', 'lyricClose']) {
      ck.ok(await cdp.evaluate(`!!document.querySelector('#${id}')`), `歌词工具 ${id} 存在`);
    }

    // 2. 字号增减与边界钳制
    const f0 = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font')||'14')`);
    await cdp.evaluate(`document.querySelector('#lyricBigger').click()`);
    await sleep(150);
    const f1 = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font')||'14')`);
    ck.ok(f1 > f0, '放大歌词字号生效', `${f0} -> ${f1}`);
    await cdp.evaluate(`document.querySelector('#lyricSmaller').click()`);
    await sleep(150);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font')||'14')`)) === f0, '缩小歌词字号生效');
    for (let i = 0; i < 30; i++) await cdp.evaluate(`document.querySelector('#lyricSmaller').click()`);
    await sleep(200);
    const fmin = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font')||'14')`);
    ck.ok(fmin >= 11, '字号下限钳制生效', String(fmin));
    for (let i = 0; i < 40; i++) await cdp.evaluate(`document.querySelector('#lyricBigger').click()`);
    await sleep(200);
    const fmax = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font')||'14')`);
    ck.ok(fmax <= 26, '字号上限钳制生效', String(fmax));
    await cdp.evaluate(`(() => { for(let i=0;i<40;i++) document.querySelector('#lyricSmaller').click(); })()`);

    // 3. 复制歌词：有歌词时提示成功，无歌词时明确提示
    const hasLrc = await cdp.evaluate(`document.querySelectorAll('#lyricContent .lrc-line').length > 0`);
    await cdp.evaluate(`document.querySelector('#lyricCopy').click()`);
    await sleep(300);
    const toastText = await cdp.evaluate(`document.querySelector('#toast')?.textContent || ''`);
    ck.ok(/复制|暂无歌词/.test(toastText), '复制歌词给出明确反馈', `${hasLrc} ${toastText.slice(0, 40)}`);

    // 4. 定位按钮：有歌词时存在
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricLocate')`), '回到当前歌词按钮存在');

    // 5. 关联歌词：从歌曲详情进入
    await cdp.evaluate(`document.querySelector('#lyricClose').click()`);
    await sleep(200);
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="detail"]').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#detailBackdrop')).display !== 'none'`), '歌曲详情弹窗打开');
    await cdp.evaluate(`document.querySelector('#detailLinkLyric').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLinkBackdrop')).display !== 'none'`), '关联歌词弹窗打开');
    await cdp.evaluate(`(() => { const i=document.querySelector('#lyricLinkInput'); i.value='晴天'; document.querySelector('#lyricLinkSearch').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#lyricLinkList .picker-item').length > 0`, 15000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#lyricLinkList .picker-item').length > 0`), '歌词来源搜索有结果');
    await cdp.evaluate(`document.querySelector('#lyricLinkList .picker-item').click()`);
    await sleep(300);
    const linked = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_linked_lyrics')||'{}')`);
    ck.ok(Object.keys(linked).length > 0, '关联关系写入 localStorage', JSON.stringify(linked).slice(0, 80));
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLinkBackdrop')).display === 'none'`), '关联成功后弹窗关闭');

    // 6. 迷你模式入口
    ck.ok(await cdp.evaluate(`!!document.querySelector('#openMini')`), '迷你播放器入口存在');

    // 7. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|403|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
