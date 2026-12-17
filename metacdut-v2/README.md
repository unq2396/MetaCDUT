# MetaCDUT V2

MetaCDUT 是成都理工大学的在线三维校园地图。可以在浏览器里逛校园、查找地点，并在二维地图和三维场景中查看步行路线。

**在线体验：[metacdut.com](https://metacdut.com/)** · 本文对应 `V2` 分支的 `metacdut-v2/`，旧版保留在 `main`。

## 地图怎么用

- **逛校园**：电脑上左键拖动旋转、中键拖动平移、滚轮缩放；手机上单指拖动旋转、双指缩放。点「全校视角」可以回到总览。
- **找地点**：可以搜索校园点位或直接在二维地图上选点。也可以在三维场景中双击，手机上则长按选点。
- **规划步行路线**：选择校内起点和终点，或授权定位后用「我的位置」作为起点。生成路线后可以先「模拟步行」，再按需开启「实时导航」。定位不可用时仍可手动选点。
- **切换底图**：二维小地图支持航拍影像和高德矢量底图切换。校园道路和定位有时会有偏差，实际通行以现场为准。

## V2 如何加载模型

旧版需要先下载并解析整个 `model.glb`，然后才能把模型加入场景。V2 将校园拆成多个分块，先显示低模和概览纹理，首屏出来后再按视野、距离和细节层级加载高清分块。离开细化范围时释放对应的高清资源，保留低模。

移动端关闭抗锯齿，渲染像素比上限为 `1.4`，前台分块加载最多并行两项。几何使用 Meshoptimizer 压缩，这些改动一起降低了首屏的加载压力。三维视图需要浏览器支持 WebGL 2；定位需要 HTTPS（或浏览器认可的本机回环地址）并获得用户授权。

## 本地开发

需要 **Node.js 22.12+** 和 **Python 3.10+**。从仓库根目录进入 V2 子目录：

```sh
cd metacdut-v2
npm ci
npm run build
python server.py
```

| 页面 | 本地地址 |
| --- | --- |
| 普通版 | <http://127.0.0.1:8765/> |
| 赛博版 | <http://127.0.0.1:8765/cyber/> |

修改前端源码后重新运行 `npm run build`。Windows 可以在构建后运行 `start.bat`，它会在找到 Android SDK 中的 `adb` 时尝试映射 `8765` 端口，便于连接 Android 真机调试。局域网 HTTP 可以用于浏览，但不要用它验证定位。`CDUT_WIFI` 可配置额外监听的局域网 IPv4 地址和子网（如 `192.168.1.20/24`）；设为空字符串可关闭该监听。

### 准备模型与影像

完整的模型和航拍瓦片不在 Git 中。自建时需要有权访问这套资源：从 R2 的 `v2/` 下同步 `tiles/`、`dom/` 和 `gaussian/` 到本地 `public/`。没有这些文件，可以构建页面，但无法完整显示校园模型和航拍底图。

| 本地路径 | 内容 |
| --- | --- |
| `public/tiles/index.json` | 分块索引 |
| `public/tiles/<id>-base.bin` | 低模分块 |
| `public/tiles/<id>-1-r2.bin`、`<id>-2-r2.bin` | 两级高清分块；编号 `24` 的高清文件使用 `24-1-r3.bin` 和 `24-2-r3.bin` |
| `public/dom/<z>/<x>/<y>.webp` | 航拍影像瓦片，服务端接受 13–20 级 |

### 配置高德服务

将下表对应的本地文件放在 `metacdut-v2/private/`，使用 UTF-8 纯文本。线上在 Cloudflare Pages 项目配置环境变量，不要把密钥写进 `public/`、Git 或构建日志。

| 本地文件 | Pages 环境变量 | 用途 |
| --- | --- | --- |
| `private/service.key` | `AMAP_SERVICE_KEY` | 服务端调用高德地点搜索和步行路径；本地也可用 `AMAP_KEY` 环境变量 |
| `private/js.key` | `AMAP_JS_KEY` | 高德 Web JS API Key，浏览器可见，应配置域名白名单 |
| `private/js.secret` | `AMAP_JS_SECRET` | 高德 JS API 安全密钥，仅供服务端代理使用 |

高德配置和三维资源相互独立。未配置高德时，可以在资源齐备的前提下浏览三维模型和航拍影像；高德矢量底图、在线地点搜索和步行规划则不可用。

## 源码导航

| 文件 | 职责 |
| --- | --- |
| [`app.js`](app.js) | 界面、二维地图、定位、地点搜索与导航 |
| [`scene.js`](scene.js)、[`controls.js`](controls.js) | Three.js 场景、相机、触控手势与三维选点 |
| [`tileQueue.mjs`](tileQueue.mjs) | 高清分块的下载、去重、预取与缓存 |
| [`public/places.json`](public/places.json)、[`public/boundary.json`](public/boundary.json) | 校园点位和校界，坐标均为 GCJ-02；修改时一并检查点位是否仍在校界内 |
| [`server.py`](server.py)、[`worker.mjs`](worker.mjs) | 本地服务与线上 Pages Worker |
| [`build.mjs`](build.mjs) | 生成部署用的 `dist/` |

## 测试与部署

在 `metacdut-v2/` 下运行：

```sh
node --test worker.test.mjs tileQueue.test.mjs
npm run pages
```

现有测试覆盖校内搜索筛选、步行接口的参数校验、缺少配置时的响应，以及分块预取优先级和请求去重。它们不替代浏览器和真机测试。

1. **构建**：只将生成的 `dist/` 发布到 Cloudflare Pages。产物以赛博版为根页面，包含高级模式的 `_worker.js`；不要发布仓库根目录或 `public/`。
2. **配置**：分别检查预览和生产环境的 R2 绑定 `MODELS` 及高德变量。Worker 从该桶读取 `v2/tiles/`、`v2/dom/` 和 `v2/gaussian/`。模型和航拍瓦片不打包进 `dist/`。高斯分块生成与发布见 [GAUSSIAN.md](GAUSSIAN.md)。
3. **验收**：在预览站检查首屏模型、缩放后的高清分块、底图切换、校园搜索和步行规划；用 iPhone Safari 和 Android 真机确认首屏、触控及 HTTPS 定位。
4. **更新和回滚**：更新同名模型资源后清理对应的 CDN 缓存；若浏览器仍显示旧的高清分块，再清理该站点缓存。页面部署可在 Cloudflare Pages 的部署历史中回滚；若同时覆盖了 R2 对象，需要单独恢复资源。

## 常见问题

- **页面开了，三维模型不显示**：先检查 `/tiles/index.json` 和可见区域的 `*-base.bin` 是否返回预期数据，而不是 404 或 HTML；自建环境检查本地资源目录或 R2 绑定。iOS 上再用 Safari Web Inspector 查看 WebGL 及纹理相关报错。
- **能看低模，但拉近还是模糊**：检查对应高清分块的网络请求，特别是 `24` 号分块的 `-r3.bin` 文件。
- **定位按钮不起作用**：检查是否通过 HTTPS 或本机回环访问、浏览器是否授权定位；也可手动选择校内起点。
- **航拍正常，切换高德却失败**：检查 `/amap-web.json`、Web Key 的域名白名单和安全密钥；若问题出在在线搜索或步行路线，单独检查服务端 Key。
