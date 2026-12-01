import assert from 'node:assert/strict'
import {
	dateInputValue,
	todayInputValue,
	defaultPlanDate,
	planTimestamp,
	planTimeOf,
	buildPlanGroups,
	planRevisionOf
} from '../utils/plan.js'

const at = (d, h, m = 0) => new Date(2026, 9, d, h, m).getTime()

// ---- 日期 / 时间转换 ----
assert.equal(dateInputValue(new Date(2026, 9, 8, 9, 5)), '2026-10-08')
assert.equal(dateInputValue(at(28, 9)), '2026-10-28')
assert.equal(todayInputValue(at(28, 9)), '2026-10-28')
assert.equal(planTimeOf(at(28, 7, 5)), '07:05')
assert.equal(planTimeOf(at(28, 23, 59)), '23:59')
assert.equal(planTimeOf('bad'), '')

const ts = planTimestamp('2026-10-28', '07:05')
assert.equal(ts, at(28, 7, 5), '日期+时间应还原成同一时间戳')
assert.equal(planTimeOf(ts), '07:05')

// ---- 默认计划日期落在行程区间内 ----
const trip = { start_date: '2026-10-16', end_date: '2026-10-18' }
assert.equal(defaultPlanDate(trip, '2026-10-17'), '2026-10-17', '区间内用今天')
assert.equal(defaultPlanDate(trip, '2026-10-10'), '2026-10-16', '早于开始用开始日')
assert.equal(defaultPlanDate(trip, '2026-10-25'), '2026-10-18', '晚于结束用结束日')
assert.equal(defaultPlanDate({}, '2026-10-17'), '2026-10-17', '无日期用今天')
assert.equal(defaultPlanDate(null, '2026-10-17'), '2026-10-17')

// ---- 按天分组 ----
const items = [
	{ _id: 'c', plan_time: at(17, 9), title: 'C' },
	{ _id: 'a', plan_time: at(16, 18), title: 'A' },
	{ _id: 'b', plan_time: at(16, 8), title: 'B' },
	{ _id: 'd', plan_time: at(16, 8), title: 'D' } // 与 B 同一时刻，保持原顺序
]
const groups = buildPlanGroups(items)
assert.equal(groups.length, 2, '两天 -> 两组')
assert.deepEqual(groups.map((g) => g.day), ['10/16', '10/17'], '按日期升序')
assert.deepEqual(groups[0].list.map((i) => i._id), ['b', 'd', 'a'], '同天按时间升序、同刻保持原序')
assert.equal(groups[0].index, 1)
assert.equal(groups[1].index, 2)
assert.equal(buildPlanGroups([]).length, 0)
assert.equal(buildPlanGroups(null).length, 0)

// ---- 指纹：内容变化才变 ----
const same = items.map((i) => ({ ...i }))
assert.equal(planRevisionOf(items), planRevisionOf(same), '相同内容指纹一致')
const changedTitle = items.map((i) => ({ ...i }))
changedTitle[0].title = 'C2'
assert.notEqual(planRevisionOf(items), planRevisionOf(changedTitle), '改标题指纹变化')
const changedTime = items.map((i) => ({ ...i }))
changedTime[0].plan_time = at(17, 10)
assert.notEqual(planRevisionOf(items), planRevisionOf(changedTime), '改时间指纹变化')
assert.equal(planRevisionOf([]), '[]')

console.log('plan utils tests passed')