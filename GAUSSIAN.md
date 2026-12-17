# 双模型预览与部署

保留 V2 的 public/tiles、public/dom 和 private 高德配置。执行 npm ci 和 npm run build 后，在本目录按顺序运行以下命令。第一个参数是含 tiles.json 的 model-gs-sog-tile 目录。

```powershell
python tools/pack_gaussian.py "<SOG目录>"
python -m pip install numpy pillow
python tools/clean_gongtong.py
python tools/mobile_lods.py
.\start_gaussian.bat
```

浏览 http://127.0.0.1:8766/ 或 http://127.0.0.1:8766/cyber/ 。启动脚本默认使用仓库根目录的 private 目录，可用 CDUT_PRIVATE 指定其他路径。

高斯资产位于 public/gaussian，未包含在 Pages 构建中。发布时先把 index.json 中各级引用的 SOG 文件按原名上传到 MODELS 绑定桶的 v2/gaussian/ 下，核对文件校验值后再上传 index.json。Pages Worker 通过 /gaussian/ 读取。没有原始素材时可以从该前缀同步到本地预览。

第一次进入高斯模式显示进度。返回网格后释放渲染资源，页面保留压缩的基础层和近期细节文件，细节缓存上限为手机 16 MiB、桌面 48 MiB。再次进入时重新解码并排序，准备好后直接渐变。

右侧立方体按钮按需加载 Spark 和高斯数据。相机与导航共用，全校 54 个基础分块（桌面 LOD5，手机 LOD7）排序完成后统一过渡到纯高斯显示。网格保留用于拾取。桌面和触屏的绘制上限分别为 500 万和 100 万点。新旧档共用点数预算，采用 180 毫秒互补羽化。容量不足时经常驻高斯基础层 分两段过渡。

清理脚本仅适用于此批校园数据。它按原始模型的 Z 高度过滤 9、11、26 号分块中与地面断开的高空点，保留所有属性的对应关系。它写入独立的 -clean.sog 文件并最后切换索引。再次执行 pack_gaussian.py 可恢复原始分块索引。更换数据集时请使用新的输出目录，避免复用已有的本地打包文件。

手机使用由修复后 LOD5 派生的 LOD6（100 万点）和 LOD7（50 万点）。重新打包或清理基础数据后，请重新生成移动端两档。
