/* 第233轮：备份导入导出的白名单一致性 —— 导出与导入必须同一份 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第233轮 备份白名单一致');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('const BACKUP_KEYS = ');
  const e = app.indexOf('];', s);
  const seg = app.slice(s, e);
  const keys = [...seg.matchAll(/"(mf_[a-z_]+)"/g)].map((x) => x[1]);
  ck.ok(keys.length > 20, '白名单项数合理', String(keys.length));
  ck.ok(new Set(keys).size === keys.length, '白名单无重复键');
  // 导出与导入都用 BACKUP_KEYS
  ck.ok(/BACKUP_KEYS\.forEach/.test(app), '导出用 BACKUP_KEYS');
  ck.ok(/BACKUP_KEYS\.includes\(k\)/.test(app), '导入用 BACKUP_KEYS 过滤');
  // 缓存键绝不能在白名单里
  for (const bad of ['mf_api_cache', 'mf_api_index', 'mf_ver_checked']) {
    ck.ok(!keys.includes(bad), '白名单不含 ' + bad);
  }
  // 关键用户数据必须在白名单里
  for (const need of ['mf_favorites', 'mf_history', 'mf_sheets', 'mf_starred_sheets', 'mf_downloads', 'mf_linked_lyrics']) {
    ck.ok(keys.includes(need), '白名单含 ' + need);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
