# 本地双模型预览

保留 V2 的 public/tiles、public/dom 和 private 高德配置。执行 npm ci 和 npm run build 后，在本目录按顺序运行以下命令。第一个参数是含 tiles.json 的 model-gs-sog-tile 目录。

```powershell
python tools/pack_gaussian.py "<SOG目录>"
python -m pip install numpy pillow
python tools/clean_gongtong.py
.\start_gaussian.bat
```

浏览 http://127.0.0.1:8766/ 或 http://127.0.0.1:8766/cyber/ 。启动脚本默认使用主工作树的 private 目录，可用 CDUT_PRIVATE 指定其他路径。高斯资产仅在本地 public/gaussian，未包含在 Pages 构建中。

右侧立方体按钮按需加载 Spark 和高斯数据。相机与导航共用，网格负责拾取和未覆盖分区的显示。桌面和触屏分别以 260 万和 110 万点作为选取目标，切换时新旧数据可能短暂共存。

清理脚本仅适用于此批校园数据。它按原始模型的 Z 高度过滤 9、11、26 号分块中与地面断开的高空点，保留所有属性的对应关系。它写入独立的 -clean.sog 文件并最后切换索引。再次执行 pack_gaussian.py 可恢复原始分块索引。更换数据集时请使用新的输出目录，避免复用已有的本地打包文件。
