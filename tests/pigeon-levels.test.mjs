import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const pigeon = require('../uniCloud-alipay/cloudfunctions/trip/pigeon.js')

function outcome(type, order) {
	return { outcome: type, trip_start_at: order, at: order }
}

// ---- 等级阈值 ----
assert.equal(pigeon.flakeStage(0), -1)
assert.equal(pigeon.flakeStage(1), 0)
assert.equal(pigeon.flakeStage(2), 1)
assert.equal(pigeon.flakeStage(3), 1)
assert.equal(pigeon.flakeStage(4), 2)
assert.equal(pigeon.flakeStage(6), 3)
assert.equal(pigeon.flakeStage(8), 4)

assert.equal(pigeon.onTimeStage(0), -1)
assert.equal(pigeon.onTimeStage(1), 0)
assert.equal(pigeon.onTimeStage(2), 0)
assert.equal(pigeon.onTimeStage(3), 1)
assert.equal(pigeon.onTimeStage(6), 2)
assert.equal(pigeon.onTimeStage(10), 3)
assert.equal(pigeon.onTimeStage(15), 4)

// ---- 无数据 ----
let s = pigeon.recomputeStats([], 0, null)
assert.equal(s.rawFlake, 0)
assert.equal(s.onTime, 0)
assert.equal(s.effectiveStage, -1)
assert.equal(pigeon.publicView(s).badgeKey, '')
assert.equal(pigeon.publicView(s).titleText, '待出发')

// ---- 纯咕咕：等级正常，但样本不足不覆盖称号 ----
s = pigeon.recomputeStats([outcome('flake', 1), outcome('flake', 2)], 2, null)
assert.equal(s.rawStage, 1)
assert.equal(s.effectiveStage, 1)
assert.equal(s.titleMode, 'positive')
assert.equal(pigeon.publicView(s).badgeName, '咕咕学徒')
assert.equal(pigeon.publicView(s).titleText, '待出发')

// ---- 鸽率 80%：覆盖为咕咕称号 ----
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('flake', 2),
	outcome('flake', 3),
	outcome('flake', 4),
	outcome('on_time', 5)
], 5, null)
assert.equal(s.decided, 5)
assert.equal(s.titleMode, 'negative')
assert.equal(pigeon.publicView(s).titleText, '放鸽高手')
assert.equal(pigeon.publicView(s).isNegativeOverride, true)

// ---- 鸽率 50%：不覆盖；2 次连续守约同时触发洗白 ----
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('flake', 2),
	outcome('on_time', 3),
	outcome('on_time', 4)
], 4, null)
assert.equal(s.titleMode, 'positive')
assert.equal(s.forgiven, 1)
assert.equal(s.effectiveStage, 0)
assert.equal(pigeon.publicView(s).titleText, '背包新芽')

// ---- 称号 hysteresis：负向 50% 保持，降到 30% 退出 ----
const prevNegative = { titleMode: 'negative' }
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('flake', 2),
	outcome('on_time', 3),
	outcome('on_time', 4)
], 4, prevNegative)
assert.equal(s.titleMode, 'negative')
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('on_time', 2),
	outcome('on_time', 3),
	outcome('on_time', 4)
], 4, prevNegative)
assert.equal(s.titleMode, 'positive')

// ---- 洗白：严格连续，咕咕会打断进度 ----
s = pigeon.recomputeStats([
	outcome('on_time', 1),
	outcome('flake', 2),
	outcome('on_time', 3)
], 3, null)
assert.equal(s.forgiven, 0)
assert.equal(s.streak, 1)

s = pigeon.recomputeStats([
	outcome('on_time', 1),
	outcome('on_time', 2)
], 2, null)
assert.equal(s.forgiven, 0)

// 原始 1 次咕咕（宝宝），洗 1 档后无形态
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('on_time', 2),
	outcome('on_time', 3)
], 3, null)
assert.equal(s.forgiven, 1)
assert.equal(s.effectiveStage, -1)
assert.equal(pigeon.publicView(s).badgeKey, '')

// 已经洗到无形态后，继续守约不再囤积洗白次数
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('on_time', 2),
	outcome('on_time', 3),
	outcome('on_time', 4),
	outcome('on_time', 5)
], 5, null)
assert.equal(s.forgiven, 1)
assert.equal(s.effectiveStage, -1)

// 洗白后再次咕咕：原始等级上升，洗白记录保留
s = pigeon.recomputeStats([
	outcome('flake', 1),
	outcome('on_time', 2),
	outcome('on_time', 3),
	outcome('flake', 4)
], 4, null)
assert.equal(s.rawStage, 1)
assert.equal(s.forgiven, 1)
assert.equal(s.effectiveStage, 0)
assert.equal(pigeon.publicView(s).badgeKey, 'lv1')

// ---- 同一行程的覆盖事件：以 at 最新的一条为准 ----
s = pigeon.recomputeStats([
	{ outcome: 'on_time', trip_id: 't1', trip_start_at: 1, at: 10 },
	{ outcome: 'flake', trip_id: 't1', trip_start_at: 1, at: 20 }
], 1, null)
assert.equal(s.onTime, 0)
assert.equal(s.rawFlake, 1)

s = pigeon.recomputeStats([
	{ outcome: 'flake', trip_id: 't1', trip_start_at: 1, at: 10 },
	{ outcome: 'on_time', trip_id: 't1', trip_start_at: 1, at: 20 }
], 1, null)
assert.equal(s.onTime, 1)
assert.equal(s.rawFlake, 0)

// ---- 守约称号 ----
s = pigeon.recomputeStats([
	outcome('on_time', 1),
	outcome('on_time', 2),
	outcome('on_time', 3),
	outcome('on_time', 4),
	outcome('on_time', 5),
	outcome('on_time', 6)
], 6, null)
assert.equal(s.titleStage, 2)
assert.equal(pigeon.publicView(s).titleText, '风雨无阻')

// ---- selfView 进度 ----
const self = pigeon.selfView(s)
assert.equal(self.nextOnTimeAt, 10)
assert.equal(self.nextFlakeAt, 1)

console.log('pigeon level tests passed')