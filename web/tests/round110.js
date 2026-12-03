/* 第112轮：歌手详情「歌曲/专辑」双 Tab（对齐桌面端 artist-view Body） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第112轮 歌手详情专辑Tab');
  ck.ok(/async function loadArtistDetail\(item, type = "music"\)/.test(APP), '歌手详情支持类型参数');
  ck.ok(/function bindArtistTabs\(/.test(APP), 'Tab 绑定函数存在');
  ck.ok(/type=\$\{encodeURIComponent\(type\)\}/.test(APP), '请求带类型参数');
  ck.ok(/\.artist-tabs/.test(CSS), 'Tab 有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 拦截 artist 接口，按 type 返回不同结果
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/artist')) {
          const isAlbum = url.includes('type=album');
          const body = JSON.stringify({ data: isAlbum
            ? [{ id:'al1', title:'专辑一', artist:'测试歌手', artwork:'' },
               { id:'al2', title:'专辑二', artist:'测试歌手', artwork:'' }]
            : [{ id:'s1', title:'歌曲一', artist:'测试歌手', platform:'test' }], isEnd: true });
          return Promise.resolve(new Response(body, { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 1. 打开歌手详情（歌曲 Tab）
    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar1', name:'测试歌手' })`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .artist-tab').length`) === 2, '有两个 Tab');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .artist-tab.active').dataset.mt`) === 'music', '默认歌曲 Tab 激活');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 1, '歌曲 Tab 显示歌曲行');

    // 2. 切到专辑 Tab
    await cdp.evaluate(`document.querySelector('#content .artist-tab[data-mt="album"]').click()`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .artist-tab.active').dataset.mt`) === 'album', '切到专辑 Tab');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card').length`) === 2, '专辑 Tab 显示卡片');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 0, '专辑 Tab 不显示歌曲行');
    ck.ok(await cdp.evaluate(`window.__mediaType`) === 'album', '媒体类型切为 album');

    // 3. 切回歌曲 Tab
    await cdp.evaluate(`document.querySelector('#content .artist-tab[data-mt="music"]').click()`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .artist-tab.active').dataset.mt`) === 'music', '切回歌曲 Tab');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 1, '歌曲恢复');

    // 4. 专辑 Tab 的空态
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/artist')) {
          return Promise.resolve(new Response(JSON.stringify({ data:[], isEnd:true }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar2', name:'空歌手' }, 'album')`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-state')`) === true, '专辑为空时显示统一空态');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
