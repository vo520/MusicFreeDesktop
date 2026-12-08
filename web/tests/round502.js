/* round502: 输入法组合态下 Enter 误触发副作用（歌词来源搜索 / 新建歌单） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';
const APP = path.join(__dirname, '..', 'public', 'app.js');

(async () => {
  const src = fs.readFileSync(APP, 'utf8');
  const ck = new Checks('round502 IME composition guard');

  // 静态对照：搜索框已有守卫，另两处必须同样具备（keyCode 229 兜底）
  const searchGuard = /searchInput"\)\.onkeydown[\s\S]{0,220}isComposing/.test(src);
  const lyricGuard = /lyricLinkInput"\)\.addEventListener\("keydown"[\s\S]{0,120}isComposing/.test(src);
  const pickerGuard = /pickerNewName"\)\.onkeydown[\s\S]{0,120}isComposing/.test(src);
  ck.ok(searchGuard === true, '搜索框已有输入法守卫（对照）');
  ck.ok(lyricGuard === true, '歌词来源输入框有输入法守卫');
  ck.ok(pickerGuard === true, '新建歌单输入框有输入法守卫');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);

  const probe = await cdp.evaluate(`(() => {
    const out = {};
    const fire = (el, init) => el.dispatchEvent(new KeyboardEvent('keydown',
      Object.assign({ key: 'Enter', bubbles: true }, init)));
    const counts = { lyric: 0, sheet: 0, search: 0 };
    window.__imeCounts = counts;
    // 用计数桩替换全局函数：两处 keydown 闭包在事件发生时解析全局引用
    window.searchLyricSource = () => { counts.lyric++; };
    window.createAndAdd = () => { counts.sheet++; };
    window.doSearch = () => { counts.search++; };

    // 1) 歌词来源输入框
    openLyricLink({ id: 'ime-song', title: '输入法测试', platform: 'mock' });
    const li = document.querySelector('#lyricLinkInput');
    li.value = 'zhongwen';
    fire(li, { isComposing: true });
    out.lyricComposing = counts.lyric;
    fire(li, { keyCode: 229 });
    out.lyricKeyCode229 = counts.lyric;
    fire(li, {});
    out.lyricPlain = counts.lyric;
    closeLyricLink();

    // 2) 新建歌单输入框
    promptNewSheet();
    const pi = document.querySelector('#pickerNewName');
    pi.value = 'xin-ge-dan';
    fire(pi, { isComposing: true });
    out.sheetComposing = counts.sheet;
    fire(pi, { keyCode: 229 });
    out.sheetKeyCode229 = counts.sheet;
    fire(pi, {});
    out.sheetPlain = counts.sheet;
    closePicker();

    // 3) 搜索框对照（已修路径，不应回归）
    const si = document.querySelector('#searchInput');
    si.value = 'yin-putu-fa';
    fire(si, { isComposing: true });
    out.searchComposing = counts.search;
    fire(si, {});
    out.searchPlain = counts.search;
    return out;
  })()`);

  ck.ok(probe.lyricComposing === 0, `歌词搜索：组合态 Enter 不触发（${probe.lyricComposing}）`);
  ck.ok(probe.lyricKeyCode229 === 0, `歌词搜索：keyCode 229 不触发（${probe.lyricKeyCode229}）`);
  ck.ok(probe.lyricPlain === 1, `歌词搜索：普通 Enter 仍触发（${probe.lyricPlain}）`);
  ck.ok(probe.sheetComposing === 0, `新建歌单：组合态 Enter 不触发（${probe.sheetComposing}）`);
  ck.ok(probe.sheetKeyCode229 === 0, `新建歌单：keyCode 229 不触发（${probe.sheetKeyCode229}）`);
  ck.ok(probe.sheetPlain === 1, `新建歌单：普通 Enter 仍触发（${probe.sheetPlain}）`);
  ck.ok(probe.searchComposing === 0, `搜索框对照：组合态 Enter 不触发（${probe.searchComposing}）`);
  ck.ok(probe.searchPlain === 1, `搜索框对照：普通 Enter 仍触发（${probe.searchPlain}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
