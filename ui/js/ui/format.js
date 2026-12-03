// ui/js/ui/format.js — 数字 / 中文标签格式化（UI 只在这里拼展示文本）

export const SUBSTAT_LABELS = {
  hpFlat: '生命值',
  atkFlat: '攻击力',
  defFlat: '防御力',
  hpPct: '生命值',
  atkPct: '攻击力',
  defPct: '防御力',
  em: '元素精通',
  er: '元素充能效率',
  cr: '暴击率',
  cd: '暴击伤害',
};

export const SUBSTAT_SHORT = {
  hpFlat: '小生命',
  atkFlat: '小攻击',
  defFlat: '小防御',
  hpPct: '大生命',
  atkPct: '大攻击',
  defPct: '大防御',
  em: '精通',
  er: '充能',
  cr: '暴击',
  cd: '爆伤',
};

export const MAIN_LABELS = {
  hpFlat: '生命值',
  hpPct: '生命值',
  atkFlat: '攻击力',
  atkPct: '攻击力',
  defFlat: '防御力',
  defPct: '防御力',
  em: '元素精通',
  er: '元素充能效率',
  cr: '暴击率',
  cd: '暴击伤害',
  heal: '治疗加成',
  physicalDmg: '物理伤害加成',
  pyroDmg: '火元素伤害加成',
  electroDmg: '雷元素伤害加成',
  hydroDmg: '水元素伤害加成',
  dendroDmg: '草元素伤害加成',
  anemoDmg: '风元素伤害加成',
  geoDmg: '岩元素伤害加成',
  cryoDmg: '冰元素伤害加成',
};

export const MAIN_IS_PCT = {
  hpPct: true, atkPct: true, defPct: true, er: true, cr: true, cd: true, heal: true,
  physicalDmg: true, pyroDmg: true, electroDmg: true, hydroDmg: true, dendroDmg: true,
  anemoDmg: true, geoDmg: true, cryoDmg: true,
};

export const SLOT_LABELS = {
  flower: '生之花',
  plume: '死之羽',
  sands: '时之沙',
  goblet: '空之杯',
  circlet: '理之冠',
};

export const SLOT_SHORT = {
  flower: '花',
  plume: '羽',
  sands: '沙',
  goblet: '杯',
  circlet: '头',
};

export const ELEMENT_LABELS = {
  Ice: '冰', Fire: '火', Water: '水', Electric: '雷', Wind: '风', Rock: '岩', Grass: '草', None: '无',
};

export const ELEMENT_COLORS = {
  Ice: '#7FD3E8', Fire: '#EF7938', Water: '#3D9BE9', Electric: '#B08FC4',
  Wind: '#74C2A8', Rock: '#F0B23D', Grass: '#A5C83B', None: '#98A2B3',
};

export const ARCHETYPE_LABELS = {
  atkDamage: '攻击直伤',
  hpDamage: '生命直伤',
  defDamage: '防御直伤',
  emHybrid: '精通双暴混合',
  emTransform: '纯精通剧变',
  support: '纯功能辅助',
};

export const DUST_TIER_LABELS = {
  normal: '常规',
  advanced: '高阶',
  oracle: '谕告',
};

export const DUST_TIER_K = { normal: 2, advanced: 3, oracle: 4 };

export const OBJECTIVE_LABELS = {
  resinPerCost: '按等价节省体力 / 成本',
  deltaPerCost: '按期望净提升 / 成本',
};

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** 小数 → 百分比文本（0.624 -> 62.4%） */
export function fmtPct(v, digits = 1) {
  if (!Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

/** 带符号百分比（0.032 -> +3.2%） */
export function fmtPctSigned(v, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  const x = v * 100;
  return `${x >= 0 ? '+' : ''}${x.toFixed(digits)}%`;
}

/** 普通数字（千分位） */
export function fmtNum(v, digits = 0) {
  if (!Number.isFinite(v)) return '—';
  const fixed = digits > 0 ? v.toFixed(digits) : String(Math.round(v));
  const [int, dec] = fixed.split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const body = int.replace('-', '');
  const grouped = body.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (dec ? `.${dec}` : '');
}

/** 带符号数字 */
export function fmtNumSigned(v, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${fmtNum(v, digits)}`;
}

export function fmtInt(v) {
  return fmtNum(v, 0);
}

/** V 值：B 模式为相对比值，A 模式为词条分 */
export function fmtV(v, mode) {
  if (!Number.isFinite(v)) return '—';
  if (mode === 'A') return v.toFixed(2);
  return v.toFixed(3);
}

/** 期望增量：B 模式用百分比，A 模式用词条分 */
export function fmtDeltaValue(v, mode, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  if (mode === 'A') return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
  return `${v >= 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`;
}

export function fmtWin(v) {
  return fmtPct(v, 1);
}

export function fmtResin(v) {
  if (!Number.isFinite(v)) return '—';
  return fmtNum(Math.round(v), 0);
}

export function fmtScore(analysis, objective) {
  if (!analysis) return '—';
  const score = Number(analysis.scorePerCost);
  if (!Number.isFinite(score)) return '—';
  if (objective === 'deltaPerCost' && Math.abs(score) < 10) {
    return `${score >= 0 ? '+' : ''}${score.toFixed(3)}`;
  }
  return fmtNum(score, Math.abs(score) >= 100 ? 0 : 1);
}

/** 副词条数值：百分比或平值 */
export function fmtSubValue(key, value) {
  if (!Number.isFinite(value)) return '—';
  if (['hpPct', 'atkPct', 'defPct', 'er', 'cr', 'cd'].includes(key)) {
    return fmtPct(value, 1);
  }
  return String(Math.round(value));
}

export function fmtSubPill(key, value, rollCount) {
  const label = SUBSTAT_LABELS[key] || key;
  const val = fmtSubValue(key, value);
  return rollCount > 0 ? `${label} ${val} ·${rollCount}` : `${label} ${val}`;
}

/** 主词条展示：攻击力 46.6% / 生命值 4780 */
export function fmtMainValue(key, value) {
  if (!Number.isFinite(value)) return '—';
  if (MAIN_IS_PCT[key]) return fmtPct(value, 1);
  return String(Math.round(value));
}

export function fmtMain(key, value) {
  return `${MAIN_LABELS[key] || key} ${fmtMainValue(key, value)}`;
}

export function fmtSlot(slot) {
  return SLOT_LABELS[slot] || slot;
}

export function elemColor(element) {
  return ELEMENT_COLORS[element] || ELEMENT_COLORS.None;
}

export function elemLabel(element) {
  return ELEMENT_LABELS[element] || element || '无';
}

export function archetypeLabel(key) {
  return ARCHETYPE_LABELS[key] || key || '未知';
}

/** 秒 → 中文短时长 */
export function fmtDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒';
  const s = Math.floor(seconds);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rest = s % 60;
    return rest ? `${m} 分 ${rest} 秒` : `${m} 分`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function fmtAgo(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const diff = Math.max(0, Date.now() - ts) / 1000;
  if (diff < 15) return '刚刚';
  if (diff < 60) return `${Math.floor(diff)} 秒前`;
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export function fmtTime(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '—';
  }
}

/** 剩余缓存 TTL 文本 */
export function fmtTtl(ttl, fetchedAt) {
  if (!Number.isFinite(ttl) || ttl <= 0) return 'TTL 未知';
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return `TTL ${Math.round(ttl)}s`;
  const remain = ttl - (Date.now() - fetchedAt) / 1000;
  if (remain <= 0) return '缓存已过期';
  if (remain < 60) return `缓存 ${Math.ceil(remain)}s`;
  return `缓存 ${fmtDuration(remain)}`;
}

export function pctOrDash(v, digits = 1) {
  return Number.isFinite(v) ? fmtPct(v, digits) : '—';
}

export function roleBadge(profile) {
  if (!profile) return '未配置';
  return archetypeLabel(profile.archetype);
}

/** 数据源 / 引擎模式的展示文案 */
export function sourceLabel(mode) {
  return mode === 'mock' ? '内置演示' : '真实数据';
}

export function sum(numbers) {
  return numbers.reduce((a, b) => a + b, 0);
}
