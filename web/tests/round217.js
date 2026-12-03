/* 第217轮：音质回退顺序对齐桌面端 getQualityOrder */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

// 桌面端实现（src/common/media-util.ts getQualityOrder）的等价参考
function desktopOrder(qualityKey, sort) {
  const qualityKeys = ['low', 'standard', 'high', 'super'];
  if (sort === 'skip') return [qualityKey];
  const idx = qualityKeys.indexOf(qualityKey);
  const left = qualityKeys.slice(0, idx);
  const right = qualityKeys.slice(idx + 1);
  if (sort === 'higher') return [qualityKey, ...right, ...left.reverse()];
  return [qualityKey, ...left.reverse(), ...right];
}

function loadWebOrder() {
  const s = app.indexOf('function getQualityOrder(');
  const e = app.indexOf('async function resolveMediaUrl', s);
  const ctx = { QUALITY_ORDER: ['low', 'standard', 'high', 'super'] };
  vm.runInNewContext(app.slice(s, e) + '\nthis.getQualityOrder = getQualityOrder;', ctx);
  return ctx.getQualityOrder;
}

(async () => {
  const ck = new Checks('第217轮 音质回退顺序');
  const web = loadWebOrder();
  for (const q of ['low', 'standard', 'high', 'super']) {
    for (const mode of ['lower', 'higher', 'skip']) {
      const w = JSON.stringify(web(q, mode));
      const d = JSON.stringify(desktopOrder(q, mode));
      ck.ok(w === d, `${q}/${mode} 与桌面端一致`, `web=${w} desktop=${d}`);
    }
  }
  // 关键性质：当前档位必须在首位
  ck.ok(web('high', 'lower')[0] === 'high', 'lower 模式当前档位在首位', JSON.stringify(web('high', 'lower')));
  ck.ok(web('high', 'higher')[0] === 'high', 'higher 模式当前档位在首位');
  ck.ok(web('standard', 'skip').length === 1, 'skip 模式只有一个候选');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
