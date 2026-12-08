# 自维护插件

这里放**本仓库自己维护**的 MusicFree 音源插件。

## 为什么单独放这里

MusicFree 的插件目录（macOS 默认
`~/Library/Application Support/MusicFree/musicfree-plugins/`）由桌面端管理，
装进去的插件**没有版本管理** —— 重装、被桌面端覆盖后就丢了改动。

所以：改插件时先改本目录的副本，改完再复制到插件目录。
本目录是「改动的事实来源」，插件目录是「运行副本」。

## 目录

| 文件 | 平台 | 说明 |
|---|---|---|
| `open-bilibili.js` | Z·哔哩哔哩 | B 站视频/UP主/分P/榜单/收藏夹导入/歌词/评论。走自建网关 `ws.suol.cc`，播放为服务器转码的 m4s 音频流 |
| `open-audius.js` | Audius | 官方公开 REST API，无需 key/登录 |
| `open-internetarchive.js` | Internet Archive | 公开音频直链 |

## 安装 / 更新

```bash
PLUGIN_DIR="$HOME/Library/Application Support/MusicFree/musicfree-plugins"
cp web/plugins/open-bilibili.js "$PLUGIN_DIR/"
```

插件目录被服务端监听（`fs.watch`）→ 复制过去后**自动热重载**，无需重启服务。

## 改动注意事项

- 插件运行在 `Function(...)` 沙箱里，只注入了这些模块：
  `cheerio` / `crypto-js` / `axios` / `dayjs` / `big-integer` / `qs` / `he` / `webdav`。
  **用不了 `setTimeout` 之类的全局计时器之外的东西**（`setTimeout` 本身可用，
  但插件里优先用不依赖它的写法）。
- 沙箱里没有 `window`/`document`，插件只能跑在 Node 侧。
- 插件里 `require` 到的模块来自宿主注入 —— 不要自己 `require` 第三方包。
- 改完先 `node --check <file>`，再复制到插件目录。
- 服务端的 `DISABLED_PLUGINS` 黑名单里没有本插件，但该名单是按**平台名**匹配的
  （`Z·哔哩哔哩`），改名会绕过黑名单 —— 别乱改 `platform` 字段。
