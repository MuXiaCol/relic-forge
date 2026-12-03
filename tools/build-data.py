#!/usr/bin/env python3
"""relic-forge 静态数据生成器（仅标准库，Python 3.10+）。

从 EnkaNetwork/API-docs 的 ``store/gi`` 目录读取游戏静态数据，生成 ``ui/data/``
下随仓库提交的离线 JSON：

    affixes.json    5★/4★ 副词条档位表（affixId -> [propId, 绝对数值]）
    mainstats.json  主词条数值表（{"5:20": {propId: value}, "4:16": {...}}）
    sets.json       圣遗物套装 setId -> 中文套装名
    chars.json      角色 avatarId -> {name, element, weapon, rarity}
    loc-zh.json     locs.json["zh-cn"] 原样（hash -> 中文文本）
    meta.json       版本 / 数据来源 / 生成时间

``presets.json``（角色流派预设）与 ``demo.json``（真实 Enka 响应示例）是人工
维护的文件，本脚本只做交叉校验，不生成。

用法::

    python tools/build-data.py                    # 自动寻找 ../temp/relic-data/... 数据源
    python tools/build-data.py --src PATH         # 指定 API-docs-master/store/gi
    python tools/build-data.py --out ui/data      # 指定输出目录

数据源获取（首次）::

    curl -L https://codeload.github.com/EnkaNetwork/API-docs/tar.gz/refs/heads/master -o API-docs.tar.gz
    tar -xzf API-docs.tar.gz
    python tools/build-data.py --src API-docs-master/store/gi

重复运行幂等：输入不变时输出文件逐字节不变（meta.generatedAt 沿用上一次的值）。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = REPO_ROOT / "ui" / "data"

SOURCE_LABEL = "EnkaNetwork/API-docs store/gi@master"
GAME_VERSION_HINT = "6.x"

# 圣遗物副词条的 10 种 propId（规范 §1.2 / 契约 §4.2）
AFFIX_PROP_IDS = (2, 3, 5, 6, 8, 9, 20, 22, 23, 28)

# 5★ 副词条逐档数值，直接抄录规范 §1.2 表；生成时必须逐项一致（0.7/0.8/0.9/1.0 档）
SPEC_5STAR = {
    2: [209.13, 239.00, 268.88, 298.75],   # 小生命
    3: [0.0408, 0.0466, 0.0525, 0.0583],   # 大生命
    5: [13.62, 15.56, 17.51, 19.45],       # 小攻击
    6: [0.0408, 0.0466, 0.0525, 0.0583],   # 大攻击
    8: [16.20, 18.52, 20.83, 23.15],       # 小防御
    9: [0.051, 0.0583, 0.0656, 0.0729],    # 大防御
    20: [0.0272, 0.0311, 0.035, 0.0389],   # 暴击率
    22: [0.0544, 0.0622, 0.0699, 0.0777],  # 暴击伤害
    23: [0.0453, 0.0518, 0.0583, 0.0648],  # 元素充能效率
    28: [16.32, 18.65, 20.98, 23.31],      # 元素精通
}
SPEC_TIERS = (0.7, 0.8, 0.9, 1.0)

# 5★ +20 主词条，契约 §4.3 给出的完整取值（propId -> value）
EXPECTED_5_20 = {
    2: 4780, 3: 0.466, 5: 311, 6: 0.466, 8: 741, 9: 0.583,
    20: 0.311, 22: 0.622, 23: 0.518, 26: 0.359, 28: 186.5,
    30: 0.583,
    40: 0.466, 41: 0.466, 42: 0.466, 43: 0.466, 44: 0.466, 45: 0.466, 46: 0.466,
}
# 4★ +16 主词条（用于展示兼容，契约 §4.3「可额外提供 "4:16"」）
EXPECTED_4_16 = {
    2: 3571, 3: 0.348, 5: 232, 6: 0.348, 8: 553, 9: 0.435,
    20: 0.232, 22: 0.464, 23: 0.387, 26: 0.268, 28: 139.3,
    30: 0.435,
    40: 0.348, 41: 0.348, 42: 0.348, 43: 0.348, 44: 0.348, 45: 0.348, 46: 0.348,
}
# Enka relic_levels.json 里还有 propId 50 的「伤害加成」泛指行，不是圣遗物主词条，排除
EXCLUDED_MAIN_PROPS = (50,)

# presets.json 校验用：各部位合法主词条 key（契约 §5.9 MAIN_DEFS / SLOT_DEFS）
LEGAL_MAIN_KEYS = {
    "flower": {"hpFlat"},
    "plume": {"atkFlat"},
    "sands": {"hpPct", "atkPct", "defPct", "er", "em"},
    "goblet": {
        "hpPct", "atkPct", "defPct", "em", "physicalDmg",
        "pyroDmg", "electroDmg", "hydroDmg", "dendroDmg", "anemoDmg", "geoDmg", "cryoDmg",
    },
    "circlet": {"hpPct", "atkPct", "defPct", "em", "cr", "cd", "heal"},
}
SUBSTAT_KEYS = ("hpFlat", "hpPct", "atkFlat", "atkPct", "defFlat", "defPct", "em", "er", "cr", "cd")
BUFF_KEYS = ("hpFlat", "hpPct", "atkFlat", "atkPct", "defFlat", "defPct", "cr", "cd", "em", "er", "dmg", "heal")
SUPPORT_WEIGHT_KEYS = ("hp", "atk", "def", "em", "er", "cr", "cd", "heal", "dmg")
ARCHETYPES = ("atkDamage", "hpDamage", "defDamage", "emHybrid", "emTransform", "support")
QUALITY_RARITY = {"QUALITY_ORANGE": 5, "QUALITY_ORANGE_SP": 5, "QUALITY_PURPLE": 4}
# 迭代 2 §A1：chars.json 头像 icon 名（Enka UI 图片名，不含路径/.png）
AVATAR_ICON_RE = re.compile(r"^UI_AvatarIcon_[A-Za-z0-9_]+$")
AVATAR_ELEMENTS = ("Ice", "Wind", "Fire", "Water", "Electric", "Rock", "Grass", "None")

ERRORS: list[str] = []


def fail(msg: str) -> None:
    ERRORS.append(msg)
    print(f"  [FAIL] {msg}")


def ok(msg: str) -> None:
    print(f"  [ok] {msg}")


def num(value):
    """整数浮点转 int，让 JSON 里 4780.0 输出成 4780。"""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def load_json(path: Path):
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def resolve_src(cli_src: str | None) -> Path:
    candidates: list[Path] = []
    if cli_src:
        candidates.append(Path(cli_src))
    env_src = os.environ.get("ENKA_STORE_GI")
    if env_src:
        candidates.append(Path(env_src))
    candidates += [
        REPO_ROOT.parent / "temp" / "relic-data" / "API-docs-master" / "store" / "gi",
        REPO_ROOT.parent / "relic-data" / "API-docs-master" / "store" / "gi",
        REPO_ROOT / "data-src" / "API-docs-master" / "store" / "gi",
        REPO_ROOT / "tools" / ".enka-store" / "store" / "gi",
    ]
    for cand in candidates:
        cand = cand.expanduser()
        if not cand.is_absolute():
            cand = (Path.cwd() / cand).resolve()
        if (cand / "affixes.json").is_file():
            return cand
    print("错误：找不到 EnkaNetwork/API-docs 的 store/gi 数据目录。", file=sys.stderr)
    print("请用 --src 指定，或先下载：", file=sys.stderr)
    print("  curl -L https://codeload.github.com/EnkaNetwork/API-docs/tar.gz/refs/heads/master -o API-docs.tar.gz", file=sys.stderr)
    print("  tar -xzf API-docs.tar.gz", file=sys.stderr)
    print("  python tools/build-data.py --src API-docs-master/store/gi", file=sys.stderr)
    sys.exit(2)


# ---------------------------------------------------------------- build: affixes

def build_affixes(raw: dict) -> dict[str, list]:
    """affixId(str) -> [propId, 绝对数值]；保留 rarity 前缀 1~5 全量。"""
    kept: dict[str, list] = {}
    for key, rec in raw.items():
        # Enka 里武器/其它 affix 的 key 形如 941xxx/94xxxx，只收 6 位、首字符 1~5 的圣遗物档位
        if not (isinstance(key, str) and len(key) == 6 and key.isdigit() and key[0] in "12345"):
            continue
        prop_id = rec.get("PropType")
        value = rec.get("Value")
        if prop_id not in AFFIX_PROP_IDS:
            continue
        if not isinstance(value, (int, float)):
            fail(f"affixes[{key}] Value 不是数字: {value!r}")
            continue
        kept[key] = [int(prop_id), float(value)]

    counts = Counter(int(key[0]) for key in kept)
    expected_counts = {1: 20, 2: 30, 3: 40, 4: 40, 5: 40}
    if dict(sorted(counts.items())) != expected_counts:
        fail(f"affixes 各稀有度条数不符合预期: {dict(sorted(counts.items()))} != {expected_counts}")
    else:
        ok(f"affixes 共 {len(kept)} 条（rarity 1/2/3/4/5 = 20/30/40/40/40）")

    # 逐个 propId 校验 5★ 四档：数值升序应逐项等于规范 §1.2 表
    five_star = {key: val for key, val in kept.items() if key[0] == "5"}
    if len(five_star) != 40:
        fail(f"5★ 副词条应有 40 条（10 词条 × 4 档），实际 {len(five_star)}")
    for prop_id in AFFIX_PROP_IDS:
        rows = sorted(
            ((key, val[0], val[1]) for key, val in five_star.items() if val[0] == prop_id),
            key=lambda row: row[2],
        )
        if len(rows) != 4:
            fail(f"5★ propId={prop_id} 应有 4 档，实际 {len(rows)}")
            continue
        expected_values = SPEC_5STAR[prop_id]
        for tier, expected, (affix_id, _pid, value) in zip(SPEC_TIERS, expected_values, rows):
            if abs(value - expected) > 1e-9:
                fail(f"5★ propId={prop_id} {tier} 档应为 {expected}，实际 {value}（affixId={affix_id}）")
        max_value = expected_values[-1]
        ratio_ok = all(abs(value / max_value - tier) <= 0.01 for tier, value in zip(SPEC_TIERS, expected_values))
        if not ratio_ok:
            fail(f"5★ propId={prop_id} 四档比例偏离 0.7/0.8/0.9/1.0: {expected_values}")
    if not any(err.startswith("5★") for err in ERRORS):
        ok("5★ 10 个词条 × 4 档 = 40 条，数值与规范 §1.2 逐项一致")

    # 4★ 及各档位数结构核对（展示兼容用，只检查形状）
    for rarity, tier_count in ((1, 2), (2, 3), (3, 4), (4, 4)):
        rows = [(k, v) for k, v in kept.items() if k[0] == str(rarity)]
        if len(rows) != len(AFFIX_PROP_IDS) * tier_count:
            fail(f"{rarity}★ 副词条应有 {len(AFFIX_PROP_IDS) * tier_count} 条，实际 {len(rows)}")
    return kept


# -------------------------------------------------------------- build: mainstats

def build_mainstats(levels: dict) -> dict[str, dict[str, object]]:
    """relic_levels.json -> {"5:20": {...}, "4:16": {...}}（键为 propId 字符串）。"""
    out: dict[str, dict[str, object]] = {}
    specs = (
        ("5:20", levels.get("5", {}).get("21"), EXPECTED_5_20),
        ("4:16", levels.get("4", {}).get("17"), EXPECTED_4_16),
    )
    for label, rows, expected in specs:
        if not isinstance(rows, dict) or not rows:
            fail(f"relic_levels 缺少 {label}（星级/等级）数据")
            continue
        table: dict[str, object] = {}
        excluded = []
        for prop_key, value in rows.items():
            prop_id = int(prop_key)
            if prop_id in EXCLUDED_MAIN_PROPS:
                excluded.append(prop_id)
                continue
            table[str(prop_id)] = num(float(value))
        missing = sorted(set(expected) - {int(k) for k in table})
        extra = sorted({int(k) for k in table} - set(expected))
        if missing or extra:
            fail(f"{label} 主词条集合不符：缺 {missing}，多 {extra}")
            continue
        for prop_id, want in expected.items():
            got = table[str(prop_id)]
            if abs(float(got) - float(want)) > 1e-9:
                fail(f"{label} propId={prop_id} 应为 {want}，实际 {got}")
        out[label] = table
        ok(f"mainstats {label}: {len(table)} 个主词条，排除泛指行 propId {excluded or '无'}")
    return out


# ------------------------------------------------------------------ build: sets

def build_sets(relics: dict, zh: dict) -> dict[str, str]:
    sets_raw = relics.get("Sets") or {}
    out: dict[str, str] = {}
    missing: list[str] = []
    for set_id in sorted(sets_raw, key=int):
        rec = sets_raw[set_id]
        name_hash = str(rec.get("Name"))
        name = zh.get(name_hash)
        if not name:
            missing.append(f"{set_id}(hash {name_hash})")
            continue
        out[str(set_id)] = name
    if missing:
        fail(f"sets.json 有 {len(missing)} 个套装在 locs zh-cn 里找不到中文名: {missing}")
    if len(out) != len(sets_raw):
        fail(f"sets.json 输出 {len(out)} 条，源数据 {len(sets_raw)} 条")
    if not ERRORS:
        ok(f"sets: {len(out)} 个套装，全部命中 locs zh-cn")
    return out


# ----------------------------------------------------------------- build: chars

def derive_avatar_icon(side_icon_name) -> str | None:
    """Enka SideIconName（/ui/UI_AvatarIcon_Side_Nefer.png）-> 头像 icon 名。

    规则（迭代 2 §A1）：取 basename、去 .png、把 ``UI_AvatarIcon_Side_`` 前缀换成
    ``UI_AvatarIcon_``；缺失/为空时返回 None（写出 JSON 时为 null）。
    """
    if not isinstance(side_icon_name, str) or not side_icon_name.strip():
        return None
    basename = side_icon_name.strip().rsplit("/", 1)[-1]
    if basename.endswith(".png"):
        basename = basename[: -len(".png")]
    if basename.startswith("UI_AvatarIcon_Side_"):
        basename = "UI_AvatarIcon_" + basename[len("UI_AvatarIcon_Side_"):]
    return basename or None


def build_chars(avatars: dict, zh: dict) -> dict[str, dict[str, object]]:
    variants: dict[str, list] = defaultdict(list)
    for key, rec in avatars.items():
        if "-" in key:
            variants[key.split("-", 1)[0]].append(rec)

    out: dict[str, dict[str, object]] = {}
    for avatar_id in sorted((k for k in avatars if "-" not in k), key=int):
        rec = avatars[avatar_id]
        name = zh.get(str(rec.get("NameTextMapHash")))
        element = rec.get("Element")
        weapon = rec.get("WeaponType")
        rarity = QUALITY_RARITY.get(rec.get("QualityType"))
        icon = derive_avatar_icon(rec.get("SideIconName"))
        # 旅行者基础条目没有 WeaponType，用 -xxx 元素变体里的武器类型兜底
        if not weapon:
            for variant in variants.get(avatar_id, []):
                if variant.get("WeaponType"):
                    weapon = variant["WeaponType"]
                    break
        if not name:
            fail(f"chars {avatar_id} 在 locs zh-cn 里找不到名字（hash {rec.get('NameTextMapHash')}）")
            continue
        if element is None or rarity is None:
            fail(f"chars {avatar_id} 缺少 Element/QualityType: element={element!r} quality={rec.get('QualityType')!r}")
            continue
        out[avatar_id] = {"name": name, "element": element, "weapon": weapon, "rarity": rarity, "icon": icon}

    rarity_counts = Counter(v["rarity"] for v in out.values())
    element_counts = Counter(v["element"] for v in out.values())
    ok(f"chars: {len(out)} 个角色（5★ {rarity_counts.get(5, 0)} / 4★ {rarity_counts.get(4, 0)}），"
       f"元素分布 {dict(sorted(element_counts.items()))}")
    travelers = [aid for aid, rec in out.items() if rec["element"] == "None"]
    if travelers:
        ok(f"chars: 无元素占位条目 {travelers}（旅行者基础 id，element=None 保留原值）")

    # 迭代 2 §A1：icon 校验（null 允许；非 null 必须匹配 UI_AvatarIcon_* 格式）
    icons = {aid: rec["icon"] for aid, rec in out.items()}
    bad_icons = [(aid, icon) for aid, icon in icons.items() if icon is not None and not AVATAR_ICON_RE.match(icon)]
    if bad_icons:
        fail(f"chars icon 格式非法（应为 null 或 ^UI_AvatarIcon_[A-Za-z0-9_]+$）: {bad_icons}")
    non_null = sum(1 for icon in icons.values() if icon)
    missing_icon = [aid for aid, icon in icons.items() if not icon]
    ok(f"chars: icon {non_null}/{len(out)} 个非空，示例 10000002 -> {icons.get('10000002')!r}、"
       f"10000122 -> {icons.get('10000122')!r}")
    if missing_icon:
        print(f"  [warn] chars: {len(missing_icon)} 个角色缺少 SideIconName，icon 写 null: {missing_icon}")
    return out


# ---------------------------------------------------------------- render helpers

def render_affixes(table: dict[str, list]) -> str:
    items = sorted(table.items(), key=lambda kv: int(kv[0]))
    lines = ["{"]
    for idx, (key, (prop_id, value)) in enumerate(items):
        comma = "," if idx < len(items) - 1 else ""
        lines.append(f'  "{key}": [{prop_id}, {json.dumps(value)}]{comma}')
    lines.append("}")
    return "\n".join(lines) + "\n"


def render_mainstats(table: dict[str, dict[str, object]]) -> str:
    lines = ["{"]
    groups = list(table.items())
    for g_idx, (label, rows) in enumerate(groups):
        lines.append(f'  "{label}": {{')
        pairs = list(rows.items())
        for p_idx, (prop_id, value) in enumerate(pairs):
            comma = "," if p_idx < len(pairs) - 1 else ""
            lines.append(f'    "{prop_id}": {json.dumps(num(value))}{comma}')
        lines.append("  }" + ("," if g_idx < len(groups) - 1 else ""))
    lines.append("}")
    return "\n".join(lines) + "\n"


def render_json(payload) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


# --------------------------------------------------------- validate presets/demo

def validate_presets(presets: dict, chars: dict) -> None:
    if presets.get("version") != 1:
        fail(f"presets.json version 应为 1，实际 {presets.get('version')!r}")
    characters = presets.get("characters")
    if not isinstance(characters, dict):
        fail("presets.json 缺少 characters 对象")
        return
    if len(characters) < 30:
        fail(f"presets.json 角色数 {len(characters)} < 30（契约 §4.7 要求常见角色 ≥30）")

    errors_before = len(ERRORS)
    profile_count = 0
    archetype_seen: Counter = Counter()
    element_dps: Counter = Counter()
    for avatar_id, entry in characters.items():
        if avatar_id not in chars:
            fail(f"presets 角色 {avatar_id} 不在 chars.json 中")
            continue
        if entry.get("name") != chars[avatar_id]["name"]:
            fail(f"presets {avatar_id} 名字 {entry.get('name')!r} 与 chars.json {chars[avatar_id]['name']!r} 不一致")
        profiles = entry.get("profiles")
        if not isinstance(profiles, list) or not (1 <= len(profiles) <= 2):
            fail(f"presets {avatar_id}.profiles 应为 1~2 个流派")
            continue
        for prof in profiles:
            profile_count += 1
            where = f"presets {avatar_id}/{prof.get('name')}"
            archetype = prof.get("archetype")
            if archetype not in ARCHETYPES:
                fail(f"{where} archetype 非法: {archetype!r}")
                continue
            archetype_seen[archetype] += 1
            if prof.get("mode") not in ("A", "B"):
                fail(f"{where} mode 应为 A/B，实际 {prof.get('mode')!r}")
            profile_element = prof.get("element")
            if profile_element is not None:
                if profile_element not in AVATAR_ELEMENTS:
                    fail(f"{where} element 非法: {profile_element!r}")
                elif profile_element != chars[avatar_id]["element"]:
                    fail(f"{where} element {profile_element!r} 与 chars.json {chars[avatar_id]['element']!r} 不一致")
            weights = prof.get("weights")
            if not isinstance(weights, dict) or set(weights) != set(SUBSTAT_KEYS):
                fail(f"{where} weights 应恰好包含 10 个副词条 key")
            else:
                for key, value in weights.items():
                    if not isinstance(value, (int, float)) or not (0 <= value <= 1):
                        fail(f"{where} weights.{key}={value!r} 不在 0~1")
            mains = prof.get("mains")
            if not isinstance(mains, dict):
                fail(f"{where} 缺少 mains")
            else:
                for slot, legal in LEGAL_MAIN_KEYS.items():
                    keys = mains.get(slot)
                    if not isinstance(keys, list) or not (1 <= len(keys) <= 3):
                        fail(f"{where} mains.{slot} 应为 1~3 个主词条 key")
                        continue
                    for main_key in keys:
                        if main_key not in legal:
                            fail(f"{where} mains.{slot} 含非法主词条 {main_key!r}（合法: {sorted(legal)}）")
            buffs = prof.get("buffs")
            if not isinstance(buffs, dict):
                fail(f"{where} 缺少 buffs")
            else:
                unknown = sorted(set(buffs) - set(BUFF_KEYS))
                if unknown:
                    fail(f"{where} buffs 含未知 key {unknown}")
                for key, value in buffs.items():
                    if not isinstance(value, (int, float)) or value < 0:
                        fail(f"{where} buffs.{key}={value!r} 非法")
            er_min = prof.get("erMin")
            if not isinstance(er_min, (int, float)) or not (0 <= er_min <= 3):
                fail(f"{where} erMin={er_min!r} 不在 0~3")
            thresholds = prof.get("thresholds")
            if not isinstance(thresholds, list) or len(thresholds) > 3:
                fail(f"{where} thresholds 应是最多 3 条的数组")
            else:
                for th in thresholds:
                    if not isinstance(th, dict):
                        fail(f"{where} threshold 条目不是对象")
                        continue
                    if th.get("stat") not in ("hp", "atk", "def", "em"):
                        fail(f"{where} threshold.stat 非法: {th.get('stat')!r}")
                    for field in ("T", "wPre", "wPost"):
                        if not isinstance(th.get(field), (int, float)):
                            fail(f"{where} threshold.{field} 非数字")
            em_curve = prof.get("emCurve")
            if em_curve is not None:
                curve_ok = isinstance(em_curve, dict) and all(
                    isinstance(em_curve.get(key), (int, float)) and em_curve[key] > 0
                    for key in ("coef", "base")
                )
                if not curve_ok:
                    fail(f"{where} emCurve 应为 {{coef, base}} 且均为正数: {em_curve!r}")
            support_weights = prof.get("supportWeights")
            if archetype == "support" and not isinstance(support_weights, dict):
                fail(f"{where} support 流派缺少 supportWeights")
            elif isinstance(support_weights, dict):
                unknown = sorted(set(support_weights) - set(SUPPORT_WEIGHT_KEYS))
                if unknown:
                    fail(f"{where} supportWeights 含未知 key {unknown}")
                for key, value in support_weights.items():
                    if not isinstance(value, (int, float)) or not (0 <= value <= 1):
                        fail(f"{where} supportWeights.{key}={value!r} 不在 0~1")
            if archetype == "emHybrid" and prof.get("scalingStat") not in ("atk", "hp", "def", "em"):
                fail(f"{where} emHybrid 缺少合法 scalingStat（atk/hp/def/em）")
            if archetype in ("atkDamage", "hpDamage", "defDamage", "emHybrid"):
                element_dps[chars[avatar_id]["element"]] += 1
    if len(ERRORS) == errors_before:
        ok(f"presets: {len(characters)} 角色 / {profile_count} 流派，weights/mains/buffs/erMin/thresholds 全部合法，"
           f"角色 id 均在 chars.json")
        ok(f"presets 覆盖 archetype {dict(sorted(archetype_seen.items()))}；伤害向流派覆盖元素 {dict(sorted(element_dps.items()))}")
        missing_arch = set(ARCHETYPES) - set(archetype_seen)
        if missing_arch:
            fail(f"presets 未覆盖 archetype: {sorted(missing_arch)}")
        missing_elements = {"Ice", "Fire", "Water", "Electric", "Grass", "Rock", "Wind"} - set(element_dps)
        if missing_elements:
            fail(f"presets 伤害向流派未覆盖元素: {sorted(missing_elements)}")


def validate_demo(demo: dict, affixes: dict[str, list], sets: dict[str, str]) -> None:
    errors_before = len(ERRORS)
    if str(demo.get("uid")) != "618285856":
        fail(f"demo.uid 应为 618285856，实际 {demo.get('uid')!r}")
    if not (demo.get("playerInfo") or {}).get("nickname"):
        fail("demo 缺少 playerInfo.nickname")
    avatar_list = demo.get("avatarInfoList") or []
    if len(avatar_list) != 4:
        fail(f"demo 应有 4 个角色，实际 {len(avatar_list)}")
    relic_total = 0
    append_counter: Counter = Counter()
    for avatar in avatar_list:
        relics = [e for e in (avatar.get("equipList") or []) if (e.get("flat") or {}).get("itemType") == "ITEM_RELIQUARY"]
        if len(relics) != 5:
            fail(f"demo 角色 {avatar.get('avatarId')} 应有 5 件圣遗物，实际 {len(relics)}")
        for relic in relics:
            relic_total += 1
            reliquary = relic.get("reliquary") or {}
            flat = relic.get("flat") or {}
            if flat.get("rankLevel") != 5:
                fail(f"demo itemId={relic.get('itemId')} 不是五星")
            if reliquary.get("level") != 21:
                fail(f"demo itemId={relic.get('itemId')} 不是 +20（level={reliquary.get('level')!r}）")
            append_ids = reliquary.get("appendPropIdList") or []
            append_counter[len(append_ids)] += 1
            if len(append_ids) not in (8, 9):
                fail(f"demo itemId={relic.get('itemId')} appendPropIdList 长度 {len(append_ids)} 不是 8/9")
            for affix_id in append_ids:
                if str(affix_id) not in affixes:
                    fail(f"demo itemId={relic.get('itemId')} 的副词条 {affix_id} 不在 affixes.json")
            mainstat = (flat.get("reliquaryMainstat") or {}).get("mainPropId")
            if not mainstat:
                fail(f"demo itemId={relic.get('itemId')} 缺少 flat.reliquaryMainstat.mainPropId")
            set_id = flat.get("setId")
            if str(set_id) not in sets:
                fail(f"demo itemId={relic.get('itemId')} 的 setId {set_id} 不在 sets.json")
    if len(ERRORS) == errors_before:
        ok(f"demo: uid 618285856 / {len(avatar_list)} 角色 / {relic_total} 件圣遗物，全部 5★ +20，"
           f"appendPropIdList 长度 {dict(sorted(append_counter.items()))} 且 affixId 均可查")


# ---------------------------------------------------------------------- main

def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)
    parser = argparse.ArgumentParser(description="生成 relic-forge 静态数据 JSON")
    parser.add_argument("--src", help="EnkaNetwork/API-docs 的 store/gi 目录路径")
    parser.add_argument("--out", help="输出目录（默认 ui/data）")
    args = parser.parse_args(argv)

    src = resolve_src(args.src)
    out_dir = Path(args.out).expanduser() if args.out else DEFAULT_OUT
    if not out_dir.is_absolute():
        out_dir = (Path.cwd() / out_dir).resolve()
    print(f"数据源: {src}")
    print(f"输出:   {out_dir}")

    affixes_raw = load_json(src / "affixes.json")
    levels = load_json(src / "relic_levels.json")
    relics = load_json(src / "relics.json")
    locs = load_json(src / "locs.json")
    avatars = load_json(src / "avatars.json")
    zh = locs.get("zh-cn")
    if not isinstance(zh, dict) or not zh:
        print("错误：locs.json 缺少 zh-cn 语言表", file=sys.stderr)
        return 2

    print("\n[1/7] 生成 affixes.json")
    affixes = build_affixes(affixes_raw)
    print("[2/7] 生成 mainstats.json")
    mainstats = build_mainstats(levels)
    print("[3/7] 生成 sets.json")
    sets = build_sets(relics, zh)
    print("[4/7] 生成 chars.json")
    chars = build_chars(avatars, zh)
    print("[5/7] 生成 loc-zh.json")
    loc_zh = zh
    if len(loc_zh) < 400:
        fail(f"loc-zh 只有 {len(loc_zh)} 条，疑似不完整")
    else:
        ok(f"loc-zh: {len(loc_zh)} 条（含角色/套装/武器名与 FIGHT_PROP_* 键）")

    serialized = {
        "affixes.json": render_affixes(affixes),
        "mainstats.json": render_mainstats(mainstats),
        "sets.json": render_json(sets),
        "chars.json": render_json(chars),
        "loc-zh.json": render_json(loc_zh),
    }

    # meta.json：输入未变时保留上次的 version/generatedAt，保证重复运行逐字节幂等
    meta_path = out_dir / "meta.json"
    previous_meta = None
    if meta_path.is_file():
        try:
            previous_meta = load_json(meta_path)
        except (OSError, json.JSONDecodeError):
            previous_meta = None
    same_payloads = meta_path.is_file() and all(
        (out_dir / name).is_file() and (out_dir / name).read_bytes() == text.encode("utf-8")
        for name, text in serialized.items()
    )
    reuse_meta = (
        same_payloads
        and isinstance(previous_meta, dict)
        and previous_meta.get("source") == SOURCE_LABEL
        and previous_meta.get("gameVersionHint") == GAME_VERSION_HINT
        and isinstance(previous_meta.get("version"), str)
        and isinstance(previous_meta.get("generatedAt"), str)
    )
    if reuse_meta:
        version, generated_at = previous_meta["version"], previous_meta["generatedAt"]
    else:
        now = datetime.now(timezone.utc).replace(microsecond=0)
        version = now.date().isoformat()
        generated_at = now.isoformat().replace("+00:00", "Z")
    meta = {
        "version": version,
        "source": SOURCE_LABEL,
        "gameVersionHint": GAME_VERSION_HINT,
        "generatedAt": generated_at,
    }
    serialized["meta.json"] = render_json(meta)
    print("[6/7] 生成 meta.json")

    # 交叉校验人工维护的 presets.json / demo.json（存在才校验）
    print("[7/7] 交叉校验 presets.json / demo.json")
    presets_path = out_dir / "presets.json"
    if presets_path.is_file():
        validate_presets(load_json(presets_path), chars)
    else:
        print("  提示：presets.json 不存在，跳过校验")
    demo_path = out_dir / "demo.json"
    if demo_path.is_file():
        validate_demo(load_json(demo_path), affixes, sets)
    else:
        print("  提示：demo.json 不存在，跳过校验")

    if ERRORS:
        print(f"\n生成失败：{len(ERRORS)} 项校验不通过", file=sys.stderr)
        for err in ERRORS:
            print(f"  - {err}", file=sys.stderr)
        return 1

    out_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    print("\n写入文件：")
    for name in ("affixes.json", "mainstats.json", "sets.json", "chars.json", "loc-zh.json", "meta.json"):
        payload = serialized[name].encode("utf-8")
        path = out_dir / name
        old = path.read_bytes() if path.is_file() else None
        if old == payload:
            print(f"  = {name} 未变化（{len(payload)} bytes）")
            continue
        tmp = path.with_name(name + ".tmp")
        tmp.write_bytes(payload)
        tmp.replace(path)
        written += 1
        print(f"  + {name} 已写入（{len(payload)} bytes）")
    print(f"\n完成：写入 {written} 个文件，{len(serialized) - written} 个未变化。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
