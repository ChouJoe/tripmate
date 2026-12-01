import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { isOngoingTrip, pickAutoJumpTrip, consumeAutoEnter, resetAutoEnter } from '../utils/tripEntry.js'

const require = createRequire(import.meta.url)
void require

const trip = (over = {}) => ({
	_id: 't1',
	start_date: '2026-10-28',
	end_date: '2026-10-30',
	isSettled: false,
	status: 'active',
	...over
})

const today = '2026-10-28'

// ---- 单个旅行判定 ----
assert.equal(isOngoingTrip(trip(), today), true, '开始当天算进行中')
assert.equal(isOngoingTrip(trip({ start_date: '2026-10-27' }), today), true, '已开始')
assert.equal(isOngoingTrip(trip({ start_date: '2026-10-29' }), today), false, '未开始不跳')
assert.equal(isOngoingTrip(trip({ isSettled: true }), today), false, '已结清不跳')
assert.equal(isOngoingTrip(trip({ status: 'ended' }), today), false, '已结束不跳')
assert.equal(isOngoingTrip(trip({ start_date: '' }), today), false, '无开始日期不跳')
assert.equal(isOngoingTrip(trip({ start_date: '2026/10/28' }), today), false, '非法日期格式不跳')
assert.equal(isOngoingTrip(null, today), false)

// ---- 只挑唯一一个 ----
assert.equal(pickAutoJumpTrip([], today), null, '没有旅行 -> 不跳')
assert.equal(pickAutoJumpTrip([trip({ _id: 'a' })], today)._id, 'a', '唯一进行中 -> 跳转')
assert.equal(
	pickAutoJumpTrip([trip({ _id: 'a' }), trip({ _id: 'b' })], today),
	null,
	'多个进行中 -> 不跳'
)
assert.equal(
	pickAutoJumpTrip([trip({ _id: 'a' }), trip({ _id: 'b', isSettled: true })], today)._id,
	'a',
	'已结清的旅行不计入'
)
assert.equal(
	pickAutoJumpTrip([trip({ _id: 'a' }), trip({ _id: 'b', start_date: '2026-11-01' })], today)._id,
	'a',
	'未开始的旅行不计入'
)
assert.equal(
	pickAutoJumpTrip([trip({ _id: 'a', start_date: '2026-11-01' })], today),
	null,
	'全部未开始 -> 不跳'
)
assert.equal(
	pickAutoJumpTrip([trip({ _id: 'a' }), trip({ _id: 'b', status: 'ended' })], today)._id,
	'a',
	'status=ended 不计入'
)

// ---- 每次启动只消费一次 ----
resetAutoEnter()
assert.equal(consumeAutoEnter(), true, '首次可用')
assert.equal(consumeAutoEnter(), false, '同一次启动只跳一次')
resetAutoEnter()
assert.equal(consumeAutoEnter(), true, '重启后重新可用')

console.log('trip auto-enter tests passed')