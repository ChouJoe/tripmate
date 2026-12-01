// 咕咕 / 守约等级规则（纯函数，可单测，不依赖 uniCloud）
'use strict'

// 咕咕形态（1/2/4/6/8），索引 0..4；-1 表示无
const FLAKE_THRESHOLDS = [1, 2, 4, 6, 8]
const FLAKE_NAMES = ['鸽子宝宝', '咕咕学徒', '放鸽高手', '鸽王', '鸽神']
// 守约称号（1/3/6/10/15），索引 0..4；-1 表示待出发
const ON_TIME_THRESHOLDS = [1, 3, 6, 10, 15]
const ON_TIME_NAMES = ['背包新芽', '准点旅人', '风雨无阻', '旅途领航员', '传奇旅行家']

const MIN_DECIDED_FOR_OVERRIDE = 4
const ENTER_NEGATIVE_RATE = 0.6
const EXIT_NEGATIVE_RATE = 0.4

function stageIndex(value, thresholds) {
  let index = -1
  for (let i = 0; i < thresholds.length; i += 1) {
    if (value >= thresholds[i]) index = i
  }
  return index
}

function flakeStage(count) {
  return stageIndex(Number(count) || 0, FLAKE_THRESHOLDS)
}

function onTimeStage(count) {
  return stageIndex(Number(count) || 0, ON_TIME_THRESHOLDS)
}

// 洗白：每降一档 = effectiveStage - 1，最低 -1（无形态）
function effectiveStage(rawStage, forgiven) {
  if (rawStage < 0) return -1
  return Math.max(-1, rawStage - Math.max(0, Number(forgiven) || 0))
}

function compareOutcomes(a, b) {
  const sa = Number(a.trip_start_at) || Number(a.at) || 0
  const sb = Number(b.trip_start_at) || Number(b.at) || 0
  if (sa !== sb) return sa - sb
  return (Number(a.at) || 0) - (Number(b.at) || 0)
}

function sortOutcomes(outcomes) {
  return [...(outcomes || [])].sort(compareOutcomes)
}

// 同一趟行程允许多条 outcome（如评估后再移除），以 at 最新的一条为准
function collapseLatestByTrip(outcomes) {
  const byTrip = new Map()
  const others = []
  for (const item of outcomes || []) {
    if (item && item.trip_id) byTrip.set(item.trip_id, item)
    else others.push(item)
  }
  return [...others, ...byTrip.values()].sort(compareOutcomes)
}

/**
 * 重新计算用户统计
 * @param {Array} outcomes [{ outcome: 'on_time'|'flake', trip_start_at, at }]
 * @param {number} joinedCount 已加入行程数（履历用）
 * @param {object} previous 上一次统计（用于称号 hysteresis）
 */
function recomputeStats(outcomes, joinedCount = 0, previous = null) {
  const sorted = collapseLatestByTrip(sortOutcomes(outcomes))
  let rawFlake = 0
  let onTime = 0
  let streak = 0
  let forgiven = 0

  for (const item of sorted) {
    const outcome = item && item.outcome
    if (outcome === 'flake') {
      rawFlake += 1
      streak = 0
      continue
    }
    if (outcome !== 'on_time') continue

    onTime += 1
    const rawStage = flakeStage(rawFlake)
    const eff = effectiveStage(rawStage, forgiven)
    streak += 1
    if (streak >= 2) {
      // 严格连续：满 2 次守约洗白一档并清零；已经洗到无形态后不再囤积
      if (eff >= 0 && forgiven < rawStage + 1) forgiven += 1
      streak = 0
    }
  }

  const rawStage = flakeStage(rawFlake)
  const effective = effectiveStage(rawStage, forgiven)
  const titleStage = onTimeStage(onTime)
  const decided = rawFlake + onTime
  const flakeRate = decided > 0 ? rawFlake / decided : 0

  let titleMode = previous && previous.titleMode === 'negative' ? 'negative' : 'positive'
  if (decided < MIN_DECIDED_FOR_OVERRIDE || effective < 0) {
    titleMode = 'positive'
  } else if (titleMode === 'negative') {
    if (flakeRate <= EXIT_NEGATIVE_RATE) titleMode = 'positive'
  } else if (flakeRate >= ENTER_NEGATIVE_RATE) {
    titleMode = 'negative'
  }

  return {
    joined: Number(joinedCount) || 0,
    rawFlake,
    onTime,
    decided,
    streak,
    forgiven,
    rawStage,
    effectiveStage: effective,
    titleStage,
    titleMode,
    flakeRate
  }
}

function publicView(stats) {
  const negative = stats.titleMode === 'negative' && stats.effectiveStage >= 0
  const titleText = negative
    ? FLAKE_NAMES[stats.effectiveStage]
    : (stats.titleStage >= 0 ? ON_TIME_NAMES[stats.titleStage] : '待出发')
  return {
    badgeKey: stats.effectiveStage >= 0 ? `lv${stats.effectiveStage + 1}` : '',
    badgeName: stats.effectiveStage >= 0 ? FLAKE_NAMES[stats.effectiveStage] : '',
    titleText,
    isNegativeOverride: negative,
    flakeStage: stats.effectiveStage + 1,
    titleStage: stats.titleStage + 1,
    titleMode: stats.titleMode
  }
}

function nextThreshold(thresholds, stage) {
  return stage + 1 < thresholds.length ? thresholds[stage + 1] : null
}

function selfView(stats) {
  return {
    rawFlake: stats.rawFlake,
    onTime: stats.onTime,
    decided: stats.decided,
    joined: stats.joined,
    streak: stats.streak,
    forgiven: stats.forgiven,
    effectiveStage: stats.effectiveStage + 1,
    rawStage: stats.rawStage + 1,
    titleStage: stats.titleStage + 1,
    flakeRate: stats.flakeRate,
    nextFlakeAt: nextThreshold(FLAKE_THRESHOLDS, stageIndex(stats.rawFlake, FLAKE_THRESHOLDS)),
    nextOnTimeAt: nextThreshold(ON_TIME_THRESHOLDS, stats.titleStage)
  }
}

module.exports = {
  FLAKE_THRESHOLDS,
  FLAKE_NAMES,
  ON_TIME_THRESHOLDS,
  ON_TIME_NAMES,
  MIN_DECIDED_FOR_OVERRIDE,
  ENTER_NEGATIVE_RATE,
  EXIT_NEGATIVE_RATE,
  stageIndex,
  flakeStage,
  onTimeStage,
  effectiveStage,
  recomputeStats,
  publicView,
  selfView
}