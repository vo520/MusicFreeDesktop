/* 第101轮：队列封面头与多选批量操作对齐桌面端 Panel/PlayList */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第101轮 队列封面头与多选');
  ck.ok(/id="queueCoverHead"/.test(HTML), '队列封面头节点存在');
  ck.ok(/id="queueBatchBar"/.test(HTML), '队列批量操作条存在');
  ck.ok(/function renderQueueCover\(/.test(APP), '封面头渲染函数存在');
  ck.ok(/function updateQueueSelection\(/.test(APP), '队列多选函数存在');
  ck.ok(/queue-row\.selected/.test(CSS), '队列选中态有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 造队列：3 首
    await cdp.evaluate(`(() => {
      playlist = [
        {platform:'test', id:'q1', title:'队列甲', artist:'甲'},
        {platform:'test', id:'q2', title:'队列乙', artist:'乙'},
        {platform:'test', id:'q3', title:'队列丙', artist:'丙'},
      ];
      window.__songs = playlist;
      currentSong = playlist[0];
      renderQueue();
    })()`);
    await sleep(250);

    // 1. 封面头显示当前歌曲
    ck.ok(await cdp.evaluate(`!document.querySelector('#queueCoverHead').hidden`), '封面头可见');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueCoverTitle').textContent`) === '队列甲', '封面头标题为当前歌曲');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#queueCoverSub').textContent`)).includes('甲'), '封面头副标题含歌手');

    // 2. 打开队列面板
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelector('#queuePanel').classList.contains('open')`), '队列面板打开');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row').length`) === 3, '队列渲染 3 行');

    // 3. Ctrl 点选两行
    await cdp.evaluate(`(() => {
      const rows=document.querySelectorAll('#queueList .queue-row');
      rows[0].dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));
      rows[2].dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 2, 'Ctrl 点选两行');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueBatchBar').hidden`) === false, '批量操作条出现');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#queueBatchCount').textContent`)).includes('2'), '批量计数正确');

    // 4. 批量移出队列
    await cdp.evaluate(`document.querySelector('#queueBatchRemove').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row').length`) === 1, '批量移出后剩 1 首');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueList .queue-row .q-title').textContent`) === '队列乙', '移出的是选中项（甲丙），剩乙');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueBatchBar').hidden`) === true, '操作后清空选中态');

    // 5. 全选按钮
    await cdp.evaluate(`document.querySelector('#queueSelectAll').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 1, '全选选中全部');
    await cdp.evaluate(`document.querySelector('#queueSelectAll').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 0, '再次点击取消全选');

    // 6. 队列内 Ctrl+A 作用于队列
    await cdp.evaluate(`document.body.focus()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 1, '队列内 Ctrl+A 全选队列');

    // 7. 普通点击清空选中并播放
    await cdp.evaluate(`(() => {
      const rows=document.querySelectorAll('#queueList .queue-row');
      rows[0].dispatchEvent(new MouseEvent('click',{bubbles:true}));
    })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 0, '普通点击清空选中');

    // 8. Shift 连选
    await cdp.evaluate(`(() => {
      const rows=document.querySelectorAll('#queueList .queue-row');
      rows[0].dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 1, 'Ctrl 点选建立锚点');

    // 只关心 JS 异常（exception）；资源 404 是音源解析的业务响应，不是前端 bug
    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
