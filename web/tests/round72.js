/* 第72轮：播放队列拖拽排序对齐桌面端 DragReceiver */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第72轮 队列拖拽');
  ck.ok(/function reorderQueue\(/.test(APP), '存在队列重排函数');
  ck.ok(/addEventListener\("dragstart"/.test(APP) && /addEventListener\("drop"/.test(APP), '队列拖拽事件已绑定');
  ck.ok(/\.queue-row\.drop-before::before/.test(CSS), '拖拽插入指示线有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 用确定的 5 首假歌填充队列，避免依赖外部音源与真实播放
    await cdp.evaluate(`(() => {
      currentIndex = -1;
      setCurrentList(['A','B','C','D','E'].map((t,i)=>({title:t,artist:'测试'+t,platform:'test',id:t,duration:100+i})));
      currentIndex = 0;
      toggleQueuePanel(true);
    })()`);
    await waitFor(cdp, `document.querySelectorAll('#queueList .queue-row').length === 5`, 8000);
    ck.ok(await cdp.evaluate(`[...document.querySelectorAll('#queueList .queue-row')].map(x=>x.dataset.i).join(',')`) === '0,1,2,3,4', '队列初始顺序 A,B,C,D,E');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueList .queue-row.playing')?.dataset.i`) === '0', '正在播放项高亮在第 0 行');

    // 1. 把 A 拖到 D 之后：期望 B,C,D,A,E；播放项索引从 0 跟到 3
    const hint = await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#queueList .queue-row')];
      const dt = new DataTransfer();
      rows[0].dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const r = rows[3].getBoundingClientRect();
      rows[3].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+10,clientY:r.bottom-2}));
      return rows[3].classList.contains('drop-after');
    })()`);
    ck.ok(hint, '拖到行下半区显示下插指示线');
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#queueList .queue-row')];
      const dt = new DataTransfer();
      const r = rows[3].getBoundingClientRect();
      rows[3].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+10,clientY:r.bottom-2}));
      rows[3].dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dt}));
    })()`);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join(',')`) === 'B,C,D,A,E', 'A 拖到 D 后顺序正确');
    ck.ok(await cdp.evaluate(`currentIndex`) === 3, '播放项索引随拖拽更新为 3');
    ck.ok(await cdp.evaluate(`document.querySelector('#queueList .queue-row.playing')?.dataset.i`) === '3', '播放高亮跟随到新位置');

    // 2. 把 E 拖到 C 之前：期望 B,E,C,D,A；播放项 A 从 3 顺延到 4
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#queueList .queue-row')];
      const dt = new DataTransfer();
      rows[4].dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const r = rows[1].getBoundingClientRect();
      rows[1].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+10,clientY:r.top+2}));
      rows[1].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+10,clientY:r.top+2}));
      rows[1].dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dt}));
    })()`);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join(',')`) === 'B,E,C,D,A', 'E 拖到 C 前顺序正确');
    ck.ok(await cdp.evaluate(`currentIndex`) === 4, '播放项索引因前插顺延为 4');

    // 3. 拖拽结束后不应留下指示线或 dragging 态
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .drop-before,#queueList .drop-after,#queueList .dragging').length`) === 0, '拖拽结束后清理视觉状态');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
