/* 第120轮：搜索历史写路径（写失败回滚 / 跨标签页重读 / 焦点 / 空态下拉） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第120轮 搜索历史写路径');
  ck.ok(/function addHistory\([\s\S]{0,400}loadArrJSON\("mf_history"\)/.test(APP), '添加前重读存储（跨标签页）');
  ck.ok(/history-del[\s\S]{0,900}if \(!saveJSON\("mf_history"/.test(APP), '单条删除检查写结果');
  ck.ok(/if \(!searchHistory\.length\) \{ box\.innerHTML = "";[\s\S]{0,80}classList\.remove\("show"\)/.test(APP), '清空历史后关闭下拉');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 共享 localStorage 里可能有其他脚本残留的导航状态（如 plugins），
    // 搜索框不可见时按钮拿不到焦点，测试会假失败。显式切回搜索视图。
    await cdp.evaluate(`switchView('search')`);
    await sleep(150);
    // 准备 3 条历史（含特殊字符）
    await cdp.evaluate(`(() => {
      searchHistory = [];
      addHistory('周杰伦'); addHistory('A & "B" <C>'); addHistory('林俊杰');
      const inp = document.querySelector('#searchInput');
      inp.focus();
      // headless 下 focus() 不一定派发 focus 事件，显式派发保证下拉弹出
      inp.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    })()`);
    await waitFor(cdp, `document.querySelector('#searchHistory').classList.contains('show')`, 4000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 3, '历史渲染 3 条');
    ck.ok(await cdp.evaluate(`document.querySelector('#searchHistory').classList.contains('show')`), '聚焦输入框弹出历史');

    // 1. 特殊字符关键词能按原值删除
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('#searchHistory .history-del')].find(b => b.dataset.del.includes('A &'));
      btn.click();
    })()`);
    await sleep(150);
    const afterSpecial = await cdp.evaluate(`JSON.stringify(searchHistory)`);
    ck.ok(!afterSpecial.includes('A &'), '特殊字符历史可正常删除', afterSpecial);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 2, '删除后列表更新为 2 条');

    // 2. 删除后焦点不丢（不能落到 body）
    await cdp.evaluate(`document.querySelector('#searchHistory .history-del').focus()`);
    await cdp.evaluate(`document.querySelector('#searchHistory .history-del').click()`);
    await sleep(150);
    const focusTag = await cdp.evaluate(`document.activeElement.id || document.activeElement.className || document.activeElement.tagName`);
    ck.ok(focusTag !== 'body' && focusTag !== 'BODY', '删除后焦点仍在可用控件', String(focusTag));

    // 3. 写失败回滚：UI 不动，给出错误提示
    await cdp.evaluate(`(() => {
      searchHistory = ['测试一', '测试二']; renderSearchHistory();
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'mf_history') throw new Error('quota'); return window.__origSetItem.call(this, k, v); };
      document.querySelector('#searchHistory .history-del').click();
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`searchHistory.length`) === 2, '写失败时内存历史不丢失');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 2, '写失败时 UI 不丢弃条目');
    ck.ok((await text(cdp, '#toast')).includes('失败'), '写失败有明确提示', await text(cdp, '#toast'));
    await cdp.evaluate(`Storage.prototype.setItem = window.__origSetItem`);

    // 4. 跨标签页写入不被内存副本覆盖
    await cdp.evaluate(`(() => {
      searchHistory = ['本地一条']; saveJSON('mf_history', searchHistory);
      // 模拟另一个标签页刚写入
      localStorage.setItem('mf_history', JSON.stringify(['本地一条', '另一标签页写入']));
      addHistory('新搜索');
    })()`);
    const merged = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_history'))`);
    ck.ok(merged.includes('另一标签页写入'), '跨标签页写入未被覆盖', JSON.stringify(merged));
    ck.ok(merged.includes('新搜索'), '本标签页新搜索已写入', JSON.stringify(merged));

    // 5. 清空后下拉不再显示空白框
    await cdp.evaluate(`(() => { searchHistory = ['仅剩一条']; renderSearchHistory(); document.querySelector('#searchHistory').classList.add('show'); document.querySelector('#clearHistory').click(); })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory *').length`) === 0, '清空后下拉内容为空');
    ck.ok(!(await cdp.evaluate(`document.querySelector('#searchHistory').classList.contains('show')`)), '清空后下拉自动关闭');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
