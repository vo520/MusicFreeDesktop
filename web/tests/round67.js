/* 第67轮：歌单操作边界审计——坏形状自愈 / 去重 / XSS / 持久化 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第67轮 歌单边界');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.removeItem('mf_sheets'); localStorage.removeItem('mf_starred_sheets');
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 坏歌单表（对象形状）自愈：注入后尝试创建歌单，坏形状若被当成真数组会直接抛错
    await cdp.evaluate(`localStorage.setItem('mf_sheets', JSON.stringify({bad:true}))`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('#sheetCreateBtn').click()`);
    await sleep(150);
    await cdp.evaluate(`(() => { document.querySelector('#pickerNewName').value='自愈测试'; document.querySelector('#pickerCreate').click(); })()`);
    await sleep(200);
    const badFixed = await cdp.evaluate(`(() => { try { const v=JSON.parse(localStorage.getItem('mf_sheets')||'[]'); return Array.isArray(v)?'OK':'BAD'; } catch { return 'BAD'; } })()`);
    ck.ok(badFixed === 'OK', '坏歌单表自愈为数组', badFixed);
    // 无论产品是否自愈，后续测试都从干净状态开始
    await cdp.evaluate(`localStorage.setItem('mf_sheets', JSON.stringify([]))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 2. 坏收藏歌单表（字符串）自愈
    await cdp.evaluate(`localStorage.setItem('mf_starred_sheets', JSON.stringify('abc'))`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const starFixed = await cdp.evaluate(`(() => { const v=JSON.parse(localStorage.getItem('mf_starred_sheets')||'[]'); return Array.isArray(v)?'OK':'BAD'; })()`);
    ck.ok(starFixed === 'OK', '坏收藏歌单表自愈为数组', starFixed);
    await cdp.evaluate(`localStorage.setItem('mf_starred_sheets', JSON.stringify([]))`);

    // 3. 创建歌单 + 特殊字符名不产生 XSS
    await cdp.evaluate(`document.querySelector('#sheetCreateBtn').click()`);
    await sleep(150);
    await cdp.evaluate(`(() => { document.querySelector('#pickerNewName').value='<img src=x onerror=window.__xss=1>'; document.querySelector('#pickerCreate').click(); })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`window.__xss === undefined`), '歌单名特殊字符不执行脚本');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#sheetList img').length === 0`), '歌单名不注入 DOM');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length === 1`), '特殊字符歌单创建成功');

    // 4. 重名歌单允许（桌面端允许同名）
    await cdp.evaluate(`(() => { document.querySelector('#sheetCreateBtn').click(); })()`);
    await sleep(150);
    await cdp.evaluate(`(() => { document.querySelector('#pickerNewName').value='<img src=x onerror=window.__xss=1>'; document.querySelector('#pickerCreate').click(); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length === 2`), '允许重名歌单');

    // 5. 添加歌曲并验证去重
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`(() => { const s=(window.__songs||[])[0]; addSongsToSheet(JSON.parse(localStorage.getItem('mf_sheets'))[0].id, [s,s,s]); })()`);
    await sleep(200);
    const cnt = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets'))[0].songs.length`);
    ck.ok(cnt === 1, '同一首歌重复添加只保留一条', String(cnt));

    // 6. 从歌单移除最后一首
    await cdp.evaluate(`(() => { const sh=JSON.parse(localStorage.getItem('mf_sheets'))[0]; removeFromSheet(sh.id, (window.__songs||[])[0].platform+'::'+((window.__songs||[])[0].id||'')); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets'))[0].songs.length === 0`), '移除最后一首后歌单为空');

    // 7. 歌单持久化：刷新后仍在
    const n0 = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length`) === n0, '歌单刷新后保持');

    // 8. 删除歌单：Web 的入口在歌单详情页按钮（桌面端是树右键）
    await cdp.evaluate(`(() => { const t=document.querySelector('#sheetList .tree-item'); if(t)t.click(); })()`);
    await waitFor(cdp, `!!document.querySelector('#sheetDelete')`, 6000);
    ck.ok(true, '歌单详情页有删除入口');
    await cdp.evaluate(`document.querySelector('#sheetDelete').click()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('#modalActions .primary')?.click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length`) === n0 - 1, '删除歌单生效');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
