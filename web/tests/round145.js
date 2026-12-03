/* 第149轮：搜索结果多选的批量操作与行索引一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第149轮 搜索多选批量');
  ck.ok(/function selectedSongs/.test(APP), '有批量取值函数');
  ck.ok(/showBatchContextMenu/.test(APP), '有批量右键菜单');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await cdp.evaluate(`(() => {
      searchMoreState = {
        kw: '测试', page: 1, loading: false, error: null, type: 'music', sources: 'p1',
        groups: [{ platform: '音源甲', isEnd: true, data: [
          {title:'甲1',id:'a1',artist:'x',platform:'音源甲'},
          {title:'甲2',id:'a2',artist:'x',platform:'音源甲'},
          {title:'甲3',id:'a3',artist:'x',platform:'音源甲'},
        ]}],
      };
      renderSearchResult(searchMoreState);
    })()`);
    await sleep(250);

    // Ctrl 点选第 1、3 行。桌面端语义：Ctrl 分支不移动 Shift 连选的锚点。
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.song-list .song-row')];
      rows[0].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
      rows[2].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
    })()`);
    await sleep(150);
    const sel = await cdp.evaluate(`JSON.stringify({
      size: selectedRows.size, list: [...selectedRows].sort((a,b)=>a-b),
      marked: document.querySelectorAll('.song-row.selected').length, anchor: lastSelectedRow })`);
    const s = JSON.parse(sel);
    ck.ok(s.size === 2, 'Ctrl 选中两行', sel);
    ck.ok(s.list.join(',') === '0,2', '选中索引正确', sel);
    ck.ok(s.marked === 2, '高亮行数一致', sel);
    ck.ok(s.anchor === -1, 'Ctrl 点选不移动连选锚点（对齐桌面端）', sel);

    // Shift 连选：没有锚点时退化为当前行
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.song-list .song-row')];
      rows[1].dispatchEvent(new MouseEvent('click', { shiftKey:true, bubbles:true }));
    })()`);
    await sleep(150);
    const shift = await cdp.evaluate(`JSON.stringify({ size: selectedRows.size, list: [...selectedRows].sort((a,b)=>a-b) })`);
    ck.ok(JSON.parse(shift).size === 1, '无锚点时 Shift 只选当前行', shift);

    // 普通点击建立锚点，再 Ctrl 点选 + Shift 连选：区间从锚点算
    // 注意：普通点击会真的触发播放，测试环境无网会走换源降级并就地替换
    // playlist[currentIndex]（设计如此），污染 window.__songs。
    // 这里改用「双击模式」——单击只选中不播放，语义更干净。
    await cdp.evaluate(`playTriggerMode = 'double'`);
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.song-list .song-row')];
      rows[0].dispatchEvent(new MouseEvent('click', { bubbles:true }));
      rows[2].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
    })()`);
    await sleep(150);
    const anchored = await cdp.evaluate(`JSON.stringify({ anchor: lastSelectedRow, list: [...selectedRows].sort((a,b)=>a-b) })`);
    ck.ok(JSON.parse(anchored).anchor === 0, '普通点击建立锚点', anchored);
    ck.ok(JSON.parse(anchored).list.join(',') === '0,2', '普通点击选中当前行、Ctrl 追加', anchored);
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.song-list .song-row')];
      rows[1].dispatchEvent(new MouseEvent('click', { shiftKey:true, bubbles:true }));
    })()`);
    await sleep(150);
    const shift2 = await cdp.evaluate(`JSON.stringify({ size: selectedRows.size, list: [...selectedRows].sort((a,b)=>a-b) })`);
    ck.ok(JSON.parse(shift2).list.join(',') === '0,1', 'Shift 连选区间从锚点算起', shift2);

    // 批量取到的歌与选中行一致
    const picked = await cdp.evaluate(`JSON.stringify(selectedSongs().map(s=>s.title))`);
    ck.ok(picked === '["甲1","甲2"]', '批量取值与选中一致', picked);

    // 批量「下一首播放」：多选后右键菜单出现批量项，只加入选中的歌
    // 双击模式：普通点击只选中不播放，避免测试环境无网触发换源降级
    await cdp.evaluate(`playTriggerMode = 'double'`);
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.song-list .song-row')];
      rows[1].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
      rows[2].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`selectedRows.size`) === 2, '重新 Ctrl 选中两行', String(await cdp.evaluate(`JSON.stringify([...selectedRows])`)));
    const selNow = await cdp.evaluate(`JSON.stringify(selectedSongs().map(s=>s.title))`);
    ck.ok(JSON.parse(selNow).length === 2, '批量取值拿到两首歌', selNow);
    await cdp.evaluate(`hideContextMenu()`);
    await sleep(80);
    // 只清播放队列：window.__songs 是列表数据源，清了它 selectedSongs() 就取不到歌
    await cdp.evaluate(`(() => { playlist = []; })()`);
    await cdp.evaluate(`(() => {
      const row = document.querySelectorAll('.song-list .song-row')[1];
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:100, clientY:100 }));
    })()`);
    await sleep(250);
    const menu = await cdp.evaluate(`JSON.stringify({
      visible: document.querySelector('#ctxMenu').style.display !== 'none',
      title: (document.querySelector('#ctxMenu .ctx-title') || {}).textContent || '',
      items: [...document.querySelectorAll('#ctxMenu .ctx-item')].map(i => i.textContent.trim()),
    })`);
    const mn = JSON.parse(menu);
    ck.ok(mn.visible === true, '多选时右键弹出批量菜单', menu);
    ck.ok(mn.items.some((t) => /下一首播放/.test(t)), '批量菜单含「下一首播放」', menu);
    ck.ok(/已选中\s*2\s*首/.test(mn.title), '菜单标题显示选中数量', menu);

    await cdp.evaluate(`(() => {
      const b = [...document.querySelectorAll('#ctxMenu .ctx-item')].find(x => /下一首播放/.test(x.textContent));
      if (b) b.click();
    })()`);
    await sleep(300);
    const queued = await cdp.evaluate(`JSON.stringify(playlist.map(s=>s.title))`);
    ck.ok(JSON.parse(queued).length === 2, '批量加入队列只含选中项', queued);
    ck.ok(queued === JSON.stringify(JSON.parse(selNow)), '入队的歌与选中集合完全一致', `${queued} vs ${selNow}`);

    // 取消选择后批量条隐藏
    await cdp.evaluate(`(() => { clearRowSelection(); applyRowSelection(); })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('.song-row.selected').length`) === 0, '取消选择后高亮清空');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
