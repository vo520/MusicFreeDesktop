/* 第256轮：本批与前几批改动的整体回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第256轮 整体回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 第25批：多分组排序
  ck.ok(/function renumberAfterSort\(sortedList\)/.test(app), 'renumberAfterSort 签名仍在');
  ck.ok(/Number\.isFinite\(r\._origIndex\)/.test(app), '_origIndex 兜底仍在');
  // 第24批：插件刷新 + 备份
  ck.ok(/pluginRefreshBtn/.test(app), '插件刷新按钮仍在');
  ck.ok(/BACKUP_SHAPE/.test(app), '备份形状校验仍在');
  // 第23批：音质 + 歌词
  ck.ok(/function getQualityOrder\(/.test(app), 'getQualityOrder 仍在');
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(app), '歌词失败态仍在');
  // 第22批：CORS / 静态
  ck.ok(/sameOrigin/.test(src), 'CORS host 判据仍在');
  ck.ok(!/max-age=31536000, immutable/.test(src), '直访不标 immutable 仍在');
  // 第21批：_allFailed
  ck.ok(/!data\._allFailed/.test(src), '_allFailed 拒收仍在');
  // 多选与批量菜单仍在
  ck.ok(/function showBatchContextMenu\(/.test(app), '批量右键菜单仍在');
  ck.ok(/function selectedSongs\(/.test(app), 'selectedSongs 仍在');
  ck.ok(/lastSelectedRow/.test(app), 'Shift 锚点仍在');
  // 服务可用
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '服务正常', v.version);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
