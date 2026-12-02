/* 第80轮：下载管理双 Tab 对齐桌面端 download-view */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第80轮 下载双 Tab');
  ck.ok(/const DOWNLOAD_TABS = \["done", "pending"\]/.test(APP), '双 Tab 取值有白名单');
  ck.ok(/class="download-tab/.test(APP) && /role="tab"/.test(APP), 'Tab 有 tab 语义');
  ck.ok(/status: "pending"/.test(APP), '下载前先落「等待中」记录');
  ck.ok(/等待中/.test(APP) && /下载中/.test(APP), '进行中状态文案齐全');
  ck.ok(/\.download-tabs/.test(CSS) && /\.download-tab\.active/.test(CSS), 'Tab 有独立样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'download'}));
      localStorage.setItem('mf_downloads', JSON.stringify([
        {key:'test::1',title:'已完成',artist:'甲',platform:'test',at:Date.now()-1000,status:'done',error:''},
        {key:'test::2',title:'下载失败',artist:'乙',platform:'test',at:Date.now(),status:'fail',error:'音源失效'},
        {key:'test::3',title:'正在下',artist:'丙',platform:'test',at:Date.now(),status:'pending',error:''}
      ]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#content .download-tab').length === 2`, 12000);

    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .download-tab').length`) === 2, '下载页有「已下载/下载中」两个 Tab');
    const counts = await cdp.evaluate(`[...document.querySelectorAll('#content .download-tab .tab-count')].map(x=>x.textContent)`);
    ck.ok(counts[0] === '1', '已下载 Tab 计数正确', JSON.stringify(counts));
    ck.ok(counts[1] === '2', '下载中 Tab 含失败项计数', JSON.stringify(counts));

    // 已下载 Tab 只显示已完成项
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .download-row').length`) === 1, '已下载 Tab 只显示完成记录');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .download-row .song-title').textContent`) === '已完成', '显示的是已完成记录');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .download-state.done').textContent`) === '已下载', '状态文案为已下载');

    // 切到「下载中」Tab
    await cdp.evaluate(`document.querySelector('#content .download-tab[data-dtab="pending"]').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .download-tab[data-dtab="pending"]').getAttribute('aria-selected')`) === 'true', '切换后 aria-selected 正确');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .download-row').length`) === 2, '下载中 Tab 显示未完成记录');
    const states = await cdp.evaluate(`[...document.querySelectorAll('#content .download-state')].map(x=>x.textContent)`);
    ck.ok(states.includes('等待中') && states.includes('失败'), '区分等待中与失败', JSON.stringify(states));

    // 删除记录：按 key 精确删除，不受 Tab 过滤影响
    const before = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_downloads')).length`);
    await cdp.evaluate(`document.querySelector('#content .download-row .q-remove').click()`);
    await sleep(200);
    const after = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_downloads')).length`);
    ck.ok(after === before - 1, '删除记录生效', `${before} -> ${after}`);

    // Tab 选择持久化到导航状态，刷新后恢复
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#content .download-tab').length === 2`, 12000);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .download-tab[data-dtab="pending"]').classList.contains('active')`), '刷新后恢复上次 Tab');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
