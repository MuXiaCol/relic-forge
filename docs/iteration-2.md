# 迭代 2 增量修改规格（2026-12-03）

> 背景：用户确认底层概率与省树脂公式（`resin.js` / `metrics.js`）无误，**禁止改动这些数学公式**。
> 本轮只做定点增量修改，保持现有架构与 auto-hub 极简 UI 风格，不推倒重写。
> 基线：仓库 HEAD 已包含 v1.0（76 项引擎/数据测试 + 22 项独立校验全绿）。开工前先 `git status` 确认工作区干净。
> 规范与旧契约仍看 `docs/contracts.md`；本文件是**本轮的唯一增量契约**，与旧契约冲突时以本文件为准。

---

## A. 数据分析与预设（data-dev）

### A1. `ui/data/chars.json` 增加头像字段
- 每个角色条目新增 `"icon": "<Enka UI 图片名，不含路径和 .png>"`，例如 `"icon": "UI_AvatarIcon_Nefer"`。
- 来源：Enka `store/gi/avatars.json` 的 `SideIconName`（形如 `/ui/UI_AvatarIcon_Side_Nefer.png`）：
  取 basename 去掉 `.png`，把 `UI_AvatarIcon_Side_` 替换为 `UI_AvatarIcon_`。
- 只处理基础键（不含 `-501` 这类变体）；缺失/为 `None` 时写 `null`。
- `tools/build-data.py` 同步生成；校验：所有角色 icon 为 null 或匹配 `^UI_AvatarIcon_[A-Za-z0-9_]+$`。

### A2. `ui/data/presets.json` 增加奈芙尔预设
- 角色 id `10000122`（奈芙尔），至少 1 个流派，玩家实测 build 为 3 精通主词条 + 暴击/爆伤副词条、武器「真语秘匣」（暴伤）：
  - `name`: "精通主 C"，`archetype`: "emHybrid"，`mode`: "B"，`element`: "Grass"，`scalingStat`: "em"
  - `weights`: hpFlat 0, hpPct 0, atkFlat 0.3, atkPct 0.4, defFlat 0, defPct 0,
    em 1, er 0.2, cr 1, cd 1
  - `mains`: `flower:["hpFlat"], plume:["atkFlat"], sands:["em"], goblet:["em"], circlet:["cr","cd"]`
    （**空之杯只勾选 em**；沙只勾 em；头冠暴击/爆伤）
  - `buffs` 全 0，`erMin` 0，`thresholds` []，`emCurve` 2.78/1400，`supportWeights` 全 0
  - `notes`: "精通杯/精通沙：空之杯有效主词条只勾选精通；具体机制以实装为准"
- 其余 6.x 新角色不要臆造；反推层由 engine-dev 修复（见 B1）。

验收：`python tools/build-data.py` 可重复运行；`node --test "tests/data/**/*.test.mjs"` 全绿；`chars.json` 角色 icon 非空率 100%。

---

## B. 引擎（engine-dev）

只允许改 `ui/js/engine/**`、`tests/engine/**`；**不得修改 `resin.js` 的 S/R 公式与 `metrics.js` 的 saved 公式**。

### B1. 反推主词条池（infer.js）
- `inferProfile(avatar)` 生成的反推 profile，对 **sands / goblet / circlet**：
  若该部位已装备且主词条合法，则 `mains[slot] = [该件主词条]`（只保留当前主词条），
  **不再自动塞入元素伤 / 大攻击 / 默认池**。未装备该部位时才回退 `ARCHETYPE_DEFAULTS` 的默认池。
- 预设（presets.json）走 `normalizeProfile` 的路径不受影响（用户显式配置优先）。
- 补单测：构造一个 EM 杯角色，断言反推后 `profile.mains.goblet` 恰为 `['em']`。

### B2. 4 件套实战加成（新增，不重复计 2 件套）
- `parse.js`：圣遗物增加 `setNameHash`（来自 `flat.setNameTextMapHash`，字符串，缺失 null）；角色增加 `icon`（来自 `ui/data/chars.json` 的 `chars[avatarId].icon`）。
- `profile` 新增字段 `autoSetBonus: true`（默认开）；`normalizeProfile` 兼容缺省。
- 新增模块或 constants 白名单 `SET_BONUS_WHITELIST`（按 setNameTextMapHash 索引），仅 4 件套触发，按角色 5 件装备中同 hash 件数 ≥4 计一次：

| setNameTextMapHash | 套装 | 4 件套加成（只填 buffs） | 说明 |
|---|---|---|---|
| 730759547 | 逐影猎人 | `cr: 0.36` | 按满层 3×12% 计 |
| 1605751859 | 穹境示现之夜 | `cr: 0.30` | |
| 2725855635 | 黑曜秘典 | `cr: 0.40` | |
| 1959650699 | 冰风迷途的勇士 | `cr: 0.20` | 默认按冻结/冰附着 +20% |
| 797656147 | 华馆梦醒形骸记 | `defPct: 0.24` | 只取 DEF 24%，岩伤等不计 |
| 1931332699 | 辰砂往生录 | `atkPct: 0.48` | |
| 1048849443 | 炉火融炼之心 | `atkPct: 0.12` | |

- `value.js` buildContext：检测 `ctx.setBonus = { enabled, detected:[{setNameHash,setName,count,buffs,desc}], buffs }`；
  `profile.autoSetBonus !== false` 时把 `buffs` **叠加**到 `profile.buffs` 上（同一 key 相加），得到 `ctx.buffsPanel`；
  所有估值/A 模式/B 模板/阈值统一使用这份合并后的 buffs。**2 件套不处理**（Enka 面板已包含）。
- 新公开 API：`engine.describeSetBonus(avatar, profile)` → `{ enabled, detected, buffs }`（纯函数、不建 ctx，供 UI 展示与开关）。
- 单测：4 件同套触发；3 件不触发；关闭开关后 buffs 为空；暴击套装能让 `evaluatePiece` 的 CR 提升。

### B3. 主词条池「碾压」提示（不动公式，只加诊断）
- resin 曲线内部按 **每个主词条分别** 保存尾概率（构建时顺带保存即可，不要额外枚举）：
  `curve.perMain = [{ mainKey, weight, tail(v) }]`，并保证 `S(v) = Σ weight·tail(v)` 与现值一致（单测校验二者相等）。
- 单组合分析 `analysis.resin` 增加 `poolHint`（无则不显示）：
  - 计算 `vTarget = oldV + ePositive`；对每个主词条 m 求 `c_m = weight_m · tail_m(vTarget)`；
  - 当前件主词条（dust 用 `piece.mainKey`，synth 用 `mainKey`）为 cur；若 `mains.length > 1`
    且 `Σ_{m≠cur} c_m > 2·c_cur` 且该和占 `S(vTarget)` 的 50% 以上，则：
    ```js
    resin.poolHint = {
      message: '当前模型认为换【草伤杯】收益更高，已拉低省树脂；若需同主词条对比，请在左侧取消勾选其他主词条',
      otherMainKey, otherMainLabel, currentMainKey, currentMainLabel,
      otherShare, currentShare
    }
    ```
  - 主词条中文名用 `MAIN_DEFS[m].label`；无 hint 时为 `null`。
- 单测：用 demo 或合成角色构造「精通杯 + 有效池含草伤/攻击」场景，断言 hint 非空且 message 含其他主词条名；单主词条池时不产生 hint。

### B4. 性能（保持精度可接受，先量后改）
1. **PMF 分箱**：`createAccumulator({ oldV, mode, bin })` 支持固定步长归桶（PMF key 用 `Math.round(V/bin)`，输出还原 `key*bin`）。
   - 祝圣之霜分析、树脂掉落曲线：Mode A `bin=0.05`（词条分），Mode B `bin=0.001`（0.1% 相对伤害，V≈1）；
   - 启圣之尘分析保持精确（本来就是毫秒级），确保 dust 相关测试精度不变。
2. **废词条合并**：祝圣之霜随机 2 条副词条抽样、以及树脂掉落类型抽样中，把「取值不影响估值」的词条（Mode A 权重为 0；Mode B 维度不在 `evaluator.dims` 中）合并为一个聚合桶（权重相加、价值 0）后再枚举；合并前后概率守恒要有单测或断言。
3. **祝圣之霜剪枝**：`internalSynthCombos` 目标副词条只从「权重 > 0 的前 4 名」里取组合（不足 4 个按实际数量）；跨角色榜单因此组合数从 ~60 降到 ≤6×主词条数。UI 展示被剪枝数量（已有 prunedCount 字段则沿用）。
4. **缓存**：保留现有 ctx/store 级曲线缓存；如果能安全地把「与角色面板无关的掉落类型/次数分布」按 `(slot, mainKey, dropInitial4Prob, dims, tiers)` 复用则做，风险大就只做 `(slot, mains)` 级缓存并在报告中说明限制（S(v) 依赖角色面板，跨角色不可直接复用）。
5. **跨角色榜单**：仍按「每角色 × 5 槽」计算，但顺序执行、每个角色结束让出事件循环由 UI 负责；引擎侧只负责减少组合数与状态数。
6. 目标（demo 4 角色，Mode B）：`analyzeSynthSlot` 单槽 ≤1.5s（现 ~3.9s）；`crossCharacterReport` ≤12s（现 ~33s）；dust 单件/单槽不退化（<50ms/<500ms）。实测数字写进最终报告。

验收：`node --test "tests/engine/**/*.test.mjs"` 全绿；`node tools/engine-check.mjs` 四项口径仍 PASS；`node tools/engine-smoke.mjs` B/A 均可跑通。

---

## C. UI（ui-dev）

只允许改 `ui/index.html`、`ui/css/**`、`ui/js/ui/**`、`ui/js/mock/**`；不改引擎/数据/`src/`/`tools/`/`docs/`。

### C1. Enka 图片（角色头像 + 圣遗物图标）
- 角色头像 URL：`https://enka.network/ui/{avatar.icon}.png`（`avatar.icon` 由引擎解析，可能为 null）；
  圣遗物图标 URL：`https://enka.network/ui/{piece.icon}.png`（如 `UI_RelicIcon_15041_5` 或 flat.icon 带路径时取 basename）。
- 展示位置：左侧角色选择胶囊（圆形 22~24px）、圣遗物卡片/行标题（18~20px，圆角或原形）、榜单行首角色头像。
- 实现要求：`loading="lazy"`、`referrerpolicy="no-referrer"`、失败 `onerror` 隐藏并回退现有元素色圆点/占位块（平滑，不闪布局）；同一 URL 内存缓存（Map）避免重复加载；mock 模式允许全部走失败回退。
- 不改动任何现有卡片结构，只加头像槽位。

### C2. 左侧栏与拥挤修复
- 左栏默认宽度 344 → **372px**（CSS 变量 `--col-left-w`），并支持列间拖拽分隔线调整（320~520px，双击复位），宽度写入 `saveState` 并在 `init.state` 恢复。
- 角色切换栏改为 **2~3 列自适应网格胶囊**（`grid-template-columns: repeat(auto-fill, minmax(112px, 1fr))`），含头像 + 名称 + Lv，横向不截断；人数多时内部滚动 + 上下渐变提示。
- 副词条权重区：默认**只显示权重 > 0 的词条**，底部/右上提供「展开全部 10 项」（展开后变「收起」）；展开状态保存在 UI state（不必进 C# state）。
- 左栏设置区高度不够时内部自然滚动，避免整页抖动。

### C3. 右侧详情裁切修复
- 「风险与分位」区域的三个风险胶囊（暴击率下降 / 充能破线 / 总体倒退）移到该小标题行的右侧同一行，直方图高度略降（约 64~72px）、detail-grid 行距收紧；保证默认窗口 1180×840（125% DPI 下同样）展开第一条尘埃详情时，风险胶囊、分位、省树脂/成本都在首屏完整可见。
- 直方图与柱内文字仍可读；不要压缩到影响其他卡片。

### C4. 主词条碾压提示
- 在启圣之尘/祝圣之霜的结果行或展开详情顶部（选其一，保持轻量）渲染 `analysis.resin.poolHint.message`：小字号、暖灰/琥珀色、单行可换行，不弹窗不抢眼；无 hint 不占位。
- 左侧「有效主词条池」被取消勾选等操作后提示实时消失。

### C5. 自动 4 件套
- 外置拐区域新增默认开启开关「自动计入 4 件套触发加成」→ `profile.autoSetBonus`；
  下方显示 `detected` 列表（如 `逐影猎人 4件 · 暴击率 +36%`，来自 `adapter.describeSetBonus`），关掉开关后列表隐藏/灰显且立即重算。
- 手动 buff 输入保持原样；自动值不与手动值重复叠（引擎负责合并，UI 不重复加）。
- 帮助文案注明：只计白名单里的 4 件套实战属性，2 件套已包含在 Enka 面板中。

### C6. Enka 本地增量角色库
- 拉取成功后按 `UID + avatarId` 持久化到 `localStorage`（键 `relic-forge:charLib:v1:<uid>`，值 `{uid, updatedAt, playerInfo, avatars:{avatarId: rawAvatar}}`，总大小上限约 4MB，超限丢最旧）；
- 后续拉取按 avatarId 合并（新数据覆盖同 id，旧的其他角色保留），合并后把 `playerInfo` 用最新、`avatarInfoList` 用全量喂给 `parseSnapshot`；数据接入卡片显示「展柜 N · 本地库 M」；
- 数据接入卡片与设置「数据与缓存」各放一个「清空本地角色库」按钮（只清当前 UID 的库，Toast 提示；不影响 Enka TTL 磁盘缓存）。
- 导入的 JSON 文件/示例数据不写入本地库。

### C7. 榜单计算让出主线程
- 跨角色榜单保持串行（一次只算一个角色），角色之间、以及同一角色的槽位之间 `await nextFrame()`/`setTimeout(0)` 让出事件循环，进度条持续更新；确保同时只有一个重计算在跑（用现有 token 机制防重入），避免重复点击叠加计算。

验收：`?demo=1` 与 `?mock=1` 均无 console error；`node tools/e2e-ui.mjs --demo --width 1440 --height 900 --scenes data,dust,synth,rank,settings` 全绿；默认窗口/窄屏无横向溢出；截 `.screenshots/` 若干（含头像加载成功与失败回退各一张）。

---

## D. 集成（lead）

- 更新 `docs/contracts.md`（头像 icon、autoSetBonus、setBonus、poolHint、性能口径、UI 布局变化）与 `README.md`（新增能力、截图、白名单说明）。
- 跑全量：engine+data 测试、verify 测试（分箱后若有容差漂移，判定是否在可接受范围并留档）、`tools/engine-smoke.mjs` B/A、`tools/e2e-ui.mjs`、`build.ps1 -Smoke`、真窗口 `--uid` 冒烟。
- 更新 `docs/screenshots/`，提交 git（单个 commit 或按模块 2~3 个 commit），最终汇报时说明：改动点、测试结果、性能前后对比、仍存在的限制（如 S(v) 跨角色缓存只能命中相同估值签名等）。
