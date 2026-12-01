// 首页自动进入「进行中的旅行」
// 口径：进行中 = 未结清（isSettled=false）且未手动结束（status!=ended），且当前日期 >= 开始日期
// 多个进行中的旅行时不跳转，保持首页
import { fmtDate } from './util.js'

function dateKeyOf(date = Date.now()) {
	return fmtDate(date)
}

/** 单个旅行是否处于「进行中且已开始」 */
export function isOngoingTrip(trip, today = dateKeyOf()) {
	if (!trip) return false
	if (trip.isSettled) return false
	if (trip.status === 'ended') return false
	const start = String(trip.start_date || '').slice(0, 10)
	if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return false
	// 开始当天也算已开始（当前时间必然大于当天 00:00）
	return today >= start
}

/**
 * 选出需要自动进入的旅行：有且仅有一个进行中的旅行时返回它，否则返回 null
 */
export function pickAutoJumpTrip(trips, today = dateKeyOf()) {
	const list = (Array.isArray(trips) ? trips : []).filter((t) => isOngoingTrip(t, today))
	return list.length === 1 ? list[0] : null
}

// 本次启动只自动进入一次：用户从详情返回首页后不再反复跳转
let autoEnterConsumed = false

export function consumeAutoEnter() {
	if (autoEnterConsumed) return false
	autoEnterConsumed = true
	return true
}

// 仅用于测试/调试时重置
export function resetAutoEnter() {
	autoEnterConsumed = false
}