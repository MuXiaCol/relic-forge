# relic-forge 开发契约（单一事实来源）

> 本文件是并行开发的接口契约。任何跨模块的形状改动，先改本文件再改代码。
> 规范原文：`C:\Users\www22\Downloads\v2.md`（下称「规范」）。
> UI 风格参考：`D:\work\auto-hub\auto-hub-cs\ui\index.html`（下称「参考 UI」），截图 `D:\work\auto-hub\docs\hub-current.png`。

## 0. 产品定义

一个 Windows 桌面软件「圣遗物工坊」：

- 输入原神 UID，通过 Enka.Network API 拉取角色展柜数据（或导入/粘贴 Enka JSON、加载内置示例）。
- 按规范实现：五星圣遗物副词条精确分布、启圣之尘重塑（保底 k=2/3/4）与祝圣之霜定向合成的精确 PMF 求解、双模式估值（A 加权词条 / B 实战面板稀释）、胜率、正收益截断期望、分位点、风险、等价节省体力、自动寻优与横向榜单。
- UI 为深/浅双主题的卡片式布局，风格对齐参考 UI（圆角白卡、序号徽章、状态胶囊、蓝色主按钮、信息内槽、无边框窗口 + 自绘顶栏）。

技术形态：**.NET 8 WinForms + WebView2（无边框窗口）**，UI 是 `ui/` 下的纯静态 HTML/CSS/ESM；C# 只负责窗口、Enka 网络代理、文件/配置持久化与截图辅助。计算全部在 JS 引擎里（可被 Node 单测）。

## 1. 目录与写入边界（并行开发纪律）

```
relic-forge/
  docs/contracts.md        # 本文件（lead 维护）
  docs/data-notes.md       # data-dev 的数据来源/生成说明
  src/                     # C# 外壳（lead）
  ui/index.html            # UI（ui-dev）
  ui/css/**                # UI（ui-dev）
  ui/js/ui/**              # UI 逻辑（ui-dev）
  ui/js/engine/**          # 计算引擎 ES Modules（engine-dev）
  ui/js/mock/**            # UI 假数据（ui-dev 可删）
  ui/data/**               # 静态数据 JSON（data-dev）
  tools/**                 # 构建/数据生成/联调工具（data-dev 或 lead；文件名不冲突）
  tests/engine/**          # 引擎单测（engine-dev）
  tests/data/**            # 数据/解析测试（data-dev）
  tests/verify/**          # 独立校验（verify）
  build.ps1                # 构建发布（lead）
```

写入边界：只改自己负责的目录；`docs/contracts.md` 只由 lead 改。跨模块问题写进消息，不越界修改。

## 2. 运行与构建

```powershell
# 引擎/数据测试（Node 24：--test 只接受 glob，不接受目录）
node --test "tests/engine/**/*.test.mjs" "tests/data/**/*.test.mjs"

# 独立校验（MC 对拍）
node --test "tests/verify/**/*.test.mjs"

# 本地 UI 联调：起静态服务后用浏览器打开 http://127.0.0.1:8123/
node tools/serve-ui.mjs

# UI 截图（puppeteer-core 驱动本机 Edge）：先 npm i，再
node tools/screenshot.mjs --out .screenshots/shot.png --demo --width 1280 --height 900

# 构建单文件 exe（会把 ui/ 压缩进 exe，输出 publish/relic-forge.exe）
pwsh build.ps1
```

WebView2 需要 Edge WebView2 Runtime（本机已装 158.x）。`npm i` 只装 puppeteer-core（不下载浏览器），用本机 Edge。

## 3. C# ↔ UI 桥接协议

UI 里 `const post = (msg) => window.chrome.webview.postMessage(msg)`。

### 3.1 UI → C#

| cmd | 附加字段 | 说明 |
|---|---|---|
| `ready` | `{dark}` | UI 首帧就绪，C# 可发 init |
| `enkaFetch` | `{uid}` | 拉取 UID 展柜；C# 处理 UA / 超时 / TTL 缓存 / 错误码 |
| `enkaCancel` | `{}` | 取消当前请求（尽力） |
| `openFile` | `{kind:'snapshot'\|'state'}` | 打开文件选择框，读 UTF-8 文本 |
| `saveState` | `{data}` | 把 UI 状态（profiles/settings）写入 `%APPDATA%\relic-forge\state.json`（C# 做防抖） |
| `clearCache` | `{}` | 清 Enka 磁盘缓存 |
| `setTheme` | `{dark}` | 记住主题（写 `%APPDATA%\relic-forge\window.json`） |
| `drag` | `{}` | 顶栏鼠标拖动（C#: ReleaseCapture + WM_NCLBUTTONDOWN HTCAPTION） |
| `windowOpStart` | `{mode:'move'\|'resize', edge?}` | 开始触屏/笔窗口拖动或八方向边缘缩放（`edge`: `n\|s\|e\|w\|nw\|ne\|sw\|se`） |
| `windowOpMove` | `{dx, dy}` | 推送相对起点的 CSS/DIP 偏移量，C# 按比例换算并 `SetWindowPos` 更新 |
| `windowOpRebase` | `{}` | 跨屏 DPI 变化时重定拖动/缩放基准矩形 |
| `windowOpEnd` | `{}` | 结束当前窗口拖动/缩放并同步 base DIP 尺寸与 `window.json` |
| `minimize` / `toggleMaximize` / `close` | `{}` | 窗口最小化、最大化/还原切换、关闭 |
| `openUrl` | `{url}` | 用系统浏览器打开外链（只允许 https://） |
| `log` | `{text, level}` | 写 C# 调试日志（见 `%APPDATA%\relic-forge\app.log`） |
| `screenshotReady` | `{ok,error?}` | 仅截图模式：UI 完成渲染后告知 C# 可截图 |

### 3.2 C# → UI

| type | 形状 | 说明 |
|---|---|---|
| `init` | `{type:'init', dark:boolean, version:string, maximized?:boolean, state:object|null, shotMode?:string\|null}` | 首帧后下发；`state` 是上次保存的 UI 状态 |
| `windowState` | `{type:'windowState', maximized:boolean}` | 窗口最大化/还原状态变更通知 |
| `enkaResult` | `{type:'enkaResult', ok:boolean, uid, data?:object, error?:{code:string,message:string,retryAfter?:number}, cached:boolean, stale?:boolean, staleReason?:string, fetchedAt:number, ttl:number}` | `data` 为 Enka 原始 JSON 对象（联网失败且存在磁盘缓存时 `stale=true` 自动回退） |
| `fileResult` | `{type:'fileResult', ok:boolean, name?:string, content?:string, error?:string}` | 文件读取结果 |
| `toast` | `{type:'toast', text, level:'info'\|'ok'\|'warn'\|'error'}` | 顶栏下方浮层提示 |
| `stateSaved` | `{type:'stateSaved', ok:boolean}` | 可选 |
| `shot` | `{type:'shot', name}` | 仅截图模式：按预设场景名请求 UI 切换界面 |

Enka 错误码映射（C#）：`invalid_uid`（格式不合法）、`not_found`（404）、`profile_unavailable`（404 且 `profile_unavailable`）、`rate_limited`（429，带 retryAfter 秒）、`timeout`、`network`、`server`（5xx）。错误 message 用中文，UI 直接展示。

## 4. 静态数据契约（`ui/data/*.json`，由 data-dev 生成并提交）

所有文件 UTF-8 无 BOM、键为字符串。UI 用 `fetch('data/xxx.json')` 相对路径加载（WebView2 里虚拟域根为 ui 目录）。数据文件顶部如非纯 map 则统一 `{ "meta": {...}, "data": {...} }` 形状——**本契约里如下文件直接是 map，不加 meta**，版本信息放 `ui/data/meta.json`。

### 4.1 `ui/data/meta.json`
```json
{ "version": "2026-12-03", "source": "EnkaNetwork/API-docs store/gi", "gameVersionHint": "6.x", "generatedAt": "..." }
```

### 4.2 `ui/data/affixes.json`
Enka `store/gi/affixes.json` 中**圣遗物副词条**的档位表，键为 affixId（字符串），值为 `[propId(number), value(number)]`，value 为**绝对数值**（例：`"501201": [20, 0.0272]` 表示暴击率 2.72%）。
- 保留 rarity 前缀 1~5 全量（4★ 展示兼容），只收副词条 10 种 propId：`2,3,5,6,8,9,20,22,23,28`。舍去 9xxxxx 等武器/特殊 id。
- 5★ 的 value 必须与规范 §1.2 表一致（209.13/239/268.88/298.75 等）。

### 4.3 `ui/data/mainstats.json`
```json
{ "5:20": { "2": 4780, "3": 0.466, "5": 311, "6": 0.466, "8": 741, "9": 0.583,
            "20": 0.311, "22": 0.622, "23": 0.518, "26": 0.359, "28": 186.5,
            "30": 0.583, "40": 0.466, "41": 0.466, "42": 0.466, "43": 0.466,
            "44": 0.466, "45": 0.466, "46": 0.466 } }
```
来自 Enka `store/gi/relic_levels.json`（外层 key 5 = 五星，内层 "21" = +20；此处已换算）。可额外提供 `"4:16"` 供展示，不必需。

### 4.4 `ui/data/sets.json`
```json
{ "15008": "苍白之火" }
```
setId → 中文套装名，语料：Enka `store/gi/relics.json` 的 `Sets[setId].Name`（hash）+ `store/gi/locs.json["zh-cn"]`。

### 4.5 `ui/data/chars.json`
```json
{ "10000002": { "name": "神里绫华", "element": "Ice", "weapon": "WEAPON_SWORD_ONE_HAND", "rarity": 5 } }
```
来自 Enka `store/gi/avatars.json`（去掉 `-xxx` 变体键）+ `locs.json`。`element` 保持 Enka 原值（Ice/Wind/Fire/Water/Electric/Rock/Grass/None 之一；如数据里叫 `Elec` 也照原样，引擎会做映射）。

### 4.6 `ui/data/loc-zh.json`
```json
{ "1541919827": "苍白之火", "FIGHT_PROP_CRITICAL": "暴击率", "...": "..." }
```
Enka `store/gi/locs.json["zh-cn"]` 原样（500 余条，含角色名/武器名/套装名/prop 名），用于 `setNameTextMapHash`、武器 `nameTextMapHash` 等 hash 反查中文。

### 4.7 `ui/data/presets.json`
内置角色流派预设（规范 §2.3 第一层）。形状与引擎 profile 一致（见 §5.4），额外包一层角色键：
```json
{
  "version": 1,
  "characters": {
    "10000002": {
      "name": "神里绫华",
      "profiles": [
        {
          "name": "主 C",
          "archetype": "atkDamage",
          "mode": "B",
          "weights": { "hpFlat":0, "hpPct":0, "atkFlat":0, "atkPct":1, "defFlat":0, "defPct":0,
                       "em":0.2, "er":0.4, "cr":1, "cd":1 },
          "mains": { "sands":["atkPct"], "goblet":["cryoDmg","atkPct"], "circlet":["cr","cd"] },
          "buffs": { "atkPct":0, "cr":0, "cd":0, "em":0, "er":0, "dmg":0 },
          "erMin": 0,
          "thresholds": [],
          "notes": "可选说明"
        }
      ]
    }
  }
}
```
要求覆盖当前常见热门角色 ≥ 30 个（主 C / 副 C / 辅助各若干，含生命/防御/精通/纯辅助模板），其余角色由引擎「反推」兜底。数值权重是 0~1 的「每词条等价系数」，不要写百分数。

### 4.8 `ui/data/demo.json`
一份真实 Enka v1 响应（`https://enka.network/api/uid/{uid}/` 的 JSON 原样），用于离线演示/UI 截图。用公开示例 UID `618285856` 抓一份；若角色/圣遗物太少，可另抓 1~2 个公开 UID 的响应，选数据最全的一份。文件内不要包含任何个人隐私字段（Enka 只有昵称/UID，可保留）。这是 demo，不是默认数据。

### 4.9 用户授权注意
运行时 C# 自带 UA `relic-forge/1.0 (+https://github.com/EnkaNetwork/API-docs)`，按 `ttl` 缓存。数据文件随软件发布即视为符合 Enka API-docs 的数据分发惯例。

## 5. 计算引擎契约（`ui/js/engine/**`，engine-dev 维护）

纯 ES Modules，**不读写 DOM、不 fetch、不 import UI**，可在 Node 下跑。引擎不依赖全局配置，所有输入显式传入。入口 `ui/js/engine/index.js`。

### 5.1 公开 API

```js
import { createEngine, constants } from '../js/engine/index.js';

const engine = createEngine(staticData);
// staticData = { affixes, mainstats, sets, chars, locZh, presets, meta }
```

```js
engine.parseSnapshot(rawEnkaJson) -> snapshot
engine.listPresetProfiles(avatar) -> [{ profile, source:'preset'|'inferred', confidence:number }]
engine.inferProfile(avatar) -> profile
engine.normalizeProfile(avatar, rawProfile) -> profile   // 补默认值/校验，供 UI 编辑用
engine.createContext({ snapshot, avatar, profile, rules }) -> ctx
engine.evaluatePiece(ctx, piece) -> { V:number, D:number, ok:boolean, warnings:string[] }
engine.analyzeDustPiece(ctx, piece) -> DustAnalysis
engine.analyzeDustSlot(ctx, slot) -> { slot, pieces:[{ piece, view, analysis, warnings }], best }
engine.listSynthCombos(ctx, slot) -> [{ mainKey, targets:[k1,k2], mainWeight, legal }]
engine.analyzeSynthCombo(ctx, slot, mainKey, targets) -> SynthAnalysis
engine.analyzeSynthSlot(ctx, slot, { onProgress } ) -> { slot, combos:[SynthAnalysis], best }
engine.crossCharacterReport(ctxList, { objective, onProgress }) -> { dust:[...], synth:[...] }
engine.makeResinCurve(ctx, slot) -> resinCurve   // 见 5.7；内部缓存到 ctx.cache
engine.histogram(valuesOrPmf, bins) -> { min, max, bins:[{x0,x1,p}] }
```

- 所有 `analyze*` 同步执行；可能较慢的（synth slot、cross character、resin curve）由 UI 分片调用/传 onProgress。
- `ctx.cache` 是 `Map`，UI 每次改 profile/settings 后重建 ctx 即可；同一 ctx 内复用（掉落基准/树脂曲线）。
- 抛出错误用 `Error(message)`，message 中文，UI 直接展示。数值非法时返回 `ok:false` + warnings，不要抛。

### 5.2 `snapshot` / `avatar` / `piece` 形状（解析后）

```js
snapshot = {
  uid: '618285856', nickname: 'xxx', level: 60, worldLevel: 8, region: 'CN',
  ttl: 300, fetchedAt: 1700000000000,
  avatars: [avatar]
}

avatar = {
  avatarId: 10000002, name: '神里绫华', element: 'Ice', weaponType: 'WEAPON_SWORD_ONE_HAND',
  rarity: 5, level: 90, constellation: 2, friendship: 10,
  fightProps: { '1': 1000, '4': 900, '7': 600, '2000': 20000, ... }, // Enka fightPropMap 原样（字符串键）
  base: { hp, atk, def },          // fightProps 1/4/7；atk 已含武器白值
  panel: {                          // 已把 fightProps 归一成数值（HP/ATK/DEF 为面板总值；CR/CD/ER 为小数 0~n）
    hp, atk, def, cr, cd, er, em, heal, physicalDmg,
    dmg: { pyro, electro, hydro, dendro, anemo, geo, cryo } // 小数
  },
  weapon: { name, rarity, level, refinement, baseAtk, subStat:{key, value} }, // 可能为 null
  artifacts: { flower: piece|null, plume: piece|null, sands: piece|null, goblet: piece|null, circlet: piece|null },
  raw: <原始 avatar JSON>
}

piece = {
  slot: 'flower',              // flower|plume|sands|goblet|circlet
  setId: 15008, setName: '苍白之火',
  itemId: 82543, icon: 'UI_RelicIcon_15008_4',
  rarity: 5, level: 20,        // level 已从 Enka 的 1..21 归一为 0..20
  mainKey: 'hpFlat',           // 规范化的主词条 key，见 constants.MAIN_DEFS
  mainValue: 4780,             // 数值（HP 平值/百分比用小数 0.466/固定值 311 等）
  substats: [                  // 顺序按 appendPropIdList 首现顺序；+20 五星固定 4 条
    { key:'cr', initial:0.0272, value:0.0389, rolls:[0.7] }, // value=初始+强化总和；rolls=强化档位（0.7/0.8/0.9/1.0）
    ...
  ],
  initialCount: 3,             // 3 或 4（由 appendPropIdList.length 8→3、9→4 推出）
  upgradeCount: 4,             // N：初3→4，初4→5
  upgradeRolls: 4,             // = appendPropIdList.length - 4，必须等于 N
  warnings: [],                // 非 +20 五星、展示值与还原值不一致等
  raw: { reliquary, flat }
}
```
解析规则（严格按规范 §4 避坑）：
- **必须**用 `reliquary.appendPropIdList` + `ui/data/affixes.json` 的 value 还原每条副词条；
- 长度 8 → initialCount=3 / N=4，长度 9 → initialCount=4 / N=5；前 4 项 = 4 条副词条初始值，之后每项 = 一次强化；
- 副词条类型取首次出现时的 propId；初始值 = 前 4 项里该类型的 value；强化档位 = 后续同类型 affix 的 efficiency（由 value 反查档位：value/max 四舍五入到 0.7/0.8/0.9/1.0，见 `constants.SUBSTATS[key].max`）；
- 展示用 `flat.reliquarySubstats` 只用于交叉校验（|还原值−展示值| 超过展示精度时 warnings），**绝不**用它反推次数；
- `reliquaryMainstat.mainPropId` 是 `FIGHT_PROP_*` 字符串，映射到 mainKey；主词条数值用 `ui/data/mainstats.json["5:20"]`（+20 五星），并在 `flat.reliquaryMainstat.statValue` 偏差大时 warnings；
- 非 5★/非 +20 的圣遗物照常解析（用于展示），但 `piece.usable=false`（`analyzeDustPiece` 返回 `ok:false` + 说明）。
- 初始 3 词条的第 4 条初始值来自 `appendPropIdList[3]`，不是从展示值推的。

### 5.3 `rules`（求解设置）
```js
rules = {
  dustTier: 'normal'|'advanced'|'oracle',   // 启圣之尘档位：k=2/3/4，默认 normal
  initial4Prob: 0.2,       // 祝圣之霜/秘境：初始 4 词条概率
  dropInitial4Prob: 0.2,   // 掉落基准：0.2 秘境/霜，0.34 还圣奥迹/周本（UI 可切）
  crCap: true,             // 暴击率溢出截断
  erMode: 'hard'|'soft',   // 充能底线违规处理；soft 时乘 erPenalty
  erPenalty: 0.5,          // soft 惩罚系数
  objective: 'resinPerCost'|'deltaPerCost', // 排序口径
  resinPerRun: 20, fiveStarPerRun: 1.065, targetSetProb: 0.5, slotProb: 0.2, // 树脂基准，UI 高级设置可改
  tailCapResin: 300000,    // R(v) 上限截断（防 S→0 发散）
  dropSecondariesLimit?: null  // 预留
}
```
`ctx` 至少包含：`{ snapshot, avatar, profile, rules, staticData, cache, base }`，`base` 是已扣除「当前该槽位圣遗物贡献」的基线面板，供引擎内部换装用。

> **充能底线归属**：`erMin` 在 `profile` 里（不是 `rules`）；引擎内部统一 `ctx.erMin = profile.erMin`，value / resin / optimize 全链路都用它。

### 5.4 `profile`（角色流派配置，UI 可编辑）
```js
profile = {
  id: 'main', name: '主 C',
  archetype: 'atkDamage',   // atkDamage|hpDamage|defDamage|emHybrid|emTransform|support
  mode: 'B',                // 'A' 加权词条 | 'B' 面板稀释（规范默认 B）
  element: 'Cryo',          // 伤害元素，决定吃哪个元素伤加成
  scalingStat: 'atk',       // emHybrid/support 用：'atk'|'hp'|'def'|'em'
  weights: { hpFlat, hpPct, atkFlat, atkPct, defFlat, defPct, em, er, cr, cd }, // 0~1
  mains: { sands:['atkPct'], goblet:['cryoDmg','atkPct'], circlet:['cr','cd'] },
  buffs: { hpFlat, hpPct, atkFlat, atkPct, defFlat, defPct, cr, cd, em, er, dmg, heal }, // 外置拐，%用小数
  erMin: 0,                 // 0 = 不约束；如 1.0 = 100% 充能底线
  thresholds: [ { stat:'atk'|'hp'|'def'|'em', T:2000, wPre:1, wPost:0.5 } ], // 最多 3 条
  emCurve: { coef:2.78, base:1400 },   // emHybrid 用 2.78/1400；emTransform 用 16/2000
  supportWeights: { hp:0, atk:0, def:0, em:0, er:0, cr:0, cd:0, heal:0, dmg:0 }, // support 模板
  notes: ''
}
```

### 5.5 估值规则（严格对齐规范 §2、§3.2）

记 `base` 面板 = 当前面板去掉该槽位圣遗物贡献后的面板（主词条 + 副词条都去掉；外置 buff 不参与扣减）。候选圣遗物 `a` 放入后：

**面板 B（默认）**
```
HP  = base.hp  + subHpFlat(a) + subHpPct(a)*baseWhiteHp + mainHp(a) + buffs.hpFlat + buffs.hpPct*baseWhiteHp
ATK = base.atk + subAtkFlat(a) + subAtkPct(a)*baseWhiteAtk + mainAtk(a) + buffs.atkFlat + buffs.atkPct*baseWhiteAtk
DEF = ... 同理（baseWhiteDef = fightProps[7]）
CR  = base.cr + subCr(a) + mainCr(a) + buffs.cr
CD  = base.cd + subCd(a) + mainCd(a) + buffs.cd
ER  = base.er + subEr(a) + mainEr(a) + buffs.er
EM  = base.em + subEm(a) + mainEm(a) + buffs.em
DMG = base.dmg(element) + mainDmg(a) + buffs.dmg
HEAL= base.heal + mainHeal(a) + buffs.heal
CR_eff = crCap ? min(1, CR) : CR
```
> 注意 baseWhite 含武器白值（fightProps[4]）；`base` 用完整面板减去当前件贡献得到，因此武器/角色基础值不用另算。

**模板（D 为可比较的伤害/功能指标；常数因子抵消）**
```
atkDamage  : D = ATK * (1+DMG) * (1 + CR_eff*CD)
hpDamage   : D = HP  * (1+DMG) * (1 + CR_eff*CD)
defDamage  : D = DEF * (1+DMG) * (1 + CR_eff*CD)
emHybrid   : D = scalingFace(scalingStat) * (1+DMG) * (1 + CR_eff*CD) * (1 + coef*EM/(base+EM))
emTransform: D = (1+DMG) * (1 + coef*EM/(base+EM))            // 双暴权重不参与（可用 weights 只影响 A 模式）
support    : D = Σ_s supportWeights[s] * normalized(s)
             normalized = { hp:HP/10000, atk:ATK/1000, def:DEF/1000, em:EM/100,
                            er:ER, cr:CR_eff, cd:CD, heal:HEAL, dmg:DMG }  // 权重默认值见 ARCHETYPE_DEFAULTS
```
`scalingFace(scalingStat)`：atk→ATK、hp→HP、def→DEF、em→1（纯精通时用 1）。
**阈值修正**（thresholds 命中面板 HP/ATK/DEF/EM 时）：对相应面板量按 `wPre*min(X,T)+wPost*max(0,X-T)` 相对 `X` 的比例缩放 D（X>0 时）；support 模板对参与加权的对应量逐项修正。
**充能底线**：`ER < erMin` 时 hard → 该候选 `ok=false`（胜率/期望只统计合法结果，另给 `pInvalid`）；soft → `D *= erPenalty`。
**V 的口径**：`V = D(a) / D(当前面板)`（候选相对当前实装面板的比值），因此 `V_old = 1`。`D(当前面板)` 用同一模板对当前面板计算；若槽位原本为空，用当前面板原值当基线（`a` 为「新增」，`base` 不扣减）。

**面板 A**：`V = Σ_i w_i * (value_i / max_i)`（只计副词条，**不计主词条**；祝圣之霜要比较不同主词条时请用 B 模式），其中
- 小词条动态折算：`w_flat = w_pct * maxFlat / (baseWhiteForStat * maxPct)`（baseWhiteForStat 取 fightProps[1]/[4]/[7] 对应值；如 HP 用小生命取 base HP）。
- 初值计入（`value_i` 含初始值）。可加 `includeInitial` 预留，默认 true。
- 阈值：对 HP/ATK/DEF/EM 的「本件贡献」按 headroom（`T - 面板中不含本件该属性值`）分段加权，达标部分用 wPost，未达标用 wPre；无阈值则恒 1。
- 暴击溢出：`CR` 贡献截断到剩余空间 `max(0, 1 - 其余部分CR - buffsCR)`。
- 充能底线：同 B（hard 判不合法；soft 乘惩罚）。
- 排序/展示中 A 模式的胜率/期望以绝对词条分计。

### 5.6 分布与指标（`analyzeDustPiece` / `analyzeSynthCombo` 返回）

先按精确分布枚举候选终态并调用估值函数，聚合出 PMF（同值合并，key 用 6 位小数）。返回形状：

```js
{
  kind: 'dust'|'synth',
  targets: ['cr','cd'], targetLabels: ['暴击率','暴击伤害'],
  k: 2,                                   // 保底次数
  mainKey: 'atkPct'|null, mainLabel: '攻击力'|null,   // synth
  cost: 2,                                // 尘/霜消耗
  legal: true,
  oldV: 1.0,                              // B 模式 1；A 模式旧件分
  pmf: [[v, p], ...],                     // V_new 精确分布（合法结果，概率和 ≈ 1；有非法结果时和 = 1-pInvalid）
  hist: { min, max, bins: [{x0, x1, p}] },
  stats: { mean, p50, p90, p95, max },
  win: { pWin, pTie, pDown, pInvalid },
  delta: { ePositive, eNet, ePct },       // E[ΔV] 正收益截断 / 净值 / 相对旧值百分比（B 模式下旧值=1）
  risk: { crDown, erBreak, dmgDown },     // 概率
  resin: { Rold, Rnew, saved, savedPerCost, capped },
  scorePerCost,                           // 按 rules.objective 的口径；deltaPerCost = ePositive / cost（正收益截断期望，不是 eNet）
  warnings: []
}
```
- `pWin = P(合法且 V > oldV)`；`pTie = P(合法且 V === oldV)`（浮点比较容差 1e-9）；`pDown = P(合法且 V < oldV)`；`pInvalid = P(非法)`。
- `ePositive = Σ_{V>oldV} p*(V-oldV)`；`eNet = Σ_合法 p*(V-oldV)`；`ePct = ePositive/oldV`（A 模式）。
- `R(v)`：见 5.7；`Rold = R(oldV)`；`Rnew = R(oldV + ePositive)`；`saved = max(0, Rnew - Rold)`（R 随 v **单调不减**：估值越高越难刷）；`savedPerCost = saved/cost`。
- `risk.crDown = P(CR_panel_new < CR_panel_old - 1e-9)`（B 模式）；A 模式用「暴击词条贡献下降」；`risk.erBreak = P(ER_new < erMin)`（erMin=0 时恒 0）；`risk.dmgDown = P(V < oldV)`。
- `hist` 用 40 个等宽桶（B 模式 x 轴为比值；A 模式为词条分），只统计合法结果。

**精确分布算法（必须精确，严禁 Monte Carlo）**
- 重塑（启圣之尘）：初始 4 条类型与初始值固定，只重排 N 次强化。保底：`H` 服从下界堆叠二项分布
  `P(H=k)=Σ_{j=0..k} C(N,j)/2^N`，`P(H=h)=C(N,h)/2^N (k<h≤N)`；
  给定 H=h：命中 2 条目标词条上分配 `h1~Binomial(h,0.5)`；剩余 N-h 次在另 2 条上分配 `m1~Binomial(N-h,0.5)`；
  每次命中/未命中的档位独立均匀 {0.7,0.8,0.9,1.0}；各词条终值 = 初始值 + Σ档位值。
  档位值优先取 `ui/data/affixes.json` 中 5★ 对应 propId 的四档**精确绝对值**（与初始值同源，如暴击率 2.72%/3.11%/3.50%/3.89%）；缺数据时才回退 `档位 × max`。
  对 (命中数分配 × 每条档位和) 做精确卷积枚举，绝不能用条件概率重归一化。
- 祝圣之霜：锁定 2 条目标副词条（不得与主词条同名）；另 2 条从剩余可选词条中**无放回加权抽样**（权重见 constants）；初始条数 m 按 `initial4Prob` 取 4（N=5）或 3（N=4），四条初始值档位独立均匀；强化阶段享受与重塑相同的 k=2 保底（保底对锁定 2 条生效）；初 3 时 +4 解锁的第 4 条也照常分配初始档位。
- 掉落基准（树脂）：普通掉落规则，初始 4 条按 `dropInitial4Prob`；4 条副词条类型从 10 种无放回加权抽样；初始档位均匀；N=4/5；强化每次在 4 条中均匀分配、档位均匀；无保底。主词条按槽位掉落权重。用于 `S_slot(v)`，并缓存。

### 5.7 树脂（规范 §3.4）
```
S_slot(v) = Σ_{m ∈ profile.mains[slot]} P_main(m) * P(V_drop ≥ v | main=m)   // 概率不重归一
R(v) = resinPerRun / (fiveStarPerRun * targetSetProb * slotProb * S_slot(v))
       若 S_slot(v) <= 0 或 R > tailCapResin → R = tailCapResin 且 capped=true
```
- 花/羽的主词条权重为 1；沙/杯/头按规范 §1.3 权重；`profile.mains[slot]` 里同一主词条只取一次。
- B 模式候选 V 的基准是当前实装面板比值（旧件=1）；掉落候选按「替换当前同槽位圣遗物」估值。
- `makeResinCurve(ctx, slot)` 返回 `{ at(v): {S,R,capped}, STable? }`，内部用精确掉落 PMF 构建 CDF；同一 ctx 内按 `slot+mode+element+mains+主词条权重` 缓存。
- 掉落分布可能较重，但必须精确；实现时优先用「只保留与估值相关面板量」的聚合（每个候选最多 4 条副词条，状态规模可控），不要暴力 4^9。

### 5.8 寻优与榜单
- 启圣之尘：对单件遍历其 4 条副词条的 6 个二组合，选 `rules.objective` 最大者；返回全部 6 个供 UI 展开。
- 祝圣之霜：主词条只在 `profile.mains[slot]∩槽位合法主词条` 内遍历；目标词条对遍历「不与主词条同名」的 C(n,2) 组合，但跳过两条权重均为 0 的组合（并记录被剪枝数）。
- 跨角色榜单：`crossCharacterReport` 汇总每个角色的每件装备（取 5 槽最优）与每槽祝圣之霜最优，按 `scorePerCost` 排序，返回 `dust` 与 `synth` 两个数组，元素含 `{uid, avatarId, avatarName, slot, slotLabel, source, mainLabel, subtitle, analysis}`。

### 5.9 `constants`（引擎导出，UI 也用）
```js
constants = {
  SUBSTATS: [{ key, propId, label, short, max, weight, flat:boolean, pct:boolean, baseStatProp? }, ...], // 10 条，顺序固定
  SUBSTAT_KEYS: [...],
  MAIN_DEFS: { hpFlat:{propId:2,label:'生命值',flat:true}, hpPct:{propId:3,label:'生命值'}, atkFlat:{propId:5,...},
               atkPct, defFlat:{propId:8,label:'防御力'}, defPct:{propId:9,label:'防御力'}, em:{propId:28,label:'元素精通'},
               er:{propId:23,label:'元素充能效率'}, cr:{propId:20,label:'暴击率'}, cd:{propId:22,label:'暴击伤害'},
               heal:{propId:26,label:'治疗加成'}, physicalDmg:{propId:30,label:'物理伤害加成'},
               pyroDmg:{propId:40,label:'火元素伤害加成'}, electroDmg:{propId:41,...}, hydroDmg:{propId:42},
               dendroDmg:{propId:43}, anemoDmg:{propId:44}, geoDmg:{propId:45}, cryoDmg:{propId:46} },
  SLOTS: ['flower','plume','sands','goblet','circlet'],
  SLOT_DEFS: { flower:{label:'生之花',equipType:'EQUIP_BRACER',dustCost:1,synthCost:1,synthLimit:1,mains:['hpFlat']},
               plume:{label:'死之羽',equipType:'EQUIP_NECKLACE',dustCost:1,synthCost:1,synthLimit:1,mains:['atkFlat']},
               sands:{label:'时之沙',equipType:'EQUIP_SHOES',dustCost:2,synthCost:2,synthLimit:1,mains:[...]},
               goblet:{...dustCost:2,synthCost:4,...}, circlet:{...dustCost:2,synthCost:3,...} },
  MAIN_DROP_WEIGHTS: { sands:{hpPct:0.2668,atkPct:0.2666,defPct:0.2666,er:0.10,em:0.10},
                       goblet:{hpPct:0.1925,atkPct:0.1925,defPct:0.19,pyroDmg:0.05,...,em:0.025},
                       circlet:{hpPct:0.22,atkPct:0.22,defPct:0.22,cr:0.10,cd:0.10,heal:0.10,em:0.04} },
  TIERS: [0.7,0.8,0.9,1.0],
  ELEMENTS: { Ice:{label:'冰',propId:46}, Wind:{label:'风',propId:44}, Fire:{label:'火',propId:40},
              Water:{label:'水',propId:42}, Electric:{label:'雷',propId:41}, Rock:{label:'岩',propId:45},
              Grass:{label:'草',propId:43}, None:{label:'无',propId:null} },
  ARCHETYPES: [{key:'atkDamage',label:'攻击直伤'},...5 个]，ARCHETYPE_DEFAULTS: { [key]: {weights, supportWeights, emCurve, buffs, erMin} },
  DEFAULT_RULES: {...},
}
```

### 5.10 A 模式「小词条折算」细节
- 小生命：`w_hpFlat = w_hpPct * 298.75 / (baseHP * 5.83%)`
- 小攻击：`w_atkFlat = w_atkPct * 19.45 / (baseATK * 5.83%)`
- 小防御：`w_defFlat = w_defPct * 23.15 / (baseDEF * 7.29%)`
- 若某角色对应百分比权重为 0，小词条权重也为 0（除非 UI 显式给 flat 权重，此时以显式值为准）。

## 6. UI 契约（`ui/**`，ui-dev 维护）

### 6.1 视觉基线（照抄参考 UI 的设计 token）
- 字体：`'PingFang SC','Microsoft YaHei UI',system-ui,...`；等宽 `'Cascadia Mono','Consolas',monospace`；正文 13px；标题 17.5px/700；卡片标题 15px/650。
- 浅色：底 `#F4F5F8`、卡 `#FFFFFF`、槽 `#F8F9FB`、主文字 `#1D1D1F`、次 `#6E6E73`、弱 `#86868B`、强调 `#0071E3`、强调淡 `rgba(0,113,227,.10)`；卡边框 `rgba(15,23,42,.06)`；卡阴影 `0 2px 10px rgba(15,23,42,.04), 0 1px 2px rgba(15,23,42,.02)`。
- 深色：底 `#121316`、卡 `#1C1D22`、槽 `#24262D`、主文字 `#F5F5F7`、次 `#A1A1AA`、强调 `#3B82F6`。
- 状态色：成功 `#067647/#ECFDF3`、警示 `#B54708/#FFFAEB`、危险 `#B42318/#FEF3F2`、关闭 `#525866/#F2F4F7`。
- 圆角：卡片 16px、内槽 12px、按钮 10px、胶囊 999px、序号徽章 24x24/8px。
- 间距：卡片内 11/14px，卡间 9~12px，信息槽 8/11px。
- 所有图标用内联 SVG（stroke 1.85，16px），不引外部字体/图片/CDN。
- 深色切换用 `body.dark` + CSS 变量；参考 UI 的 `:root` / `body.dark` 两套变量可整体复用。

### 6.2 窗口与布局
- 无边框窗口（C# 负责圆角/拖动），顶栏自绘：左侧标题「圣遗物工坊」+ 状态胶囊（数据在线/离线、UID、缓存 TTL、角色数）；右侧图标按钮：刷新数据、明暗切换、设置、帮助、最小化、关闭。顶栏空白区域可拖动（发 `drag`）。
- 主体两栏（窗口 ≥1080px）：左栏固定 344px（数据接入 / 角色与流派 / 求解设置），右栏自适应滚动（启圣之尘寻优 / 祝圣之霜寻优 / 全展柜榜单）。窗口 <1080px 时单栏堆叠。整体高度 100vh，只有右栏（及左栏内部）滚动。
- 窗口尺寸按 **DIP** 记忆（默认 1180×840，用户拖拽后的尺寸按 `ClientSize / DPI缩放` 记）；跨不同缩放显示器时保持 CSS 视口不变（PerMonitorV2 + 自行处理 `WM_DPICHANGED`，按 base DIP × 新 DPI 落尺寸），工作区放不下时先钳到工作区。
- 所有卡片 = 参考 UI 的 `.widget-card` 结构：序号徽章 + 标题 + 副标题 + 状态胶囊；内部用 `.info-well` 展示数据；操作按钮行（主按钮蓝色、次按钮灰、危险按钮红）。
- 模态：遮罩 + 居中卡片（最大 720px，圆角 18，可滚动），用于设置、导入、详情、帮助。

### 6.3 组件约定
- 顶栏：`icon-btn`（30x30/9px），关闭悬停变危险色；`theme` 切换带轻微过渡。
- 状态胶囊：`pill`（绿=在线/成功、黄=警示、红=失败、灰=未连接）。
- 数字统计块：玉色标签 + 等宽数字，例如 `胜率 62.4%`、`期望 +0.42`、`省树脂 480`。
- 圣遗物条目：一行 = 套装名 + 主词条 + 强化等级 + 副词条小胶囊（`暴击率 7.8% ·3`，显示档位次数）；展开区显示 6 组合对比表 + PMF 直方图（div 画柱，不用 canvas）+ 风险指标。
- 图表：直方图用 div 柱状（20~40 桶），带 x 轴最小/中位/最大标注；悬停 `title` 显示区间概率。
- 加载态：骨架块 + 顶部细进度条；计算中按钮禁用并显示「计算中…」，长任务用 `await tick()` 分片。
- 空态：大信息槽 + 主操作按钮（「拉取 UID」「加载示例」「粘贴 JSON」）。
- Toast：底部居中，3.5s 消失，可手动关。
- 可访问性：按钮有 `aria-label`，开关用 `role="switch"` + `aria-checked`。
- UI 状态持久化：把 `{lastUid, selectedAvatarId, profiles, rules, theme, activeSlot}` 通过 `saveState` 交给 C#（防抖 400ms）。首帧收到 `init.state` 后恢复。

### 6.4 UI 模块与文件
```
ui/index.html            # 全部 DOM 骨架 + 模板（可以较长，但样式/逻辑分文件）
ui/css/app.css           # 全部样式（设计 token + 组件 + 布局 + 响应式）
ui/js/ui/app.js          # 入口：加载数据、桥接、状态机、事件绑定
ui/js/ui/render.js       # 渲染各卡片（纯函数 + 增量更新）
ui/js/ui/components.js   # toast/modal/直方图/按钮等小部件
ui/js/ui/format.js       # 数字/百分比/中文标签格式化
```
- `app.js` 用 `import ... from '../engine/index.js'` 使用真实引擎；引擎未就绪时可在 `ui/js/mock/mock.js` 提供同形状假数据，但最终提交必须接真引擎（`?mock=1` 可切假数据便于独立调 UI）。
- 任何 fetch 静态数据失败要显示具体错误，不要静默。
- 特殊 URL 参数（供截图/调试）：`?demo=1` 自动加载 `data/demo.json`；`?dark=1` 强制深色；`?tab=dust|synth|rank|data` 初始卡片滚动定位/展开；`?uid=<UID>` 启动后自动拉取该 UID（C# 在 `enkaFetch` 时优先命中磁盘缓存）；`?shot=1` 表示处于 C# 截图模式（此时窗口为 1:1 像素、需要尽快渲染完并发 `screenshotReady`）。

### 6.5 文案要求
- 全中文；术语与规范一致：启圣之尘、祝圣之霜、重塑、定向合成、保底、胜率、正收益截断期望、等价节省体力、加权有效词条、实战面板稀释。
- 数字展示：胜率 1 位小数；词条分 2 位小数；树脂取整；概率/权重用百分比 1 位小数。
- 免责声明放帮助模态：面板数据来自 Enka.Network 公开展柜，估值模型为相对比较、不含套装/队伍/抗性等外部乘区，仅供决策参考。

## 7. 验收清单（2026-12-03 实测结论）

- [x] `node --test "tests/engine/**/*.test.mjs" "tests/data/**/*.test.mjs"` 76/76 全绿；独立校验 `node --test "tests/verify/**/*.test.mjs"` 22/22 全绿（184/184 对拍行 PASS，均值相对误差 ≤1.73e-4、胜率绝对误差 ≤1.88e-3、正收益期望 ≤1.88e-2）。详见 `docs/verify-report.md`。
- [x] 解析真实 Enka 响应：demo 20 件 +20 五星 0 warning，`appendPropIdList` 还原值与 `flat.reliquarySubstats` 展示值在展示精度内一致；初/终值、强化次数、档位正确。
- [x] 规范 §1.4 的「下界堆叠二项」有专门单测：N=5,k=2 时 P(H=2)=0.5、P(H=5)=1/32；N=4,k=2 时 P(H=2)=0.6875；无任何条件重归一化。
- [x] 切换流派/权重/外置 buff/阈值/充能线/模式 A/B，结果毫秒级重算：dust 单件冷 11.3ms / 热 7.3ms，dust 单槽 8.5ms，树脂曲线 5 槽冷 365ms。
- [x] 实际 UI 用内置 demo（无需网络）可走通：导入→选角色→看尘埃寻优→展开分布→祝圣之霜求解→榜单。
- [x] `pwsh build.ps1` 产出可运行单文件 `publish/relic-forge.exe`（2.2MB，UI 内嵌）；断网可打开并加载示例。
- [x] 深浅色、空态、错误态、加载态、模态、Toast 均可用；截图存 `docs/screenshots/` 与 `.screenshots/`。
- 性能预算（实测，2026-12-03）：单件 dust <50ms ✓；dust 单槽 <500ms ✓；**祝圣之霜单槽（约 60 个组合全枚举）≈3.9s**，跨角色榜单（4 角色）≈33s —— 这两项超出原「槽位 <500ms」预算，已确认为精确枚举的固有成本，UI 采用 `setTimeout` 分片 + 进度条 + 耗时提示处理，并把验收拆分为：
  - 启圣之尘单槽 < 500ms；祝圣之霜单槽 < 8s（组合数随主词条池/权重大小变化）；跨角色榜单 < 60s（UI 必须按角色分片、可取消）。


---

## 8. 迭代 2 增量（2026-12-03）

> 本节是 v1.0 之后的增量契约，与上文冲突处以本节为准。实现细节与验收项见 `docs/iteration-2.md`。
> **数学红线**：`resin.js` 的 `S(v)/R(v)` 公式与 `metrics.js` 的 `saved` 公式保持不变（用户已确认无误）。

### 8.1 数据
- `ui/data/chars.json` 每个角色新增 `icon`：Enka 图片名（如 `UI_AvatarIcon_Nefer`，无路径/后缀），UI 加载 `https://enka.network/ui/{icon}.png`；缺失为 `null`。
- `ui/data/presets.json` 新增奈芙尔（10000122）「精通主 C」：`emHybrid`、空之杯主词条池只含 `em`（48 角色 / 52 流派）。

### 8.2 引擎
- `parseSnapshot`：`avatar.icon`（来自 chars.json）、`piece.setNameHash`（来自 `flat.setNameTextMapHash`）。
- `inferProfile`：反推时 sands/goblet/circlet **只保留当前已装备的主词条**（未装备该部位才回退模板默认池）；预设不受影响。
- `profile.autoSetBonus`（默认 true）：白名单 4 件套实战加成。`constants.SET_BONUS_WHITELIST` 以 **setId 为主键**（hash 仅兜底）：
  15031 逐影猎人 cr+0.36 / 15041 穹境示现之夜 cr+0.30 / 15038 黑曜秘典 cr+0.40 /
  14001 冰风迷途的勇士 cr+0.20 / 15021 华馆梦醒形骸记 defPct+0.24 / 15023 辰砂往生录 atkPct+0.48 / 15048 炉火融炼之心 atkPct+0.12。
  仅同 setId ≥4 件触发；**2 件套绝不重复计**（Enka 面板已包含）。生效 buffs 合并进 `ctx.buffsPanel`，`profile.buffs` 不被修改。
- 新 API `engine.describeSetBonus(avatar, profile)` → `{ enabled, detected:[{setId,setName,count,buffs,desc}], buffs }`。
- 树脂诊断（不改公式）：`makeResinCurve` 内部额外保存 `curve.perMain=[{mainKey,mainLabel,weight,tail(v)}]`，`S(v)=Σweight·tail(v)`；`analysis.resin.poolHint` 为 `null` 或
  `{ message, otherMainKey, otherMainLabel, currentMainKey, currentMainLabel, otherShare, currentShare }`。
  条件：有效主词条池 >1 且其他主词条在 `V_target` 的加权尾概率和 >2× 当前主词条且 ≥50% S。
- 性能（精度可接受范围内的近似，dust 保持精确）：
  - 祝圣之霜与掉落的 PMF 分箱：Mode A `bin=0.05`、Mode B `bin=0.001`；掉落曲线实际用 `bin=1e-4`（1e-3 会让 S 尾概率偏大导致独立校验失败，已实测确认）。
  - 霜目标副词条只枚举权重前 4 名（正权重不足 2 个时兜底到全量，保证非空）；霜随机 2 词条/掉落类型把不影响估值的「废词条」聚合为桶；霜分析按 `(slot,main,targets,mode)` 在 ctx 缓存。
  - 目标性能（demo 4 角色）：霜单槽 ≤1.5s（实测 ~0.2–0.3s）、跨角色榜单 ≤12s（实测 B ~1.3–2.1s / A ~7–9.5s）、dust 不退化。

### 8.3 UI
- Enka 头像/圣遗物图标：左栏角色胶囊、圣遗物标题行、榜单行首；`loading=lazy` + 内存缓存 + 加载失败平滑回退色点。
- 左栏默认 372px，支持拖拽分隔线（320~520，双击复位，宽度持久化）；角色胶囊 2~3 列自适应网格；副词条权重默认折叠 0 权重项，可展开全部 10 项。
- 右侧详情：风险胶囊移到「风险与分位」标题行右侧，收紧纵向高度，默认窗口 1180×840 展开详情不裁切。
- `poolHint.message` 以轻量提示渲染；4 件套区新增默认开启开关「自动计入 4 件套触发加成」+ detected 列表；切换即时重算。
- Enka 本地增量角色库：`localStorage['relic-forge:charLib:v1:<uid>']` 按 avatarId 合并新旧展柜角色（新覆盖同 id，旧的其他保留），显示「展柜 N · 本地库 M」，支持清空；导入/示例不写库。
- 旧存档迁移：`init.state` 恢复的 `id==='inferred'` profile 会自动窄化 sands/goblet/circlet 主词条池为当前已装备主词条，并补 `autoSetBonus: true`（解决 v1 存档把草伤杯混进奈芙尔精通杯池的问题）。
- 榜单计算串行 + 角色/槽位之间让出事件循环，防重入；进度条持续更新。

---

## 9. 迭代 3 增量（v1.1.1，2026-12-03）：多显示器 / 高 DPI

> 只改窗口层与版本展示，不碰引擎/概率/省树脂公式。实现细节与验证见 `docs/iteration-3.md`。

### 9.1 窗口
- 支持 PerMonitorV2：拖到不同缩放比例的显示器时，窗口按 **base DIP 尺寸 × 新 DPI** 重新落尺寸，保持 WebView2 的 CSS 视口不变（避免 <1080px 断点误触发单栏堆叠）；`WM_DPICHANGED` 由 `AppWindow.WndProc` 接管，不采用系统 suggestedRect（那会保持物理尺寸、使 CSS 视口缩水）。
- 窗口启动时按「上次位置所在显示器」的真实 DPI 取尺寸（`GetDpiForWindow`）；用户拖拽改尺寸后 `ResizeEnd` 更新 base DIP 尺寸；跨屏后 `ClampIntoWorkingArea` 保证窗口不悬在屏幕外，`SyncWebViewBounds` 补同步子控件尺寸。
- 版本号唯一来源为 `ui/index.html` 的 `#appVersion` 文本，`render.js` 从初始文本读取，demo 模式追加 ` · demo`。

### 9.2 调试开关
- `RELICFORGE_DEBUG_PORT=<端口>`：给 WebView2 环境加 `--remote-debugging-port`，供 CDP 自动化截图/取视口（默认关闭）。
- `RELICFORGE_DIAG=1`：把每次 DPI 变化后的 CSS 视口/DPR 写进 `%LOCALAPPDATA%\relic-forge\app.log`。

### 9.3 验收
- 本机双屏（2560×1440@125% ↔ 2133×1333@150%）往返 3 次：每阶段 CSS 视口恒为 `1230x840`、`flexDirection=row`、无横向溢出；窗口物理尺寸随 DPI 正确切换（1536×1050 ↔ 1844×1260）。
- 引擎 + 数据测试 90/90；UI e2e mock 4 场景 0 error；`build.ps1 -Smoke` 通过；exe 显示 v1.1.1。

