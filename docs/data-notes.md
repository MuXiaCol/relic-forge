# 静态数据说明（data-notes）

本文档说明 `ui/data/*.json` 的来源、生成方式、手工维护部分与已知限制。契约见
`docs/contracts.md` §4（静态数据契约），规范原文见 `C:\Users\www22\Downloads\v2.md`。

当前快照：**2026-12-03**，gameVersionHint **6.x**，数据源 `EnkaNetwork/API-docs` `store/gi` @ master。

## 1. 文件清单

| 文件 | 大小（约） | 生成方式 | 内容 |
|---|---|---|---|
| `affixes.json` | 4.2 KB | `tools/build-data.py` | 圣遗物副词条档位表：affixId → `[propId, 绝对数值]`，含 rarity 1~5 全量 170 条（1★ 20 / 2★ 30 / 3★ 40 / 4★ 40 / 5★ 40） |
| `mainstats.json` | 0.7 KB | 同上 | 主词条数值：`"5:20"`（五星 +20）、`"4:16"`（四星 +16 展示兼容），各 19 个 propId |
| `sets.json` | 1.9 KB | 同上 | setId → 中文套装名，65 个套装 |
| `chars.json` | 19.1 KB | 同上 | avatarId → `{name, element, weapon, rarity, icon}`，124 个角色（5★ 72 / 4★ 52）；`icon` 为 Enka 图片名（如 `UI_AvatarIcon_Nefer`），UI 用于头像，缺失为 `null` |
| `loc-zh.json` | 16.5 KB | 同上 | `locs.json["zh-cn"]` 原样，504 条（角色/套装/武器名与 `FIGHT_PROP_*` 键） |
| `meta.json` | 0.2 KB | 同上 | `{version, source, gameVersionHint, generatedAt}` |
| `presets.json` | 70.9 KB | **手工维护** | 内置角色流派预设，48 角色 / 52 流派（详见 §5） |
| `demo.json` | 40.1 KB | **真实响应拷贝** | 离线示例用 Enka v1 响应，UID 618285856（详见 §6） |

全部文件 UTF-8 无 BOM（`demo.json` 内容原样，仅换行按仓库 `.gitattributes` 统一为 LF），
键均为字符串，UI 通过 `fetch('data/xxx.json')` 相对路径加载。

## 2. 数据来源

生成类数据（除 presets/demo 外）全部来自 [EnkaNetwork/API-docs](https://github.com/EnkaNetwork/API-docs)
的 `store/gi/` 目录（master 分支）：

| 源文件 | 用途 |
|---|---|
| `store/gi/affixes.json` | 副词条档位（5★ 40 条 + 4★/3★/2★/1★ 展示兼容） |
| `store/gi/relic_levels.json` | 主词条数值（外层星级、内层强化等级；`5/21` = 五星 +20） |
| `store/gi/relics.json` | `Sets[setId].Name`（哈希）→ 套装名 |
| `store/gi/locs.json` | `["zh-cn"]` 中文文本表（套装名/角色名/武器名/词条名） |
| `store/gi/avatars.json` | 角色（Element / WeaponType / NameTextMapHash / QualityType） |

快照抓取时的源数据校验结果：

- 副词条 5★ 40 条 = 10 词条 × 4 档，逐项与规范 §1.2 表一致
  （小生命 209.13 / 239 / 268.88 / 298.75、小攻击 19.45、小防御 23.15、
  大生命/大攻击 4.08% / 4.66% / 5.25% / 5.83% 等；由 `build-data.py` 与 `tests/data` 双重校验）；
- 主词条 `5:20` 与契约 §4.3 示例完全一致（HP 4780、ATK 311、暴击率 31.1%、暴伤 62.2% 等）；
  Enka `relic_levels.json` 里的 `propId 50`（泛指「伤害加成」行）**不是**圣遗物主词条，已排除；
- `relics.json` 65 个套装全部能在 `locs.json["zh-cn"]` 找到中文名；
- `avatars.json` 共 156 个键，去掉 32 个 `-xxx` 元素/形态变体键后为 124 个角色；
  名字、元素、武器类型全部命中 `locs zh-cn`。

`demo.json` 来自 [Enka.Network UID API](https://enka.network/api/uid/618285856/) 的真实响应
（公开示例 UID，昵称 Algoinde，region NA），2026-12-03 抓取；本地暂存文件为
`D:\work\temp\enka-sample.json`，本次提交即其原样拷贝。抓取时按 Enka 要求带自定义
`User-Agent`：`relic-forge/1.0 (+https://github.com/EnkaNetwork/API-docs)`。

## 3. 重建步骤（离线可重复）

### 3.1 准备数据源

仓库不内置 Enka 源数据（体积大、可按版本刷新）。首次构建先下载并解压：

```powershell
curl.exe -L https://codeload.github.com/EnkaNetwork/API-docs/tar.gz/refs/heads/master -o API-docs.tar.gz
tar -xzf API-docs.tar.gz
# 得到 API-docs-master/store/gi/
```

`tools/build-data.py` 会依次自动寻找数据源：`--src` 参数 → 环境变量 `ENKA_STORE_GI` →
`<仓库上级>/temp/relic-data/API-docs-master/store/gi` → `<仓库上级>/relic-data/...` →
`<仓库>/data-src/...` → `<仓库>/tools/.enka-store/...`。放到其中任一位置即可直接运行。

### 3.2 生成

```powershell
python tools/build-data.py                     # 默认输出 ui/data
python tools/build-data.py --src API-docs-master/store/gi
python tools/build-data.py --out ui/data --src D:\path\to\API-docs-master\store\gi
```

- 仅依赖 Python 标准库（3.10+，本机 3.15）。脚本读取源 JSON，做完整性/数值校验，
  打印每份数据的条数与校验结果，任一校验失败会以非零码退出并且**不写文件**。
- **幂等**：数据源不变时重复运行输出逐字节不变（`meta.generatedAt` 沿用上一次的值）；
  只有底层数据变化时才会写文件/更新 `version` 与 `generatedAt`。
- 生成 6 份文件后，脚本还会交叉校验手工维护的 `presets.json` 与 `demo.json`
  （角色 id 是否在 `chars.json`、mains/weights 是否合法、demo 是否 4 角色 × 5 件 +20 五星等）。

### 3.3 验证

```powershell
node --test "tests/data/*.test.mjs"
```

> 注意：Node v24 的 test runner 只接受 glob 参数，**不再接受目录**。`node --test tests/data`
> 会报 `Cannot find module`；用上面的 glob 形式（或 `node --test` 让 Node 默认递归匹配）。

`tests/data/data.test.mjs` 校验：所有 JSON 可解析且无 BOM、affixes 5★ 档位值与权重、
mainstats 数值、sets/chars/loc 形状与互相反查、presets 结构与角色存在性、
demo 逐件还原（`appendPropIdList` + `affixes.json`）与 `flat` 展示值的展示精度一致性。

## 4. 生成规则要点

- **affixes**：只收 6 位、首字符 1~5（rarity 前缀）的圣遗物档位 id，且只保留副词条
  propId `2,3,5,6,8,9,20,22,23,28`（10 种）；舍去 9xxxxx 武器 affix 与 5 位主词条 id。
  值取 Enka 的绝对数值（暴击率 `0.0272` 即 2.72%）。
- **mainstats**：`relic_levels.json["5"]["21"]` → `"5:20"`，`["4"]["17"]` → `"4:16"`；
  排除 `propId 50`；整数值输出为整数（4780 而非 4780.0）。
- **sets**：`relics.json.Sets[setId].Name` 哈希 → `locs zh-cn`。**注意数据集随游戏版本漂移**：
  当前快照中 `15008` = 染血的骑士道、`15018` = 苍白之火（早期数据里苍白之火的 setId 曾是
  15008）。任何以 setId 存进用户快照的数据，语义都按当前 `sets.json` 解释。
- **chars**：去掉 `-xxx` 变体键；`element` / `weapon` 保留 Enka 原值；Enka `avatars.json`
  **没有 Rarity 字段**，`rarity` 由 `QualityType` 推导（`QUALITY_ORANGE` /
  `QUALITY_ORANGE_SP` → 5，`QUALITY_PURPLE` → 4）。旅行者基础条目（10000005 / 10000007）
  没有 `WeaponType`，用其元素变体的武器类型兜底，`element` 保留 `None`。
  `icon` 由 `SideIconName` 推导：取 basename 去 `.png`，把 `UI_AvatarIcon_Side_` 换成
  `UI_AvatarIcon_`（例：`/ui/UI_AvatarIcon_Side_Nefer.png` → `UI_AvatarIcon_Nefer`）；
  UI 拼 `https://enka.network/ui/{icon}.png` 加载，失败回退色点。
- **loc-zh**：`locs.json["zh-cn"]` 原样输出（不裁剪、不改键）。
- **meta**：`version` 为生成日期（YYYY-MM-DD），`generatedAt` 为 UTC ISO 时间；
  两者在数据未变时保持不变。

## 5. `presets.json`（手工维护）

内置流派预设对应规范 §2.3 的「第一层防冷启动」，**不参与 `build-data.py` 生成**，
是人工按当前版本主流玩法整理的启发式配置（契约 §4.7 / §5.4 形状）。增删角色/流派直接改
JSON 即可，改完跑 `python tools/build-data.py`（交叉校验）与数据测试。

当前覆盖：**48 角色 / 52 流派**。`archetype` 分布：
`atkDamage` 24、`hpDamage` 6、`support` 15、`emHybrid` 4、`defDamage` 2、`emTransform` 1；
伤害向预设覆盖冰/火/水/雷/草/岩/风全部 7 系。生命倍率（胡桃、夜兰、那维莱特、芙宁娜、
玛拉妮）、防御倍率（荒泷一斗、千织）、精通（纳西妲、艾尔海森、提纳里、**奈芙尔**）、
剧变（妮露绽放）、盾奶辅助（钟离、珊瑚宫心海、白术、希格雯、蓝砚等）都有模板。
奈芙尔（10000122）预设为空之杯只勾「元素精通」的流派，避免反推把草伤杯混进有效池。

约定：

- 每个角色 1~2 个流派，键为 avatarId 字符串；**id 必须存在于 `chars.json`**，否则校验失败。
- `weights` 是 10 个副词条的 0~1 每词条等价系数（不是百分数）；小词条不写死权重，
  由引擎按动态白值折算（契约 §5.10），所以 `atkFlat`/`hpFlat`/`defFlat` 一般为 0。
- `mains` 五个部位都给 1~3 个合法主词条 key（花=hpFlat、羽=atkFlat、沙/杯/头按部位）；
  元素伤害杯按角色元素选 `pyroDmg`/`cryoDmg`/…。
- `archetype` 为 `support` 的流派额外给 `supportWeights`（契约 §5.4 的支援模板权重）；
  `emHybrid` 额外给 `scalingStat`（atk/hp/def/em）。
- `buffs` 是外置拐的默认值，**默认全 0**；唯一例外是神里绫华永冻预设按双冰共鸣
  `cr: 0.15` 计入，并在 `notes` 说明。用户可在 UI 里按队伍修改。
- `erMin` 只在确有充能线时给（如 1.0 = 100%；行秋 1.6、香菱 1.6、万叶 1.3 等按常见
  配队下限粗设），并在 `notes` 里注明是粗略下限、可按队伍调整；没有充能需求的角色为 0。
- `thresholds` 最多 3 条。目前只给胡桃用了 1 条（`hp: 45000` 生命转攻击软上限，随武器白值
  变化，`notes` 已说明）；其余为 `[]`。
- 拿不准的角色给通用攻击/生命双暴权重，并在 `notes` 写明「通用预设，可用引擎反推」——
  这类数值是启发式，不宣称精确机制还原；新角色未收录时由引擎第二层「反推」兜底。

## 6. `demo.json`（离线示例）

- 真实 Enka v1 响应原样（`avatarInfoList`、`playerInfo`、`uid`、`ttl`、`owner`、`region` 保留）。
  Enka 只含公开昵称/UID，无个人隐私字段（契约 §4.8 允许保留昵称与 UID）。
- 结构：4 个角色（10000021 安柏 / 10000032 班尼特 / 10000037 甘雨 / 10000025 行秋），
  每个角色 5 件五星 +20 圣遗物 + 1 把武器，共 20 件圣遗物；
  `appendPropIdList` 长度分布 15×8（初始 3 词条 / N=4）+ 5×9（初始 4 词条 / N=5），
  全部 affixId 均能在 `affixes.json` 查到。
- **数据是早期版本冻结的展柜快照**：`setId` / `setNameTextMapHash` 是旧版编号
  （如 15007 / 15008 / 15018 / 15019 / 15020 等，与当前 `sets.json` 的套装语义可能不同）。
  这些旧 `setNameTextMapHash`（如 1541919827）在当前 `locs.json["zh-cn"]` 里**查不到**，
  所以 `loc-zh.json` 无法反查，引擎按契约为 `setId` 兜底用当前 `sets.json[setId]` 取名；
  因此 demo 里个别套装名会显示为「当前同 id 的套装」，不影响副词条还原与估值
  （套装效果不参与估值模型）。`flat.setId` 本身在当前 `sets.json` 里都有对应键，不会出现空名。
  同理，**不要**用 `flat.reliquarySubstats` 反推强化次数（契约 §5.2 / 规范 §4 避坑 1），
  必须以 `appendPropIdList` + `affixes.json` 为准；数据测试已验证整套还原值与展示值
  在展示精度内一致，并用当前引擎 `ui/js/engine/parse.js` 实测解析 4 角色 20 件、0 warnings。
- 该文件只用于离线演示/UI 截图（`?demo=1`），不是默认数据。

## 7. 刷新与版本升级

1. 重新下载/更新 `EnkaNetwork/API-docs` master（下载命令见 §3.1），放回原目录；
2. `python tools/build-data.py`：脚本会校验 5★ 档位与主词条数值是否仍符合规范，
   不符会失败并打印差异（游戏机制/meta 变化时应先评估规范是否需要更新，再改脚本期望值）；
3. `node --test "tests/data/*.test.mjs"`；
4. 检查 `sets.json` / `chars.json` / `loc-zh.json` 的 diff（新套装、新角色、改名会体现在这里）；
   新增角色是否要补 `presets.json` 由人工决定；
5. `demo.json` 是静态快照，不会随数据刷新；如需更新演示数据，用新的公开 UID 重新抓一份
   Enka v1 响应覆盖即可（保留 `appendPropIdList`，不要手改数值）。

其余注意：

- 数据文件随软件发布即视为遵循 Enka API-docs 的数据分发惯例（契约 §4.9）；运行时 C# 拉取
  UID 数据带自定义 UA 并遵守返回的 `ttl` 缓存，不做 UID 枚举/批量爬取。
- 游戏静态数据版权归 miHoYo/HoYoverse、整理数据来自 Enka.Network；本项目只在计算器内
  使用这些数值表，若需商用/二次分发请自行确认上游条款。
- 覆盖面限制：`chars.json` 只有角色基础属性，不含技能倍率/命座——估值由引擎的五套通用
  稀释模板完成；`presets.json` 是启发式预设，不保证每个队伍/武器组合都是最优。
