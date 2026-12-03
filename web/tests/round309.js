/* 第309轮：第30批整体回归与部署一致性 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第309轮 整体回归与一致性');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 第30批：超时
  ck.ok(/withTimeout\(resolveMediaUrl/.test(src), '服务端解析超时');
  ck.ok(/withTimeout\(probeAudioSize/.test(src), '服务端探测超时');
  ck.ok(/const API_TIMEOUT_MS = \d+;/.test(app), '前端超时常量');
  ck.ok(/ctrl\.abort\(\)/.test(app), '前端 abort');
  ck.ok(/err\.status = 504/.test(app), '超时 504');
  // 第29批
  ck.ok(/function sanitizeDlConfig\(/.test(app), '桌面歌词配置校验');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  ck.ok(/data:image\\\/svg\\\+xml/.test(mini), '迷你 SVG 拦截');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  ck.ok(/cfg = sanitizeCfg\(next\)/.test(dl), '歌词窗推送前校验');
  // 第28批
  ck.ok(/req\.path\.startsWith\("\/api\/static\/"\)/.test(src), '静态资源豁免限流');
  // 第27批
  ck.ok(/clearQueueSelection\(\)/.test(app), '队列多选清理');
  // 第26批
  ck.ok(/const downloadQueue = \[\]/.test(app), '下载队列');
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
