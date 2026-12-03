/* 第232轮：备份导入的形状校验 —— 数组型/对象型键分别校验 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第232轮 备份导入形状校验');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function importBackupFile');
  const seg = app.slice(s, s + 3500);
  ck.ok(/BACKUP_SHAPE/.test(seg), '使用形状表');
  ck.ok(/array:/.test(seg), '定义了 array 形状');
  ck.ok(/object:/.test(seg), '定义了 object 形状');
  ck.ok(/Array\.isArray\(parsed\)/.test(seg), '数组型用 Array.isArray 判定');
  ck.ok(/!Array\.isArray\(parsed\)/.test(seg), '对象型排除数组');
  ck.ok(/skipped\.push\(k\)/.test(seg), '形状不对的键被跳过');
  ck.ok(/skipped\.length/.test(seg), '告知用户跳过了哪些');
  // 数组型清单必须与读取端一致
  for (const k of ['mf_favorites', 'mf_history', 'mf_recent_plays', 'mf_sheets', 'mf_starred_sheets', 'mf_downloads', 'mf_collapsed_groups']) {
    ck.ok(seg.includes('"' + k + '"'), '含数组型键 ' + k);
    ck.ok(/loadArrJSON\("?"?/.test(app) && app.includes(`loadArrJSON("${k}")`), k + ' 读取端确实是 loadArrJSON');
  }
  for (const k of ['mf_source_status', 'mf_source_fails']) {
    ck.ok(seg.includes('"' + k + '"'), '含对象型键 ' + k);
    ck.ok(app.includes(`loadObjJSON("${k}")`), k + ' 读取端确实是 loadObjJSON');
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
