/* 第218轮：音质回退的双向兜底——higher 会回头试更低、lower 会回头试更高 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
function loadWebOrder() {
  const s = app.indexOf('function getQualityOrder(');
  const e = app.indexOf('async function resolveMediaUrl', s);
  const ctx = { QUALITY_ORDER: ['low', 'standard', 'high', 'super'] };
  vm.runInNewContext(app.slice(s, e) + '\nthis.getQualityOrder = getQualityOrder;', ctx);
  return ctx.getQualityOrder;
}

(async () => {
  const ck = new Checks('第218轮 音质回退双向兜底');
  const web = loadWebOrder();
  // lower：先试更低，再回头试更高
  const lower = web('high', 'lower');
  ck.ok(lower.indexOf('standard') < lower.indexOf('super'), 'lower 中更低档位排在更高档位前', JSON.stringify(lower));
  ck.ok(lower.includes('super'), 'lower 仍会回头试更高档位');
  // higher：先试更高，再回头试更低
  const higher = web('high', 'higher');
  ck.ok(higher.indexOf('super') < higher.indexOf('standard'), 'higher 中更高档位排在更低档位前', JSON.stringify(higher));
  ck.ok(higher.includes('standard'), 'higher 仍会回头试更低档位');
  // 候选集合必须覆盖全部档位（除 skip）
  for (const q of ['low', 'standard', 'high', 'super']) {
    for (const mode of ['lower', 'higher']) {
      ck.ok(web(q, mode).length === 4, `${q}/${mode} 覆盖全部 4 档`, String(web(q, mode).length));
    }
  }
  // 边界：low 档没有更低可试，higher 时应先试完更高的
  ck.ok(JSON.stringify(web('low', 'higher')) === JSON.stringify(['low', 'standard', 'high', 'super']), 'low/higher 顺序正确', JSON.stringify(web('low', 'higher')));
  ck.ok(JSON.stringify(web('super', 'lower')) === JSON.stringify(['super', 'high', 'standard', 'low']), 'super/lower 顺序正确', JSON.stringify(web('super', 'lower')));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
