# 圣遗物工坊 · relic-forge

一个 Windows 桌面工具：用你公开的原神角色展柜数据（Enka.Network），计算 **启圣之尘重塑** 与 **祝圣之霜定向合成** 的最优方案。

按《原神圣遗物「启圣之尘」与「祝圣之霜」最优解计算器技术规范 (v2)》实现：精确 PMF 求解，不是蒙特卡洛跑图；UI 为深/浅双主题的卡片式布局（风格参考 auto-hub）。

![主界面](docs/screenshots/main-light.png)

## 能做什么

- **一键导入**：输入 UID 拉取展柜（9~10 位），或导入/粘贴 Enka JSON、加载内置示例；断网也能演示。
- **精确概率**：重塑形态用「下界堆叠二项」保底分布（k=2/3/4），祝圣之霜按锁定 2 词条 + 无放回加权抽样；输出胜率、正收益截断期望、P50/P90、倒退风险。
- **双模式估值**：
  - A 加权有效词条：社区评分口径，小词条按角色实时白值动态折算；
  - B 实战面板稀释（默认）：把候选圣遗物换进当前面板，按 5 套通用模板（攻击/生命/防御直伤、精通双暴、纯精通剧变、纯功能辅助）算相对提升，自动处理暴击溢出、充能底线与天赋阈值降权。
- **等价节省体力**：把提升折算成期望树脂（精确掉落尾概率，按有效主词条池联合计算）。
- **自动寻优**：启圣之尘遍历每件圣遗物 6 种目标词条组合；祝圣之霜在主词条池内遍历目标组合；支持单角色 5 部位与跨角色展柜榜单。
- **角色解耦**：内置 47 个常见角色 / 51 套流派预设，未收录角色按 Enka 实装面板自动反推，所有参数都可在界面上实时微调。

## 截图

| 浅色 · 主界面 | 深色 · 启圣之尘 6 组合与分布 |
|---|---|
| ![浅色](docs/screenshots/main-light.png) | ![深色](docs/screenshots/dust-dark.png) |

| 祝圣之霜求解 | 全展柜榜单 |
|---|---|
| ![霜求解](docs/screenshots/synth-light.png) | ![榜单](docs/screenshots/rank-light.png) |

## 使用

1. 双击 `relic-forge.exe`（需要 Edge WebView2 Runtime，Win10/11 一般自带；本机缺运行库时 Windows 会提示安装）。
2. 游戏内「设置 → 隐私 → 角色展柜」打开并放入角色，然后在软件里输入 UID → 拉取。
3. 选角色（自动套用预设/反推流派），右侧即为启圣之尘与祝圣之霜推荐；改权重、Buff、充能线等会实时重算。
4. 不想联网可点「加载示例」，内置一份 4 角色 × 5 件 +20 五星的 demo。

> 祝圣之霜单槽全组合求解约 3~4 秒、跨角色榜单约 30 秒（精确枚举的固有成本），界面已做分片进度 + 可取消提示；单角色单槽的启圣之尘分析是毫秒级的。

## 构建 / 开发

环境：.NET 8 SDK、Node 20+、PowerShell 7、Edge（截图工具用）、WebView2 Runtime。

```powershell
# 发布单文件 exe（UI 会被压进 exe，输出 publish/relic-forge.exe）
pwsh build.ps1

# 构建 + 启动截图冒烟测试
pwsh build.ps1 -Smoke

# 引擎/数据单测（Node 24 的 --test 只接受 glob）
node --test "tests/engine/**/*.test.mjs" "tests/data/**/*.test.mjs"

# 独立蒙特卡洛校验（22 项、184 行对拍，约 31s）
node --test "tests/verify/**/*.test.mjs"

# 本地 UI 联调（浏览器打开 http://127.0.0.1:8123/，支持 ?mock=1 / ?demo=1 / ?scene=dust）
node tools/serve-ui.mjs

# 数据重建（从 Enka API-docs 的 store/gi 生成 ui/data/*.json；presets/demo 为人工维护，脚本只校验）
python tools/build-data.py
```

目录结构：

```
src/                C# 外壳（无边框 WebView2 窗口、Enka 代理、持久化、截图模式）
ui/index.html       界面骨架
ui/css/             设计 token 与组件样式（对齐 auto-hub 风格）
ui/js/ui/           界面逻辑（渲染、桥接、格式化、场景/截图钩子）
ui/js/engine/       计算引擎（纯 ES Modules，可在 Node 下单测）
ui/data/            静态数据：副词条档位、主词条值、套装名、角色表、预置、demo
tests/engine/       引擎单测（含固定种子 MC 对拍）
tests/verify/       独立 MC 参考实现与规范审计（不改引擎，只出报告）
tools/              构建数据、联调、截图、性能自查工具
docs/contracts.md   开发契约（模块接口与计算模型细则）
docs/verify-report.md  独立校验报告（审计表 + 对拍数值 + 问题闭环）
```

## 计算口径（摘要）

- 五星 +20：初始 3 词条 N=4、初始 4 词条 N=5；每档在 {0.7, 0.8, 0.9, 1.0} 中等概率抽取，档位值取游戏数据表里的精确绝对值。
- 启圣之尘保留 4 条副词条初始值，只重排 N 次强化；保底命中 2 条目标的次数 H 服从 `P(H=k)=Σ_{j≤k}C(N,j)/2^N`、`P(H=h)=C(N,h)/2^N (k<h≤N)`，**不是**条件概率重归一。
- 最终收益按「可以维持原状」取 `max(V_old, V_new)`，只统计正收益部分；树脂按 `R(v)=20/(1.065×0.5×0.2×S_slot(v))`，在期望落点处差分（`saved = R(旧值+EΔ) − R(旧值)`，R 随估值递增）。
- A 模式只评副词条（主词条不参与，祝圣之霜跨主词条比较请用 B 模式）；充能底线、暴击截断、阈值分段两模式一致。
- 数据来源：[Enka.Network API-docs](https://github.com/EnkaNetwork/API-docs)（`store/gi`）与公开角色展柜接口。

## 已知限制

- 估值是「相对比较」：不含套装效果、队伍搭配、反应覆盖率、抗性/防御、技能倍率等外部乘区，面板数据也受 Enka 展柜快照时点影响。
- 祝圣之霜单槽全组合与跨角色榜单是精确枚举，耗时 3~4s / ~30s；单角色单槽尘埃分析为毫秒级。
- Enka 的 `setNameTextMapHash` 对超老展柜快照可能查不到中文名（例：内置 demo 的 2021 年数据），界面按 `setId` 兜底套装名，不影响数值。

## 校验结果

- 引擎单测 + 数据测试：**76 / 76 通过**
- 独立校验（`docs/verify-report.md`）：**22 / 22 测试、184 / 184 对拍/审计行 PASS**；与独立蒙特卡洛对拍最差均值相对误差 1.73e-4、胜率绝对误差 1.88e-3、正收益期望 1.88e-2。
- 版本指纹与性能明细见 `tests/verify/engine-hashes.txt`、`tests/verify/perf-result.json`。

## 免责声明

非米哈游官方工具，不涉及账号登录。面板数据来自 Enka.Network 的公开角色展柜；结果仅供决策参考，请遵守游戏与 Enka 的使用条款。
