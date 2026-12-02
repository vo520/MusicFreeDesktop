/* 第61轮：右键菜单完整对齐（对照桌面端 showMusicContextMenu） */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第61轮 右键菜单对齐');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 归零持久化状态，避免受前几轮污染
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_theme', JSON.stringify('light'));
      localStorage.setItem('mf_list_view', JSON.stringify('card'));
      localStorage.removeItem('mf_hidden_cols');
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.removeItem('mf_favorites');
      localStorage.removeItem('mf_sheets');
    })()`);
    await cdp.navigate(URL);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    // 搜索结果是渐进渲染的，等数量稳定再测队列增量，否则后台填充会污染断言
    await sleep(2500);

    // 1. 搜索结果右键：菜单结构
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(200);
    const m = await cdp.evaluate(`JSON.stringify({
      shown: getComputedStyle(document.querySelector('#ctxMenu')).display !== 'none',
      head: !!document.querySelector('#ctxMenu .ctx-head'),
      title: document.querySelector('#ctxMenu .ctx-title')?.textContent || '',
      sub: document.querySelector('#ctxMenu .ctx-sub')?.textContent || '',
      acts: [...document.querySelectorAll('#ctxMenu .ctx-item')].map(x=>x.dataset.action),
      focus: document.activeElement?.dataset?.action || ''
    })`);
    const mi = JSON.parse(m);
    ck.ok(mi.shown, '右键菜单打开');
    ck.ok(mi.head && mi.title.length > 0 && mi.sub.length > 0, '菜单头显示歌曲/歌手信息', m);
    // 「添加到歌单」现在是子菜单父项（sheet-sub），子项在 #ctxSubMenu 里
    for (const a of ['next','sheet-sub','fav','detail','search','copy','download']) {
      ck.ok(mi.acts.includes(a), `菜单含 ${a} 项`, m);
    }
    ck.ok(mi.focus === mi.acts[0], '打开时焦点落在第一项', m);

    // 2. 键盘上下循环 + Esc 关闭
    await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', key:'ArrowDown', code:'ArrowDown', windowsVirtualKeyCode:40 });
    await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', key:'ArrowDown', code:'ArrowDown', windowsVirtualKeyCode:40 });
    await sleep(100);
    const k1 = await cdp.evaluate(`document.activeElement?.dataset?.action || ''`);
    ck.ok(k1 !== mi.acts[0], 'ArrowDown 移动焦点', `${mi.acts[0]} -> ${k1}`);
    await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
    await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
    await sleep(100);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxMenu')).display === 'none'`), 'Esc 关闭菜单');

    // 3. 下一首播放：队列增加且插到当前之后
    // 队列面板关闭时 renderQueue 不刷 DOM，必须用 queueCount（它始终同步）
    const q0 = await cdp.evaluate(`Number(document.querySelector('#queueCount').textContent)`);
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="next"]').click()`);
    await sleep(250);
    const q1 = await cdp.evaluate(`Number(document.querySelector('#queueCount').textContent)`);
    ck.ok(q1 === q0 + 1, '下一首播放写入队列', `${q0} -> ${q1}`);

    // 4. 收藏项：写入并再次右键变为「取消收藏」
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="fav"]').click()`);
    await sleep(250);
    const favN = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_favorites')||'[]').length`);
    ck.ok(favN === 1, '收藏写入 localStorage', String(favN));
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="fav"]').textContent.includes('取消收藏')`), '再次右键显示「取消收藏」');

    // 5. 添加到歌单：picker 打开且能新建
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    })()`);
    await sleep(250);
    await cdp.evaluate(`(() => {
      const items=[...document.querySelectorAll('#ctxSubMenu .ctx-item')];
      const t=items.find(x=>/新建歌单/.test(x.textContent)); if(t) t.click();
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sheetPicker')).display !== 'none'`), '添加到歌单弹窗打开');
    await cdp.evaluate(`(() => { document.querySelector('#pickerNewName').value='右键测试歌单'; document.querySelector('#pickerCreate').click(); })()`);
    await sleep(300);
    const sheets = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').map(x=>x.title||x.name)`);
    ck.ok(sheets.some(x=>x==='右键测试歌单'), '新建歌单并添加成功', JSON.stringify(sheets));

    // 6. 详情弹窗
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="detail"]').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#detailBackdrop')).display !== 'none'`), '歌曲详情弹窗打开');
    await cdp.evaluate(`document.querySelector('#detailClose').click()`);

    // 7. 搜索同名歌曲：切搜索页并填词
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="search"]').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#searchInput').value.length > 0`), '搜索同名歌曲填入关键词');

    // 8. 歌单视图右键：应有「从此歌单移除」
    await cdp.evaluate(`(() => { const t=[...document.querySelectorAll('#sheetList .tree-item')].find(x=>x.textContent.includes('右键测试歌单')); if(t)t.click(); })()`);
    await sleep(500);
    const hasRows = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length > 0`);
    if (hasRows) {
      await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
      await sleep(150);
      ck.ok(await cdp.evaluate(`!!document.querySelector('#ctxMenu .ctx-item[data-action="custom:removeFromSheet"]')`), '歌单视图右键含「从此歌单移除」');
      await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item[data-action="custom:removeFromSheet"]').click()`);
      await sleep(250);
      const left = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').find(x=>(x.title||x.name)==='右键测试歌单')?.songs?.length ?? -1`);
      ck.ok(left === 0, '移除后歌单歌曲数归零', String(left));
    } else {
      ck.ok(false, '歌单视图有歌曲可右键（前置条件）');
    }

    // 9. 队列右键：桌面端 play-list 有「移除」，检查 Web 是否对齐
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    await sleep(200);
    await cdp.evaluate(`(() => { const r=document.querySelector('#queueList .queue-row'); if(r) r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); })()`);
    await sleep(150);
    const qacts = await cdp.evaluate(`[...document.querySelectorAll('#ctxMenu .ctx-item')].map(x=>x.dataset.action).join(',')`);
    ck.ok(/remove/i.test(qacts), '队列右键含移除项（对齐桌面端 play-list）', qacts);

    // 10. 贴边定位：菜单不超出视口
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row')||document.querySelector('#queueList .queue-row'); if(r) r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:innerWidth-2,clientY:innerHeight-2})); })()`);
    await sleep(150);
    const pos = await cdp.evaluate(`(() => { const e=document.querySelector('#ctxMenu'); const r=e.getBoundingClientRect(); return JSON.stringify({l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:innerWidth,h:innerHeight,shown:getComputedStyle(e).display!=='none'}); })()`);
    const p = JSON.parse(pos);
    ck.ok(!p.shown || (p.l >= 0 && p.t >= 0 && p.r <= p.w && p.b <= p.h), '贴边右键菜单不超出视口', pos);

    // 11. 点击外部关闭
    await cdp.evaluate(`document.body.click()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxMenu')).display === 'none'`), '点击外部关闭菜单');

    // 429 是服务端限流的业务响应（密集回归会触发），与 502 同类，不是前端 bug
    const real = errs.filter((e) => !/favicon|net::ERR|502|429|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
