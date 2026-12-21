# 人体图谱 3D

双击 **人体图谱.html** 即可离线运行，模型和渲染代码都在文件中。推荐使用开启了 WebGL 2 的 Chrome、Edge 或 Safari。此目录中的 index.html 是开发入口，需要本地服务。

## 课堂操作

- **人体解剖**　默认展示头部、躯干和盆腔。选择目录或标注可定位器官。顶部点击「男性」或「女性」切换整个人体，目录随之更新。切换时保留图层和观察角度。如果原先定位的器官只在其中一个模型上展示，切换后回到全身。可选「全身」「躯干」「面部」「定位」对比不同部位。「返回人体」会保留所选器官。按 / 搜索名称或所属系统，眼睛图标用于显隐，点击「单独观察」可放大旋转。
- **透视**　点击顶部「透视」可透过皮肤、肌肉和骨骼查看器官。点击「血管透视」可进一步查看血管。再次点击当前高亮的透视按钮，恢复进入透视前的图层设置。
- **人体图层**　默认使用「综合」视图，皮肤、肌肉和骨骼的不透明度为 70%，内脏和血管为 100%。打开「图层」可切换展示状态，拖动滑块可在 0% 到 100% 之间单独调节每一层，点击眼睛可隐藏或显示该层。「恢复默认图层」会关闭透视并恢复「综合」视图的初始设置。
- **器官精细观察**　所有 32 个条目都支持「单独观察」。点选结构标注后，使用「放大此处」将目标居中放大至 3 倍，继续放大最高可达 8 倍。转到背面时会自动收起正面标注。有多个观察视图的器官可以在顶部切换，观察过程中也可在目录直接换器官。建议先看大脑的正面、侧面和后面，再看胃的内外形态、肾脏剖面和双肾位置、小肠与肠绒毛。
- **心脏精细观察**　选中心脏，点击「单独观察」，可在「外部形态」和「内部剖面」间切换。点选 18 个结构标注中的任意一个，阅读功能说明，再点「放大此处」将该结构居中并放大到 3 倍。可继续放大到 8 倍，点击「查看整体」复位。旋转到背面时，正面标注会自动隐藏。网页地址末尾加 `#heart` 或 `#cutaway` 可直接进入对应视图。
- **血管透视**　选中器官后点击上方的「血管透视」，可以透过组织观察供血和回流。比如选择肾脏，从正面观察跨过腹主动脉的左肾静脉，转到背面查看右肾动脉。再次点击恢复器官外观。
- **血液循环**　可选择全身、体循环或肺循环。沿血管移动的亮带表示血流方向，左侧路线依次标出各阶段。红、蓝分别表示富氧血和低氧血。低氧血实际呈暗红色。
- **微观细胞**　放大到上限后会停留在当前模型。点击顶部「微观细胞」或放大后出现的「进入血管」按钮可进入微观视图。点击流动中的红细胞、白细胞或血小板可单独观察，缩小或按 Esc 返回。白细胞以中性粒细胞为例。
- **经络穴位**　点击顶部「经络穴位」查看 14 条经脉和经外奇穴。可按经脉筛选，搜索穴名、编号或已标点穴位的拼音。点击圆点或标签放大，切换模型自身的左侧、右侧或男女模型。选中已标点穴位后，「取穴方法」展示取穴体位、标准体表定位、《人纪》要诀和原图谱收录的古训提示。手机上点击底部穴名展开。点「重演」回看定位示意，点「相邻穴位」查看同经穴位链，可向上展开同身寸与骨度分寸速查。点击「巡览」按编号依次观察同经已标点穴位，空格键可开始或暂停。地址示例有 `#meridians/all`、`#meridians/BL23/back` 和 `#meridians/LI4/right/female`。
- 鼠标拖动旋转，滚轮缩放，按住 Shift 或鼠标右键拖动平移。触屏支持拖动和双指缩放。播放控制可暂停和切换 0.5、1、2 倍速度。手机上点击底部名称打开详情与播放控制。

## 模型与范围

两个模型合计有 32 个器官和结构条目，男性模型显示 30 项，女性模型显示 31 项。两者使用同源网格，女性模型另行塑造面部、肩颈、腰胯、四肢与骨盆，并将肌肉、内脏和血管配准到同一站姿。面部和比例按参考图近似塑形。体表已经平滑处理，省略外生殖器。男性与女性盆腔分别展示前列腺或子宫、输卵管和卵巢等内部结构。子宫、输卵管和卵巢的位置为教学示意。脊髓、甲状腺与细小血管分支为教学重建。比例尺依据参考模型与代表性细胞尺寸估算。血管色彩、亮带速度、心率、心电波形及细胞间距均为教学示意，不适于临床测量或诊断。

经络数据来自「观穴」2.4.0，包含 363 个目录条目。其中 152 个有三维标点，按左右侧分别显示后每个模型共有 281 个点。其余 211 个标为「仅目录」，保留名称、编号及归属，可查看对应经脉的通用说明。经络视图共用解剖模型的皮肤网格，体表连线按同一经脉中已有标点的顺序绘制，省略分支及体内走行。标点与连线均为教学示意，不可用于临床定位或诊疗。

31 个非心脏条目提供 55 个观察选项，包含 51 个不同的视图。其中肺和气管等相邻结构共用部分视图。脑、肺、肝、胃、肾、胰腺、眼、皮肤、肌肉和骨骼的部分视图采用 [Grab3D 解剖模型](https://grab3d.com/models/anatomy/)（CC0）。其他结构采用经细化的图谱网格和程序建模，包括示意性组织分层、导管、血管分支和表面材质。每个模型的面数、材质和比例按结构独立设置。不同视图可能采用不同的参考个体或示意结构。

全身图使用精细器官外观的轻量版本，定位时提高选中器官的精度。解剖和循环视图共用器官、心脏和血管路径。图谱中的器官来自不同个体，配准和连接均为教学近似。剖面和组织放大视图放在「单独观察」中。离线文件包含全部数据，大小约 254 MiB。可用 `#body/full`、`#body/prostate`、`#body/uterus` 或 `#body/kidney` 打开体内视图。网页版可直接访问 `#brain/brainSide`、`#kidney`、`#stomach`、`#bowel/villi` 或 `#skin` 等地址。

精细心脏采用 Grab3D 的两套独立 CC0 模型，分别为 [外部形态](https://grab3d.com/models/anatomy/human-heart/) 和 [内部剖面](https://grab3d.com/models/anatomy/human-heart-cutaway/)。外观模型的 9 处血管末端增加了内凹管腔。两套模型各约 80 万个三角面，配有 4K 颜色贴图。搏动为示意动画，瓣膜保持展示姿态。全身视图将管口与相应血管对齐，单独观察时保留切口。

血管沿分支曲线生成，分支起点继承上一级血管的位置与路径长度。动画区分肺循环、体循环和肝门静脉回流，末端省略毛细血管床。形态、半径与流速经过简化，未模拟个体变异或血流动力学。可用 `#body/kidney/vessels`、`#body/liver/vessels` 或 `#flow/pulm` 直接进入相应视图。参考 [心脏大血管](https://www.ncbi.nlm.nih.gov/sites/books/NBK547680/)、[肾脏解剖](https://www.ncbi.nlm.nih.gov/books/NBK482385/) 和 [肝门静脉系统](https://www.ncbi.nlm.nih.gov/books/NBK554589/)。

模型来源包括 [BodyParts3D](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html)、[open-anatomy-3d](https://github.com/MervinR07/open-anatomy-3d) 和 HuBMAP Human Reference Atlas。模型按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名，详情见 [完整署名](public/models/ATTRIBUTION.md)。教学参考见应用内「使用指南」。

可直接打开 `#body/full/female`、`#body/face/female`、`#body/muscle/female` 或 `#body/skeleton/female`。移除末尾的 `/female` 可打开对应男性视图。模型尺寸和器官相对位置用于对比示意，具体个体会有差异。骨盆形态参考 [OpenStax 解剖学与生理学 8.3](https://openstax.org/books/anatomy-and-physiology-2e/pages/8-3-the-pelvic-girdle-and-pelvis)。

## 开发与验证

使用 Node.js 22.14 或兼容版本。运行以下命令可安装依赖、启动开发服务、生成 dist 目录和单文件版本，并在本机 Chrome 中进行断网测试。

```sh
npm ci
npm run dev -- --port 5186
```

在另一个终端生成交付文件并运行检查。

```sh
npm run build
npm test
node scripts/studies-test.mjs
node scripts/assembly-test.mjs
node scripts/layer-test.mjs
node scripts/vascular-test.mjs
```

项目已包含 `src/meridians.json`，运行和构建均无需访问源项目。需要更新数据时执行 `node scripts/import-acupoints.mjs /path/to/3d-acupoint-atlas`。两套图谱的人体站姿不同，新增标点需要在导入脚本中设置对应体表参考坐标。运行 `node scripts/meridians-test.mjs` 可检查男女模型的标点贴合、左右侧、定位视角和连线连续性。

项目已包含 public/models/atlas.bin。只有重新整理原始几何数据时才需要运行 `bash scripts/rebuild-model.sh`，此步骤使用 uv 和 Python 3.12，并会下载原始模型。之后再次执行 `npm run build` 即可更新离线文件。

项目也已包含 `public/models/heart.bin` 和 `public/models/open.bin`。如需重新下载并处理心脏模型，先安装 Node 依赖和 uv，执行 `bash scripts/rebuild-heart.sh`，然后执行 `npm run build`。


非心脏器官的处理结果也已随项目保存。需要重新建模时，执行 `bash scripts/rebuild-studies.sh`。此命令依赖已有的 `public/models/atlas.bin`，并会下载外部素材。在端口 5186 运行开发服务后，可依次执行 `node scripts/thumbs.mjs` 和 `node scripts/gallery.mjs` 重新渲染缩略图和预览图。最后执行 `npm run build` 更新离线文件。

小肠和大肠在细分前按肠段合并接缝顶点，十二指肠与空肠的交界处重新接合，结肠带以肠壁上的浮雕显示。运行 `node scripts/intestine-test.mjs` 可检查基础图谱、精细模型和全身模型的肠壁是否闭合。

人体图层中的骨骼（`#body/skeleton`）和单独观察中的全身骨骼（`#skeleton`）共用 `atlas.bin` 内的骨架、颅骨与表面材质。颅骨和胸廓特写保留各自的精细模型。运行 `node scripts/bones-test.mjs` 可检查压缩后的网格是否闭合、是否有退化三角形，以及两侧各十根肋骨是否与胸廓连通。

全身肌肉与单独观察共用 `muscle.bin` 的三角面、纹理和骨盆表面处理。全身图使用 `muscle-fit.bin` 中的顶点和法线适配图谱站姿，男性单独观察保留原来的双臂展开姿势。女性单独观察与全身图使用同一站姿，金黄色表示乳腺与周围脂肪组织。修改基础图谱或肌肉模型后，运行 `node scripts/export-base.mjs` 和 `node scripts/fit-muscle.mjs` 重新配准。所需的 Python 环境由 `scripts/rebuild-studies.sh` 安装。

全身器官包 `public/models/assembled.bin` 由精细器官网格生成。修改器官网格后，在 macOS 上执行 `node scripts/pack-body.mjs`（使用系统自带的 sips 缩小材质贴图），再执行 `npm run build`。器官缩放、旋转和位置配准参数保存在 `src/assembled.js` 中。
