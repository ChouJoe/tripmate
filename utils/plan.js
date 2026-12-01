// 行程计划的纯逻辑（分组 / 指纹 / 日期时间转换），从 detail.vue 抽出便于单测
import { dayKey, planDayMeta } from './util.js'

function pad2(n) {
	return n < 10 ? '0' + n : '' + n
}

/** Date | 时间戳 | 日期字符串 -> 'YYYY-MM-DD'（本地时区） */
export function dateInputValue(value) {
	const date = value instanceof Date ? value : new Date(value)
	if (Number.isNaN(date.getTime())) return todayInputValue()
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function todayInputValue(now = Date.now()) {
	return dateInputValue(new Date(now))
}

/**
 * 新增计划时默认落在行程区间内：今天在区间内用今天，早于开始用开始日，晚于结束用结束日
 * （后端按旅行日期取城市，计划若落到区间外，天气模块会取不到城市）
 */
export function defaultPlanDate(trip, today = todayInputValue()) {
	const start = trip && trip.start_date ? String(trip.start_date).slice(0, 10) : ''
	const end = trip && trip.end_date ? String(trip.end_date).slice(0, 10) : ''
	if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return today
	if (today < start) return start
	if (/^\d{4}-\d{2}-\d{2}$/.test(end) && today > end) return end
	return today
}

/** 'YYYY-MM-DD' + 'HH:mm' -> 时间戳；非法输入返回 NaN */
export function planTimestamp(dateStr, timeStr) {
	const [year, month, day] = String(dateStr || '').split('-').map(Number)
	const [hour, minute] = String(timeStr || '').split(':').map(Number)
	return new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0).getTime()
}

/** 时间戳 -> 'HH:mm' */
export function planTimeOf(ts) {
	const d = new Date(ts)
	if (Number.isNaN(d.getTime())) return ''
	return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/**
 * 按天分组：同一天内按时间升序（时间相同保持原有顺序）
 * @param {Array} items itinerary_items 列表
 */
export function buildPlanGroups(items) {
	const buckets = new Map()
	;(Array.isArray(items) ? items : []).forEach((it, itemIndex) => {
		const day = dayKey(it.plan_time)
		const bucket = buckets.get(day)
		if (bucket) {
			bucket.items.push({ item: it, itemIndex })
			return
		}
		buckets.set(day, {
			day,
			date: new Date(it.plan_time).getTime(),
			meta: planDayMeta(it.plan_time),
			items: [{ item: it, itemIndex }]
		})
	})

	return Array.from(buckets.values())
		.sort((a, b) => a.date - b.date)
		.map((bucket, index) => ({
			day: bucket.day,
			index: index + 1,
			meta: bucket.meta,
			list: bucket.items
				.sort((a, b) => {
					const diff = new Date(a.item.plan_time).getTime() - new Date(b.item.plan_time).getTime()
					return diff || a.itemIndex - b.itemIndex
				})
				.map(({ item }) => item)
		}))
}

/** 行程内容指纹：计划增删改后变化，用于触发天气卡片重新拉取 */
export function planRevisionOf(items) {
	const list = Array.isArray(items) ? items : []
	// 使用稳定内容串而不是 32 位数值哈希，避免不同计划理论上碰撞后不刷新天气。
	return JSON.stringify(list.map((it) => [
		it && it._id ? String(it._id) : '',
		Number(it && it.plan_time) || 0,
		String((it && it.title) || ''),
		String((it && it.location) || '')
	]))
}
