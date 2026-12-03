/* 第279轮：本批与前几批改动的整体回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第279轮 整体回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 第28批：静态资源豁免限流
  ck.ok(/req\.path\.startsWith\("\/api\/static\/"\)/.test(src), '静态资源豁免限流仍在');
  // 第27批：队列多选迁移
  ck.ok(/clearQueueSelection\(\)/.test(app), '队列多选清理仍在');
  // 第26批：下载队列
  ck.ok(/const downloadQueue = \[\]/.test(app), '下载队列仍在');
  ck.ok(/rid: `dl\$\{/.test(app), '记录唯一 rid 仍在');
  // 第25批：多分组排序
  ck.ok(/function renumberAfterSort\(sortedList\)/.test(app), 'renumberAfterSort 签名仍在');
  // 第24批：插件刷新 + 备份
  ck.ok(/pluginRefreshBtn/.test(app), '插件刷新按钮仍在');
  ck.ok(/BACKUP_SHAPE/.test(app), '备份形状校验仍在');
  // 第23批：音质 + 歌词
  ck.ok(/function getQualityOrder\(/.test(app), 'getQualityOrder 仍在');
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(app), '歌词失败态仍在');
  // 第22批：CORS / 静态
  ck.ok(/sameOrigin/.test(src), 'CORS host 判据仍在');
  ck.ok(!/max-age=31536000, immutable/.test(src), '直访不标 immutable 仍在');
  // 本批：三个窗口的校验
  ck.ok(/function sanitizeDlConfig\(/.test(app), '主窗配置校验仍在');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  ck.ok(/data:image\\\/svg\\\+xml/.test(mini), '迷你 SVG 拦截仍在');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  ck.ok(/cfg = sanitizeCfg\(next\)/.test(dl), '歌词窗推送前校验仍在');
  ck.ok(/dataset\.hiddenByLock/.test(dl), '锁定面板标记仍在');
  // 服务可用
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '服务正常', v.version);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
