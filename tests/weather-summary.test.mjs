import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ds = require('../uniCloud-alipay/cloudfunctions/weather/dest-summary.js')
const icons = require('../uniCloud-alipay/cloudfunctions/weather/weather-icon.js')

const { normalizeCityName, buildWeatherPlan, buildRows, rangeTextOf, addDays, mdOf } = ds
const { iconOf } = icons

// ---- 地名清洗 ----
assert.equal(normalizeCityName('第2站 厦门'), '厦门')
assert.equal(normalizeCityName('Day 3 东山'), '东山')
assert.equal(normalizeCityName('12:30 午餐'), '')
assert.equal(normalizeCityName('午餐'), '')
assert.equal(normalizeCityName('入住酒店'), '')
assert.equal(normalizeCityName('厦门（思明区）'), '厦门')
assert.equal(normalizeCityName('  '), '')
assert.equal(normalizeCityName('a'.repeat(21)), '')

// ---- 日期工具 ----
assert.equal(addDays('2026-10-31', 1), '2026-11-01')
assert.equal(addDays('2026-03-01', -1), '2026-02-28')
assert.equal(mdOf('2026-10-16'), '10/16')
assert.equal(rangeTextOf('2026-10-16', '2026-10-18'), '10.16—10.18')

const trip = { start_date: '2026-10-16', end_date: '2026-10-18', destination: '东山' }
const t = (day, hour, minute = 0) => new Date(2026, 9, day, hour, minute).getTime()
const items = [
	{ plan_time: t(16, 9, 0), title: '抵达机场', location: '厦门' },
	{ plan_time: t(16, 12, 30), title: '午餐', location: '' },
	{ plan_time: t(16, 15, 0), title: '海边散步', location: '东山' },
	{ plan_time: t(16, 16, 0), title: '厦门', location: '厦门' }
]

// ---- 状态：未进入窗口 / 已结束 / 无日期 ----
// 窗口 = 今天 + 2 天；旅行开始日仍在窗口内时正常展示（状态 C）
assert.equal(buildWeatherPlan({ trip, items, now: '2026-10-15' }).status, 'ok')
assert.deepEqual(
	buildWeatherPlan({ trip, items, now: '2026-10-14', windowDays: 3 }).days.map((d) => d.date),
	['2026-10-16']
)
// 开始日超出窗口 -> 状态 D
assert.equal(buildWeatherPlan({ trip, items, now: '2026-10-13' }).status, 'not_started')
assert.equal(buildWeatherPlan({ trip, items, now: '2026-10-19' }).status, 'ended')
assert.equal(buildWeatherPlan({ trip: {}, items, now: '2026-10-16' }).status, 'no_dates')

// ---- 窗口：今天起 3 天 ∩ 旅行日期 ----
const planA = buildWeatherPlan({ trip, items, now: '2026-10-16' })
assert.equal(planA.status, 'ok')
assert.deepEqual(planA.days.map((d) => d.date), ['2026-10-16', '2026-10-17', '2026-10-18'])
assert.equal(planA.days[0].isToday, true)
assert.equal(planA.rangeText, '10.16—10.18')
assert.deepEqual(planA.days[0].cities.map((c) => c.name), ['厦门', '东山'])

// 后段日期超出 3 天窗口：只提示，不推测
const tripLate = { start_date: '2026-10-17', end_date: '2026-10-20', destination: '东山' }
const planC = buildWeatherPlan({ trip: tripLate, items: [], now: '2026-10-16' })
assert.equal(planC.status, 'ok')
assert.deepEqual(planC.days.map((d) => d.date), ['2026-10-17', '2026-10-18'])
assert.deepEqual(planC.pending.map((p) => p.md), ['10/19—10/20'])

// 旅行中途：只从今天开始显示
const tripMid = { start_date: '2026-10-14', end_date: '2026-10-18', destination: '东山' }
const planMid = buildWeatherPlan({ trip: tripMid, items: [], now: '2026-10-16' })
assert.deepEqual(planMid.days.map((d) => d.date), ['2026-10-16', '2026-10-17', '2026-10-18'])

// ---- 单目的地后备 / 多目的地不擅自选城 ----
const planFallback = buildWeatherPlan({ trip, items: [], now: '2026-10-16' })
assert.equal(planFallback.days[0].cities[0].source, 'trip_dest')
assert.equal(planFallback.days[0].cities[0].name, '东山')

const tripMulti = { start_date: '2026-10-16', end_date: '2026-10-18', destination: '厦门→东山' }
const planMulti = buildWeatherPlan({ trip: tripMulti, items: [], now: '2026-10-16' })
assert.equal(planMulti.days[0].unknown, true)
assert.deepEqual(planMulti.pending.map((p) => p.type), ['unknown', 'unknown', 'unknown'])
// 多目的地但计划里写了城市时，按计划城市展示
const planMultiItems = buildWeatherPlan({ trip: tripMulti, items, now: '2026-10-16' })
assert.deepEqual(planMultiItems.days[0].cities.map((c) => c.name), ['厦门', '东山'])
assert.equal(planMultiItems.days[0].unknown, false)

// ---- 覆盖：dismissed 剔除自动城市，manual 替换整日 ----
const planDismiss = buildWeatherPlan({
	trip,
	items,
	now: '2026-10-16',
	overrides: [{ date: '2026-10-16', name: '厦门', source: 'dismissed' }]
})
assert.deepEqual(planDismiss.days[0].cities.map((c) => c.name), ['东山'])

const planManual = buildWeatherPlan({
	trip,
	items,
	now: '2026-10-16',
	overrides: [{ date: '2026-10-16', name: '漳州', source: 'manual' }]
})
assert.deepEqual(planManual.days[0].cities, [{ name: '漳州', source: 'manual' }])

// ---- 合并天气行（城市名取天气接口返回的行政区） ----
const entries = {
	厦门: { adcode: '350200', label: '厦门市' },
	东山: { adcode: '350626', label: '东山县' }
}
const bundles = {
	'350200': {
		adcode: '350200',
		city: '厦门市',
		province: '福建省',
		casts: [{ date: '2026-10-16', dayweather: '多云', daytemp: '22', nighttemp: '18' }]
	},
	'350626': {
		adcode: '350626',
		city: '东山县',
		province: '福建省',
		casts: [
			{ date: '2026-10-16', dayweather: '晴', daytemp: '24', nighttemp: '20' },
			{ date: '2026-10-17', dayweather: '小雨', daytemp: '21', nighttemp: '19' }
		]
	}
}
const rows = buildRows(planA, { entries, bundles })
assert.equal(rows.length, 4)

const first = rows[0]
assert.equal(first.name, '厦门市') // 不是计划里的「厦门」
assert.equal(first.high, 22)
assert.equal(first.low, 18)
assert.equal(first.icon, 'cloudy')
assert.equal(first.missing, false)

const dongshanToday = rows.find((r) => r.date === '2026-10-16' && r.adcode === '350626')
assert.equal(dongshanToday.name, '东山县')
assert.equal(dongshanToday.condition, '晴')
assert.equal(dongshanToday.icon, 'sunny')

const dongshanLast = rows.find((r) => r.date === '2026-10-18' && r.adcode === '350626')
assert.equal(dongshanLast.missing, true)
assert.equal(dongshanLast.high, null)

// 解析不出城市（如「亚朵酒店」）-> 整行不展示
const rowsPartial = buildRows(planA, {
	entries: { 厦门: null, 东山: { adcode: '350626', label: '东山县' } },
	bundles
})
assert.equal(rowsPartial.length, 3)
assert.equal(rowsPartial.every((r) => r.adcode === '350626'), true)

const rowsNone = buildRows(planA, { entries: {}, bundles: {} })
assert.equal(rowsNone.length, 0)

// ---- 地点 -> 行政区 的采信规则 ----
assert.equal(ds.cityOfDistrict('福建省漳州市东山县'), '漳州市')
assert.equal(ds.cityOfDistrict('浙江省杭州市西湖区'), '杭州市')
assert.equal(ds.cityOfDistrict(''), '')

const xihuTips = [
	{ name: '西湖游船-岳庙码头', adcode: '330106', district: '浙江省杭州市西湖区' },
	{ name: '杭州西湖风景名胜区-岳王庙', adcode: '330106', district: '浙江省杭州市西湖区' }
]
// 有行程城市：同城结果优先
assert.deepEqual(ds.resolveTipChoice(xihuTips, '西湖岳庙', '杭州市'), { adcode: '330106', label: '西湖区' })
// 跨城市但唯一且地名命中：按地点自己的城市（诸暨行程里写杭州西湖，不能替换成诸暨）
assert.deepEqual(ds.resolveTipChoice(xihuTips, '西湖岳庙', '诸暨市'), { adcode: '330106', label: '西湖区' })

// 跨多个区县但同属一城 -> 按城市返回（杭州西湖 同时命中西湖区/上城区）
const hzXihuTips = [
	{ name: '杭州西湖风景名胜区', adcode: '330106', district: '浙江省杭州市西湖区' },
	{ name: '银泰百货(杭州西湖店)', adcode: '330102', district: '浙江省杭州市上城区' }
]
assert.deepEqual(ds.resolveTipChoice(hzXihuTips, '杭州西湖', '诸暨市'), { cityLevel: true, cityName: '杭州市', label: '杭州市' })
assert.deepEqual(ds.resolveTipChoice(hzXihuTips, '杭州西湖', '杭州市'), { cityLevel: true, cityName: '杭州市', label: '杭州市' })
// 区县名命中优先于城市级
assert.deepEqual(ds.resolveTipChoice(hzXihuTips, '西湖', '杭州市'), { adcode: '330106', label: '西湖区' })
// 无关词不硬套
assert.equal(ds.resolveTipChoice(hzXihuTips, '随便写的', ''), null)
// 品类/品牌词只能确定城市，不定区县
assert.equal(ds.resolveTipChoice([{ name: '杭州钱江新城亚朵酒店', adcode: '330102', district: '浙江省杭州市上城区' }], '亚朵酒店', '杭州市'), null)
assert.equal(ds.resolveTipChoice([{ name: '廊坊站光明桥亚朵酒店', adcode: '131002', district: '河北省廊坊市安次区' }], '亚朵酒店', ''), null)
// 无行程城市：地名本身是行政区才采信
assert.deepEqual(ds.resolveTipChoice([{ name: '西湖', adcode: '330106', district: '浙江省杭州市西湖区' }], '西湖', ''), { adcode: '330106', label: '西湖区' })
assert.equal(ds.resolveTipChoice([{ name: '某小区', adcode: '330106', district: '浙江省杭州市西湖区' }], '随便写的', ''), null)
// 同名跨省（南昌/杭州西湖区）无锚点时不可信
assert.equal(ds.resolveTipChoice([
	{ name: '西湖', adcode: '360103', district: '江西省南昌市西湖区' },
	{ name: '西湖', adcode: '330106', district: '浙江省杭州市西湖区' }
], '西湖', ''), null)

// ---- 天气图标映射 ----
const cases = [
	['晴', 'sunny'],
	['少云', 'partly'],
	['晴间多云', 'partly'],
	['多云', 'cloudy'],
	['阴', 'overcast'],
	['小雨', 'rain'],
	['中雨-大雨', 'rain'],
	['雷阵雨', 'thunder'],
	['雨夹雪', 'snow'],
	['小雪', 'snow'],
	['雾', 'fog'],
	['中度霾', 'fog'],
	['大风', 'wind'],
	['未知', 'unknown'],
	['', 'unknown']
]
for (const [cond, expected] of cases) {
	assert.equal(iconOf(cond), expected, cond)
}

console.log('weather summary tests passed')
// ---- 同名地名消歧（东山：苏州 / 台南 / 漳州）----
assert.equal(ds.shortLabel('福建省漳州市东山县'), '东山县')
assert.equal(ds.shortLabel('福建省厦门市'), '厦门市')
assert.equal(ds.shortLabel('江苏省苏州市吴中区'), '吴中区')
assert.equal(ds.shortLabel(''), '')

const tips = [
	{ name: '东山', adcode: '320506', district: '江苏省苏州市吴中区' },
	{ name: '东山岛', adcode: '350626', district: '福建省漳州市东山县' },
	{ name: '东山口', adcode: '440104', district: '广东省广州市越秀区' },
	{ name: '东山', adcode: '710529', district: '台湾省台南市东山区' }
]
assert.equal(ds.pickTip(tips, '东山', '东山').adcode, '350626')
assert.equal(ds.pickTip(tips, '东山', '东山岛').adcode, '350626')
// 台湾行程时才优先台南结果
assert.equal(ds.pickTip(tips, '东山', '台湾').adcode, '710529')
// 无有效 adcode 时返回 null
assert.equal(ds.pickTip([{ name: '东山', adcode: '' }], '东山', ''), null)
assert.equal(ds.pickTip([], '东山', ''), null)

console.log('weather geo disambiguation tests passed')

// ---- 去重：不同文本解析到同一行政区，同一天只出一行 ----
const t2 = (day, hour) => new Date(2026, 9, day, hour).getTime()
const planDup = buildWeatherPlan({
	trip: { start_date: '2026-10-28', end_date: '2026-10-30', destination: '杭州' },
	items: [
		{ plan_time: t2(28, 9), title: 'a', location: '杭州' },
		{ plan_time: t2(28, 11), title: 'b', location: '杭州西湖' },
		{ plan_time: t2(28, 15), title: 'c', location: '西湖' }
	],
	overrides: [],
	now: '2026-10-28',
	windowDays: 3
})
const dupEntries = {
	杭州: { adcode: '330100', label: '杭州市' },
	杭州西湖: { adcode: '330100', label: '杭州市' },
	西湖: { adcode: '330106', label: '西湖区' }
}
const dupBundles = {
	'330100': { adcode: '330100', city: '杭州市', casts: [] },
	'330106': { adcode: '330106', city: '西湖区', casts: [] }
}
const dupRows = buildRows(planDup, { entries: dupEntries, bundles: dupBundles })
const todayRows = dupRows.filter((r) => r.date === '2026-10-28')
assert.deepEqual(todayRows.map((r) => r.adcode), ['330100', '330106'])
// 跨天不受影响：10/29、10/30 各自一行
assert.equal(dupRows.filter((r) => r.date === '2026-10-29').length, 1)

// 手动目的地重复写入也只出一行
const planManualDup = buildWeatherPlan({
	trip: { start_date: '2026-10-28', end_date: '2026-10-30', destination: '杭州' },
	items: [],
	overrides: [
		{ date: '2026-10-28', name: '西湖', source: 'manual' },
		{ date: '2026-10-28', name: '西湖', source: 'manual' }
	],
	now: '2026-10-28'
})
assert.deepEqual(planManualDup.days[0].cities, [{ name: '西湖', source: 'manual' }])

console.log('weather dedupe tests passed')

// ---- 请求节流（串行 340ms，任意 1 秒窗口 ≤3 次）----
const { createPacer } = require('../uniCloud-alipay/cloudfunctions/weather/rate-limit.js')
{
	let t = 0
	const waits = []
	const sleep = async (ms) => { waits.push(ms); t += ms }
	const pacer = createPacer({ minIntervalMs: 340, clock: () => t, sleep })

	// 第一个请求立即可发
	await pacer.take()
	assert.equal(t, 0, '第一个请求不应等待')

	// 9 个并发请求 -> 每个都按 340ms 排队
	await Promise.all(Array.from({ length: 9 }, () => pacer.take()))
	assert.equal(t, 9 * 340, '9 次并发应串行排队 9 个间隔')
	assert.ok(waits.every((w) => w === 340), '每次等待都应恰好一个间隔')

	// 任意 1 秒窗口内不超过 3 个
	const starts = Array.from({ length: 9 }, (_, i) => i * 340)
	for (const s of starts) {
		const inWindow = starts.filter((x) => x >= s && x < s + 1000).length
		assert.ok(inWindow <= 3, `窗口内应 ≤3 个，实际 ${inWindow}`)
	}
}

console.log('weather rate-limit tests passed')

// ---- 时区：按客户端偏移计算日期（P1 修复回归）----
{
	// 2026-10-28 00:00 (UTC+8) === 2026-10-27 16:00 UTC
	const ts = Date.UTC(2026, 9, 27, 16, 0)
	assert.equal(ds.keyOfTs(ts, 480), '2026-10-28', '东八区应归到 10/28')
	assert.equal(ds.keyOfTs(ts, -300), '2026-10-27', '西五区应归到 10/27')
	// 默认按 +8
	assert.equal(ds.keyOfTs(ts), '2026-10-28')

	const planTz = buildWeatherPlan({
		trip: { start_date: '2026-10-28', end_date: '2026-10-30', destination: '杭州' },
		items: [{ plan_time: ts, title: '深夜抵达', location: '西湖' }],
		overrides: [],
		now: '2026-10-28',
		tzOffsetMinutes: 480
	})
	assert.deepEqual(planTz.days[0].cities.map((c) => c.name), ['西湖'])
	assert.deepEqual(planTz.days[1].cities.map((c) => c.name), ['杭州'])
}

// ---- 行内回传计划原文（供手动目的地精确删除）----
{
	const planManualRow = buildWeatherPlan({
		trip: { start_date: '2026-10-28', end_date: '2026-10-30', destination: '杭州' },
		items: [],
		overrides: [{ date: '2026-10-28', name: '西湖', source: 'manual' }],
		now: '2026-10-28'
	})
	const rowsManual = buildRows(planManualRow, {
		entries: { 西湖: { adcode: '330106', label: '西湖区' } },
		bundles: { '330106': { adcode: '330106', city: '西湖区', casts: [] } }
	})
	assert.equal(rowsManual[0].name, '西湖区', '展示用行政区名')
	assert.equal(rowsManual[0].planName, '西湖', '删除时用计划原文')
}

console.log('weather timezone & planName tests passed')

// ---- Open-Meteo：WMO 代码 -> 中文天气 ----
{
	const om = require('../uniCloud-alipay/cloudfunctions/weather/open-meteo.js')
	assert.equal(om.wmoText(0), '晴')
	assert.equal(om.wmoText(2), '多云')
	assert.equal(om.wmoText(3), '阴')
	assert.equal(om.wmoText(45), '雾')
	assert.equal(om.wmoText(61), '小雨')
	assert.equal(om.wmoText(65), '大雨')
	assert.equal(om.wmoText(71), '小雪')
	assert.equal(om.wmoText(95), '雷阵雨')
	assert.equal(om.wmoText(999), '未知')
	// 图标族映射要能识别
	assert.equal(icons.iconOf(om.wmoText(0)), 'sunny')
	assert.equal(icons.iconOf(om.wmoText(3)), 'overcast')
	assert.equal(icons.iconOf(om.wmoText(65)), 'rain')
	assert.equal(icons.iconOf(om.wmoText(95)), 'thunder')
	assert.equal(icons.iconOf(om.wmoText(73)), 'snow')
}

// ---- 超出高德 4 天窗口的行标记为 beyond ----
{
	const trip7 = { start_date: '2026-10-28', end_date: '2026-11-03', destination: '厦门' }
	const plan7 = buildWeatherPlan({ trip: trip7, items: [], overrides: [], now: '2026-10-28', windowDays: 7 })
	assert.equal(plan7.days.length, 7)
	const casts4 = ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31'].map((d) => ({
		date: d, dayweather: '晴', daytemp: '25', nighttemp: '18'
	}))
	const rows7 = buildRows(plan7, {
		entries: { 厦门: { adcode: '350200', label: '厦门市' } },
		bundles: { '350200': { adcode: '350200', city: '厦门市', casts: casts4 } }
	})
	assert.equal(rows7.length, 7)
	assert.equal(rows7.filter((r) => r.beyond).length, 3, '第 5-7 天应标 beyond')
	assert.equal(rows7[0].beyond, false)
	assert.equal(rows7[4].beyond, true)
	// 补位后不再有 beyond
	const rowsFilled = buildRows(plan7, {
		entries: { 厦门: { adcode: '350200', label: '厦门市' } },
		bundles: {
			'350200': {
				adcode: '350200',
				city: '厦门市',
				casts: casts4.concat(['2026-11-01', '2026-11-02', '2026-11-03'].map((d) => ({ date: d, dayweather: '多云', daytemp: '26', nighttemp: '19' })))
			}
		}
	})
	assert.equal(rowsFilled.filter((r) => r.beyond).length, 0)
}

console.log('weather 7-day & open-meteo tests passed')

// ---- 行级数据来源标记 ----
{
	const planSrc = buildWeatherPlan({ trip: { start_date: '2026-10-28', end_date: '2026-10-30', destination: '厦门' }, items: [], overrides: [], now: '2026-10-28', windowDays: 3 })
	const rowsSrc = buildRows(planSrc, {
		entries: { 厦门: { adcode: '350200', label: '厦门市' } },
		bundles: {
			'350200': {
				adcode: '350200',
				city: '厦门市',
				casts: [
					{ date: '2026-10-28', dayweather: '晴', daytemp: '25', nighttemp: '18' },
					{ date: '2026-10-29', dayweather: '多云', daytemp: '26', nighttemp: '19', source: 'open-meteo' },
					{ date: '2026-10-30', dayweather: '阴', daytemp: '24', nighttemp: '17' }
				]
			}
		}
	})
	assert.equal(rowsSrc[0].dataSource, 'amap')
	assert.equal(rowsSrc[1].dataSource, 'open-meteo')
	assert.equal(rowsSrc[2].dataSource, 'amap')
}

console.log('weather data-source tests passed')
