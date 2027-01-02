# 格雷星门工坊 · GTNH Stargate Workshop

> 受 **GregTech: New Horizons (GTNH)** 启发的本地离线工业模拟与产线规划游戏，提供 **Android** 与 **Windows x64 Qt 桌面端**双平台体验。
> 采用 **Java 原生生产模拟引擎 + Web 前端界面**架构，无需联网、无需 Minecraft 环境，从蒸汽时代一路推进至星门终局。

[![Latest Release](https://img.shields.io/github/v/release/FEFLO6577/gtnh-stargate-workshop?label=Release&color=ffea00&style=flat-square)](https://github.com/FEFLO6577/gtnh-stargate-workshop/releases/latest)
![Latest Tag](https://img.shields.io/badge/Latest_Tag-v1.19.0-141517?style=flat-square)
![Main Branch](https://img.shields.io/badge/Branch-main_(v1.19.0)-ece000?style=flat-square)
![Platforms](https://img.shields.io/badge/Platforms-Android%20%7C%20Windows%20x64%20(Qt)-32c37a?style=flat-square)
![Offline](https://img.shields.io/badge/Engine-Java%20Local%20Simulation-4a90b8?style=flat-square)

---

## 目录

- [项目简介](#项目简介)
- [内容规模](#内容规模)
- [下载与安装](#下载与安装)
- [核心玩法与特性](#核心玩法与特性)
- [操作与快捷键](#操作与快捷键)
- [存档管理与跨平台迁移](#存档管理与跨平台迁移)
- [技术架构与目录结构](#技术架构与目录结构)
- [本地构建与测试](#本地构建与测试)
- [版本历史](#版本历史)
- [致谢与声明](#致谢与声明)

---

## 项目简介

**格雷星门工坊**将 GTNH 漫长的科技攀升、多方块工业布局、蒸汽多方块与结构替换、电路号管理、电压超频、三层电池箱储能、双仓升压、AE2 并发自动合成与防抢料独立缓存以及星门终局巨构浓缩为一套**随时可玩、完全本地运行**的网格化工厂模拟游戏。

- **真·原生模拟引擎**：所有资源产耗、缺料/堵线/降频判断、概率副产物期望、三层电网蓄电、多达 64 核的 AE2 并发自动合成与防抢料缓存、离线结算均由本地 Java `SimulationEngine` 实时计算；前端只负责终末地工业风格（Endfield Industrial UI）的视觉渲染与交互。
- **双端统一体验**：Android 端通过 WebView + `GTBridge` 桥接原生引擎；Windows PC 端通过 **PySide6 / Qt WebEngine** 封装独立窗口，并内置 `jpackage` 精简 Java 运行时与本地回环 HTTP 服务，解压即玩。
- **零外部依赖**：无需安装 Minecraft、Java 或 Python，全部配方、材质、NEI 数据与模拟逻辑均离线内置。

---

## 内容规模

当前 **`v1.19.0`** 数据目录（`catalog.json`）：

| 维度 | 数量 / 范围 |
| --- | --- |
| 电压等级 | **16** 阶（`Steam` → `ULV` → `LV` → … → `UXV` → `MAX`） |
| 物品与流体 | **653** 种（含 **115** 种流体，统一采用 `mB` / `B`，`1000 mB = 1 B`） |
| 机器总数 | **179** 台（单方块 **24** 台 + 多方块 **155** 台） |
| 多方块来源分布 | `GTNH` 68 · `GTNL` 52 · `TST` 21 · `GTL` 9 · `MAGIC` 3 · `BEE` 1 · `CROP` 1 |
| 可执行配方 | **955** 条（含概率副产物、多模式、电路号与矿物轮换） |
| 加热线圈 | **14** 阶 GTNH 真实线圈（`1800K` → `14400K`，最高 ×4.5 速度） |
| 工厂分区 | **4** 个共享 ME 库存的独立分区（主工业区 / 石化铂系 / 魔法生态 / 聚变巨构，每区从 `24×24` 起步，可扩建至 `40×40`，旧档保留已购扩建次数） |
| 任务系统 | **12** 个章节 / **121** 个任务（结合原版 BetterQuesting 扩写，支持左上角任务追踪） |
| 自动合成 | 可升级 **4 → 64 核** 并发 AE2 CPU（UEV）、**8x → 16384x** 并行（UEV）、**4k → 16G** 防抢料独立合成缓存（UIV） |

---

## 下载与安装

前往 [**Releases**](https://github.com/FEFLO6577/gtnh-stargate-workshop/releases/latest) 下载最新正式包：

| 平台 | 文件名 | 环境要求 | 安装 / 运行方式 |
| --- | --- | --- | --- |
| **Android** | `GTNH-Stargate-v1.19.0-debug.apk` | Android 7.0+（`minSdk 24` / `targetSdk 35`） | 直接安装 APK 即可离线运行（升级前请先备份存档码） |
| **Windows x64** | `GTNH-Stargate-v1.19.0-Qt-Windows-x64.zip` | Windows 10/11 x64 | 完整解压至**可写目录**，双击 `GTNH-Stargate.exe` 启动 |

> **提示**：Windows Qt 便携版包含 `engine/`（Java 模拟引擎）与 `_internal/`（PySide6 / Qt WebEngine 运行库），请保留同目录结构。

---

## 核心玩法与特性

### 1. 网格工厂、蒸汽巨构与贴墙联动（Wallshare）
- 四大车间分区共享同一份 ME 仓储与电网/蒸汽管网，支持平滑缩放、拖动与物流连线动态示意；顶栏按 **MC 标准公式显示实时 TPS / MSPT**。
- **蒸汽时代忠实还原**：GTNH 原生蒸汽多方块提供 **8x 并行**（轻便青铜造价），GTNL 16 台蒸汽巨构提供 **64x 并行**（忠实青铜结构造价），支持原地无痛结构替换。
- 同类机器紧邻摆放自动触发 **WS（Wallshare）**：速度 `+15%`，能耗 `-10%`；鸿蒙之眼注入器紧邻鸿蒙之眼额外提速 `+45%`。
- 单方块与多方块机器均支持按 GTNH 真实部件升压；多方块支持**工作模式切换**（标准 / 高速 / 节能 / 富集）、**维护度检修**、**仓口等级升级**、**并行上限限制**与**矿物轮换**。
- **建造与搬迁锁定选址预览**：点击落点后绿色/红色选框锁定不随鼠标漂移，确认后一键部署；PC 端悬停机器弹出信息卡。

### 2. 三层储能电池箱、能源仓演进与双仓升压
- **三层储能模型**：
  - **节点本地电池箱**：LV+ 每个节点自带本地电容缓存，可消耗对应电压电池（`bat_lv` → `bat_max`）升至 **1 / 4 / 9 / 16 槽**（最高 600s 缓冲）。
  - **公共储能库**：建造标准电池箱、兰波顿电容库（LSC）或超维零点能电容库，可升级槽位倍率大幅扩容全厂蓄电。
  - **发电面板**覆盖 14 种发电机和 2 种蒸汽锅炉，显示出力、负载、耗料与按本机消耗估算的续航。3 种单方块发电机内置输出，11 种多方块机组改用动力仓，部分高阶机组使用激光源仓，UEV 起使用无线动力仓。18 种输出仓用 24 号电路组装。已有设备无需补料，之后的升压、堆叠和返还按新目录结算。
  - **裂变反应堆**默认跟随负载，按用电及充电需求发电。切换为持续产棒后满电仍烧棒，方便离心制钚。电网总览可查看待机机组和裂变模式，反应堆面板显示燃料余量与预计续航。
  - **充放电调度**：发电富余先充满本地电池箱再注入公共库；缺电时先放本地再放公共。点击顶栏电网条打开总览，实时显示装机、实发、耗电、净充放电与续航 ETA。
  - **无损退还**：拆机、升压或结构替换时，旧电压电池箱中的电池 **100% 退还至 ME**（杜绝跨电压吞电池或白嫖高阶电池）。
- **能源仓与双仓升压 (4A)**：LV–UHV 用电多方块安装 2 个同级能源仓（`2×2A = 4A`）可等效跨 1 级电压运行高阶配方（如 EBF 内置双 LV 仓直接烧制 MV 铝锭）；EV–IV 接入 AE2 能源 P2P，LuV–UHV 换装激光靶仓（`1024A → 65536A`），**UEV–MAX 全面切换为无线能源仓**无限直连。

### 3. 独立机器库存、ME 仓储与毫桶 `mB` / 桶 `B` 流体单位
- **机器独立库存**：机器作为独立物品存储（**不计入 ME 库存**），建造与堆叠菜单均支持二级数量选择器，可一次批量制造入库、一键堆叠（上限 ×64）或无损拆出；有库存的机器在建造目录自动置顶。
- **流体单位规范**：全游戏流体统一升级为毫桶 **`mB`**，换算关系 **`1000 mB = 1 B`**（原版蒸汽仓 `64,000 mB = 64 B`）。水泵基础产出提升至 `1600 mB/s`，并新增 **LV (4 B/s) / HV (32 B/s) / IV (256 B/s)** 高阶抽水配方；锅炉水汽比对齐 **`1:160`**、蒸汽涡轮对齐 **`2:1 EU`** 与 **`160:1` 冷凝水**、氨 / 硝酸 / 氢氟酸与电解水均对齐 GTNH 化学计量。
- **AE 优先用 `B` 显示与计算流体**：ME 仓储、AE2 合成终端、缺料补齐、合成缓存及 ME 库存请求中的流体均优先以 **`B`** 展示与输入（支持小数，如 `0.4` = `400 mB`），物品详情页同步提供 `B` 与 `mB` 双单位对照。
- **收藏（PIN）与常驻监控**：在 ME 仓储 / 物品详情点 `★` 收藏物品显示实时库存与 I/O；在任务书点 `☆ 追踪` 常驻显示任务进度并支持一键领取（PC 按 `G` 折叠）。

### 4. AE2 64 核自动合成、防抢料独立缓存与原版 AE2 材料链
- **三大终局升级（SYS-00）**：新增 8 种 GTNH 原版 AE2 材料物品与配方（赛特斯石英水晶 / 福鲁伊克斯水晶 / ME玻璃线缆 / 逻辑·运算·工程处理器 / 合成单元 / ME存储组件），驱动器扩容同步接入原版材料：
  - 合成 CPU：**4 → 64 核（UEV）**（每核可排 16 单）
  - AE2 并行：**8x → 16384x（UEV）**（同配方多机自动协作分担）
  - 合成缓存：**4k → 16G（UIV）**（固体 `1 件 = 1 B`，流体 `1000 mB = 1 B`）
- **物理隔离防抢料**：补料产物与 `pendingBuilds` 待建材料自动锁存进独立 `aeCache` 合成缓存，常驻普通机器分配原料时硬扣除 `reserved`，**彻底杜绝抢料**；AE 自身下单优先消耗自由库存，不足时无缝接力消耗缓存中的前置产物。
- **右上角实时监控 HUD**：显示缓存占用条、各 CPU 进度、完工提示以及「一键放置 / 堆叠 / 入库」快捷入口，点击缓存条可打开管理弹层单项或全部释放回 ME。
- **批量缺料与串联前置**：建造/升压/替换缺料时点「AE 补料」，按共享库存一次规划并支持一键串联补齐前置；「ME 库存请求」按普通产线可用库存与在途量补货，目标产物直接进入普通库存。手动合成的锁定缓存不计入补货目标。

### 5. 独立 NEI 浏览器与 121 项任务书
- **侧栏独立 NEI**：整合自原图鉴并彻底重构为经典 NEI 交互——支持 `左键/R` 查配方、`右键/U` 查用途、`A` 存书签、`Backspace` 回退历史、`@模组` 过滤、离线**拼音全拼 / 首字母 / 混拼**搜索、机器表浏览，并可直接定位已建机器或唤起 AE 补齐。
- **任务书（12 章 / 121 任务）**：结合 GTNH 原版 BetterQuesting 扩写，正交依赖树展示前置、目标、原版风格提示与奖励，支持章节 3×4 卡片对齐与一键追踪；**需求机器放置一次即永久达成，之后拆除也不回退**。
- **全量官方汉化对齐**：物品、机器、14 阶加热线圈与 `106` 张 NEI 配方表均直接对照本地 GTNH 2.9.2 官方 `GregTech_zh_CN.lang`、GTL 3.8 `zh_cn.json` 及 183 个模组 `zh_CN.lang` 校验（如 `白铜`/`坎塔尔合金`/`三元金属`/`海珀珍`/`通流琥珀金`/`钛铂钒合金`/`红色合金`/`生硅`/`调律源金`/`星门导标`/`工业高炉`/`诸神之锻炉`/`蒸汽壁炉`/`聚爆压缩机`/`艾萨研磨机`/`工业浮选机`/`真空干燥炉`/`巨型真空干燥炉`/`稀土离心机`/`进阶稀土离心机`/`裂变反应堆`/`等离子冷凝器`/`中子漩涡`/`旋涡物质离心器`/`大型生物实验室`/`太空电梯资源采集模块`/`太空电梯组装模块`/`超级太空电梯`/`分子解构器`/`超能硅岩反应堆`/`超维度搅拌机`/`超维度化工厂` 等）。

---

## 操作与快捷键

### PC 桌面端（Windows Qt 版）

| 按键 / 操作 | 功能 |
| --- | --- |
| `鼠标左键拖拽` / `中键拖拽` | 平移工厂画布 |
| `鼠标滚轮` | 围绕光标位置缩放画布 |
| `悬停机器` | 显示电压、坐标、状态、配方与速率信息卡 |
| `右键` / `Esc` | 退出建造/搬迁模式，或关闭当前弹窗 |
| `1` – `6` | 切换主页面（工厂 / 产线 / ME 仓储 / **NEI** / 巨构特化 / 任务书） |
| `B` | 打开机器建造目录 |
| `P` | 暂停 / 继续模拟 |
| `F` | 居中并适应当前工厂区视图 |
| `M` | 开关物流示意连线 |
| `G` | 收起 / 展开左上角 PIN I/O 与任务追踪面板 |
| `/` 或 `Ctrl + K` | 聚焦当前页面搜索框 |
| `+` / `-` | 放大 / 缩小画布 |
| `Ctrl + S` | 立即保存进度 |
| `F11` | 切换无边框全屏 |
| `NEI: 左键/R · 右键/U · A · Backspace` | 查配方 · 查用途 · 收藏书签 · 返回历史 |

- 标题栏支持拖动、双击最大化/还原，并实时显示模拟运行状态与快捷打开「存档目录」按钮。

### Android 移动端
- **单指拖动**平移画布，**双指捏合**或右下角 `+` / `-` 缩放，点击选址并确认建造/搬迁。
- 顶部旋转按钮可在 **自动 / 横屏 / 竖屏** 之间切换，适配横屏工作台与竖屏紧凑布局。
- 右上角 `?` 随时打开 **6 页机制速查手册**，或重看 **6 步新手引导**。

---

## 存档管理与跨平台迁移

- **存档格式**：统一使用 `v:6` JSON 格式（新增可选字段 `aeCacheLvl` / `aeCache` / `dh` / `blv` / `leb` / `ms`，完全向后兼容旧存档），Android 与 Windows Qt 版可通过 **「任务书 → 存档管理」** 导出 / 导入 Base64 存档码互通。
- **Windows Qt 版存档位置**：解压目录下的 `saves/save.json`（自动备份为 `previous.json`），每 10 秒自动保存；主题、收藏清单（PIN）与布局偏好存储在 `saves/.web/` 中，便携移动整个文件夹后仍可保留。
- **Android 覆盖升级提示**：调试版 APK 签名可能与旧包不同，覆盖安装前请先导出存档码备份。

---

## 技术架构与目录结构

```text
gtnh-stargate-workshop/
├── app/
│   ├── build.gradle                         # Android 应用配置（versionCode 21 / 1.19.0）
│   └── src/main/
│       ├── assets/
│       │   ├── index.html                   # 主界面结构（双端共用，6 个导航标签）
│       │   ├── styles.css                   # 终末地工业视觉体系 + 响应式/桌面端样式
│       │   ├── app.js                       # 前端控制器（UI、PIN I/O/任务、AE 终端/缓存、6 步引导、6 页手册）
│       │   ├── grid.js                      # 工厂网格 Canvas（渲染、缩放、物流连线、悬停与锁定选址预览）
│       │   ├── sprites.js                   # 贴图图集与程序化图标（含 AE2 水晶/处理器/存储组件）
│       │   ├── registry.js                  # 独立 NEI 物品与配方浏览器（书签 / 配方 / 用途 / 机器表）
│       │   ├── catalog.json                 # 653 物品 / 179 机器 / 955 配方 / 14 线圈 / 121 任务数据
│       │   ├── pinyin.js                    # 离线汉字拼音/首字母检索表（1228 字，含多音字）
│       │   ├── atlas_items.png              # Modernity-GTNH 物品图集
│       │   ├── atlas_machines.png           # 机器外观图集
│       │   └── registry/                    # 离线分片图鉴数据
│       └── java/com/gtnh/stargate/
│           ├── SimulationEngine.java        # 本地生产模拟引擎（资源、三层储能、双仓升压、aeCache 防抢料）
│           ├── CraftingCPU.java             # 4→64 核并发自动合成调度、共享库存批量补料与缓存接力
│           ├── MainActivity.java            # Android WebView 宿主、GTBridge 与存档生命周期
│           └── MiniJson.java                # 零依赖纯 Java JSON 解析器
├── desktop/
│   ├── Desktop.java                         # 桌面端 Java HTTP 回环服务与模拟进程入口
│   ├── desktop.js                           # 桌面端 Bridge 适配、快捷键（1–6）与滚轮增强
│   ├── web.js                               # 浏览器 WebUI 模式保存按钮扩展
│   ├── window.py                            # PySide6 / Qt WebEngine 无边框桌面外壳
│   ├── build.ps1                            # jpackage 打包桌面 Java 引擎脚本
│   ├── build-qt.ps1                         # PyInstaller 打包 Windows Qt 便携版脚本
│   ├── smoke.cjs                            # 桌面端冒烟测试
│   └── Qt.txt / README.txt / WebUI.txt      # 分发说明文档
├── tests/                                   # 自动化回归、严格可达性 BFS 与差分测试
├── tools/                                   # 图鉴与配方数据构建脚本
└── docs/                                    # 各版本开发与发布说明（1.5.0 → 1.19.0）
```

---

## 本地构建与测试

### 1. 构建 Android Debug APK
需要 JDK 17+ 与 Android SDK Platform 35 / Build Tools 35.0.0：

```powershell
$env:ANDROID_HOME = "<你的 Android SDK 路径>"
.\gradlew.bat assembleDebug
```
产物位于 `app/build/outputs/apk/debug/app-debug.apk`。

### 2. 构建 Windows x64 Qt 便携版
需要 JDK 21（含 `jpackage`）以及安装了 `PySide6` 与 `PyInstaller` 的 Python 环境（默认 `build/qtfast/Scripts/python.exe`）：

```powershell
powershell -ExecutionPolicy Bypass -File desktop/build-qt.ps1
```
产物输出在 `build/qt-<timestamp>/dist/GTNH-Stargate/`，内含 `GTNH-Stargate.exe`、`engine/`、`_internal/` 与 `saves/`。

### 3. 运行测试与校验
```powershell
node --check app/src/main/assets/app.js
node --check app/src/main/assets/grid.js
node --check app/src/main/assets/registry.js
node --check app/src/main/assets/sprites.js
node --check desktop/desktop.js
node tests/catalog-check.cjs
node tests/touch.cjs
```
> 若 Playwright 安装在 `build/webtest/node_modules`，执行 `touch.cjs` 前请先设置 `$env:NODE_PATH = "D:\Data\GTM\build\webtest\node_modules"`。

---

## 版本历史

| 版本 | 核心更新 | 说明文档 |
| --- | --- | --- |
| **v1.19.0** | 大型 QoL 与体验重构：框选/蓝图/命名区域、AE2 终端与交互合成树、机器高级面板与状态细分、GTL 电网监视终端与趋势图、发电机燃料策略、ME 速率与锁仓详情、全厂诊断中心、NEI 材料树/计算器、多存档槽/两步校验导入/原子保存与防闪屏修复 | [docs/1.19.0.md](docs/1.19.0.md) |
| **v1.18.0** | 三层储能与 12 阶电池、蒸汽 8x/64x、动力仓与 40×40 扩建、AE2 64核/16G防抢料缓存、mB/B 流体对齐、NEI 拼音检索、艾萨/生化/镧处/硅岩/核电/聚变/AE2/DTPF 全产线与 21 台新巨构、终局压测 P0/P1/P2 优化（协作计电、虚拟滚动、限流、折叠批量与低性能动态刷新） | [docs/1.18.0.md](docs/1.18.0.md) |
| **v1.17.0** | ME 库存请求、矿物轮换、机器库存与批量操作、Qt 存档反馈 | [docs/1.17.0.md](docs/1.17.0.md) |
| **v1.16.0** | AE2 CPU 升级至 16 核（LuV）与并行升级至 512x（IV）、多机协作调度、右上角进度/完成/一键放置 HUD、独立侧栏 NEI 配方浏览器、任务书 3×4 对齐与新增/补料闪屏根治 | [docs/1.16.0.md](docs/1.16.0.md) |
| **v1.15.0** | 新增 PIN 任务追踪（工厂左上角常驻进度与一键领取）、顶栏改为 MC 标准 TPS（悬停显示 MSPT）、机器设置就地更新与全站防闪屏重构 | [docs/1.15.0.md](docs/1.15.0.md) |
| **v1.14.1** | 修复 PC 鼠标快速移动闪屏、修复建造/搬迁选中落点后选框跟随鼠标、修复双端激活配方卡对比度 | [docs/1.14.1.md](docs/1.14.1.md) |
| **v1.14.0** | 正式推出 Windows Qt 桌面版、库存收藏（PIN）与工厂左上角常驻 I/O、PC 视图深度适配、悬停检查与碰撞预览、产线检索定位、焦炉/土高炉配色互换 | [docs/1.14.0.md](docs/1.14.0.md) |
| **v1.13.0** | AE 共享库存批量补料工作台（`planBatch` / `submitBatch`），随后完成移动端工厂 UI 与紧凑 AE2 依赖树重绘（`ui/v1.13.0-redesign`） | [docs/1.13.0.md](docs/1.13.0.md) |
| **v1.12.0** | 竖屏引导/滚动回弹/误触修复、画布 `ME` / `ME*` 接入徽标、升压部件对齐 GTNH 造价 | [docs/1.12.0.md](docs/1.12.0.md) |
| **v1.11.0** | 完整 14 阶 GTNH 加热线圈（`1800K → 14400K`）、LuV–UEV 部件与全结构多方块造价 | [docs/1.11.0.md](docs/1.11.0.md) |
| **v1.10.0** | 全量 385 物品统一 Modernity-GTNH 贴图、补齐 MV–LuV 部件闭环 | [docs/1.10.0.md](docs/1.10.0.md) |
| **v1.9.0** | 终末地风格图形化图鉴、正交任务依赖树、手动/自动旋转与轻量化引导 | [docs/1.9.0.md](docs/1.9.0.md) |
| **v1.8.0** | 真正 4-CPU 并发自动合成、样板锁、电容缓冲与安培遥测、维护度与仓口升级 | [docs/1.8.0.md](docs/1.8.0.md) |
| **v1.7.0** | 横屏工作台、终末地 UI 精修、AE2 网格/递归依赖树双视图 | [docs/1.7.0.md](docs/1.7.0.md) |
| **v1.6.0** | 概率副产物结算、多方块四段工作模式、铂族→稀土→硅岩→星门贯通测试 | [docs/1.6.0.md](docs/1.6.0.md) |
| **v1.5.0** | GTNH 2.9.2 离线图鉴、递归合成队列、手动升压与多方块并行限制 | [docs/1.5.0.md](docs/1.5.0.md) |

---

## 致谢与声明

- 本项目并非 **GregTech: New Horizons (GTNH)** 官方产品，仅供个人学习、交流与游玩使用。
- 游戏中涉及的 GTNH 配方体系、名称概念及 Modernity-GTNH 等第三方材质资源的权利均归各自原作者所有。
- Windows 桌面版使用 **PySide6**、**Qt WebEngine** 及其 Chromium 组件（相关开源许可随桌面包 `licenses/` 目录分发；LGPL 合规信息见 [Qt Licensing](https://www.qt.io/licensing/open-source-lgpl-obligations)）。
