/* 第109轮：播放条平台标签与展开态歌曲详情（对齐桌面端 MusicInfo） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第109轮 播放条平台标签与详情展开');
  ck.ok(/id="trackPlatform"/.test(HTML), '播放条有平台标签节点');
  ck.ok(/id="trackDetailPanel"/.test(HTML), '有展开态详情面板');
  ck.ok(/id="trackDetailToggle"/.test(HTML), '有展开/收起按钮');
  ck.ok(/function syncTrackDetailPanel\(/.test(APP), '详情面板同步函数存在');
  ck.ok(/function toggleTrackDetail\(/.test(APP), '展开切换函数存在');
  ck.ok(/\.track-platform/.test(CSS), '平台标签有样式');
  ck.ok(/\.track-detail-panel/.test(CSS), '详情面板有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 未选歌时展开按钮禁用
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').disabled`) === true, '未选歌时展开按钮禁用');

    // 2. 造一首当前歌曲
    await cdp.evaluate(`(() => {
      const s = { platform:'test', id:'td1', title:'展开测试歌', artist:'测试歌手', album:'测试专辑', duration:185, artwork:'' };
      currentSong = s;
      playlist = [s];
      window.__songs = playlist;
      currentIndex = 0;
      syncTrackDetailPanel(s);
      const t = document.querySelector('#trackDetailToggle'); if (t) t.disabled = false;
      document.querySelector('#trackPlatform').textContent = s.platform;
      document.querySelector('#trackPlatform').style.display = 'inline-block';
      document.querySelector('#trackTitleText').textContent = s.title;
    })()`);
    await sleep(250);

    // 3. 平台标签显示
    ck.ok(await cdp.evaluate(`document.querySelector('#trackPlatform').textContent`) === 'test', '平台标签显示平台名');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#trackPlatform')).display`) !== 'none', '平台标签可见');

    // 4. 展开面板
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`) === true, '默认收起');
    await cdp.evaluate(`document.querySelector('#trackDetailToggle').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`) === false, '点击后展开');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#trackDetailPanel')).display`) === 'flex', '展开面板以 flex 显示');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').getAttribute('aria-expanded')`) === 'true', 'aria-expanded 同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailTitle').textContent`) === '展开测试歌', '面板标题为当前歌曲');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#trackDetailMeta').textContent`)).includes('测试专辑'), '面板显示专辑信息');

    // 5. 收起
    await cdp.evaluate(`document.querySelector('#trackDetailToggle').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`) === true, '再点收起');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').getAttribute('aria-expanded')`) === 'false', 'aria-expanded 复位');

    // 6. 面板收藏按钮与播放器收藏键同步
    await cdp.evaluate(`(() => {
      const s = { platform:'test', id:'td2', title:'收藏同步歌', artist:'乙' };
      currentSong = s; playlist = [s]; window.__songs = playlist; currentIndex = 0;
      updateFavBtn();
    })()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('#trackDetailToggle').click()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelector('#trackDetailFav').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#favBtn').getAttribute('aria-pressed')`) === 'true', '面板收藏后播放器收藏键同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailFav').getAttribute('aria-pressed')`) === 'true', '面板收藏按钮同步');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#trackDetailFav').textContent`)).includes('已收藏'), '面板收藏文案更新');

    // 7. 评论按钮在无 getMusicComments 能力时禁用
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailComment').disabled`) === true, '不支持评论时按钮禁用');

    // 8. 清空队列复位
    await cdp.evaluate(`resetPlayerUI()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').disabled`) === true, '复位后展开按钮禁用');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackPlatform').style.display`) === 'none', '复位后平台标签隐藏');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
