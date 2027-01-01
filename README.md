# 格雷星门工坊 1.9.0 真机体验精修版

363 种物品和流体、144 种机器（122 种多方块）、578 条可执行配方。完成终末地风格图形化工业图鉴（本地 GTNH `zh_CN.lang` 配方表汉化）、16 个真加热线圈升级与配件联动、手动/自动屏幕旋转按钮、简洁机制手册与柔和引导、正交任务依赖树、自定义选择弹窗，以及全量物品/多方块图标与译名核查修正。详见 [1.9.0 开发说明](docs/1.9.0.md)。

## 1.8.0 基线

358 种物品和流体、144 种机器（122 种多方块）、568 条可执行配方（含 14 条概率副产物配方与 16 条高阶专属/零件联动配方）。新增真正 **4-CPU 并发自动合成**、独立样板锁、电网电容缓冲与安培遥测、确定性优先级抢料、多方块维护度与仓口等级升级、自适应离线结算对齐。详见 [1.8.0 开发说明](docs/1.8.0.md)。

## 1.7.0 基线

358 种物品和流体、144 种机器（122 种多方块）、552 条可执行配方（含 14 条概率副产物配方）。本版启用全应用横屏自适应模式，按终末地工业风格精修整体 UI（ME 产耗简报行、高对比配方槽位卡、建造双列网格），并将 AE 合成终端重塑为「CPU 栏 + 网格/递归依赖树双视图 + 固定操作底栏」工作台。详见 [1.7.0 说明](docs/1.7.0.md)。

## 1.6.0 基线

358 种物品和流体、144 种机器（122 种多方块）、552 条可执行配方（含 14 条真实概率副产物配方）。新增概率副产物结算与 ME 规划安全过滤、多方块四段工作模式切换（标准 / 高速 / 节能 / 富集）、专属化工表追加，以及铂族→稀土→硅岩→星门全段贯通测试。变更、边界与复现步骤见 [1.6.0 开发说明](docs/1.6.0.md)。

## 1.5.0 基线

358 种物品和流体、144 种机器（122 种多方块）、517 条可执行配方。新增整合包离线图鉴、递归合成队列、手动升压和多方块并行限制。使用方法、原包范围与复现步骤见 [1.5.0 交接文档](docs/1.5.0.md)。

## 1.4.0 基线

该版为 302 种物品、104 台机器（含 82 台多方块）和 291 条配方。操作、迁移、测试与后续计划见[开发审查与协作](docs/开发审查与协作.md)。以下为 1.3.0 恢复基线。

# 格雷星门工坊 · GTNH/Stargate Grid (APK 恢复工程)

这是从用户保存的 **gtnh-stargate-v1.3.0.apk** 恢复并重建的 Android Studio 工程。不是 Gemini 原始 Git 历史的备份；原始注释、局部变量名称、构建脚本和未打包开发素材通常无法从 APK 无损取回。

- 包名：`com.gtnh.stargate`
- 版本：1.3.0（versionCode 4）；minSdk 24，targetSdk/compileSdk 35
- Android WebView + Java 原生生产模拟，完全本地运行；前端非独立生产引擎。
- APK 内的 9 个 Web 资源和 15 个 PNG 启动图标逐字节校验，全部一致。
- 配方目录保留 16 个电压阶段、253 个物品、74 台机器、212 条配方、5 级线圈、12 个任务章节与 59 个任务。
- 3 个 JADX 无法正常反编译的方法（`tick`、`upgradeSpecial`、`hasMachineOrUpgrade`）按原始 DEX 指令恢复；修补了反编译造成的外部合成 Lambda 引用和局部变量问题，未将模拟逻辑替换为浏览器 mock。

## code map

| 文件 | 用途 |
| --- | --- |
| `app/src/main/assets/app.js` | UI、交互、GTBridge 接口、存档界面 |
| `app/src/main/assets/grid.js` / `sprites.js` | 工业网格、绘图 |
| `app/src/main/assets/catalog.json` | 物品、机器、配方、任务等全量数据 |
| `app/src/main/java/com/gtnh/stargate/SimulationEngine.java` | 本地生产模拟、资源、电力、蒸汽、任务、升级 |
| `MainActivity.java` | Android WebView、GTBridge、生命周期、读写本地存档 |
| `MiniJson.java` | 纯 Java JSON |
| `docs/bytecode-reference/` | 原始三段关键方法的 DEX 指令清单，便于后续核对 |
| `tests/EngineParity.java` | JVM-only 引擎差分回归测试 |
| `docs/original-asset-hashes.json` | 输入 APK 与原始资源 SHA-256 清单 |

## 构建

安装 Android Studio、JDK 17、Android SDK Platform 35 / Build Tools 35.0.0，使用项目根目录打开工程并同步 Gradle（AGP 8.7.3，Gradle 8.9）。

```bash
./gradlew assembleDebug
# Windows: gradlew.bat assembleDebug
```

产物为 `app/build/outputs/apk/debug/app-debug.apk`。本工程不包含签名私钥或个人存档。若新 APK 与原 APK 签名不同，Android 不允许直接覆盖安装。先在原 APK 内导出存档，备份后考虑安装新的调试版；正式升级必须使用原签名私钥（APK 中仅有签名证书，不能恢复私钥）。

## 恢复验证

原始 DEX 经 dex2jar 转换为测试基准（不是编译输入），和恢复后的 Java 在同一 JVM 上比较：初始生产 30 tick、180 个不同生产线场景（每组随机布置 25 台机器，包含满仓、缺料、电压、停机、特殊升级）、132 次特殊升级调用与存档导入/导出。5907 行输出逐行核对，数值在 1e-9 相对误差 / 1e-8 绝对误差内一致；存档 JSON 除时间戳完全一致。原始转换 JAR 由于转换工具遗漏 stack map，在比较时使用 JDK 17 `-Xverify:none`，并未修改原 APK。

这证明已覆盖的原生模拟路径行为匹配，不代表所有 UI/Android 生命周期路径都经过真机测试。未恢复原签名私钥、原仓库历史或未打包的源码。游戏及其第三方素材的权利仍归各自权利人，本工程供原用户私下开发，不是 GTNH 官方产品。


实际构建记录：2027-01-01，JDK 17 / SDK 35 / AGP 8.7.3 / Gradle 8.9：`assembleDebug` BUILD SUCCESSFUL（33 个任务执行）；APK 签名验证通过、包名/版本一致，重新打包的 9 个 Web 资源哈希与原 APK 一致。
