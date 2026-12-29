# 脉镜 3D · AcuLayers

**在同一个 3D 人体上对照中医经络与西医解剖。** 从体表穴位切换到骨骼和内脏，观察心脏搏动、肺部呼吸，再沿血管追踪到微循环。可在浏览器中运行，也能打包成单个 HTML 文件用于离线教学。

AcuLayers is an interactive 3D atlas for exploring traditional Chinese meridians and acupoints alongside human anatomy and blood flow.

[快速开始](#快速开始) · [课堂示例](#课堂示例) · [完整手册](docs/guide.md) · [参与开发](#参与开发) · [资料与许可](#资料与许可) · [GPL-2.0-only](LICENSE)

![脉镜 3D 中的手太阴肺经教学视图，金色虚线标记传统循行，青色线标记体表主干，右侧可切换到肺部解剖](docs/images/lung-meridian.jpg)

*手太阴肺经的「体内循行」视图。金色虚线按传统文献标示区域和顺序，青色线标示体表主干。点击右侧「肺部解剖」可在同一人体上观察双肺。*

## 快速开始

准备 Node.js 22.14 或兼容版本，以及支持 WebGL 2 的浏览器。模型和穴位数据已随仓库提供。在项目根目录安装依赖并启动开发服务器。

```sh
npm ci
npm run dev -- --port 5186
```

打开终端显示的地址。使用上面的端口时，可以直接访问 `http://127.0.0.1:5186/#body/meridians/LU1/course` 复现上图。

**离线教学**　运行 `npm run build`，将根目录生成的 `人体图谱.html`（约 312 MiB）复制到授课电脑，双击打开即可。这个文件按需生成，源码仓库中不包含它。查看外部文献仍需联网。

**网站部署**　同一次构建会生成 `dist/`，可将该目录完整部署到静态服务器。在本机运行 `npm run preview` 可预览构建结果。

## 课堂示例

点击顶栏「教学」进入十个三维场景。可以在「取穴」中打开当前穴位的局部剖面，或在「男女同步对照」中旋转骨盆并切换内脏。按 `/` 搜索穴位、经络、传统主治、解剖结构和教学场景。点击分享图标复制当前教学链接，离线文件可通过场景码交换视图。

| 从哪里开始 | 在模型上怎么操作 | 地址末尾 |
| --- | --- | --- |
| 从肺经到肺循环 | 在手太阴肺经的「体内循行」中点「肺部解剖」，再点「查看供血」。打开「毛细血管」，进入肺部特写观察肺泡网和气体交换。 | `#body/meridians/LU1/course` |
| 从体表找列缺 | 选择列缺，打开「参照」查看前臂标尺。关闭「铜人」，在「图层」中调低皮肤和肌肉的不透明度，对照腕骨观察。 | `#body/meridians/LU7/scale-1/bronze` |
| 从曲泉看多处区域 | 打开「主治」，先看默认高亮的全部区域。切换女性模型，只勾选子宫和膀胱，旋转观察两者的相对位置。 | `#body/meridians/LR8/indication-all` |
| 从器官反查穴位 | 在器官目录选中胃，点击「关联穴位」，按经脉筛选对应的传统主治条目。 | `#body/stomach` |

| 肺部供血与肺泡毛细血管网 | 曲泉的传统主治区域对照 |
| --- | --- |
| ![双肺、肺血管和肺泡网预览，右侧分段显示流入、换气和回流](docs/images/lung-circulation.jpg) | ![男性模型同时突出腹部、盆腔区、膀胱与膝关节，右侧可逐项勾选](docs/images/ququan.jpg) |

**教学范围**　经络循行按传统文献绘制。主治与器官之间的关联用于查阅和空间对照，不代表解剖通路、病因或疗效。模型、标尺和针灸动画仅供学习，不能用于临床定位、施术或诊疗。

## 图谱收录了什么

- **人体解剖**　男女两套模型共收录 32 个器官和结构条目，可调节皮肤、肌肉、骨骼、内脏、血管等图层。选中器官可淡化周围组织，单独观察时可旋转、放大和查看剖面。
- **逐骨识别**　选中「骨骼」，点选骨头或在骨名目录中按部位查找。按成人常规收录 206 个骨名，区分左右、椎骨节段和肋骨序号，含 6 块听小骨的教学示意。
- **经络与穴位**　「人体解剖」默认在器官上叠加十四经和经外奇穴。点击「器官目录」旁的「经络」可进入经络目录，即使经络图层已调到 0% 也可从这里重新开启。可查看奇经八脉、十五络脉，按分段动画跟随循行，也可用铜人、局部放大窗、艾灸与针刺演示、无标记测验辅助学习。
- **血流与细胞**　观察体循环、肺循环，以及 27 个器官和组织、7 个身体分区的微血管网示意。切到「微观细胞」可单独观察红细胞、白细胞和血小板。

经络目录提供两种计数方式。**419 版**按现代目录收录 419 条记录。**365 版**按《素问·气穴论》的分组对读，计数包含左右两侧和重复记载，对应 161 个今名。详见[《气穴论》逐组对照表](内经气穴对照.md)。

## 参与开发

项目使用 JavaScript、Three.js 和 Vite。浏览器测试通过 Playwright 调用本机的 Google Chrome。首次运行测试前先构建离线文件。

```sh
npm run build
npm test
```

| 要查找或修改的内容 | 入口 |
| --- | --- |
| 场景切换、人体图层 | [main.js](src/main.js) · [body.js](src/body.js) · [layers.js](src/layers.js) |
| 穴位目录、经络循行与主治对照 | [meridians.json](src/meridians.json) · [meridian-courses.js](src/meridian-courses.js) · [meridian-indications.js](src/meridian-indications.js) |
| 器官动态、供血与微循环 | [organ-motion.js](src/organ-motion.js) · [perfusion.js](src/perfusion.js) · [capillaries.js](src/capillaries.js) |
| 模型重建、配准与测试 | [开发与验证](docs/guide.md#开发与验证) · [器官形态与空间核验](docs/organ-audit.md) · [血管布局核验记录](血管布局核验.md) |

反馈显示问题时，请附浏览器版本、模型性别、当前图层、地址中的 `#` 片段和截图。建议修订穴位或解剖数据时，请附资料出处及对应页码或图号，方便复核。

## 资料与许可

本项目的原创代码采用 [GNU 通用公共许可证第 2 版](LICENSE)（`GPL-2.0-only`，仅限第 2 版）。第三方代码、模型和资料保留各自的许可及署名。

解剖模型来自 BodyParts3D、HuBMAP Human Reference Atlas、open-anatomy-3d、MakeHuman 和 Grab3D 等。经络基础目录及部分定位资料改编自[观穴 GuanXue](https://github.com/aicuc/3d-acupoint-atlas)。各项素材的来源、改动及许可见[完整署名](public/models/ATTRIBUTION.md)与[模型许可](public/models/LICENSE-MODELS.md)。
