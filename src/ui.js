import { bpmLimits, heartRate } from './cardiac-cycle'
import codeLicense from '../LICENSE?raw'
import { allNerves as nerveNames } from './nerves.js'
import {
  createElement,
  Share2,
  PersonStanding,
  HeartPulse,
  Microscope,
  Waypoints,
  Flame,
  PenLine,
  CircleHelp,
  Maximize,
  Minimize,
  Layers3,
  Bone,
  BicepsFlexed,
  UserRound,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  Scan,
  Focus,
  Plus,
  Minus,
  RotateCcw,
  Rotate3d,
  Tags,
  Play,
  Pause,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Activity,
  Move,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Heart,
  ZoomIn,
  Volume2,
  VolumeX,
  CirclePlay,
  Box,
} from 'lucide'
const icons = {
  Share2,
  PersonStanding,
  HeartPulse,
  Microscope,
  Waypoints,
  Flame,
  PenLine,
  CircleHelp,
  Maximize,
  Minimize,
  Layers3,
  Bone,
  BicepsFlexed,
  UserRound,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  Scan,
  Focus,
  Plus,
  Minus,
  RotateCcw,
  Rotate3d,
  Tags,
  Play,
  Pause,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Activity,
  Move,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Heart,
  ZoomIn,
  Volume2,
  VolumeX,
  CirclePlay,
  Box,
}
export const ic = (name, size = 19) =>
  createElement(icons[name], { width: size, height: size, 'stroke-width': 1.8, 'aria-hidden': 'true' })
    .outerHTML
export const $ = (s) => document.querySelector(s)
export function tool(id, icon, text, cls = '', size = 19) {
  return (
    '<button id="' +
    id +
    '" aria-label="' +
    text +
    '" data-tip="' +
    text +
    '" class="icon ' +
    cls +
    '">' +
    ic(icon, size) +
    '</button>'
  )
}

export const playbackRates = [0.5, 1, 2]

export function buildUI() {
  // Bundle the license so the single-file atlas can display it offline.
  const licenseUrl = URL.createObjectURL(new Blob([codeLicense], { type: 'text/plain;charset=utf-8' }))
  const bronzeButton =
    '<button data-bronze aria-label="铜人皮肤" aria-pressed="false" data-tip="切换铜人皮肤并显示经络穴位"><i></i>铜人</button>'
  $('#app').innerHTML = `
<header>
  <div class="brand"><img alt="" src="./logo.svg"><b>脉镜</b><span>3D</span></div>
  <nav aria-label="教学视图">
    ${['人体解剖', '血液循环', '微观细胞'].map((name, i) => '<button data-view="' + i + '">' + ic(['PersonStanding', 'HeartPulse', 'Microscope'][i], 21) + name + '</button>').join('')}
  </nav>
  <div class="actions"><button id="lab-open">${ic('BookOpen', 17)}教学</button>${tool('global-search', 'Search', '全局搜索')}${tool('scene-share', 'Share2', '分享教学场景')}<button id="help" aria-label="使用指南">${ic('CircleHelp')}<span>使用指南</span></button><i></i>${tool('fullscreen', 'Maximize', '全屏显示')}</div>
</header>
<main>
  <div class="surround"></div>
  <div id="stage">
    <div id="orbits"><div></div></div>
    <canvas id="main3d" aria-label="可旋转缩放的三维教学模型" tabindex="0"></canvas>
    <div id="loading"><i></i>正在载入人体模型</div>
    <div id="markers"></div>
    <canvas id="acu-overlay" aria-hidden="true"></canvas>
    <button class="panel" id="acu-return" hidden></button>
    <output id="acu-caption" class="panel"></output>
    <aside id="point-lens" class="panel" hidden></aside>
    <section id="acu-steps" class="panel" aria-label="分段循行" hidden></section>
    <output id="acu-facing" aria-label="当前观察方向"></output>
    <button id="acu-narrow" class="panel" hidden>退出宽屏</button>
    <div id="acu-studybar" class="panel" hidden></div>
    <section id="acu-demo" class="panel" aria-label="艾灸与针刺动画" hidden></section>
    <div id="acu-candidates" class="panel" hidden></div>
    <div id="acu-course" class="panel" role="group" aria-label="经脉循行" hidden>
      <button data-course="course">体内循行</button>
      <button data-course="surface">体表主干</button>
      <button data-course="wrist">腕后支脉</button>
    </div>
    <div id="body-views" hidden>
      <div class="panel" role="group" aria-label="人体观察范围">
        <button data-body-view="full">全身</button><button data-body-view="torso">躯干</button><button data-body-view="face">面部</button><button data-body-view="local">定位</button>
        <button id="xray-view" aria-pressed="false" data-tip="透过皮肤、肌肉和骨骼查看器官">透视</button>
        <button id="cap-switch" class="cap-toggle" role="switch" aria-checked="false" hidden>毛细血管<i></i></button>
      </div>
      <div class="panel" role="group" aria-label="人体模型"><button data-sex="male">男性</button><button data-sex="female">女性</button></div>
    </div>
    <div id="heart-tabs" class="panel" hidden role="group" aria-label="心脏观察方式">
      <button data-heart="heart">外部形态</button>
      <button data-heart="open">内部剖面</button>
    </div>
    <label id="heart-cycle" class="panel" hidden title="拖动暂停，按播放键继续">
      <strong id="heart-stage"></strong>
      <input id="heart-phase" type="range" min="0" max="999" step="1" value="0" aria-label="心动周期">
      <span id="heart-gates"></span>
    </label>
    <div id="study-tabs" class="panel" hidden role="group" aria-label="观察方式"></div>
    <div id="study-loading" role="status" hidden></div>
    <div id="scale" hidden><span></span><i></i></div>
    <div id="toast"></div>
    <div id="tools" class="panel">
      ${tool('minus', 'Minus', '缩小')}<button id="percent" data-tip="恢复默认缩放">100%</button>${tool('plus', 'Plus', '放大')}
      <i></i>${tool('fit', 'PersonStanding', '查看全身')}${tool('spin', 'Rotate3d', '自动旋转')}${tool('tags', 'Tags', '显示或隐藏标注', 'active')}<button id="layers" aria-label="图层设置" aria-controls="layer-menu" aria-expanded="false">${ic('Layers3', 18)}<span>图层</span>${ic('ChevronDown', 13)}</button>
      <i></i>${tool('reset', 'RotateCcw', '重置视角')}
    </div>
    <button id="back" class="panel" hidden>${ic('ArrowLeft', 16)}<span>返回人体</span></button>
    <button id="body-cast" hidden aria-pressed="false" title="白底红色铸型，观察全身血管树">全身铸型</button>
    <button id="arterial-focus" aria-pressed="false" title="突出动脉和末梢分支，淡化静脉回流" hidden>动脉优先</button>
    <button id="cap-launch" aria-controls="capillary" hidden>${ic('Microscope', 16)}微观原理</button>
    <div id="cap-leader" hidden></div>
    <div id="cap-inset" hidden>
      <svg aria-hidden="true"><path/><circle r="7"/><circle r="2.5"/></svg>
      <div id="cap-card">
        <div id="cap-picker" hidden>
          <button id="cap-prev" aria-label="上一个观察部位">${ic('ChevronLeft', 16)}</button>
          <label><select id="cap-organ" aria-label="选择观察部位"></select>${ic('ChevronDown', 13)}</label>
          <button id="cap-next" aria-label="下一个观察部位">${ic('ChevronRight', 16)}</button>
        </div>
        <button id="cap-sample" aria-controls="capillary">
          <span><span id="cap-name"></span>${ic('ZoomIn', 14)}</span>
          <span id="cap-mini"></span>
          <span id="cap-mini-step" hidden></span>
          <span class="cap-key"><b></b>${ic('ArrowRight', 14)}<b></b></span>
        </button>
      </div>
    </div>
    <section id="capillary" aria-label="器官特写与微观原理" hidden>
      <div class="cap-head">
        <h2>${ic('Microscope', 18)}<span id="cap-title"></span></h2>
        <div id="cap-tabs" role="group" aria-label="特写观察方式">
          <button id="cap-region">局部血管</button>
          <button id="cap-net">肺泡网</button><button id="cap-gas">气体交换</button>
        </div>
        <button id="cap-size" aria-label="缩小观察窗"></button>
        <button id="cap-close" aria-label="关闭特写">${ic('X', 18)}</button>
      </div>
      <div id="cap-field">
        <canvas id="cap-model" tabindex="0" aria-label="毛细血管三维模型"></canvas>
        <div id="cap-legend" hidden></div>
        <button id="cap-detail-switch" class="cap-toggle" role="switch" aria-checked="false" hidden>毛细血管<i></i></button>
        <button id="cap-cast" aria-pressed="false" hidden>血管铸型</button>
        <div id="cap-gases" hidden><b>肺泡气</b><span>O₂ ↓</span><span>CO₂ ↑</span><b>血液流向 →</b></div>
        <div class="cap-overlay"><span id="cap-scale"></span><span id="cap-context">局部放大 · 血流慢放</span>
          <button id="cap-minus" aria-label="缩小特写">${ic('Minus', 15)}</button>
          <button id="cap-reset" aria-label="重置特写视角">${ic('RotateCcw', 15)}</button>
          <button id="cap-plus" aria-label="放大特写">${ic('Plus', 15)}</button>
        </div>
      </div>
      <div class="cap-info">
        <div id="cap-route"></div>
        <div id="cap-steps" hidden>
          <button id="cap-play" aria-label="暂停"></button>
          <div id="cap-phases"></div>
          <input id="cap-time" type="range" min="0" max="999" value="0" aria-label="原理演示进度">
        </div>
        <p id="cap-note"></p>
      </div>
    </section>
    <button id="deeper" hidden>进入血管 ${ic('ArrowRight', 16)}</button>
  </div>
  <section id="layer-menu" class="panel" aria-label="人体图层" hidden>
    <div class="heading"><h2>${ic('Layers3', 18)}人体图层</h2>${bronzeButton}${tool('close-layers', 'X', '关闭图层设置', '', 17)}</div>
    <div id="layer-presets" role="group" aria-label="展示状态"></div>
    <div class="layer-caption"><span>图层</span><span>不透明度</span></div>
    <div id="layer-controls"></div>
    <label id="nerve-selector" hidden>神经走行示意<select id="nerve-choice"><option value="">全部主干</option>${nerveNames.map((k) => `<option>${k}</option>`).join('')}</select></label>
    <button id="all-visible">${ic('RotateCcw', 14)}恢复默认图层</button>
  </section>
  <aside id="catalogue" class="panel">
    <div class="heading"><h2><span id="cat-icon">${ic('Layers3', 20)}</span><span id="cat-title">器官目录</span></h2>
      <div id="acu-edition" role="group" aria-label="穴位目录版本">
        <button data-edition="365" title="《素问·气穴论》对读" aria-label="365 内经对读">365</button>
        <button data-edition="419" title="现代完整目录" aria-label="419 完整目录">419</button>
      </div>
      <button id="change-catalogue" hidden></button>${tool('collapse', 'PanelLeftClose', '收起目录', 'muted', 18)}</div>
    <div id="find"><label>${ic('Search', 17)}<input type="search" id="search" aria-label="搜索器官、骨骼或系统" placeholder="搜索器官、骨骼或系统" autocomplete="off"></label></div>
      <div id="acu-views" role="group" aria-label="经络观察角度"><button data-acu-view="front">正面</button><button data-acu-view="back">背面</button><button data-acu-view="local">定位</button>${bronzeButton}</div>
    <div role="group" id="acu-nav" aria-label="经络学习"><button data-section="main">经脉</button><button data-section="classic" hidden>气穴论</button><button data-section="extra">奇经</button><button data-section="luo">络脉</button><button data-section="study">研习</button></div>
    <div id="list"></div>
    <div id="lesson"></div>
    <div id="acu-summary"><span></span><button id="acu-lines" aria-pressed="true">${ic('Waypoints', 15)}连线</button></div>
  </aside>
  <button id="open-list" class="panel icon" aria-label="打开目录">${ic('PanelLeftOpen')}</button>
  <div id="right">
    <section id="acu-info" class="panel"></section>
    <section id="acu-index" class="panel"></section>
    <section id="detail" class="panel">
      <div class="heading"><h2 id="item-heading"><span id="title-cn"></span><span id="title-en"></span></h2><div class="switch">${tool('prev', 'ChevronLeft', '上一项', '', 17)}${tool('next', 'ChevronRight', '下一项', '', 17)}</div></div>
      <div class="system-row"><span id="system"></span><button id="inspect-landmark" hidden>${ic('ZoomIn', 15)}<span>放大此处</span></button>
      </div>
      <button id="preview" aria-label="单独观察模型"><div class="dial"></div><img alt="" id="organ-image"></button>
      <p id="desc"></p>
      <div class="organ-actions"><button id="observe" class="primary"></button><button id="related-points" hidden>${ic('Waypoints', 16)}关联穴位</button></div>
    </section>
    <section id="sim" class="panel">
      <div class="heading"><h2>${ic('Activity', 20)}<span id="sim-title">血流模拟</span></h2>
      <div id="heart-timing">
        <button id="speed-toggle" aria-controls="speed-options" aria-expanded="false"><span>1× 原速</span>${ic('ChevronDown', 13)}</button>
      </div>
      <button id="flow" role="switch" aria-checked="true" aria-label="全部动态模拟开关" data-tip="开启或关闭器官运动和血流"><span></span></button></div>
      <div class="pulse"><div class="metric">${ic('Heart', 16)}<strong id="bpm">${heartRate}</strong><span>BPM</span></div><strong id="organ-phase" hidden></strong><canvas id="ecg" aria-label="模拟心电波形"></canvas></div>
      <div id="motion-note" hidden></div>
      <div class="legend"><span><i></i>富氧血</span><span><i></i>低氧血</span></div>
      <div id="playback"><button id="play" class="icon" aria-label="暂停">${ic('Pause', 17)}</button>
        <label id="heart-control" for="heart-rate">心率
          <span>${bpmLimits.min}</span>
          <input id="heart-rate" type="range" min="${bpmLimits.min}" max="${bpmLimits.max}" step="1" value="${heartRate}" aria-label="模拟心率">
          <span>${bpmLimits.max}</span>
        </label>
        <span id="speed-label">播放速度</span>
        <div class="speeds" id="speed-options" role="group" aria-label="播放倍速">${playbackRates.map((n) => '<button data-rate="' + n + '">' + n + '×</button>').join('')}</div>
      </div>
    </section>
  </div>
  <div id="mobile-card" class="panel"><button id="mobile-info"><img alt=""><span></span>${ic('ChevronDown', 16)}</button><button id="mobile-play" aria-label="暂停">${ic('Pause', 16)}</button><button id="mobile-view"></button></div>
  <div id="scrim" hidden></div>
  <div id="tooltip" role="tooltip" hidden></div>
</main>
<dialog id="guide">
  <div class="heading"><h2>${ic('BookOpen', 21)}使用指南</h2>${tool('close', 'X', '关闭')}</div>
  <section>${ic('Move', 22)}<div><b>转动与缩放</b><p>拖动旋转，滚轮或双指缩放。按住 Shift 或鼠标右键拖动平移。点击底部人形按钮查看全身。</p></div></section>
  <section>${ic('BookOpen', 22)}<div><b>三维教学与分享</b><p>点击顶栏「教学」切换三向动态切面、穴位剖面、局部透视、系统演示与男女对照。拖动旋转，滚轮或双指缩放。点击分享图标复制教学链接，离线版可复制场景码并在另一台设备上粘贴载入。全局搜索可按穴名、拼音、器官或病候跨目录定位。</p></div></section>
  <section>${ic('Focus', 22)}<div><b>探索器官</b><p>选择目录或标注即可定位到人体内的器官。顶部选择「男性」或「女性」切换整个人体，可在全身、躯干、面部和定位视图中比较。眼睛按钮控制显隐。点击「单独观察」放大器官，「返回人体」查看周围结构。顶部可切换该器官提供的角度、剖面或相关结构。点击标注查看功能，再点「放大此处」查看局部。按 / 打开全局搜索。</p></div></section>
  <section>${ic('Layers3', 22)}<div><b>选择展示状态</b><p>「综合」视图中，皮肤、肌肉和骨骼的默认不透明度为 70%，内脏和血管为 100%。打开「图层」，拖动滑块可单独调节每一层，点击眼睛可隐藏或显示该层。点击顶部「透视」查看内部，再次点击可恢复之前的图层设置。</p></div></section>
  <section>${ic('HeartPulse', 22)}<div><b>观察血流</b><p>亮带表示流向，空格键暂停或继续。主干血管用红蓝区分含氧状态，低氧血实际为暗红色。切换到「血液循环」可对比体循环和肺循环。</p></div></section>
  <section>${ic('ZoomIn', 22)}<div><b>器官特写与微观原理</b><p>心脏「单独观察」可切换「外部形态」和「内部剖面」。点「微观原理」观看《心脏为什么能持续跳动？》，可按章节跳转，也可切换到「心肌收缩」三维交互。在剖面拖动心动周期可暂停，点播放继续。点击彩色标注可突出该侧血流，再点一次恢复双侧显示。点击标注查看冠状血管、心腔、瓣膜和腱索。在上方点选观察方式，可分别查看肺叶和支气管树、胃的外观和内部剖面等。拖动模型可旋转，滚轮或双指缩放。点击「微观原理」查看分步演示，点击步骤或拖动进度条可回看。肺部可切换到「肺泡网」或「气体交换」。毛细血管图层默认关闭，开启后，点击人体旁的小窗可查看器官原理、肺泡网或身体分区的供血结构。血管铸型仅显示血管，关闭后恢复原视图。动画进度与主播放键联动。</p></div></section>
  <section>${ic('Microscope', 22)}<div><b>从人体进入微观</b><p>放大到上限后会停留在当前模型。点击顶部「微观细胞」可观察血管中的血细胞与血小板。选择一种成分后可单独观察，按 Esc 返回。</p></div></section>
  <section>${ic('Bone', 22)}<div><b>逐骨识别</b><p>在器官目录选择「骨骼」，悬停查看骨名，点选骨头或标注可高亮定位。点击「骨名目录」可按部位查找，也可搜索「左桡骨」「第七肋骨」「C2」。左右以人体自身为准。中耳听小骨为放大示意，足部籽骨、牙齿、椎间盘和肋软骨另列。点击叉号返回整体。</p></div></section>
  <section>${ic('Waypoints', 22)}<div><b>经络穴位</b><p>「人体解剖」默认同时显示经络、穴位和器官。点击「器官目录」旁的「经络」可切换到经络目录。将「图层」中的「经络穴位」调到 0% 会返回器官目录，再点「经络」即可恢复显示。点击「铜人」可用铜色体表观察穴位，仍可调节皮肤不透明度。再次点击可恢复原来的皮肤。在「经络目录」旁切换 365 和 419。365 按《素问·气穴论》分组对读，包含左右和重复记载。419 按现代穴名收录，可按穴名、拼音、别名或编号搜索。点击标记可定位，左右侧和组合穴可切换。手机上点底部穴名可展开资料。「取穴」提供体位、定位与重演。点击「主治」会同时突出所列的器官和区域。勾选可组合查看，「单看」可放大一处。搜索病候可直达对应部位，点「返回」回到该穴。「参照」可查穴歌和读音、打开局部放大窗、使用骨度标尺、切换解剖层并查看出处。选择经脉可切换体内、体表及支脉，也可观察奇经八脉和十五络脉。点击「分段循行」可暂停或逐段回看。金色虚线表示传统循行示意。器官的「关联穴位」按传统主治资料归类，不代表直接解剖连接。「研习」支持时辰播放、多穴对照、收藏、寻穴测验与错题复习。无标记测验可直接点击体表，距离为模型估计值。图层中的脑神经、脊神经分节、神经丛、四肢主干和淋巴回流均为教学示意，省略细小分支。资料仅供教学，不用于临床定位或诊疗。</p></div></section>
  <section>${ic('Activity', 22)}<div><b>观察器官运动</b><p>选择肺或膈肌，观察吸气和呼气。选择胃，可切换外部形态和内部剖面，观察收缩波。点击暂停可定格，关闭模拟开关可恢复静态模型。1 倍速下，呼吸参照成人安静状态，胃蠕动参照餐后状态。食管、肠道和输尿管运动经过加速。</p></div></section>
  <details><summary>模型来源与教学说明</summary>
    <p>AcuLayers 的原创代码采用 <a href="${licenseUrl}" target="_blank" rel="noopener">GNU GPL 第 2 版（GPL-2.0-only）</a>。第三方代码、模型和资料保留各自的许可及署名。<a href="https://github.com/AgenticMatrix/AcuLayers" target="_blank" rel="noopener">查看项目源码</a></p>
    <p>体表采用平滑的教学轮廓，省略外生殖器。两个人体模型按同一套解剖网格塑形，展示不同的体型、骨盆和内部结构。模型比例和盆腔位置为教学示意，个体间存在差异。主要血管按器官位置配准，细小分支与导管经过简化。比例尺以参考模型和代表性细胞尺寸估算。血流方向为近似动画，心率与波形为教学模拟。微观场景放大了血细胞的间距及部分成分的相对数量。仅用于教学。</p>
    <p>单独观察按需载入精细模型。除心脏外，脑、肺、肝、胃、肾、胰腺、眼、皮肤、肌肉和骨骼的部分视图使用 <a href="https://grab3d.com/models/anatomy/" target="_blank" rel="noopener">Grab3D 解剖模型</a>（CC0）。其他细节基于人体图谱数据或程序建模。各视图独立制作，分层、血管分支和组织形态为教学示意。</p>
    <p>心脏精细模型来自 Grab3D 的 <a href="https://grab3d.com/models/anatomy/human-heart/" target="_blank" rel="noopener">Human Heart</a> 与 <a href="https://grab3d.com/models/anatomy/human-heart-cutaway/" target="_blank" rel="noopener">Human Heart Cutaway</a>（CC0）。外观和剖面是两套独立的教学模型。剖面为教学示意，合并展示四个心腔和两条流出道。肺动脉瓣位于主动脉瓣前上方。两条流出道各自贯通，管径、瓣叶运动和血流轨迹均为教学示意。</p>
    <p>BodyParts3D © The Database Center for Life Science · HuBMAP Human Reference Atlas · MakeHuman (CC0) · <a href="https://github.com/MervinR07/open-anatomy-3d" target="_blank" rel="noopener">open-anatomy-3d</a>。模型经重组、简化及着色，遵循 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>。<a href="${window.__credits || './models/ATTRIBUTION.md'}" target="_blank">完整署名</a></p>
    <p>血管分支、管径及流速经过简化，主干血管用红色和蓝色区分含氧状态。参考 <a href="https://www.ncbi.nlm.nih.gov/sites/books/NBK547680/" target="_blank" rel="noopener">心脏大血管</a>、<a href="https://www.ncbi.nlm.nih.gov/books/NBK482385/" target="_blank" rel="noopener">肾脏解剖</a>和<a href="https://www.ncbi.nlm.nih.gov/books/NBK554589/" target="_blank" rel="noopener">肝门静脉系统</a>。</p>
    <p>人体中的毛细血管网覆盖 27 个器官和组织，按器官形状与供血路径生成。细网密度、深度和管径为教学示意。体循环网从红色流入侧过渡到蓝色回流侧，肝血窦另有门静脉流入。肺泡网管壁由蓝经紫渐变为红，标示从流入端到回流端的路径。红细胞由暗红变为鲜红，示意摄氧过程。铸型模式用红色系区分血管层次。流速、间距、分支和气体标记经过简化，比例尺为近似值。参考 <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3630377/" target="_blank" rel="noopener">肺微血管形态</a>、<a href="https://www.ncbi.nlm.nih.gov/books/NBK493219/" target="_blank" rel="noopener">肺泡换气</a>、<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10828957/" target="_blank" rel="noopener">肾小球滤过</a>、<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3036477/" target="_blank" rel="noopener">肝血窦</a>。</p>
    <p>参考资料　<a href="https://www.nhlbi.nih.gov/health/heart/blood-flow" target="_blank" rel="noopener">心脏与血流</a>　<a href="https://www.nhlbi.nih.gov/health/lungs/breathing-benefits" target="_blank" rel="noopener">呼吸过程</a>　<a href="https://www.hematology.org/education/patients/blood-basics" target="_blank" rel="noopener">血液成分</a>　<a href="https://www.ncbi.nlm.nih.gov/books/NBK263/" target="_blank" rel="noopener">血细胞形态</a>　<a href="https://training.seer.cancer.gov/anatomy/" target="_blank" rel="noopener">人体系统</a>　<a href="https://www.niddk.nih.gov/health-information/digestive-diseases/digestive-system-how-it-works" target="_blank" rel="noopener">消化系统</a>　<a href="https://pubmed.ncbi.nlm.nih.gov/17031837/" target="_blank" rel="noopener">餐后胃窦运动</a></p>
  </details>
</dialog>`
}
