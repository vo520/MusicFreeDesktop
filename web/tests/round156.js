/* 第160轮：插件能力清单与前端展示的一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第160轮 插件能力一致性');
  // 前端的能力中文映射必须覆盖服务端会下发的所有能力键
  const labels = APP.slice(APP.indexOf('METHOD_LABELS'), APP.indexOf('METHOD_LABELS') + 1500);
  ck.ok(/search/.test(labels), '能力映射含 search');
  ck.ok(/getTopLists|toplist/i.test(labels), '能力映射含榜单');
  ck.ok(/getMusicComments|comment/i.test(labels), '能力映射含评论');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('plugins')`);
    await sleep(500);

    // 服务端下发的能力键必须都能在前端找到中文标签
    const unknown = await cdp.evaluate(`(async () => {
      const r = await api('/api/plugins');
      const all = new Set();
      (r.plugins || []).forEach(p => (p.methods || []).forEach(m => all.add(m)));
      const missing = [...all].filter(m => !METHOD_LABELS[m]);
      return JSON.stringify({ total: all.size, missing, sample: [...all].slice(0, 12) });
    })()`);
    const u = JSON.parse(unknown);
    ck.ok(u.total > 0, '服务端下发了能力清单', unknown);
    ck.ok(u.missing.length === 0, '所有能力键都有中文标签', `缺失: ${u.missing.join(', ')}`);

    // 前端展示的行数与插件数一致（卡片/表格两种视图都要对）
    const cardRows = await cdp.evaluate(`JSON.stringify({
      plugins: plugins.length,
      cards: document.querySelectorAll('#content .plugin-card').length,
      rows: document.querySelectorAll('#content .plugin-table tbody tr.plugin-row').length,
      view: pluginViewMode,
    })`);
    const cr = JSON.parse(cardRows);
    ck.ok(cr.cards === cr.plugins || cr.rows === cr.plugins, '当前视图的条目数与插件数一致', cardRows);

    // 切到表格视图：行数也要一致
    await cdp.evaluate(`(() => { const b = document.querySelector('#pluginViewBtn'); if (b) b.click(); })()`);
    await sleep(300);
    const tableRows = await cdp.evaluate(`JSON.stringify({
      rows: document.querySelectorAll('#content .plugin-table tbody tr.plugin-row').length,
      plugins: plugins.length,
    })`);
    const tr = JSON.parse(tableRows);
    ck.ok(tr.rows === tr.plugins, '表格视图行数与插件数一致', tableRows);

    // 每个插件都有名称与版本
    const detail = await cdp.evaluate(`JSON.stringify(plugins.map(p => ({ name: p.name, version: p.version })))`);
    const d = JSON.parse(detail);
    ck.ok(d.every((p) => p.name && p.version), '每个插件都有名称与版本', detail);

    // 能力标签在界面上是中文而不是原始方法名
    const tags = await cdp.evaluate(`JSON.stringify([...document.querySelectorAll('#content .cap-tag, #content .pt-methods span, #content .cap-badge')].slice(0, 8).map(e => e.textContent.trim()))`);
    const t = JSON.parse(tags);
    ck.ok(t.length === 0 || !t.some((x) => /get[A-Z]/.test(x)), '界面上不直出原始方法名', tags);

    // 未知能力键有兜底显示
    const fallback = await cdp.evaluate(`JSON.stringify(methodLabels(['someUnknownMethod']))`);
    ck.ok(JSON.parse(fallback).length === 1 && JSON.parse(fallback)[0] === 'someUnknownMethod', '未知能力保留原名兜底', fallback);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
