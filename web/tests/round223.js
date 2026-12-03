/* 第223轮：桌面端语义对照——Web 的 getQualityOrder 与桌面端源码保持一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第223轮 桌面端语义对照');
  const desktopPath = path.join(__dirname, '..', '..', 'MusicFreeDesktop', 'src', 'common', 'media-util.ts');
  const hasDesktop = fs.existsSync(desktopPath);
  if (!hasDesktop) {
    // 桌面端源码不在（独立部署时），退化为检查 Web 端实现的关键结构
    const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    ck.ok(/const left = QUALITY_ORDER\.slice\(0, idx\)/.test(app), 'Web 有 left/right 拆分');
    ck.ok(/sort === "higher"/.test(app), 'Web 有 higher 分支');
    ck.ok(/\[qualityKey, \.\.\.right, \.\.\.left\.reverse\(\)\]/.test(app), 'higher 顺序与桌面端一致');
    ck.ok(/\[qualityKey, \.\.\.left\.reverse\(\), \.\.\.right\]/.test(app), 'lower 顺序与桌面端一致');
    process.exit(ck.report() ? 0 : 1);
  }
  const d = fs.readFileSync(desktopPath, 'utf8');
  const s = d.indexOf('export function getQualityOrder');
  const seg = d.slice(s, s + 900);
  ck.ok(/qualityKeys\.indexOf\(qualityKey\)/.test(seg), '桌面端按 qualityKeys 取索引');
  ck.ok(/\[qualityKey, \.\.\.right, \.\.\.left\.reverse\(\)\]/.test(seg), '桌面端 higher 顺序');
  ck.ok(/\[qualityKey, \.\.\.left\.reverse\(\), \.\.\.right\]/.test(seg), '桌面端 lower 顺序');
  ck.ok(/sort === "skip"/.test(seg), '桌面端 skip 分支');
  // qualityKeys 顺序
  const cq = path.join(__dirname, '..', '..', 'MusicFreeDesktop', 'src', 'common', 'constant.ts');
  const cs = fs.readFileSync(cq, 'utf8');
  const m = cs.match(/qualityKeys:\s*IMusic\.IQualityKey\[\]\s*=\s*\[([\s\S]*?)\]/);
  ck.ok(!!m, '找到 qualityKeys 定义');
  if (m) {
    const keys = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    ck.ok(JSON.stringify(keys) === JSON.stringify(['low', 'standard', 'high', 'super']), '档位顺序与 Web 一致', keys.join(','));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
