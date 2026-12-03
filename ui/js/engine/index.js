// relic-forge 计算引擎入口（契约 §5.1）
// 纯 ES Modules：不读写 DOM、不 fetch、不依赖全局配置；可在浏览器与 Node 下运行。
//
//   import { createEngine, constants } from '../js/engine/index.js';
//   const engine = createEngine(staticData);
//   const snapshot = engine.parseSnapshot(rawEnkaJson);

import { constants } from './constants.js';
import { buildStaticStore, parseSnapshot } from './parse.js';
import { buildContext, evaluatePiece, describeSetBonus } from './value.js';
import { histogram } from './metrics.js';
import { makeResinCurve } from './resin.js';
import {
  analyzeDustPiece, analyzeDustSlot, makePieceView,
  listSynthCombos, analyzeSynthCombo, analyzeSynthSlot,
  crossCharacterReport,
} from './optimize.js';
import { normalizeProfile, inferProfile, listPresetProfiles } from './infer.js';

/**
 * 创建引擎实例。
 * @param {object} staticData { affixes, mainstats, sets, chars, locZh, presets, meta }
 */
export function createEngine(staticData = {}) {
  const store = buildStaticStore(staticData);
  if (!store.affix || store.affix.size === 0) {
    throw new Error('静态数据缺少 affixes（副词条档位表），无法解析圣遗物');
  }
  if (!store.mainstats || Object.keys(store.mainstats).length === 0) {
    throw new Error('静态数据缺少 mainstats（主词条数值表）');
  }

  return {
    version: '1.0.0',
    constants,
    staticData: store,
    /** Enka v1 原始响应 → snapshot（失败返回 ok:false + 中文 warnings） */
    parseSnapshot(rawEnkaJson) {
      return parseSnapshot(rawEnkaJson, store);
    },
    /** 预设流派 + 反推兜底 */
    listPresetProfiles(avatar) {
      return listPresetProfiles(avatar, store.presets);
    },
    /** 三层兜底第二层：由当前面板反推 profile */
    inferProfile(avatar) {
      return inferProfile(avatar);
    },
    /** 补默认值 / 校验 profile（不抛异常） */
    normalizeProfile(avatar, rawProfile) {
      return normalizeProfile(avatar, rawProfile);
    },
    /** 建立求解上下文（base 面板 / 旧件分 / 缓存） */
    createContext({ snapshot, avatar, profile, rules } = {}) {
      if (!avatar || typeof avatar !== 'object') throw new Error('createContext 缺少 avatar（请先 parseSnapshot 并选定角色）');
      const normalized = normalizeProfile(avatar, profile);
      return buildContext(store, { snapshot, avatar, profile: normalized, rules });
    },
    /** 单件圣遗物估值 */
    evaluatePiece(ctx, piece) {
      return evaluatePiece(ctx, piece);
    },
    /** 4 件套白名单自动加成检测（纯函数，供 UI 展示/开关） */
    describeSetBonus(avatar, profile) {
      return describeSetBonus(avatar, profile);
    },
    /** 单件启圣之尘寻优（6 组合，返回带 combos 的 best） */
    analyzeDustPiece(ctx, piece) {
      return analyzeDustPiece(ctx, piece);
    },
    /** 单槽启圣之尘分析 */
    analyzeDustSlot(ctx, slot) {
      return analyzeDustSlot(ctx, slot);
    },
    /** 祝圣之霜可行组合列表 */
    listSynthCombos(ctx, slot) {
      return listSynthCombos(ctx, slot);
    },
    /** 单组祝圣之霜分析 */
    analyzeSynthCombo(ctx, slot, mainKey, targets) {
      return analyzeSynthCombo(ctx, slot, mainKey, targets);
    },
    /** 单槽祝圣之霜寻优 */
    analyzeSynthSlot(ctx, slot, options) {
      return analyzeSynthSlot(ctx, slot, options);
    },
    /** 跨角色榜单 */
    crossCharacterReport(ctxList, options) {
      return crossCharacterReport(ctxList, options);
    },
    /** 树脂曲线（ctx.cache 缓存） */
    makeResinCurve(ctx, slot) {
      return makeResinCurve(ctx, slot);
    },
    /** 直方图 */
    histogram(valuesOrPmf, bins) {
      return histogram(valuesOrPmf, bins);
    },
    /** 展示用圣遗物视图（UI 可选） */
    makePieceView(piece) {
      return makePieceView(piece);
    },
  };
}

export { constants };
