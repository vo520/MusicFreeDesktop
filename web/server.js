/**
 * MusicFree Web - 后端服务
 * 复用 MusicFreeDesktop 的插件目录与依赖，把插件能力暴露为 HTTP API
 */
// 插件的后台请求失败不应导致服务崩溃
process.on("unhandledRejection", (e) => {
  console.warn("忽略未捕获的插件请求异常:", e?.message || e);
});

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const http = require("http");
const https = require("https");
const os = require("os");

// 依赖优先取 Web 项目自身 node_modules；本地开发时可回退到相邻的 MusicFreeDesktop
function loadModule(name) {
  try {
    return require(name);
  } catch (e) {
    // 兼容两种本地布局：web/ 位于仓库内，或 Web 项目与 MusicFreeDesktop 同级
    for (const base of [
      path.resolve(__dirname, "..", "node_modules"),
      path.resolve(__dirname, "..", "MusicFreeDesktop", "node_modules"),
    ]) {
      try {
        return require(path.join(base, name));
      } catch (e2) {
        // 继续尝试下一个位置
      }
    }
    throw new Error(`缺少依赖 ${name}，请先在项目目录执行 npm install`);
  }
}

const express = loadModule("express");
const axiosModule = loadModule("axios");
const axios = axiosModule.default || axiosModule;
// 插件会共享并可能修改 axios 实例；代理使用独立实例隔离
const proxyHttp = axios.create();
const cheerio = loadModule("cheerio");
const CryptoJS = loadModule("crypto-js");
const dayjs = loadModule("dayjs");
const bigInt = loadModule("big-integer");
const qs = loadModule("qs");
const he = loadModule("he");
let webdav = null;
try {
  webdav = loadModule("webdav");
} catch (e) {
  console.warn("webdav 模块不可用（WebDAV 音源将失效）");
}

// 插件目录：环境变量 > macOS 桌面版目录；其他平台请显式设置 MUSICFREE_PLUGIN_DIR
const PLUGIN_DIR =
  process.env.MUSICFREE_PLUGIN_DIR ||
  path.join(process.env.HOME || "", "Library/Application Support/MusicFree/musicfree-plugins");
const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || "0.0.0.0";

// 插件可用的模块白名单（对齐 MusicFree 主进程的 _require）
const packages = {
  cheerio,
  "crypto-js": CryptoJS,
  axios,
  dayjs,
  "big-integer": bigInt,
  qs,
  he,
  webdav,
};
if (!webdav) delete packages.webdav;
const _require = (name) => {
  const pkg = packages[name];
  if (!pkg) return null;
  return pkg;
};

// 简易 plugin storage（落盘到当前项目）
const storageFile = path.join(__dirname, "data", "plugin-storage.json");
let storageCache = null;
function loadStorage() {
  if (storageCache) return storageCache;
  try {
    storageCache = JSON.parse(fs.readFileSync(storageFile, "utf8"));
  } catch {
    storageCache = {};
  }
  return storageCache;
}
const pluginStorage = {
  getItem: async (key) => loadStorage()[key],
  setItem: async (key, value) => {
    const s = loadStorage();
    s[key] = typeof value === "string" ? value : JSON.stringify(value);
    fs.mkdirSync(path.dirname(storageFile), { recursive: true });
    fs.writeFileSync(storageFile, JSON.stringify(s));
  },
  removeItem: async (key) => {
    const s = loadStorage();
    delete s[key];
    fs.writeFileSync(storageFile, JSON.stringify(s));
  },
};
packages["musicfree/storage"] = pluginStorage;

/** 加载单个插件，结构与 MusicFree 主进程一致 */
function loadPlugin(code, filePath) {
  const mod = { exports: {} };
  const env = {
    getUserVariables: () => ({}),
    os: process.platform,
    appVersion: "0.0.8",
    lang: "zh-CN",
  };
  const proc = {
    platform: process.platform,
    version: "0.0.8",
    env,
    ensurePluginInitialized: Promise.resolve(),
  };
  try {
    const factory = Function(
      "'use strict'; return function(require, __musicfree_require, module, exports, console, env, process) {\n" +
        code +
        "\n}",
    )();
    factory(_require, _require, mod, mod.exports, console, env, proc);
    const instance = mod.exports.default || mod.exports;
    if (!instance || !instance.platform) throw new Error("缺少 platform");
    return { instance, filePath, name: instance.platform, hash: crypto.createHash("sha256").update(code).digest("hex") };
  } catch (e) {
    console.error("插件加载失败:", filePath, e.message);
    return null;
  }
}

let plugins = [];
function loadAllPlugins() {
  plugins = [];
  if (!fs.existsSync(PLUGIN_DIR)) return;
  for (const name of fs.readdirSync(PLUGIN_DIR)) {
    if (!name.endsWith(".js")) continue;
    const filePath = path.join(PLUGIN_DIR, name);
    try {
      const code = fs.readFileSync(filePath, "utf8");
      const plugin = loadPlugin(code, filePath);
      if (plugin) plugins.push(plugin);
    } catch (e) {
      console.error("读取插件失败:", name, e.message);
    }
  }
  console.log(`已加载 ${plugins.length} 个插件:`, plugins.map((p) => p.name).join(", "));
}
loadAllPlugins();
// 插件文件变化时热重载
fs.watch(PLUGIN_DIR, () => {
  clearTimeout(loadAllPlugins._t);
  loadAllPlugins._t = setTimeout(loadAllPlugins, 500);
});

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const withTimeout = (promise, ms = 15000) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("超时")), ms)),
  ]);

/** 插件列表 */
app.get("/api/plugins", (req, res) => {
  res.json({
    plugins: plugins.map((p) => ({
      name: p.name,
      version: p.instance.version,
      hash: p.hash,
      methods: Object.keys(p.instance).filter((k) => typeof p.instance[k] === "function"),
    })),
  });
});

/** 搜索：并发调用所有支持 search 的插件 */
app.get("/api/search", async (req, res) => {
  const { keyword, platform, page = "1", type = "music" } = req.query;
  if (!keyword) return res.json({ data: [] });
  const allowed = platform ? String(platform).split(",").filter(Boolean) : null;
  const targets = allowed
    ? plugins.filter((p) => allowed.includes(p.name) && typeof p.instance.search === "function")
    : plugins.filter((p) => typeof p.instance.search === "function");

  const results = await Promise.all(
    targets.map(async (p) => {
      try {
        const r = await withTimeout(p.instance.search(keyword, Number(page), type));
        const data = Array.isArray(r?.data) ? r.data : [];
        // 归一化为播放器需要的字段
        return {
          platform: p.name,
          isEnd: r?.isEnd ?? true,
          data: data.map((item) => ({
            id: item.id,
            platform: p.name,
            title: item.title || item.name || "未知",
            artist: item.artist || "未知歌手",
            album: item.album || "",
            artwork: item.artwork || item.picUrl || "",
            duration: item.duration || 0,
            _songId: item._songId,
          })),
        };
      } catch (e) {
        return { platform: p.name, error: e.message, data: [] };
      }
    }),
  );
  res.json({ data: results.filter((r) => r.data.length || r.error) });
});

/** 获取播放地址 */
app.post("/api/url", async (req, res) => {
  const { platform, song, quality = "standard" } = req.body;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getMediaSource !== "function") {
    return res.status(404).json({ error: "插件不支持播放" });
  }
  try {
    const result = await withTimeout(plugin.instance.getMediaSource(song, quality));
    if (!result?.url) return res.status(404).json({ error: "未找到音源（可能需要 VIP 或已下架）" });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 获取歌词 */
app.post("/api/lyric", async (req, res) => {
  const { platform, song } = req.body;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getLyric !== "function") {
    return res.json({ lyric: "" });
  }
  try {
    const result = await withTimeout(plugin.instance.getLyric(song));
    let lyric = "";
    if (typeof result === "string") lyric = result;
    else if (result?.rawLrc) lyric = result.rawLrc;
    else if (result?.lyric) lyric = result.lyric;
    else if (result?.lrc) lyric = result.lrc;
    // 如果是 URL，抓取内容
    if (/^https?:\/\//.test(lyric)) {
      const text = await new Promise((resolve, reject) => {
        const mod = lyric.startsWith("https:") ? https : http;
        mod
          .get(lyric, { headers: { "User-Agent": "Mozilla/5.0" } }, (r) => {
            let buf = "";
            r.setEncoding("utf8");
            r.on("data", (c) => (buf += c));
            r.on("end", () => resolve(buf));
          })
          .on("error", reject);
      });
      lyric = text;
    }
    res.json({ lyric });
  } catch (e) {
    res.json({ lyric: "", error: e.message });
  }
});

/** 推荐歌单对象缓存：部分插件(好听轻音乐)把歌曲直接放在歌单.musicList 里 */
const sheetCache = new Map();
const sheetKey = (platform, id) => `${platform}::${id}`;

/** 推荐歌单分类标签（分组结构）*/
app.get("/api/recommend-tags", async (req, res) => {
  const { platform } = req.query;
  const targets = platform
    ? plugins.filter((p) => p.name === platform && typeof p.instance.getRecommendSheetTags === "function")
    : plugins.filter((p) => typeof p.instance.getRecommendSheetTags === "function");
  const results = await Promise.all(
    targets.map(async (p) => {
      try {
        const r = await withTimeout(p.instance.getRecommendSheetTags());
        // 插件返回 [{title, data:[{id,title}]}] 或 {data:[...]}
        let groups = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
        // 归一化：确保每组都有 data 数组
        groups = groups
          .filter((g) => g && (g.title || g.name))
          .map((g) => ({
            title: g.title || g.name || "推荐",
            data: (Array.isArray(g.data) ? g.data : []).map((t) => ({
              id: t.id,
              title: t.title || t.name || String(t.id),
            })),
          }))
          .filter((g) => g.data.length);
        return { platform: p.name, groups };
      } catch (e) {
        return { platform: p.name, error: e.message, groups: [] };
      }
    }),
  );
  res.json({ data: results.filter((r) => r.groups.length || r.error) });
});

/** 按标签获取推荐歌单 */
app.get("/api/recommend-sheets", async (req, res) => {
  const { platform, tag, page = "1" } = req.query;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getRecommendSheetsByTag !== "function") {
    return res.json({ data: [] });
  }
  let tagItem;
  try {
    tagItem = typeof tag === "string" ? JSON.parse(tag) : tag;
  } catch (e) {
    return res.json({ data: [], error: "tag 参数无效" });
  }
  try {
    const r = await withTimeout(plugin.instance.getRecommendSheetsByTag(tagItem, Number(page)));
    const data = Array.isArray(r)
      ? r
      : Array.isArray(r?.data)
        ? r.data
        : Array.isArray(r?.musicSheets)
          ? r.musicSheets
          : [];
    res.json({
      isEnd: r?.isEnd ?? true,
      data: data.map((item) => {
        // 缓存完整对象，供 /api/sheet 取回（含 musicList 等插件特有字段）
        if (item.id !== undefined) sheetCache.set(sheetKey(platform, item.id), item);
        const embedded = Array.isArray(item.musicList)
          ? item.musicList
          : Array.isArray(item.data)
            ? item.data
            : [];
        return {
          id: item.id,
          platform,
          title: item.title || item.name || "未知歌单",
          artwork: item.artwork || item.picUrl || "",
          description: item.description || "",
          songCount: embedded.length || undefined,
        };
      }),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 榜单列表 */
app.get("/api/toplists", async (req, res) => {
  const { platform } = req.query;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getTopLists !== "function") {
    return res.json({ data: [] });
  }
  try {
    const data = await withTimeout(plugin.instance.getTopLists());
    res.json({ data: data || [] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 榜单详情 */
app.get("/api/toplist", async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getTopListDetail !== "function") {
    return res.json({ data: [] });
  }
  try {
    const r = await withTimeout(plugin.instance.getTopListDetail(JSON.parse(id), Number(page)));
    // 不同插件返回字段不一：musicList / data / list
    const data = Array.isArray(r?.musicList)
      ? r.musicList
      : Array.isArray(r?.data)
        ? r.data
        : Array.isArray(r?.list)
          ? r.list
          : [];
    res.json({
      data: data.map((item) => ({
        id: item.id,
        platform,
        title: item.title || item.name || "未知",
        artist: item.artist || "未知歌手",
        album: item.album || "",
        artwork: item.artwork || "",
        duration: item.duration || 0,
        _songId: item._songId,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 榜单详情字段解析（各插件 musicList/data/list 不一） */
function extractSongs(r) {
  return Array.isArray(r?.musicList)
    ? r.musicList
    : Array.isArray(r?.data)
      ? r.data
      : Array.isArray(r?.list)
        ? r.list
        : [];
}

/** 榜单可用性探测缓存（5 分钟），避免前端点到失效榜单 */
const topListProbe = new Map();
function probeTopList(platform, sheet) {
  const key = `${platform}::${sheet.id}`;
  const cached = topListProbe.get(key);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return Promise.resolve(cached);
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getTopListDetail !== "function") {
    return Promise.resolve({ available: false, songCount: 0, ts: Date.now() });
  }
  return withTimeout(plugin.instance.getTopListDetail(sheet, 1), 8000)
    .then((r) => {
      const songs = extractSongs(r);
      const val = { available: songs.length > 0, songCount: songs.length, ts: Date.now() };
      topListProbe.set(key, val);
      return val;
    })
    .catch(() => {
      const val = { available: false, songCount: 0, ts: Date.now() };
      topListProbe.set(key, val);
      return val;
    });
}

/** 榜单聚合广场：一次返回所有音源的榜单分组（含可用性探测） */
app.get("/api/all-toplists", async (req, res) => {
  const results = await Promise.all(
    plugins
      .filter((p) => typeof p.instance.getTopLists === "function")
      .map(async (p) => {
        try {
          const raw = await withTimeout(p.instance.getTopLists());
          const rawGroups = Array.isArray(raw) ? raw : [];
          // 并发探测全部榜单可用性，避免串行累积超时
          const groups = await Promise.all(
            rawGroups.map(async (g) => {
              const rawSheets = (Array.isArray(g?.musicSheets) ? g.musicSheets : Array.isArray(g?.data) ? g.data : [])
                .filter((s) => s && (s.id !== undefined || s._topId !== undefined));
              const sheets = await Promise.all(
                rawSheets.map(async (s) => {
                  const probe = await probeTopList(p.name, s);
                  return {
                    id: s.id,
                    title: s.title || s.name || "榜单",
                    description: s.description || "",
                    _topId: s._topId,
                    available: probe.available,
                    songCount: probe.songCount,
                  };
                }),
              );
              return { title: g.title || g.name || "榜单", sheets };
            }),
          );
          const validGroups = groups.filter((g) => g.sheets.length);
          if (!validGroups.length) return null;
          const total = validGroups.reduce((n, g) => n + g.sheets.length, 0);
          const usable = validGroups.reduce((n, g) => n + g.sheets.filter((s) => s.available).length, 0);
          return { platform: p.name, groups: validGroups, total, usable };
        } catch (e) {
          return null;
        }
      }),
  );
  res.json({ data: results.filter(Boolean) });
});

/** 从 query 还原歌单对象：优先用前端传来的完整 sheet JSON，否则退回 {id, platform} */
function sheetItemFromQuery(query) {
  const cached = sheetCache.get(sheetKey(query.platform, query.id));
  const base = cached ? { ...cached } : { id: query.id, platform: query.platform };
  if (query.sheet) {
    try {
      const item = JSON.parse(query.sheet);
      if (item && typeof item === "object") {
        return { ...base, ...item, platform: item.platform || query.platform };
      }
    } catch (e) { /* 解析失败则回退 */ }
  }
  return base;
}

/** 歌单详情 */
app.get("/api/sheet", async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getMusicSheetInfo !== "function") {
    return res.json({ data: [] });
  }
  try {
    const r = await withTimeout(
      plugin.instance.getMusicSheetInfo(sheetItemFromQuery(req.query), Number(page)),
    );
    const data = Array.isArray(r?.musicList)
      ? r.musicList
      : Array.isArray(r?.data)
        ? r.data
        : Array.isArray(r?.list)
          ? r.list
          : [];
    res.json({
      data: data.map((item) => ({
        id: item.id,
        platform,
        title: item.title || item.name || "未知",
        artist: item.artist || "未知歌手",
        album: item.album || "",
        artwork: item.artwork || "",
        duration: item.duration || 0,
        _songId: item._songId,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 最新歌曲：聚合各音源的"新歌/最新/飙升"榜单 */
const normalizeSong = (item, platform) => ({
  id: item.id,
  platform,
  title: item.title || item.name || "未知",
  artist: item.artist || "未知歌手",
  album: item.album || "",
  artwork: item.artwork || item.picUrl || "",
  duration: item.duration || 0,
  _songId: item._songId,
});
app.get("/api/latest", async (req, res) => {
  const results = await Promise.all(
    plugins
      .filter((p) => typeof p.instance.getTopLists === "function" && typeof p.instance.getTopListDetail === "function")
      .map(async (p) => {
        try {
          const groups = await withTimeout(p.instance.getTopLists());
          const flat = (Array.isArray(groups) ? groups : []).flatMap((g) =>
            Array.isArray(g?.musicSheets) ? g.musicSheets : Array.isArray(g?.data) ? g.data : [],
          );
          // 挑选"新歌/最新/新曲/飙升/趋势"类榜单
          const target = flat.find((t) => /新歌|最新|新曲|飙升|趋势/.test(t.title || t.name || ""));
          if (!target) return null;
          const r = await withTimeout(p.instance.getTopListDetail(target, 1));
          const songs = Array.isArray(r?.musicList)
            ? r.musicList
            : Array.isArray(r?.data)
              ? r.data
              : [];
          if (!songs.length) return null;
          return {
            platform: p.name,
            listTitle: target.title || target.name || "最新歌曲",
            data: songs.slice(0, 30).map((s) => normalizeSong(s, p.name)),
          };
        } catch (e) {
          return null;
        }
      }),
  );
  res.json({ data: results.filter(Boolean) });
});

/** 音频/图片代理：解决跨域 + 防盗链 */
app.get("/api/proxy", async (req, res) => {
  // 从原始 query string 解析，避免 express 把 URL 签名里的 + 解码成空格
  const raw = req.originalUrl.split("?")[1] || "";
  const getParam = (key) => {
    const m = raw.match(new RegExp("(?:^|&)" + key + "=([^&]*)"));
    return m ? decodeURIComponent(m[1]) : undefined;
  };
  const target = getParam("url");
  if (!target || !/^https?:\/\//.test(target)) {
    return res.status(400).send("invalid url");
  }
  console.log("[proxy] target:", target);
  try {
    const headers = {
      Referer: getParam("referer") || "https://music.163.com/",
      "User-Agent":
        getParam("ua") ||
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
    };
    if (req.headers.range) headers.Range = req.headers.range;
    // 用原生 http/https，避免插件对 axios 全局实例的污染
    const doRequest = (url, redirects = 5) =>
      new Promise((resolve, reject) => {
        const mod = url.startsWith("https:") ? https : http;
        const req = mod.get(url, { headers }, (r) => {
          if (
            r.statusCode >= 300 && r.statusCode < 400 &&
            r.headers.location && redirects > 0
          ) {
            r.resume();
            resolve(doRequest(new URL(r.headers.location, url).href, redirects - 1));
            return;
          }
          resolve(r);
        });
        req.setTimeout(30000, () => req.destroy(new Error("请求超时")));
        req.on("error", reject);
      });
    const response = await doRequest(target);
    res.status(response.statusCode);
    for (const key of ["content-type", "content-length", "accept-ranges", "content-range"]) {
      if (response.headers[key]) res.setHeader(key, response.headers[key]);
    }
    response.pipe(res);
  } catch (e) {
    console.error("[proxy] 失败:", e.message, "status:", e.response?.status, "url:", target);
    res.status(502).send(e.message);
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, HOST, () => {
  console.log(`MusicFree Web 已启动:`);
  console.log(`  本机: http://localhost:${PORT}`);
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === "IPv4" && !info.internal) addresses.push(info.address);
    }
  }
  for (const address of addresses) {
    console.log(`  局域网: http://${address}:${PORT}`);
  }
});
