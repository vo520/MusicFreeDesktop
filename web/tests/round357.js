/* 第357轮：音源管理页的刷新与插件热重载（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第357轮 插件刷新回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/pluginRefreshBtn/.test(app), '有刷新按钮');
  ck.ok(/api\("\/api\/plugins", undefined, \{ fresh: true \}\)/.test(app), '刷新用 fresh 绕过缓存');
  // 刷新后要重建源列表
  ck.ok(/plugins = r\.plugins \|\| \[\]/.test(app), '刷新后更新 plugins');
  ck.ok(/renderSources\(\)/.test(app), '刷新后重渲染');
  // 列表 TTL 定义在服务端（按路径配置的对象），插件列表是 30 秒
  const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const t = srv.slice(srv.indexOf('const LIST_TTL = {'), srv.indexOf('const LIST_TTL = {') + 600);
  ck.ok(/\/api\/plugins/.test(t), 'LIST_TTL 含 /api/plugins');
  ck.ok(/\/api\/plugins": 30 \* 1000/.test(t), '插件列表 TTL 30 秒');
  ck.ok(/cachedList\(LIST_TTL\["\/api\/plugins"\]\)/.test(srv), '/api/plugins 用 TTL 缓存');
  // 失效源自动剔除
  ck.ok(/markSourceFail/.test(app), '有失效标记');
  ck.ok(/autoPickSources/.test(app), '自动模式挑源');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
