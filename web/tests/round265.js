/* 第265轮：桌面端 Ctrl 点击锚点语义对照（源码级） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第265轮 桌面端锚点对照');
  const p = path.join(__dirname, '..', '..', 'MusicFreeDesktop', 'src', 'renderer', 'components', 'MusicList', 'index.tsx');
  if (!fs.existsSync(p)) {
    ck.ok(true, '桌面端源码不在，跳过源码对照');
    process.exit(ck.report() ? 0 : 1);
  }
  const d = fs.readFileSync(p, 'utf8');
  ck.ok(/lastActiveIndexRef = useRef/.test(d), '桌面端有 lastActiveIndexRef');
  // 赋值点必须出现在「无修饰键」的分支里
  const assigns = [...d.matchAll(/lastActiveIndexRef\.current = ([^;]+);/g)].map((m) => m[1].trim());
  ck.ok(assigns.length >= 2, '存在赋值点', assigns.join(' | '));
  ck.ok(assigns.every((a) => /rowIndex|0/.test(a)), '赋值都是行索引', assigns.join(' | '));
  // 关键：桌面端用 hotkeys.ctrl（全局 hotkey 状态），不是事件属性
  const ctrlIdx = d.indexOf('hotkeys.ctrl');
  ck.ok(ctrlIdx > 0, '存在 hotkeys.ctrl 分支');
  if (ctrlIdx > 0) {
    const after = d.slice(ctrlIdx, ctrlIdx + 900);
    // Ctrl 分支内部也有 } else {（add/delete 的 else），要用最后一个才是外层分支
    const outerElse = after.lastIndexOf('} else {');
    const ctrlSeg = after.slice(0, outerElse);
    ck.ok(!/lastActiveIndexRef\.current =/.test(ctrlSeg), 'Ctrl 分支内不更新锚点（桌面端语义）');
    const elseSeg = after.slice(outerElse, outerElse + 400);
    ck.ok(/lastActiveIndexRef\.current = virtualItem\.rowIndex/.test(elseSeg), '普通点击分支更新锚点');
  }
  // Shift 分支以 lastActiveIndexRef 为起点
  ck.ok(/let start = lastActiveIndexRef\.current/.test(d), 'Shift 连选以锚点为起点');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
