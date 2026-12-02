/* 第104轮：下载三态图标对齐桌面端 MusicDownloaded */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第104轮 下载三态图标');
  ck.ok(/function downloadStateOf\(/.test(APP), '下载状态查询函数存在');
  ck.ok(/function refreshDownloadMarks\(/.test(APP), '下载标记刷新函数存在');
  ck.ok(/data-dl=/.test(APP), '行内有下载按钮');
  ck.ok(/\.row-download-btn/.test(CSS), '下载按钮有样式');
  ck.ok(/\.row-downloaded\.pending/.test(CSS), '下载中态有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 渲染一个可控的列表
    await cdp.evaluate(`(() => {
      window.__songs = [
        {platform:'test', id:'d1', title:'下载甲', artist:'甲'},
        {platform:'test', id:'d2', title:'下载乙', artist:'乙'},
      ];
      document.querySelector('#content').innerHTML =
        '<div class="song-list table-mode">' + window.__songs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);
    await sleep(350);

    // 1. 未下载 → 可下载按钮
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-download-btn').length`) === 2, '两首都是可下载按钮');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-download-btn').textContent`) === '⬇', '图标为 ⬇');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .row-download-btn').getAttribute('aria-label')`)).includes('下载甲'), 'aria-label 指向歌曲');

    // 2. 点下载 → 立即变「下载中」
    // 用慢响应模拟真实场景（真实音源解析要数秒）：test 音源会立即 404，
    // pending 态一闪而过，测不到。拦截 fetch 让 /api/url 慢 600ms。
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/url')) {
          return new Promise((res, rej) => setTimeout(() => orig.call(window, u, o).then(res, rej), 600));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await cdp.evaluate(`document.querySelector('#content .row-download-btn').click()`);
    await sleep(300);
    const pendingN = await cdp.evaluate(`document.querySelectorAll('#content .row-downloaded.pending').length`);
    ck.ok(pendingN >= 1, '点击后出现下载中标记', String(pendingN));
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-downloaded.pending')?.textContent`) === '⧗', '下载中图标为 ⧗');

    // 3. 下载记录里状态为 pending
    const st = await cdp.evaluate(`(() => {
      const list=JSON.parse(localStorage.getItem('mf_downloads')||'[]');
      return list.length ? list[0].status : '(空)';
    })()`);
    ck.ok(st === 'pending', '下载记录已落 pending', st);

    // 4. 已下载 → ✓ 标记
    await cdp.evaluate(`(() => {
      const list=JSON.parse(localStorage.getItem('mf_downloads')||'[]');
      if(list[0]) list[0].status='done';
      localStorage.setItem('mf_downloads', JSON.stringify(list));
      invalidateDownloadedKeys();
      refreshDownloadMarks();
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-downloaded:not(.pending)').length`) >= 1, '出现已下载标记');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-downloaded:not(.pending)')?.textContent`) === '✓', '已下载图标为 ✓');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-download-btn').length`) === 1, '已下载的不再显示可下载按钮');

    // 5. downloadStateOf 三态判断
    ck.ok(await cdp.evaluate(`downloadStateOf({platform:'test',id:'d1',title:'下载甲',artist:'甲'})`) === 'done', '状态查询返回 done');
    ck.ok(await cdp.evaluate(`downloadStateOf({platform:'test',id:'d3',title:'没有的',artist:'丙'})`) === 'none', '未下载返回 none');

    // 6. 失败态可重新下载（返回 none 而不是 done）
    await cdp.evaluate(`(() => {
      const list=JSON.parse(localStorage.getItem('mf_downloads')||'[]');
      if(list[0]) list[0].status='fail';
      localStorage.setItem('mf_downloads', JSON.stringify(list));
      invalidateDownloadedKeys();
      refreshDownloadMarks();
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`downloadStateOf({platform:'test',id:'d1',title:'下载甲',artist:'甲'})`) === 'none', '失败态可重新下载');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-download-btn').length`) === 2, '失败后恢复可下载按钮');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
