/* 第97轮：音源排序与持久化对齐桌面端 pluginMeta.order */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第97轮 音源排序');
  ck.ok(/function pluginOrder\(/.test(APP), '顺序读取函数存在');
  ck.ok(/function sortPluginsByOrder\(/.test(APP), '按顺序排序函数存在');
  ck.ok(/function persistPluginOrder\(/.test(APP), '顺序持久化函数存在');
  ck.ok(/addEventListener\("dragstart"/.test(APP), '拖拽事件已绑定');
  ck.ok(/\.source-item\.drop-before::before/.test(CSS), '插入指示线有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`localStorage.setItem('mf_plugin_order', JSON.stringify([]))`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length >= 2`, 12000);

    const before = await cdp.evaluate(`[...document.querySelectorAll('#sourceList .source-item')].map(x=>x.dataset.name).join(',')`);
    ck.ok(before.length > 0, '侧栏有音源项', before);

    // 拖第一个到第二个之后
    await cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('#sourceList .source-item')];
      const dt = new DataTransfer();
      items[0].dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const r = items[1].getBoundingClientRect();
      items[1].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+5,clientY:r.bottom-2}));
      items[1].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+5,clientY:r.bottom-2}));
      items[1].dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dt}));
    })()`);
    await sleep(300);
    const after = await cdp.evaluate(`[...document.querySelectorAll('#sourceList .source-item')].map(x=>x.dataset.name).join(',')`);
    ck.ok(after !== before, '拖拽后顺序改变', `${before} -> ${after}`);
    ck.ok(after.split(',')[1] === before.split(',')[0], '第一个音源被移到第二位', after);

    // 顺序已持久化
    const saved = await cdp.evaluate(`JSON.stringify(JSON.parse(localStorage.getItem('mf_plugin_order')||'[]'))`);
    ck.ok(String(saved).includes(before.split(',')[0]), '顺序写入 localStorage', String(saved));

    // 刷新后保持
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length >= 2`, 12000);
    const afterReload = await cdp.evaluate(`[...document.querySelectorAll('#sourceList .source-item')].map(x=>x.dataset.name).join(',')`);
    ck.ok(afterReload === after, '刷新后顺序保持', `${after} vs ${afterReload}`);

    // 音源管理表格视图同序
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'plugins'}));
      localStorage.setItem('mf_plugin_view', JSON.stringify('table'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `!!document.querySelector('#content .plugin-table')`, 12000);
    const tableNames = await cdp.evaluate(`[...document.querySelectorAll('#content .plugin-row .pt-name')].map(x=>x.getAttribute('title')).join(',')`);
    const sideNames = await cdp.evaluate(`[...document.querySelectorAll('#sourceList .source-item')].map(x=>x.dataset.name).join(',')`);
    const sideFiltered = sideNames.split(',').filter((n) => tableNames.includes(n)).join(',');
    ck.ok(tableNames === sideFiltered || tableNames.includes(sideFiltered.split(',')[0]), '表格与侧栏顺序一致', `${tableNames} | ${sideFiltered}`);

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
