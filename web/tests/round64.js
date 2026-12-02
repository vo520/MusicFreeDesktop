/* 第64轮：音源管理与失败策略——异常输入 / 持久化边界 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const fs = require('fs');
const path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第64轮 音源与失败策略');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. mf_quality 坏值：刷新后应回退到 standard，不能变成空串
    await cdp.evaluate(`localStorage.setItem('mf_quality', JSON.stringify('hacker'))`);
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const q = await cdp.evaluate(`document.querySelector('#quality').value`);
    ck.ok(q === 'standard', '坏音质值自愈为 standard', q);

    // 2. mf_source_fails 形状：非对象值必须被当作空，不能参与算术
    const failsSrc = APP.match(/loadFailsJSON\(\)/g) || [];
    ck.ok(failsSrc.length >= 2, '失败计数读取点已定位', String(failsSrc.length));
    await cdp.evaluate(`localStorage.setItem('mf_source_fails', JSON.stringify({ '猫耳FM': 'abc' }))`);
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_source_fails')||'{}')['猫耳FM'] !== 'abc'`),
      '坏失败计数在载入后被清理或忽略', await cdp.evaluate(`localStorage.getItem('mf_source_fails')`));

    // 3. mf_source_status 形状：数组/字符串不得污染状态表
    await cdp.evaluate(`localStorage.setItem('mf_source_status', JSON.stringify(['ok','fail']))`);
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const stClean = await cdp.evaluate(`(() => { const v=JSON.parse(localStorage.getItem('mf_source_status')||'{}');
      return Array.isArray(v) || typeof v !== 'object' ? 'BAD' : 'OK'; })()`);
    ck.ok(stClean === 'OK', '坏音源状态表被清理', stClean);

    // 4. 音源开关持久化与自动模式
    await cdp.evaluate(`(() => { localStorage.removeItem('mf_source_status'); localStorage.removeItem('mf_source_fails'); })()`);
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const first = await cdp.evaluate(`document.querySelector('#sourceList .source-item [role="checkbox"], #sourceList .source-item input[type="checkbox"]')?.getAttribute('aria-checked') ?? document.querySelector('#sourceList .source-item')?.getAttribute('aria-checked')`);
    await cdp.evaluate(`(() => { const e=document.querySelector('#sourceList .source-item [role="checkbox"], #sourceList .source-item input[type="checkbox"]')||document.querySelector('#sourceList .source-item'); e.click(); })()`);
    await sleep(200);
    const saved = await cdp.evaluate(`localStorage.getItem('mf_source_choice')`);
    ck.ok(saved !== null, '音源开关写入持久化', String(saved));
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const restored = await cdp.evaluate(`(() => { const e=document.querySelector('#sourceList .source-item [role="checkbox"], #sourceList .source-item input[type="checkbox"]')||document.querySelector('#sourceList .source-item'); return e.getAttribute('aria-checked'); })()`);
    ck.ok(restored !== first, '音源开关刷新后保持', `${first} -> ${restored}`);

    // 5. 播放失败策略三态：设置持久化 + 非法值自愈
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#setPlayError')`, 8000);
    for (const mode of ['pause','skip','auto']) {
      await cdp.evaluate(`(() => { const s=document.querySelector('#setPlayError'); s.value='${mode}'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
      await sleep(120);
      ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_play_error')||'"auto"')`) === mode, `失败策略 ${mode} 持久化`);
    }
    await cdp.evaluate(`localStorage.setItem('mf_play_error', JSON.stringify('hacker'))`);
    await cdp.navigate(URL); await cdp.waitReady(700);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#setPlayError')`, 8000);
    ck.ok(await cdp.evaluate(`document.querySelector('#setPlayError').value`) === 'auto', '非法失败策略自愈为 auto');

    // 6. 静态断言：状态读取点都有形状校验
    ck.ok(/mf_quality[\s\S]{0,160}QUALITY|QUALITY_LABELS[\s\S]{0,200}mf_quality|mf_quality[^\n]*includes/.test(APP),
      '音质读取带合法值校验（静态）');
    ck.ok(/FAIL_THRESHOLD/.test(APP) && /Math\.min\(FAIL_THRESHOLD/.test(APP), '失败计数封顶与阈值判定存在（静态）');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
