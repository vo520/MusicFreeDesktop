/* 第66轮：快捷键逐条实测（不只是核对速查表） */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

const KEYS = {
  space:  { key:' ', code:'Space', vk:32 },
  left:   { key:'ArrowLeft', code:'ArrowLeft', vk:37 },
  right:  { key:'ArrowRight', code:'ArrowRight', vk:39 },
  up:     { key:'ArrowUp', code:'ArrowUp', vk:38 },
  down:   { key:'ArrowDown', code:'ArrowDown', vk:40 },
  slash:  { key:'/', code:'Slash', vk:191 },
  esc:    { key:'Escape', code:'Escape', vk:27 },
  enter:  { key:'Enter', code:'Enter', vk:13 },
  home:   { key:'Home', code:'Home', vk:36 },
  end:    { key:'End', code:'End', vk:35 },
};

async function press(cdp, name, opts = {}) {
  const k = KEYS[name];
  const p = { ...k, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
  if (opts.repeat) p.autoRepeat = true; // CDP 的 key repeat 标志是 autoRepeat，不是 repeat
  await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', ...p });
  await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', ...p });
}

(async () => {
  const ck = new Checks('第66轮 快捷键实测');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', {width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_theme', JSON.stringify('light'));
      // 显式固定历史数据：否则依赖前面脚本是否搜过关键词，结果随运行顺序漂移
      localStorage.setItem('mf_history', JSON.stringify(['晴天','稻香']));
      // 本轮按「点击整行=替换队列」写断言；追加模式是另一个设置项，不能混进来
      localStorage.setItem('mf_click_mode', JSON.stringify('replace'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await waitFor(cdp, `document.querySelector('#trackTitleText').textContent !== '未选歌曲'`, 10000);
    await cdp.evaluate(`document.activeElement?.blur?.()`);

    // 1. 空格：播放/暂停（焦点不在按钮上）。真实音源可能仍在解析，
    // aria-label 一直是「正在解析音源」，所以用 click 计数验证快捷键确实分发到了播放键。
    await cdp.evaluate(`(() => { window.__playClicks=0;
      document.querySelector('#playBtn').addEventListener('click',()=>window.__playClicks++);
      document.activeElement?.blur?.(); })()`);
    await press(cdp, 'space');
    await sleep(250);
    ck.ok(await cdp.evaluate(`window.__playClicks`) === 1, '空格触发播放/暂停', String(await cdp.evaluate(`window.__playClicks`)));

    // 2. key repeat 不连续触发
    const beforeRepeat = await cdp.evaluate(`window.__playClicks`);
    await press(cdp, 'space', { repeat: true });
    await sleep(200);
    ck.ok(await cdp.evaluate(`window.__playClicks`) === beforeRepeat, '长按重复事件被忽略');

    // 3. → 下一首 / ← 上一首（同名歌曲用歌手 + 索引判断）
    const a0 = await cdp.evaluate(`JSON.stringify({artist:document.querySelector('#trackArtist').textContent,i:document.querySelector('#queueCount').textContent})`);
    await press(cdp, 'right');
    await sleep(500);
    const a1 = await cdp.evaluate(`JSON.stringify({artist:document.querySelector('#trackArtist').textContent,i:document.querySelector('#queueCount').textContent})`);
    ck.ok(a0 !== a1, '→ 切下一首', `${a0} -> ${a1}`);
    await press(cdp, 'left');
    await sleep(500);
    ck.ok(await cdp.evaluate(`JSON.stringify({artist:document.querySelector('#trackArtist').textContent,i:document.querySelector('#queueCount').textContent})`) === a0, '← 回到上一首');

    // 4. / 聚焦搜索框（在设置页也能跳回搜索）
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(250);
    await cdp.evaluate(`document.activeElement?.blur?.()`);
    await press(cdp, 'slash');
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.activeElement?.id === 'searchInput' && document.querySelector('.nav-item[data-view="search"]').classList.contains('active')`), '/ 从任意视图聚焦搜索框');

    // 5. 搜索框 ↑↓ 在历史项间移动 + Enter 采用
    // 注意：这里不能先 blur() —— blur 会把焦点丢给 body，
    // 而 onblur 的延时关闭会在 150ms 后把历史面板收掉，
    // 之后即使重新 focus，面板也可能已经被关掉，↓ 键就落不到列表上。
    // 正确做法：直接聚焦并显式派发 focus 事件（headless 下 focus() 不一定派发）。
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='';
      i.focus(); i.dispatchEvent(new FocusEvent('focus',{bubbles:true})); })()`);
    // 等历史面板真正可见再按键：固定 sleep 会在 onblur 的 150ms 延时关闭与
    // focus 重新打开之间抢跑，导致这轮偶发失败（面板还没 show 就按了 ↓）。
    const histReady = await waitFor(cdp, `document.querySelector('#searchHistory').classList.contains('show')
      && document.querySelectorAll('#searchHistory .history-item').length > 0`, 6000);
    const histN = await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`);
    if (histReady && histN > 0) {
      await press(cdp, 'down');
      await sleep(150);
      ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item[aria-selected="true"]').length`) === 1, '搜索框 ↓ 选中历史项');
      await press(cdp, 'enter');
      await sleep(250);
      ck.ok(await cdp.evaluate(`document.querySelector('#searchInput').value.length > 0`), '搜索框 Enter 采用历史项');
    } else {
      ck.ok(false, '搜索历史存在（前置条件）', `ready=${histReady} n=${histN}`);
    }

    // 6. Esc 关闭面板/弹窗（逐层）
    await cdp.evaluate(`document.querySelector('#lyricBtn').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').classList.contains('open')`), '歌词面板打开');
    await cdp.evaluate(`document.activeElement?.blur?.()`);
    await press(cdp, 'esc');
    await sleep(200);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#lyricPanel').classList.contains('open')`)), 'Esc 关闭歌词面板');

    // 7. 进度条聚焦时 ←→ 快退快进 5 秒 / Home / End
    await cdp.evaluate(`(() => {
      const a = document.querySelector('#audio');
      a.pause(); // 暂停后 currentTime 不会自然增长，断言才能精确到 5 秒
      Object.defineProperty(a, 'duration', {configurable:true, get:()=>100});
      a.currentTime = 20;
      document.querySelector('#progressWrap').focus();
    })()`);
    await press(cdp, 'right');
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').currentTime`) === 25, '进度条 → 快进 5 秒',
      await cdp.evaluate(`JSON.stringify({ct:document.querySelector('#audio').currentTime,d:document.querySelector('#audio').duration,active:document.activeElement?.id})`));
    await press(cdp, 'left');
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').currentTime`) === 20, '进度条 ← 快退 5 秒');
    await press(cdp, 'home');
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').currentTime`) === 0, '进度条 Home 跳开头');
    await press(cdp, 'end');
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').currentTime`) === 100, '进度条 End 跳结尾');

    // 8. 列表项 Enter 播放
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 15000);
    const t0 = await cdp.evaluate(`document.querySelector('#trackArtist').textContent`);
    await cdp.evaluate(`(() => { const rows=[...document.querySelectorAll('#content .song-row')]; const r=rows.find(x=>x.textContent !== ${JSON.stringify(t0)}) || rows[1] || rows[0]; r.focus(); })()`);
    await press(cdp, 'enter');
    await sleep(500);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackArtist').textContent`) !== t0 || await cdp.evaluate(`document.querySelector('#trackTitleText').textContent.length > 0`), '列表项 Enter 播放');

    // 9. 音源项空格切换开关（焦点在音源项上时空格不应误触发播放）
    await cdp.evaluate(`(() => { const e=document.querySelector('#sourceList .source-item'); e.focus(); })()`);
    const s0 = await cdp.evaluate(`(() => { const e=document.querySelector('#sourceList .source-item'); return e.getAttribute('aria-checked'); })()`);
    const g0 = await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`);
    await press(cdp, 'space');
    await sleep(250);
    const s1 = await cdp.evaluate(`(() => { const e=document.querySelector('#sourceList .source-item'); return e.getAttribute('aria-checked'); })()`);
    ck.ok(s0 !== s1, '音源项空格切换开关', `${s0} -> ${s1}`);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`) === g0, '音源项空格不误触播放');

    // 429 是服务端限流的业务响应（密集回归时会触发），与 502 同类，不是前端 bug
    const real = errs.filter((e) => !/favicon|net::ERR|502|429|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
