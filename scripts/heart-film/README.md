# 心脏为什么能持续跳动？

成片按 24 帧每秒渲染，共 4,933 帧。图谱直接播放 `public/lessons/heart-automaticity.mp4`，普通开发和离线构建都无需重新渲染。桌面和手机使用同一份[章节目录](../../src/heart-chapters.json)。

## 画面与旁白

- 心脏剖面来自项目的[心脏标本](../../public/models/ATTRIBUTION.md#detailed-3d-heart-lessons)。`macro.js` 沿用原有材质、瓣膜动画与心动周期。传导路径投影是简化的教学标记。
- `cells.js`、`membrane.js`、`sarcomere.js` 和 `energy.js` 分别构建起搏细胞与工作心肌、离子转运、肌节和线粒体模型。`micro.js` 让放大窗从组织展开，依次观察膜电位、离子流和肌丝滑动。教学依据见[使用指南](../../docs/guide.md#心脏为什么能持续跳动)。
- `lines.json` 保存逐镜头文稿，沿用视频系列的普通话合成声线 Yunyang。旁白单独录制，无配乐。`timeline.json` 包含画面帧区间与字幕时间。音频来自已随图谱发布的 MP4 中的独立音轨。

## 分子结构来源

`surfaces.py` 从 RCSB PDB 取得坐标，用平滑密度场提取展示表面，再烘焙凹部阴影。数据文件和渲染网格只保存在本地工作目录。图谱播放无需下载模型或访问外部服务。

| 结构 | 画面中的用途 |
| --- | --- |
| [6GYN · HCN4](https://www.rcsb.org/structure/6GYN) | 起搏电流，展示正电荷净内流 |
| [8HLP · CaV1.2](https://www.rcsb.org/structure/8HLP) | 以一种 L 型通道为例，展示钙内流 |
| [6KN8 · 钙结合态心肌细肌丝](https://www.rcsb.org/structure/6KN8) | 肌动蛋白、原肌球蛋白、肌钙蛋白 |
| [8EFH · 心肌肌动蛋白与肌球蛋白复合物](https://www.rcsb.org/structure/8EFH) | 沿肌动蛋白对齐肌球蛋白头部，示意结合位置 |

采用静态实验结构作形态参考。通道透视、离子轨迹、细丝转动和马达头摆动为教学动画。心肌细胞由程序建模，组织和分子均按教学需要着色和分段慢放。影片无法用于定量测量。

## 重现渲染

在仓库根目录安装 npm 依赖，并准备支持 WebGL 2 的 Chrome 及带 libx264 编码器的 FFmpeg。另需 Python 3 环境中的 NumPy、SciPy 和 scikit-image。先重建表面和输出样帧，最后一条命令会重新生成影片和封面，覆盖 `public/lessons/` 下的原有版本。

```sh
python3 scripts/heart-film/surfaces.py
node scripts/heart-film/render.mjs proof 2 23 47 67 85 113 125 134 142 156 192
sh scripts/heart-film/export.sh
```

样帧和中间片段保存在 `work/beat/`，1080p 母版内含六个章节，保存到 `output/heart-automaticity/`。全新检出时会从内嵌版影片提取旁白。已有 `work/beat/voice.wav` 时优先使用该文件。

重新配音时，可把与文稿相符的逐段 MP3 和同名 SRT 按零起始编号放入 `work/beat/vo/`，运行 `python3 scripts/heart-film/timeline.py` 更新旁白、字幕、分镜与章节时间。动画中有与原稿时刻对应的镜头调度，改变时长后应同步调整再渲染。
