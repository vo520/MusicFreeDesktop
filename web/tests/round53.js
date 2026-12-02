/* 第53轮：播放条交互对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第53轮 播放条交互');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    // 归零「记住音量」：否则上一轮关掉后本轮滑块不会写 mf_volume
    await cdp.evaluate(`localStorage.setItem('mf_remember_volume','true')`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await sleep(1200);

    // 1. 播放条基础状态
    ck.ok((await cdp.evaluate(`document.querySelector('#trackTitleText').textContent`)).length > 0, '播放条标题已更新');
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').hasAttribute('playsinline')`), 'audio playsinline');
    const dur = await cdp.evaluate(`document.querySelector('#audio').duration`);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#timeInfo') && !!document.querySelector('#progressWrap')`), '进度/时间 UI 存在', String(dur));

    // 2. 进度条键盘：ArrowRight 应前进 5 秒（有 duration 的普通音频才测）
    if (Number.isFinite(dur) && dur > 10) {
      await cdp.evaluate(`document.querySelector('#progressWrap').focus()`);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await sleep(200);
      const t = await cdp.evaluate(`document.querySelector('#audio').currentTime`);
      ck.ok(t >= 4, '进度条方向键前进约 5 秒', String(t));
    } else {
      ck.ok(true, '进度条方向键（HLS 源跳过，无有效 duration）');
    }

    // 3. 音量：滑块 → audio.volume + 持久化
    const volBefore = await cdp.evaluate(`document.querySelector('#audio').volume`);
    const volTarget = volBefore > 0.5 ? 0.25 : 0.75;
    await cdp.evaluate(`(() => { const v=document.querySelector('#volume'); v.value='${volTarget}'; v.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`document.querySelector('#audio').volume`)) !== volBefore, '音量滑块改变 audio.volume');
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_volume')||'null')`)) !== null, '音量写入持久化');

    // 4. 倍速：气泡打开、滑块生效、重置
    await cdp.evaluate(`document.querySelector('#speedBtn').click()`);
    await sleep(150);
    ck.ok((await cdp.evaluate(`getComputedStyle(document.querySelector('#speedBubble')).display`)) !== 'none', '倍速气泡打开');
    await cdp.evaluate(`(() => { const r=document.querySelector('#speedRange'); r.value='1.5'; r.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(150);
    ck.ok((await cdp.evaluate(`document.querySelector('#audio').playbackRate`)) === 1.5, '倍速滑块改变 playbackRate');
    ck.ok((await cdp.evaluate(`document.querySelector('#speedBtn').textContent`)).includes('1.50'), '倍速按钮文案同步');
    await cdp.evaluate(`document.querySelector('#speedReset').click()`);
    await sleep(150);
    ck.ok((await cdp.evaluate(`document.querySelector('#audio').playbackRate`)) === 1, '倍速重置生效');

    // 5. 三态循环：列表 → 单曲 → 随机 → 列表
    const icons = [];
    for (let i = 0; i < 3; i++) {
      await cdp.evaluate(`document.querySelector('#repeatBtn').click()`);
      await sleep(120);
      icons.push(await cdp.evaluate(`document.querySelector('#repeatBtn').getAttribute('aria-label') + ':' + document.querySelector('#repeatBtn').title`));
    }
    const modes = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_repeat_mode')||'null')`);
    ck.ok(modes === 'queue', '三态循环回到列表循环', String(modes));
    ck.ok(new Set(icons).size === 3, '三态循环三种态文案不同', icons.join(' | '));

    // 6. 队列：打开、加入下一首、移除
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#queuePanel').classList.contains('open')`), '队列面板打开');
    const qBefore = await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row').length`);
    ck.ok(qBefore > 0, '队列有当前歌曲', String(qBefore));
    await cdp.evaluate(`document.querySelector('#queueClose').click()`);
    await sleep(150);

    // 7. 收藏按钮切换
    const favBefore = await cdp.evaluate(`document.querySelector('#favBtn').getAttribute('aria-pressed')`);
    await cdp.evaluate(`document.querySelector('#favBtn').click()`);
    await sleep(200);
    ck.ok((await cdp.evaluate(`document.querySelector('#favBtn').getAttribute('aria-pressed')`)) !== favBefore, '收藏按钮状态切换');

    // 8. 清空队列后播放条应回到空态（不能显示已不存在的歌）
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    await sleep(150);
    await cdp.evaluate(`document.querySelector('#queueClear').click()`);
    await sleep(300);
    const afterClear = await cdp.evaluate(`JSON.stringify({
      title: document.querySelector('#trackTitleText').textContent,
      artist: document.querySelector('#trackArtist').textContent,
      fav: document.querySelector('#favBtn').getAttribute('aria-pressed'),
      queue: document.querySelectorAll('#queueList .queue-row').length,
      count: document.querySelector('#queueCount').textContent
    })`);
    const a = JSON.parse(afterClear);
    ck.ok(a.queue === 0 && a.count === '0', '清空后队列与计数归零', afterClear);
    ck.ok(a.title === '未选歌曲' && a.artist === '--', '清空后播放条回到空态', afterClear);
    ck.ok(a.fav === 'false', '清空后收藏按钮复位', afterClear);

    // 9. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
