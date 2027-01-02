# 格雷星门工坊 · GTNH Stargate Workshop

> 受 **GregTech: New Horizons (GTNH)** 启发的本地离线工业模拟与产线规划游戏，提供 **Android** 与 **Windows x64 Qt 桌面端**双平台体验。
> 采用 **Java 原生生产模拟引擎 + Web 前端界面**架构，无需联网、无需 Minecraft 环境，从蒸汽时代一路推进至星门终局。

[![Latest Release](https://img.shields.io/github/v/release/FEFLO6577/gtnh-stargate-workshop?label=Release&color=ffea00&style=flat-square)](https://github.com/FEFLO6577/gtnh-stargate-workshop/releases/latest)
![Version](https://img.shields.io/badge/Version-v1.17.0-141517?style=flat-square)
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

**格雷星门工坊**将 GTNH 漫长的科技攀升、多方块工业布局、电路号管理、电压超频、电网电容缓冲、AE2 自动合成以及星门终局巨构浓缩为一套**随时可玩、完全本地运行**的网格化工厂模拟游戏。

- **真·原生模拟引擎**：所有资源产耗、缺料/堵线/降频判断、概率副产物期望、4-CPU 并发自动合成、离线结算均由本地 Java `SimulationEngine` 实时计算；前端只负责终末地工业风格（Endfield Industrial UI）的视觉渲染与交互。
- **双端统一体验**：Android 端通过 WebView + `GTBridge` 桥接原生引擎；Windows PC 端通过 **PySide6 / Qt WebEngine** 封装独立窗口，并内置 `jpackage` 精简 Java 运行时与本地回环 HTTP 服务，解压即玩。
- **零外部依赖**：无需安装 Minecraft、Java 或 Python，全部图鉴、配方、材质与模拟逻辑均离线内置。

---

## 内容规模

当前 **v1.17.0** 数据目录（`catalog.json`）：

| 维度 | 数量 / 范围 |
| --- | --- |
| 电压等级 | **16** 阶（`Steam` → `ULV` → `LV` → … → `UXV` → `MAX`） |
| 物品与流体 | **471** 种（全量采用 Modernity-GTNH 现代化贴图风格） |
| 机器总数 | **144** 台（单方块 **22** 台 + 多方块 **122** 台） |
| 多方块来源分布 | `GTNL` 50 · `GTNH` 46 · `TST` 21 · `MAGIC` 3 · `BEE` 1 · `CROP` 1 |
| 可执行配方 | **697** 条（含概率副产物、多模式与电路号分支） |
| 加热线圈 | **14** 阶 GTNH 真实线圈（`1800K` → `14400K`） |
| 工厂分区 | **4** 个共享 ME 库存的独立分区（主工业区 / 石化铂系 / 魔法生态 / 聚变巨构，每区可扩建至 `20×20`） |
| 任务系统 | **12** 个章节 / **59** 个任务（正交依赖树展示） |
| 自动合成 | 可升级 **4→6→8→12→16** 颗并发 AE2 CPU（并行 **8x→512x**，每颗最多排队 **16** 单） |

---

## 下载与安装

前往 [**Releases**](https://github.com/FEFLO6577/gtnh-stargate-workshop/releases/latest) 下载最新版本：

| 平台 | 文件名 | 环境要求 | 安装 / 运行方式 |
| --- | --- | --- | --- |
| **Android** | `GTNH-Stargate-v1.17.0-debug.apk` | Android 7.0+（`minSdk 24` / `targetSdk 35`） | 直接安装 APK 即可离线运行（升级前请先备份存档码） |
| **Windows x64** | `GTNH-Stargate-v1.17.0-Qt-Windows-x64.zip` | Windows 10/11 x64 | 完整解压至**可写目录**，双击 `GTNH-Stargate.exe` 启动 |

> **提示**：Windows Qt 便携版包含 `engine/`（Java 模拟引擎）与 `_internal/`（PySide6 / Qt WebEngine 运行库），请保留同目录结构。若从旧版 WebUI 迁移，只需在关闭两边程序后将旧版 `saves/save.json` 复制到新版 `saves/` 目录即可。

---

## 核心玩法与特性

### 1. 网格工厂与贴墙联动（Wallshare）
- 四大车间分区共享同一份 ME 仓储与电网/蒸汽管网，支持平滑缩放、拖动与物流连线动态示意。
- 同类机器紧邻摆放自动触发 **WS（Wallshare）**：速度 `+15%`，能耗 `-10%`；鸿蒙之眼注入器紧邻鸿蒙之眼额外提速 `+45%`。
- 单方块与多方块机器均支持电压升级（按 GTNH 真实部件造价核算外壳、马达、活塞、泵、机械臂、传送带与电路）；多方块支持**工作模式切换**（标准 / 高速 / 节能 / 富集）、**维护度检修**、**仓口等级升级**与**并行上限限制**。
- **建造与搬迁实时碰撞预览**：放置或搬迁时，画布实时以绿色（可放）/ 红色带斜叉（冲突）高亮提示落点；PC 端鼠标悬停机器即可弹出信息卡查看电压、坐标、状态、配方与速率。

### 2. ME 仓储、库存收藏（PIN）与常驻 I/O
- 支持网格/列表双视图切换、关键词与分类检索、净消耗短缺筛选、溢流阀（`VOID`）开关与单品产耗配方溯源。
- **收藏（PIN）功能**：在 ME 仓储或物品详情点击 `★` 收藏物品后，物品自动置顶并可在 `已收藏` 筛选中查看；同时在**工厂区左上角常驻 `#pinHud` 监控面板**，实时显示：
  - 物品图标、名称与溢流标记（`V`）
  - 当前库存量（流体自动带 `L` 单位）
  - 实时产入 **`I`**、消耗 **`O`** 与净流速
  - 支持点击直达配方详情、单条取消收藏、清空与折叠/展开（PC 按 `G` 快捷折叠）

### 3. AE2 4-CPU 自动合成与一键补料工作台
- 将机器接入 ME 网络后，即可使用 **4 颗独立合成 CPU** 并发排产（支持**样板锁**避免误调度）。
- **双视图规划终端**：支持「网格清单」与「递归依赖树」双视图切换，可展开全屏浏览大型合成树；取消任务自动退回未耗原料与中间品。
- **AE 共享库存批量补料工作台**：在建造目录、机器升压、多方块替换与特殊升级界面缺料时，点击 **「AE 补料」** 即可按共享库存一次预览并批量提交缺失零件，支持勾选重算、直达依赖树（`树`）与查看上游来源（`源`）。

### 4. 产线监控、瓶颈诊断与一键定位
- 实时统计运行中与异常机器数，支持按产线类别（蒸汽/采矿/发电/冶金/石化/化工/铂系/独居石/超纯水/硅岩/聚变/电路/终局巨构/星门/魔法/养蜂杂交）、仅看瓶颈或订单筛选。
- 新增**关键词搜索**（机器名、配方、产物、分区），每台机器卡片均提供 **「定位」** 按钮，一键切换至对应分区并居中聚焦画布目标。

### 5. 工业图鉴、巨构特化与任务书
- **图形化离线图鉴**：基于本地 GTNH `zh_CN.lang` 译名与配方表整理，可检索全部可建造机器与对应图形化配方流程。
- **巨构特化系统**：14 阶加热线圈升级、超纯水（G1–G8）调谐、养蜂与杂交基因培育、ME 仓储扩容、神之锻炉、鸿蒙之眼与星门终局总装。
- **任务书**：正交依赖树展示 12 章节 59 个任务，点击节点查看前置、目标与奖励；有可领取奖励时导航栏亮起绿点提示。

---

## 操作与快捷键

### PC 桌面端（Windows Qt 版）

| 按键 / 操作 | 功能 |
| --- | --- |
| `鼠标左键拖拽` / `中键拖拽` | 平移工厂画布 |
| `鼠标滚轮` | 围绕光标位置缩放画布 |
| `悬停机器` | 显示电压、坐标、状态、配方与速率信息卡 |
| `右键` / `Esc` | 退出建造/搬迁模式，或关闭当前弹窗 |
| `1` – `5` | 切换主页面（工厂 / 产线 / ME 仓储 / 巨构特化 / 任务书） |
| `B` | 打开机器建造目录 |
| `P` | 暂停 / 继续模拟 |
| `F` | 居中并适应当前工厂区视图 |
| `M` | 开关物流示意连线 |
| `G` | 收起 / 展开左上角 PIN I/O 面板 |
| `/` 或 `Ctrl + K` | 聚焦当前页面搜索框 |
| `+` / `-` | 放大 / 缩小画布 |
| `Ctrl + S` | 立即保存进度 |
| `F11` | 切换无边框全屏 |

- 标题栏支持拖动、双击最大化/还原，并实时显示模拟运行状态（`● RUNNING` / `● PAUSED`）与快捷打开「存档目录」按钮。

### Android 移动端
- **单指拖动**平移画布，**双指捏合**或右下角 `+` / `-` 缩放，点击空地确认建造/搬迁选址。
- 顶部旋转按钮可在 **自动 / 横屏 / 竖屏** 之间切换，支持手机横屏工作台与竖屏紧凑布局。
- 右上角 `?` 随时打开机制速查手册，或重看 4 步轻量化开局提示。

---

## 存档管理与跨平台迁移

- **存档格式**：统一使用 `v:6` JSON 格式，Android 与 Windows Qt 版之间可通过 **「任务书 → 存档管理」** 导出 / 导入同版本 Base64 存档码互通。
- **Windows Qt 版存档位置**：解压目录下的 `saves/save.json`（上次启动/导入/重置前的自动备份为 `previous.json`），游戏每 10 秒自动保存；主题、收藏清单（PIN）与布局偏好独立存储在 `saves/.web/` 中，便携移动整个文件夹后仍可保留。
- **Android 覆盖升级提示**：调试版 APK 的签名可能与旧包不同，覆盖安装前请务必先导出存档码备份。

---

## 技术架构与目录结构

```text
gtnh-stargate-workshop/
├── app/
│   ├── build.gradle                         # Android 应用配置（versionCode 19 / 1.17.0）
│   └── src/main/
│       ├── assets/
│       │   ├── index.html                   # 主界面结构（双端共用）
│       │   ├── styles.css                   # 终末地工业视觉体系 + 响应式/桌面端样式
│       │   ├── app.js                       # 前端控制器（UI、PIN I/O、AE 终端、任务树、Mock）
│       │   ├── grid.js                      # 工厂网格 Canvas（渲染、缩放、物流连线、悬停与碰撞预览）
│       │   ├── sprites.js                   # 贴图图集与 2.5D 等距多方块绘制
│       │   ├── registry.js                  # 独立 NEI 物品与配方浏览器（书签 / 配方 / 用途 / 机器表）
│       │   ├── catalog.json                 # 465 物品 / 144 机器 / 689 配方 / 14 线圈 / 59 任务数据
│       │   ├── atlas_items.png              # Modernity-GTNH 物品图集
│       │   ├── atlas_machines.png           # 机器外观图集
│       │   └── registry/                    # 离线分片图鉴数据
│       └── java/com/gtnh/stargate/
│           ├── SimulationEngine.java        # 本地生产模拟引擎（资源、电力、蒸汽、任务、升级）
│           ├── CraftingCPU.java             # 4-CPU 并发自动合成规划与共享库存批量补料
│           ├── MainActivity.java            # Android WebView 宿主、GTBridge 与存档生命周期
│           └── MiniJson.java                # 零依赖纯 Java JSON 解析器
├── desktop/
│   ├── Desktop.java                         # 桌面端 Java HTTP 回环服务与模拟进程入口
│   ├── desktop.js                           # 桌面端 Bridge 适配、快捷键与滚轮增强
│   ├── web.js                               # 浏览器 WebUI 模式保存按钮扩展
│   ├── window.py                            # PySide6 / Qt WebEngine 无边框桌面外壳
│   ├── build.ps1                            # jpackage 打包桌面 Java 引擎脚本
│   ├── build-qt.ps1                         # PyInstaller 打包 Windows Qt 便携版脚本
│   ├── smoke.cjs                            # 桌面端冒烟测试
│   └── Qt.txt / README.txt / WebUI.txt      # 分发说明文档
├── tests/                                   # 自动化回归与差分测试（catalog / touch / parity）
├── tools/                                   # 图鉴与配方数据构建脚本
└── docs/                                    # 各版本开发与发布说明（1.5.0 → 1.17.0）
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
