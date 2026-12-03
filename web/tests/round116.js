/* 第119轮：评论面板状态机（分页失败保留 / Esc 关闭 / 快捷键让位 / 脏数据） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第119轮 评论面板状态机');
  // 静态断言：这三条是下面浏览器用例的前提，先钉住防回退
  ck.ok(/escape[\s\S]{0,1200}closeCommentPanel\(\)/i.test(APP), 'Esc 分支包含关闭评论面板');
  ck.ok(/commentPanel[\s\S]{0,300}classList\.contains\("open"\)/.test(APP), '全局快捷键让位评论面板');
  const commentFnBlock = APP.slice(APP.indexOf('async function loadComments()'), APP.indexOf('/** 评论错误提示'));
  ck.ok(/showCommentRetry\(e\.message \|\| "未知错误", st\.items\.length > 0\)/.test(commentFnBlock), '分页失败走保留列表的错误分支');
  ck.ok(!/\$\("commentList"\)\.innerHTML = `<div class="comment-empty">加载失败/.test(commentFnBlock), '分页失败不再整体覆盖评论列表');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // stub api：第 1 页正常，第 2 页先失败后成功
    await cdp.evaluate(`(() => {
      window.__commentCalls = [];
      window.__failPage2 = true;
      window.api = async (url) => {
        const u = new URL(url, location.href);
        const page = Number(u.searchParams.get('page') || 1);
        window.__commentCalls.push(page);
        if (page === 2 && window.__failPage2) throw new Error('上游临时故障');
        if (page === 1) return { data: [
          { nickName: '甲', comment: '第一条评论', like: 3, createAt: '2026-01-02T10:00:00Z' },
          { nickName: '<img src=x onerror=alert(1)>', comment: '第二条评论', like: 0 },
        ], isEnd: false };
        return { data: [{ nickName: '丙', comment: '第三条评论', createAt: 'bad-date' }], isEnd: true };
      };
    })()`);

    await cdp.evaluate(`openCommentPanel({ title: '测试歌', platform: 'test', id: '1' })`);
    await waitFor(cdp, `document.querySelectorAll('#commentList .comment-item').length === 2`, 6000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#commentList .comment-item').length`) === 2, '首页评论渲染 2 条');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#commentMore')`), '未到底显示加载更多');
    ck.ok(await cdp.evaluate(`!document.querySelector('#commentList img')`), '评论昵称被转义（无注入元素）', await text(cdp, '#commentList'));

    // 第二页失败：已加载的评论必须保留
    await cdp.evaluate(`document.querySelector('#commentMore').click()`);
    await waitFor(cdp, `!!document.querySelector('#commentRetry')`, 6000);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#commentRetry')`), '失败后提供重试按钮');
    const remain = await cdp.evaluate(`document.querySelectorAll('#commentList .comment-item').length`);
    ck.ok(remain === 2, '分页失败保留已加载评论', `剩余 ${remain} 条`);

    // 重试成功：追加第 3 条并到底
    await cdp.evaluate(`window.__failPage2 = false; document.querySelector('#commentRetry').click()`);
    await waitFor(cdp, `document.querySelectorAll('#commentList .comment-item').length === 3`, 6000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#commentList .comment-item').length`) === 3, '重试后追加第 3 条');
    ck.ok(await text(cdp, '#commentFooter') === '已到底', '到底后显示已到底');
    ck.ok(!(await text(cdp, '#commentList')).includes('Invalid Date'), '无效日期不显示 Invalid Date');

    // 面板打开时方向键不能切歌（用按钮点击计数，避免「本来就没有队列」的假阳性）
    await cdp.evaluate(`(() => {
      window.__nextClicks = 0; window.__prevClicks = 0;
      document.querySelector('#nextBtn').click = () => { window.__nextClicks++; };
      document.querySelector('#prevBtn').click = () => { window.__prevClicks++; };
    })()`);
    await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__nextClicks`) === 0, '评论面板打开时 → 不切歌');

    // Escape 关闭面板（同时遮罩消失）
    await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(150);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#commentPanel').classList.contains('open')`)), 'Esc 关闭评论面板');
    ck.ok(!(await cdp.evaluate(`document.querySelector('#commentScrim').classList.contains('show')`)), 'Esc 同步关闭遮罩');

    // 关闭后快捷键恢复
    await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__prevClicks`) === 1, '关闭后 ← 恢复切歌');

    // 空数据 + 错误也要给重试入口
    await cdp.evaluate(`window.api = async () => ({ data: [], error: '该音源暂不支持评论' })`);
    await cdp.evaluate(`openCommentPanel({ title: '无评论', platform: 'test', id: '2' })`);
    await waitFor(cdp, `!!document.querySelector('#commentList .comment-empty')`, 6000);
    ck.ok((await text(cdp, '#commentList')).includes('暂不支持'), '空态显示上游原因');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#commentRetry')`), '空态+错误提供重试入口');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
