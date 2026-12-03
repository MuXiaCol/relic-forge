# 迭代 3：多显示器 / 高 DPI 窗口修复（v1.1.1，2026-12-03）

> 背景：用户反馈「主屏（125%）正常，拖到副屏（150%）后界面变成窄屏堆叠的单栏布局（图二），再拖回主屏也没有恢复（图三），且要滚轮往下翻才能看到启圣之尘寻优」。
> 本轮只改 C# 窗口层与版本展示，**不碰引擎、概率与省树脂公式**，UI 结构与计算口径零改动。

---

## 1. 症状与根因

| 阶段 | 现象 | 日志证据 |
|---|---|---|
| 主屏 125% | 正常两栏布局 | `dpi=120 scale=1.250 client=1536x1050`，CSS 视口 `1230x840 dpr=1.25` |
| 拖到副屏 150% | 变成单栏堆叠（图二） | 视口先短暂 `1056x768` / `1024x700`，再变 `1414x840`——**CSS 宽度掉到 1080 断点以下** |
| 拖回主屏 | 布局没恢复（图三） | 视口变成 `1698x1008`（不是 1230x840），页面按错误尺寸排版 |

根因是 WinForms 默认的 `WM_DPICHANGED` 处理：系统按「保持物理尺寸」给一个 `suggestedRect`，窗口物理像素不变、DPR 变大后，WebView2 的 CSS 视口就缩水（1536/1.5 ≈ 1024），触发 `@media (max-width: 1079px)` 的单栏堆叠；拖回来时同理回不去。之前的 `OnDpiChanged → ApplyScale` 也会被默认处理覆盖，形成双写打架。

## 2. 修复内容（`src/AppWindow.cs`）

1. **接管 `WM_DPICHANGED`**：先让 `base.WndProc` 完成 DPI 记账，再按「base DIP 尺寸 × 新 DPI」强制落一次窗口尺寸；`BeginInvoke` 里再落一次并同步 WebView 边界，防止被 WinForms 的默认缩放覆盖。效果：跨屏前后 CSS 视口恒为 `1230x840`，媒体查询不再误判。
2. **先定位到目标显示器，再取 DPI**：`CurrentWindowDpi()` 用 `GetDpiForWindow`（句柄创建后取窗口真实所在显示器），替代构造期的 `DeviceDpi`；启动时若上次窗口在 150% 副屏，首帧就是正确尺寸。
3. **base 尺寸跟随用户拖拽**：新增 `ResizeEnd → SyncBaseSizeFromClient()`，用户改过窗口大小后按 `ClientSize / scale` 记新的 base DIP 尺寸，跨屏时按新尺寸缩放，不会被重置回默认大小。
4. **跨屏后拉回工作区**：`ClampIntoWorkingArea()` 防止放大后的窗口悬在屏幕外；`SyncWebViewBounds()` 补一次子控件尺寸同步。启动时也走同一钳制——上次关窗的位置如果因为换分辨率/缩放/拔插显示器而越界，会先拉回目标屏工作区，不会开在屏幕外。
5. **尺寸钳制按窗口真实落点选屏**：`ApplyScale` 用「窗口将要落位的矩形」判断目标显示器，避免句柄创建前 `Screen.FromControl` 取到错误屏幕导致高度/宽度钳制失效。
6. **版本号单一来源**：`ui/index.html` 的 `#appVersion` 是唯一来源，`render.js` 读取初始文本（此前 render.js 里硬编码 `v1.1`，页面写的 v1.1.1 会被渲染覆盖）。
7. **调试口**：新增环境变量 `RELICFORGE_DEBUG_PORT`（给 WebView2 开 CDP 远程调试端口，便于自动化跨屏测试）；`RELICFORGE_DIAG=1` 时把每次 DPI 变化后的 CSS 视口写进日志。配套 `node tools/dpi-check.mjs` 可在任意时刻输出当前视口/DPR/布局方向并截图。

## 3. 验证（2026-12-03 本机双屏：主屏 2560×1440@125%，副屏 2133×1333@150%）

- 用 CDP 自动化跑了「启动→主屏→副屏→主屏→副屏→主屏」6 个阶段：
  - 每一阶段 CSS 视口都是 `1230x840`，`flexDirection=row`（不再堆叠），`docScrollWidth == innerWidth`（无横向溢出）；
  - 物理窗口尺寸随 DPI 正确变化：125% → `1536x1050`，150% → `1844x1260`；
  - 回主屏后布局与出发时一致，无残留。
- 启动场景：上次关窗在副屏，重新启动直接以 `dpi=144 / 1844x1260 / 视口 1230x840` 打开；关窗在主屏则 `dpi=120 / 1536x1050`。
- 越界位置启动：把 `window.json` 手工改成 `(500,1200)` / `(-2500,1300)` 再启动，窗口会被拉回目标屏工作区（y 钳到 108 / 212），不会开在屏幕外。
- 过渡瞬间（<150ms）会有一次 `1024x700` 的中间态，之后稳定回 `1230x840`；这是 WebView 合成器异步更新 DPR 的固有间隙，肉眼只在拖拽跨屏的瞬间可见，不影响结果。
- 回归：引擎 + 数据测试 `90/90` 通过；UI e2e（mock，1440×900，data/dust 深浅 4 场景）0 console error；`build.ps1 -Smoke` 通过；exe 内嵌 UI 版本显示 `v1.1.1`。

## 4. 边界

- 窗口尺寸按 **DIP** 记忆（跨屏视觉大小一致、布局不变），因此 150% 屏上的物理像素会变大；若目标屏工作区放不下，会先钳到工作区尺寸，此时可能出现滚动。
- 过渡期的单帧堆叠闪烁没有做额外遮罩（代价大于收益）；如后续需要，可在 DPI 变化时给 WebView 加一层 150ms 的淡出/定位锁。
- 断点仍是 1080px：真实窄窗口（<1080 CSS）继续单栏堆叠，这是设计行为，不是 bug。

## 5. 涉及文件

- `src/AppWindow.cs`：`WM_DPICHANGED`、`CurrentWindowDpi`、`ApplyScale`、`SyncBaseSizeFromClient`、`ClampIntoWorkingArea`、`SyncWebViewBounds`、`RELICFORGE_DEBUG_PORT`
- `ui/js/ui/render.js`：版本号读取改为单一来源
- `ui/index.html`、`src/RelicForge.csproj`、`package.json`：版本号 1.1.1
