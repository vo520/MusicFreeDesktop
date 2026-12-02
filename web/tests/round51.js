/* 第51轮：设置页与桌面端对齐审查 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');

(async () => {
  const ck = new Checks('第51轮 设置页与桌面端对齐');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 归零持久化：前几轮会留下隐藏列/折叠组/主题状态，否则开关点击方向依赖运行顺序
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_hidden_cols', JSON.stringify([]));
      localStorage.removeItem('mf_collapsed_groups');
      localStorage.setItem('mf_theme', JSON.stringify('light'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 进入设置页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(400);
    const groups = await cdp.evaluate(`[...document.querySelectorAll('#content .settings-group-title')].map(x=>x.textContent.trim()).join('|')`);
    ck.ok(/外观/.test(groups) && /播放/.test(groups) && /数据/.test(groups) && /备份与恢复/.test(groups) && /关于/.test(groups), '设置分组齐全', groups);

    // 2. 主题三态：点击后 aria-pressed 同步
    const themeBtns = await cdp.evaluate(`[...document.querySelectorAll('#themeSeg button')].map(x=>x.dataset.theme).join(',')`);
    ck.ok(themeBtns === 'auto,light,dark', '主题三态按钮齐全', themeBtns);
    await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="dark"]').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="dark"]').getAttribute('aria-pressed') === 'true'`), '主题点击后 aria-pressed 同步');
    ck.ok(await cdp.evaluate(`document.documentElement.dataset.theme === 'dark'`), '主题点击后根节点 data-theme 同步');

    // 3. 主题页与设置页双向同步
    await cdp.evaluate(`document.querySelector('#goThemeBtn').click()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelector('#themeSeg2 button[data-theme="dark"]').getAttribute('aria-pressed') === 'true'`), '主题页重渲染后保持深色');
    await cdp.evaluate(`document.querySelector('#themeSeg2 button[data-theme="light"]').click()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="light"]').getAttribute('aria-pressed') === 'true'`), '主题页改动反向同步到设置页');

    // 4. 强调色切换持久化
    await cdp.evaluate(`document.querySelector('#goThemeBtn').click()`);
    await sleep(300);
    const accented = await cdp.evaluate(`(() => { const c=document.querySelector('.accent-card:not(.active)'); if(!c)return ''; c.click(); return c.dataset.accent; })()`);
    await sleep(250);
    ck.ok(!!accented && (await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_accent')||'null')`)) === accented, '强调色切换写入 localStorage', accented);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);

    // 5. 开关：记住音量 / 自动加载更多
    for (const id of ['setRememberVolume', 'setAutoLoadMore']) {
      const before = await cdp.evaluate(`document.querySelector('#${id}').getAttribute('aria-checked')`);
      await cdp.evaluate(`document.querySelector('#${id}').click()`);
      await sleep(250);
      const after = await cdp.evaluate(`document.querySelector('#${id}').getAttribute('aria-checked')`);
      ck.ok(before !== after, `${id} 开关状态切换`, `${before} -> ${after}`);
    }
    const persisted = await cdp.evaluate(`JSON.stringify({rv:localStorage.getItem('mf_remember_volume'),al:localStorage.getItem('mf_auto_load_more')})`);
    ck.ok(persisted.includes('false') || persisted.includes('true'), '开关写入持久化', persisted);

    // 6. 播放失败策略三选项
    const modes = await cdp.evaluate(`[...document.querySelectorAll('#setPlayError option')].map(x=>x.value).join(',')`);
    ck.ok(modes === 'auto,pause,skip', '播放失败策略三选项齐全', modes);
    await cdp.evaluate(`(() => { const s=document.querySelector('#setPlayError'); s.value='skip'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_play_error')||'null')`)) === 'skip', '播放失败策略写入持久化');

    // 7. 刷新后状态保持
    await cdp.navigate(URL);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`document.querySelector('#setPlayError').value === 'skip'`), '刷新后播放失败策略保持');
    ck.ok(await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="light"]').getAttribute('aria-pressed') === 'true'`), '刷新后主题保持');

    // 8. 清空数据必须有确认框（防误触）
    // 先造一条收藏：没有收藏时「清空收藏」只弹 toast、不开确认框（是产品设计）
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_favorites', JSON.stringify([
        { platform:'test', id:'cf1', title:'待清空收藏', artist:'甲' }
      ]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#clearFavBtn')`, 8000);
    await cdp.evaluate(`document.querySelector('#clearFavBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#modal')).display !== 'none' && document.querySelector('#modalMsg').textContent.length > 0`), '清空收藏有确认弹窗');
    await cdp.evaluate(`(() => { const b=[...document.querySelectorAll('#modalActions button')].find(x=>x.textContent.includes('取消')); if(b)b.click(); })()`);
    await sleep(200);

    // 9. 备份导出按钮与白名单
    ck.ok(await cdp.evaluate(`!!document.querySelector('#exportBackupBtn') && !!document.querySelector('#importBackupBtn')`), '备份导出/导入入口齐全');
    const keys = APP.match(/const BACKUP_KEYS = \[([\s\S]*?)\];/);
    const keyList = keys ? (keys[1].match(/mf_[a-z_]+/g) || []) : [];
    ck.ok(keyList.includes('mf_dl_config') && keyList.includes('mf_linked_lyrics') && keyList.includes('mf_play_error'), 'BACKUP_KEYS 覆盖新偏好', String(keyList.length));

    // 10. 桌面端对齐项：表格列显隐 / 搜索历史上限
    const opts = await cdp.evaluate(`[...document.querySelectorAll('#setHistoryMax option')].map(x=>x.value).join(',')`);
    ck.ok(opts === '15,30,50,100,200', '搜索历史上限选项对齐桌面端', opts);
    await cdp.evaluate(`(() => { const s=document.querySelector('#setHistoryMax'); s.value='15'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_history_max')||'null')`)) === 15, '搜索历史上限写入持久化');
    const hideBtns = await cdp.evaluate(`[...document.querySelectorAll('#setHiddenCols .col-chip')].map(c=>c.dataset.col).join(',')`);
    ck.ok(hideBtns === 'duration,platform', '时长/音源列隐藏多选组齐全', hideBtns);
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').click()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_hidden_cols')||'[]')`)).includes('duration'), '隐藏列写入持久化');

    // 11. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
