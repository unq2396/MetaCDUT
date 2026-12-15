# MetaCDUT V2

普通版和赛博版共用 app.js、controls.js 和 scene.js。校园点位在 public/places.json，校界在 public/boundary.json，两者均使用 GCJ-02。发布前同步更新这两个文件。

## 本地

在 metacdut-v2 目录执行以下命令。使用 Node.js 22.12+ 和 Python 3.10+。

```sh
npm ci
npm run build
node --test worker.test.mjs
python server.py
```

普通版入口为 http://127.0.0.1:8765/ ，赛博版为 http://127.0.0.1:8765/cyber/ 。Windows 可运行 start.bat 映射 USB 调试手机端口。手机定位需要 HTTPS 或通过 adb reverse 连接本机地址。局域网 HTTP 仅供浏览。设置 CDUT_WIFI 为空字符串可关闭局域网监听。

将以下文件放入已忽略的 private 目录，使用 UTF-8 纯文本。禁止将服务密钥或安全密钥写入 public、提交记录或构建日志。

| 本地文件 | Pages 加密变量 | 用途 |
| --- | --- | --- |
| service.key | AMAP_SERVICE_KEY | 高德 Web 服务 |
| js.key | AMAP_JS_KEY | Web 端 JS API，浏览器可见，配置域名白名单 |
| js.secret | AMAP_JS_SECRET | JS API 安全密钥，服务端代理 |

## 资源和上线

模型和影像从私有 R2 桶通过 MODELS 绑定读取。将 v2/ 下的 tiles 和 dom 目录复制到本地 public 下即可离线读取模型。每个索引分块使用 -base.bin、-1-r2.bin 和 -2-r2.bin。更新同名对象后应刷新对应缓存。

执行 npm run pages 生成 dist，只包含赛博版和 Pages 高级模式的 _worker.js。只发布该目录。不要直接发布仓库根目录或 public。预览和生产环境分别配置绑定及上述变量。校验预览站首页、底图切换、手机定位、校园搜索和步行路线后再部署至生产分支。需要回滚时在 Cloudflare Pages 的部署历史中恢复上一个成功的生产版本。
