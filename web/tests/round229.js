/* 第229轮：插件页有手动刷新入口 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第229轮 插件页刷新按钮');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderPluginList');
  const seg = app.slice(s, s + 9000);
  ck.ok(/id="pluginRefreshBtn"/.test(seg), '渲染了刷新按钮');
  ck.ok(/const refreshBtn = \$\("pluginRefreshBtn"\)/.test(seg), '拿到刷新按钮元素');
  ck.ok(/refreshBtn\.onclick/.test(seg), '刷新按钮绑定了 onclick');
  ck.ok(/api\("\/api\/plugins", undefined, \{ fresh: true \}\)/.test(seg), '刷新时绕过缓存');
  ck.ok(/renderSources\(\)/.test(seg), '刷新后重建侧栏音源');
  ck.ok(/renderPluginList\(\)/.test(seg), '刷新后重渲染插件页');
  ck.ok(/changed/.test(seg), '区分「有变化」与「已是最新」');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
