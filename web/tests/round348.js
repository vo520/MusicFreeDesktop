/* 第348轮：备份导入导出的键覆盖设置项（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第348轮 备份键覆盖回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('const BACKUP_KEYS = [');
  const seg = app.slice(s, s + 900);
  // 设置类键要在备份里（换设备后偏好还在）
  for (const k of ['mf_theme', 'mf_accent', 'mf_click_mode', 'mf_auto_load_more', 'mf_play_error', 'mf_quality_missing']) {
    ck.ok(seg.includes(k), '备份含 ' + k);
  }
  // 但缓存类键不能进备份
  ck.ok(!/mf_api_/.test(seg), '备份不含 API 缓存');
  // 导入导出引用同一常量
  ck.ok((app.match(/BACKUP_KEYS/g) || []).length >= 3, '导入导出共用 BACKUP_KEYS');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
