/* 第91轮：音源管理表格视图对齐桌面端 plugin-table */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第91轮 音源表格');
  ck.ok(/let pluginViewMode = /.test(APP), '视图模式变量存在');
  ck.ok(/class="plugin-table"/.test(APP), '表格结构存在');
  ck.ok(/id="pluginViewBtn"/.test(APP), '视图切换按钮存在');
  ck.ok(/mf_plugin_view/.test(APP), '视图偏好持久化');
  ck.ok(/\.plugin-table \{/.test(CSS) && /\.plugin-table th/.test(CSS), '表格有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'plugins'}));
      localStorage.setItem('mf_plugin_view', JSON.stringify('card'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await waitFor(cdp, `!!document.querySelector('#content .plugin-card')`, 8000);

    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .plugin-card').length`) > 0, '默认卡片视图');
    ck.ok(await cdp.evaluate(`!document.querySelector('#content .plugin-table')`), '卡片视图下没有表格');

    // 切到表格视图
    await cdp.evaluate(`document.querySelector('#pluginViewBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .plugin-table')`), '切到表格视图');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .plugin-row').length`) > 0, '表格有数据行');
    const heads = await cdp.evaluate(`[...document.querySelectorAll('#content .plugin-table th')].map(x=>x.textContent.trim()).join(',')`);
    ck.ok(String(heads).includes('音源') && String(heads).includes('版本'), '表头含音源与版本', String(heads));
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .plugin-row .pt-toggle [data-toggle]')`), '表格行内有启用开关');

    // 表格里的开关也能用
    const before = await cdp.evaluate(`document.querySelector('#content .plugin-row [data-toggle]').getAttribute('aria-checked')`);
    await cdp.evaluate(`document.querySelector('#content .plugin-row [data-toggle]').click()`);
    await sleep(250);
    const after = await cdp.evaluate(`document.querySelector('#content .plugin-row [data-toggle]').getAttribute('aria-checked')`);
    ck.ok(before !== after, '表格开关可切换', `${before} -> ${after}`);

    // 视图偏好持久化
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_plugin_view'))`) === 'table', '视图偏好已持久化');
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `!!document.querySelector('#content .plugin-table')`, 12000);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .plugin-table')`), '刷新后仍是表格视图');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
