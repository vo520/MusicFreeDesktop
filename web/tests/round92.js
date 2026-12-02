/* 第92轮：本地音乐歌手分组左右分栏对齐桌面端 local-music artist view */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第92轮 本地音乐分组');
  ck.ok(/class="local-split"/.test(APP), '左右分栏结构存在');
  ck.ok(/local-group-item/.test(APP), '分组项存在');
  ck.ok(/localGroupKey/.test(APP), '当前分组状态存在');
  ck.ok(/\.local-split \{/.test(CSS) && /\.local-group-item\.active/.test(CSS), '分栏有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'local'}));
      localStorage.setItem('mf_local_view', JSON.stringify('artist'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 注入假数据（本地音乐走 IndexedDB，这里直接构造内存数据）
    await cdp.evaluate(`(() => {
      window.__origLoad = window.loadLocalTracks;
      window.loadLocalTracks = async function() {
        localTracks = [
          { key:'k1', title:'歌一', artist:'歌手甲', album:'专辑一', size:100 },
          { key:'k2', title:'歌二', artist:'歌手甲', album:'专辑一', size:100 },
          { key:'k3', title:'歌三', artist:'歌手乙', album:'专辑二', size:100 },
          { key:'k4', title:'歌四', artist:'歌手丙', album:'专辑二', size:100 }
        ];
      };
    })()`);
    await cdp.evaluate(`renderLocalMusic()`);
    await waitFor(cdp, `!!document.querySelector('#content .local-split')`, 8000);

    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .local-split')`), '歌手视图是左右分栏');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .local-group-item').length`) === 3, '左侧列出三个歌手分组');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .local-split-left')`) && await cdp.evaluate(`!!document.querySelector('#content .local-split-right')`), '左右两栏都在');

    // 默认选中第一个分组（按名称排序）
    const firstKey = await cdp.evaluate(`document.querySelector('#content .local-group-item.active')?.dataset.gkey`);
    ck.ok(!!firstKey, '默认选中一个分组', String(firstKey));
    ck.ok(await cdp.evaluate(`document.querySelector('#content .local-group-item.active').getAttribute('aria-selected')`) === 'true', '选中项 aria-selected=true');
    // 右侧歌曲数必须等于左侧选中分组标注的数量（分组名按 localeCompare 排序，
    // 第一个不一定是「歌手甲」，不能写死条数）
    const pair = await cdp.evaluate(`JSON.stringify({
      right: document.querySelectorAll('#content .local-split-right .song-row').length,
      label: document.querySelector('#content .local-group-item.active .local-group-count')?.textContent
    })`);
    const p = JSON.parse(pair);
    ck.ok(p.right === Number(p.label), '右侧歌曲数与分组标注一致', pair);

    // 点击另一个分组 → 右侧切换
    await cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('#content .local-group-item')];
      const target = items.find(x=>x.dataset.gkey === '歌手丙');
      target.click();
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .local-group-item.active')?.dataset.gkey`) === '歌手丙', '点击后切换到该分组');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .local-split-right .song-row').length`) === 1, '右侧歌曲同步切换');

    // 键盘可达
    await cdp.evaluate(`(() => {
      const item = document.querySelector('#content .local-group-item[data-gkey="歌手乙"]');
      item.focus();
      item.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter'}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .local-group-item.active')?.dataset.gkey`) === '歌手乙', '键盘 Enter 可切换分组');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
