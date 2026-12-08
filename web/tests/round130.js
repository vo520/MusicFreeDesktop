/* 第134轮：跨窗口 bye 消息与主窗卸载时的窗口清理 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第134轮 跨窗口 bye 清理');
  const dlBlock = APP.slice(APP.indexOf('if (dlChannel) {\n  dlChannel.onmessage'), APP.indexOf('if (dlChannel) {\n  dlChannel.onmessage') + 1800);
  ck.ok(/msg\.type === "bye"/.test(dlBlock), '桌面歌词频道消费 bye 消息');
  ck.ok(/beforeunload/.test(APP) && /postMessage\(\{ type: "bye"/.test(APP), '主窗卸载时通知弹窗退出');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    // 模拟两个弹窗仍被主窗持有引用
    await cdp.evaluate(`(() => {
      dlWindow = { closed:false, focus(){} };
      miniWindow = { closed:false, focus(){} };
    })()`);
    ck.ok(await cdp.evaluate(`!!dlWindow && !!miniWindow`), '弹窗引用已建立');

    // 歌词窗发来 bye：**不能清引用**。
    // 弹窗的 beforeunload 在「真关闭」和「刷新」时都会发 bye；清了引用，
    // 刷新后的歌词窗就变孤儿（控制条点了没反应、再点还会开第二个窗）。
    // 引用有效性交给 .closed 判断；这里只要保证待推送定时器被取消。
    await cdp.evaluate(`(() => { const ch = new BroadcastChannel(DL_CHANNEL_NAME); ch.postMessage({ type:'bye', from: MINI_TAB_ID }); ch.close(); })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`!!dlWindow`), '收到歌词窗 bye 后保留引用（刷新也会发 bye）');
    ck.ok(await cdp.evaluate(`dlTimer`) === 0, '收到 bye 后取消待推送的节流定时器');
    // 真关闭：窗口 closed 后，再点「桌面歌词」必须能开新窗（不能因残留引用被挡住）
    const reopened = await cdp.evaluate(`(() => {
      dlWindow = { closed:true, focus(){} };
      const orig = window.open; let called = 0;
      window.open = function(){ called++; return { closed:false, focus(){}, close(){} }; };
      openDesktopLyric();
      window.open = orig;
      return called;
    })()`);
    ck.ok(reopened === 1, '引用已关闭时重新打开歌词窗', String(reopened));

    // 迷你窗 bye：同上，保留引用、只清定时器
    await cdp.evaluate(`(() => { const ch = new BroadcastChannel(MINI_CHANNEL_NAME); ch.postMessage({ type:'bye', from: MINI_TAB_ID }); ch.close(); })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`!!miniWindow`), '收到迷你窗 bye 后保留引用（刷新也会发 bye）');

    // 其他标签页的 bye 不能影响本窗口
    await cdp.evaluate(`(() => {
      dlWindow = { closed:false, focus(){} };
      const ch = new BroadcastChannel(DL_CHANNEL_NAME);
      ch.postMessage({ type:'bye', from:'other-tab' });
      ch.close();
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`!!dlWindow`), '忽略其他标签页的 bye');

    // 主窗卸载（刷新/关闭）时向两个频道广播 bye
    const sent = await cdp.evaluate(`(() => {
      const out = [];
      const orig = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(m) { out.push(m.type + ':' + m.from); };
      window.__byeOrigPost = orig;
      window.__byeOut = out;
      window.dispatchEvent(new Event('beforeunload'));
      BroadcastChannel.prototype.postMessage = orig;
      return out.join('|');
    })()`);
    const parts = String(sent).split('|');
    ck.ok(parts.filter((x) => x.startsWith('bye:')).length >= 2, '卸载时向歌词窗和迷你窗都发 bye', sent);

    // 主动关闭弹窗时仍发送 bye（回归）
    const closed = await cdp.evaluate(`(() => {
      const out = [];
      const orig = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(m) { out.push(m); };
      closeDesktopLyric(); closeMiniWindow();
      BroadcastChannel.prototype.postMessage = orig;
      return out.filter(m => m && m.type === 'bye').length;
    })()`);
    ck.ok(closed >= 2, '主动关闭弹窗仍广播 bye', String(closed));

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
