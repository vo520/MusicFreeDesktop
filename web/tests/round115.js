/* 第117轮：音源能力展示对齐（中文标签 + 完整列出） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第117轮 音源能力展示');
  ck.ok(/const METHOD_LABELS = \{/.test(APP), '能力中文映射存在');
  ck.ok(/function methodLabels\(/.test(APP), '能力标签函数存在');
  ck.ok(/method-chip/.test(CSS), '能力标签有样式');
  ck.ok(!/p\.methods\.slice\(0, 4\)/.test(APP), '表格视图能力不再截断');
  ck.ok(!/p\.methods\.slice\(0, 3\)/.test(APP), '卡片视图能力不再截断');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 切到音源管理页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="plugins"]').click()`);
    await sleep(500);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .plugin-card, #content .plugin-row').length`) > 0, '音源列表渲染');

    // 2. 卡片视图用中文标签
    await cdp.evaluate(`(() => {
      pluginViewMode = 'card';
      renderPluginList();
    })()`);
    await sleep(350);
    const chipN = await cdp.evaluate(`document.querySelectorAll('#content .plugin-card .method-chip').length`);
    ck.ok(chipN > 0, '卡片视图有能力标签', String(chipN));
    const anyCn = await cdp.evaluate(`[...document.querySelectorAll('#content .plugin-card .method-chip')].some(c=>/[\\u4e00-\\u9fa5]/.test(c.textContent))`);
    ck.ok(anyCn, '能力标签是中文');

    // 3. 完整列出（不截断）：找一个能力多的音源
    const fullList = await cdp.evaluate(`(() => {
      const p = plugins.find(x => x.methods.length >= 4) || plugins[0];
      return JSON.stringify({ n: p.methods.length, labels: methodLabels(p.methods) });
    })()`);
    const fl = JSON.parse(fullList);
    ck.ok(fl.labels.length === fl.n, '标签数与方法数一致', `${fl.labels.length}/${fl.n}`);

    // 4. 表格视图同样用标签
    await cdp.evaluate(`(() => { pluginViewMode = 'table'; renderPluginList(); })()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .plugin-row .method-chip').length`) > 0, '表格视图有能力标签');
    const rowText = await text(cdp, '#content .plugin-row .pt-methods');
    ck.ok(!/\\+\\d+$/.test(rowText.trim()), '表格能力列不再显示「+N」截断', rowText.slice(0, 60));

    // 5. 未知方法回退原名（不隐藏信息）
    const fallback = await cdp.evaluate(`methodLabels(['someUnknownMethod']).join(',')`);
    ck.ok(fallback === 'someUnknownMethod', '未知方法保留原名', fallback);

    // 6. 中文映射覆盖常用能力
    ck.ok(await cdp.evaluate(`methodLabels(['search','getMediaSource','getLyric','getMusicComments']).join(',')`) === '搜索,播放,歌词,评论', '常用能力有中文');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
