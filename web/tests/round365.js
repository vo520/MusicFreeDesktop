/* 第365轮：桌面端评论语义对照（源码级） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第365轮 桌面端评论对照');
  const base = path.join(__dirname, '..', '..', 'MusicFreeDesktop', 'src', 'renderer', 'components', 'Panel', 'templates', 'MusicComment');
  const idx = path.join(base, 'index.tsx');
  if (!fs.existsSync(idx)) {
    ck.ok(true, '桌面端源码不在，跳过对照');
    process.exit(ck.report() ? 0 : 1);
  }
  const d = fs.readFileSync(idx, 'utf8');
  // 桌面端评论绑定 musicItem prop → 切歌自动跟随
  ck.ok(/musicItem\?: IMusic\.IMusicItem/.test(d), '绑定 musicItem prop');
  ck.ok(/useComment\(musicItem\)/.test(d), 'useComment 接收 musicItem');
  // useComment 内部也要跟随 musicItem 变化重新请求
  const uc = fs.readFileSync(path.join(base, 'useComment.ts'), 'utf8');
  ck.ok(/musicItem/.test(uc), 'useComment 依赖 musicItem');
  ck.ok(/useEffect/.test(uc), 'useComment 有副作用重新请求');
  ck.ok(/PluginManager/.test(uc), 'useComment 直接用 PluginManager 取数据');
  // 桌面端用 BottomLoadingState 三态
  ck.ok(/BottomLoadingState/.test(d), '用 BottomLoadingState');
  ck.ok(/reqState/.test(d), '有请求状态');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
