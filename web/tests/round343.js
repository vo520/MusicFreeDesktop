/* 第343轮：设置项控件与持久化键的对应（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第343轮 设置项绑定完整');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 所有 id="set*" 控件都要有绑定
  const ids = [...new Set([...app.matchAll(/id="(set[A-Za-z]+)"/g)].map((m) => m[1]))];
  ck.ok(ids.length >= 15, '设置控件数量', String(ids.length));
  const missing = [];
  for (const id of ids) {
    const idx = app.indexOf(`$("${id}")`);
    if (idx < 0) { missing.push(id + '(未取到元素)'); continue; }
    const seg = app.slice(idx, idx + 700);
    if (!/\.onchange|\.onclick|\.oninput/.test(seg)) missing.push(id);
  }
  ck.ok(missing.length === 0, '所有设置控件都有绑定', missing.join(','));
  // 非法值要挡（不静默写坏值）
  ck.ok(/QUALITY_FALLBACK_MODES\.includes\(qm\.value\)/.test(app), '音质回退校验值域');
  ck.ok(/CLICK_MODES\.includes\(cm\.value\)/.test(app), '点击模式校验值域');
  ck.ok(/PLAY_ERROR_MODES\.includes/.test(app), '播放失败策略校验值域');
  // 写失败要提示
  ck.ok(/saveJSON\([^)]*\)\) toast\("保存失败"/.test(app), '保存失败有提示');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
