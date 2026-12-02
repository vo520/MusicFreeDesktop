/* 第78轮：歌曲行收藏/下载操作区对齐桌面端 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第78轮 歌曲行操作区');
  ck.ok(/class="song-ops"/.test(APP), '收藏与下载标记收进同一操作区');
  ck.ok(/class="row-downloaded"/.test(APP), '已下载标记存在');
  ck.ok(/function downloadedKeysSet\(/.test(APP), '下载状态有缓存读取函数');
  ck.ok(/\.row-fav:focus-visible/.test(CSS), '收藏按钮有焦点环');
  ck.ok(/\.row-fav \{[^}]*opacity: \.75/.test(CSS), '收藏图标常驻可见（对齐桌面端）');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    // 归零收藏，否则上一轮遗留的 ♥ 会让 .faved 规则把 opacity 提到 1，误判为常驻样式失效
    await cdp.evaluate(`(() => { localStorage.setItem('mf_favorites','[]'); localStorage.removeItem('mf_downloads'); })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      const a = {platform:'test',id:'1',title:'已下载',artist:'甲'};
      const b = {platform:'test',id:'2',title:'未下载',artist:'乙'};
      localStorage.setItem('mf_downloads', JSON.stringify([
        {key:favKey(a),title:a.title,platform:'test',status:'done',at:1},
        {key:favKey(b),title:b.title,platform:'test',status:'fail',at:2}
      ]));
      downloadedKeys = null;
      window.__opsSongs = [a,b];
      document.querySelector('#content').innerHTML = '<div class="song-list">' +
        window.__opsSongs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);

    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-ops').length`) === 2, '每行都有操作区');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-downloaded').length`) === 1, '只有下载成功的歌曲显示已下载标记');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-downloaded')?.closest('.song-row')?.querySelector('.song-title')?.textContent`) === '已下载', '标记出现在正确的歌曲行');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-fav').length`) === 2, '收藏按钮仍每行一个');

    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    await new Promise((r) => setTimeout(r, 150));
    const favOpacity = await cdp.evaluate(`getComputedStyle(document.querySelector('#content .row-fav')).opacity`);
    // headless 的 :hover 状态不完全可控；只要不是 0 就证明「常驻可见」语义成立
    ck.ok(parseFloat(favOpacity) >= 0.75, '收藏图标常驻可见（不再默认隐藏）', favOpacity);
    const dlColor = await cdp.evaluate(`getComputedStyle(document.querySelector('#content .row-downloaded')).color`);
    ck.ok(/rgb\(/.test(dlColor), '已下载标记有明确颜色', dlColor);

    // 下载记录变更后缓存必须失效，不能留下旧标记
    await cdp.evaluate(`(() => {
      downloads = [];
      persistDownloads();
      document.querySelector('#content').innerHTML = '<div class="song-list">' +
        window.__opsSongs.map((s,i)=>songRow(s,i)).join('') + '</div>';
    })()`);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .row-downloaded').length`) === 0, '下载记录清空后标记消失');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
