/* 第339轮：本批与前几批改动的整体回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第339轮 整体回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 第33批：收藏字段与 favKey 规则
  const fk = app.slice(app.indexOf('function favKey('), app.indexOf('function favKey(') + 700);
  ck.ok(!/album/.test(fk.split('return')[2] || ''), 'favKey 兜底不含 album');
  ck.ok(/title \|\| ""\}\|\$\{s\?\.artist/.test(fk) || /title \|\| ""\}\|\$\{s\?\.artist \|\| ""\}/.test(fk),
    'favKey 兜底用 title+artist');
  const tf = app.slice(app.indexOf('function toggleFavorite('), app.indexOf('function toggleFavorite(') + 1600);
  ck.ok(/album: song\.album/.test(tf), '收藏记录含 album');
  ck.ok(/duration: song\.duration/.test(tf), '收藏记录含 duration');
  // 第32批
  ck.ok(/function bindAutoLoadMore\(/.test(app), '自动加载观察器');
  ck.ok(!/atBottom/.test(app), '旧 scroll 触发已移除');
  // 第31批
  ck.ok(/req\.onblocked/.test(app), 'IndexedDB onblocked');
  ck.ok(/const BATCH = \d+/.test(app), '导入分批');
  // 第30批
  ck.ok(/withTimeout\(resolveMediaUrl/.test(src), '服务端解析超时');
  ck.ok(/const API_TIMEOUT_MS = \d+;/.test(app), '前端超时常量');
  // 第29批
  ck.ok(/function sanitizeDlConfig\(/.test(app), '桌面歌词配置校验');
  // 第28批
  ck.ok(/req\.path\.startsWith\("\/api\/static\/"\)/.test(src), '静态资源豁免限流');
  // 第27批
  ck.ok(/clearQueueSelection\(\)/.test(app), '队列多选清理');
  // 第26批
  ck.ok(/const downloadQueue = \[\]/.test(app), '下载队列');
  ck.ok(/rid: `dl\$\{/.test(app), '记录唯一 rid');
  // 第25批
  ck.ok(/function renumberAfterSort\(sortedList\)/.test(app), '多分组排序');
  // 第24批
  ck.ok(/BACKUP_SHAPE/.test(app), '备份形状校验');
  // 第23批
  ck.ok(/function getQualityOrder\(/.test(app), '音质回退');
  // 第22批
  ck.ok(/sameOrigin/.test(src), 'CORS host 判据');
  ck.ok(!/max-age=31536000, immutable/.test(src), '直访不标 immutable');
  // 服务可用
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '服务正常', v.version);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
