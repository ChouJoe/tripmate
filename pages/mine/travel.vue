<template>
	<view class="page">
		<tm-nav title="旅行足迹" back />

		<view v-if="loadError" class="load-error">
			<text class="load-error-icon">⚠️</text>
			<text class="load-error-title">{{ loadError }}</text>
			<tm-button variant="primary" text="重试" @click="load" />
		</view>

		<view class="container" v-else-if="!loading">
			<!-- 累计 -->
			<view class="summary">
				<text class="summary-label">累计个人花费</text>
				<text class="summary-amount">¥{{ fenToYuanText(totalSpend) }}</text>
				<text class="summary-meta">{{ trips.length }} 次旅行 · {{ allDestinations }} 个目的地</text>
				<text class="summary-note">仅统计已结束的旅行</text>
			</view>

			<!-- 维度切换 -->
			<view class="seg">
				<view class="seg-item" :class="{ active: mode === 'year' }" @click="setMode('year')">年度</view>
				<view class="seg-item" :class="{ active: mode === 'month' }" @click="setMode('month')">月度</view>
			</view>

			<!-- 图表 -->
			<view class="chart-card" v-if="hasData">
				<view class="chart-head">
					<view class="chart-period">
						<template v-if="mode === 'month'">
							<view class="year-nav" :class="{ disabled: !prevYear }" @click="shiftYear(-1)">
								<image class="year-nav-icon" src="/static/icons/ui/chevron-left.png" mode="aspectFit" />
							</view>
							<text class="period-text">{{ selectedYear }} 年 {{ selectedMonth }} 月</text>
							<view class="year-nav year-nav--right" :class="{ disabled: !nextYear }" @click="shiftYear(1)">
								<image class="year-nav-icon" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
							</view>
						</template>
						<text v-else class="period-text">{{ selectedYear }} 年</text>
					</view>
					<text class="chart-amount">¥{{ fenToYuanText(periodSpend) }}</text>
				</view>
				<text class="chart-meta">{{ periodTrips.length }} 次旅行 · {{ periodDestinations }} 个目的地</text>

				<view class="chart">
					<view
						class="chart-col"
						v-for="row in chartRows"
						:key="row.key"
						:class="{ selected: row.selected, empty: !row.total }"
						@click="selectRow(row)"
					>
						<view class="chart-bar" :style="{ height: barHeight(row.total) + 'rpx' }"></view>
						<text class="chart-label">{{ row.label }}</text>
					</view>
				</view>
			</view>

			<!-- 旅行列表 -->
			<template v-if="hasData">
				<view class="section-title">{{ sectionTitle }}</view>
				<view class="trip-card" v-for="t in periodTrips" :key="t.id" @click="goDetail(t.id)">
					<text class="trip-place">{{ t.place }}</text>
					<view class="trip-foot">
						<text class="trip-meta">{{ t.meta }}</text>
						<text class="trip-amount">¥{{ fenToYuanText(t.amount) }}</text>
					</view>
				</view>
			</template>

			<tm-empty
				v-else
				icon="🗺️"
				title="还没有已结束的旅行"
				desc="旅行结束并结清后，这里会自动生成花费统计"
				btn-text="创建旅行"
				@action="goCreate"
			/>
		</view>

		<view v-else class="container skeleton-page">
			<view class="summary">
				<tm-skeleton width="160rpx" height="24rpx" radius="6rpx" />
				<tm-skeleton width="320rpx" height="76rpx" radius="12rpx" />
				<tm-skeleton width="360rpx" height="24rpx" radius="6rpx" />
				<tm-skeleton width="220rpx" height="20rpx" radius="6rpx" />
			</view>

			<view class="seg skeleton-seg">
				<tm-skeleton width="108rpx" height="48rpx" radius="14rpx" />
				<tm-skeleton width="108rpx" height="48rpx" radius="14rpx" />
			</view>

			<view class="chart-card">
				<view class="chart-head">
					<tm-skeleton width="180rpx" height="32rpx" radius="8rpx" />
					<tm-skeleton width="140rpx" height="32rpx" radius="8rpx" />
				</view>
				<tm-skeleton width="260rpx" height="22rpx" radius="6rpx" />
				<view class="skeleton-chart">
					<view class="skeleton-chart-col" v-for="(h, i) in [80, 140, 110, 180, 90, 150]" :key="i">
						<tm-skeleton :height="h + 'rpx'" width="26rpx" radius="8rpx" />
						<tm-skeleton width="40rpx" height="20rpx" radius="4rpx" />
					</view>
				</view>
			</view>

			<tm-skeleton width="160rpx" height="28rpx" radius="8rpx" />
			<view class="trip-card" v-for="i in 3" :key="i">
				<tm-skeleton width="240rpx" height="32rpx" radius="8rpx" />
				<view class="trip-foot">
					<tm-skeleton width="260rpx" height="22rpx" radius="6rpx" />
					<tm-skeleton width="120rpx" height="28rpx" radius="6rpx" />
				</view>
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onShow } from '@dcloudio/uni-app'
	import { callFun, ensureLogin } from '@/utils/api.js'
	import { fenToYuanText } from '@/utils/util.js'

	const trips = ref([])
	const loading = ref(true)
	const loadError = ref('')
	const mode = ref('year')
	const selectedYear = ref(null)
	const selectedMonth = ref(null)

	/** 旅行归属日期：优先开始日期，缺失时回退创建时间 */
	function tripDate(t) {
		const s = String(t.start_date || '')
		if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
			const p = s.split('-').map(Number)
			return { y: p[0], m: p[1], d: p[2], ts: new Date(p[0], p[1] - 1, p[2]).getTime() }
		}
		const ts = Number(t.created_at) || 0
		if (ts) {
			const d = new Date(ts)
			return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), ts }
		}
		return { y: 0, m: 0, d: 0, ts: 0 }
	}

	function dateText(t) {
		if (!t.start_date) return '未填日期'
		const s = tripDate(t)
		const start = s.m + '.' + s.d
		const e = String(t.end_date || '')
		if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return start
		const p = e.split('-').map(Number)
		const end = p[1] + '.' + p[2]
		return start === end ? start : start + ' — ' + end
	}

	const items = computed(() =>
		trips.value.map((t) => {
			const d = tripDate(t)
			const place = t.destination || t.name || '未命名旅行'
			const name = t.name || ''
			const metaParts = []
			if (name && name !== place) metaParts.push(name)
			metaParts.push(dateText(t))
			return {
				id: t._id,
				y: d.y,
				m: d.m,
				ts: d.ts,
				place,
				meta: metaParts.join(' · '),
				amount: t.mySpendFen || 0
			}
		})
	)

	const hasData = computed(() => items.value.length > 0)

	const totalSpend = computed(() => items.value.reduce((sum, it) => sum + it.amount, 0))

	const allDestinations = computed(() => new Set(items.value.map((it) => it.place)).size)

	/** 年度汇总 */
	const years = computed(() => {
		const map = new Map()
		for (const it of items.value) map.set(it.y, (map.get(it.y) || 0) + it.amount)
		return [...map.entries()]
			.map(([year, total]) => ({ year, total }))
			.sort((a, b) => a.year - b.year)
	})

	const yearList = computed(() => years.value.map((y) => y.year))

	/** 当前年份的 12 个月 */
	const months = computed(() => {
		const arr = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, total: 0 }))
		for (const it of items.value) {
			if (it.y === selectedYear.value) arr[it.m - 1].total += it.amount
		}
		return arr
	})

	const prevYear = computed(() => {
		const i = yearList.value.indexOf(selectedYear.value)
		return i > 0 ? yearList.value[i - 1] : null
	})

	const nextYear = computed(() => {
		const i = yearList.value.indexOf(selectedYear.value)
		return i >= 0 && i < yearList.value.length - 1 ? yearList.value[i + 1] : null
	})

	const chartRows = computed(() => {
		if (mode.value === 'year') {
			return years.value.map((y) => ({
				key: 'y' + y.year,
				label: String(y.year),
				total: y.total,
				selected: y.year === selectedYear.value,
				year: y.year,
				month: null
			}))
		}
		return months.value.map((m) => ({
			key: 'm' + m.month,
			label: m.month + '月',
			total: m.total,
			selected: m.month === selectedMonth.value,
			year: selectedYear.value,
			month: m.month
		}))
	})

	const chartMax = computed(() => Math.max(1, ...chartRows.value.map((r) => r.total)))

	function barHeight(total) {
		if (!total) return 4
		return Math.max(10, Math.round((total / chartMax.value) * 150))
	}

	const periodTrips = computed(() => {
		const y = selectedYear.value
		const m = mode.value === 'month' ? selectedMonth.value : null
		return items.value
			.filter((it) => it.y === y && (m === null || it.m === m))
			.sort((a, b) => b.ts - a.ts)
	})

	const periodSpend = computed(() => periodTrips.value.reduce((sum, it) => sum + it.amount, 0))

	const periodDestinations = computed(() => new Set(periodTrips.value.map((t) => t.place)).size)

	const sectionTitle = computed(() => {
		if (mode.value === 'year') return (selectedYear.value || '') + ' 年的旅行'
		return (selectedYear.value || '') + ' 年 ' + (selectedMonth.value || '') + ' 月的旅行'
	})

	function latestMonthOf(year) {
		let m = 0
		for (const it of items.value) if (it.y === year && it.m > m) m = it.m
		return m
	}

	function selectYear(year) {
		selectedYear.value = year
		selectedMonth.value = latestMonthOf(year)
	}

	function setMode(next) {
		mode.value = next
		if (next === 'month' && !selectedMonth.value) {
			selectedMonth.value = latestMonthOf(selectedYear.value)
		}
	}

	function shiftYear(delta) {
		const target = delta < 0 ? prevYear.value : nextYear.value
		if (!target) return
		selectYear(target)
	}

	function selectRow(row) {
		if (!row.total) return
		if (mode.value === 'year') {
			selectYear(row.year)
		} else {
			selectedMonth.value = row.month
		}
	}

	function goDetail(tripId) {
		uni.navigateTo({ url: '/pages/trip/detail?trip_id=' + tripId })
	}

	function goCreate() {
		uni.navigateTo({ url: '/pages/trip/create' })
	}

	async function load() {
		loadError.value = ''
		const session = await ensureLogin()
		if (!session) {
			loadError.value = '登录状态失效，请重试'
			loading.value = false
			return
		}
		const res = await callFun('trip', 'list')
		if (!Array.isArray(res)) {
			loadError.value = '旅行足迹加载失败，请重试'
			loading.value = false
			return
		}
		// 只统计已结束（= 已结清）的旅行，进行中的不纳入
		trips.value = res.filter((t) => !!t.isSettled)
		loading.value = false
		if (years.value.length) {
			const latest = years.value[years.value.length - 1].year
			// 保留用户已选年份，首次进入或该年份已无数据时回落到最近一年
			if (!selectedYear.value || !yearList.value.includes(selectedYear.value)) {
				selectYear(latest)
			} else if (!selectedMonth.value) {
				selectedMonth.value = latestMonthOf(selectedYear.value)
			}
		}
	}

	onShow(load)
</script>

<style lang="scss" scoped>
	.container {
		padding: 8rpx 40rpx 60rpx;
	}

	.skeleton-page {
		.summary {
			display: flex;
			flex-direction: column;
			gap: 12rpx;
		}

		> .tm-skeleton {
			margin: 40rpx 0 20rpx;
		}
	}

	.skeleton-seg {
		display: inline-flex;
		gap: 8rpx;
	}

	.skeleton-chart {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		height: 210rpx;
		margin-top: 28rpx;
	}

	.skeleton-chart-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		gap: 10rpx;
		min-width: 0;
	}

	/* 累计 */
	.summary {
		padding: 16rpx 0 8rpx;

		.summary-label {
			display: block;
			font-size: 24rpx;
			color: $tm-text-2;
		}

		.summary-amount {
			display: block;
			margin-top: 10rpx;
			font-size: 64rpx;
			font-weight: 600;
			line-height: 1.1;
			color: $tm-text;
		}

		.summary-meta {
			display: block;
			margin-top: 10rpx;
			font-size: 24rpx;
			color: $tm-text-2;
		}

		.summary-note {
			display: block;
			margin-top: 6rpx;
			font-size: 22rpx;
			color: $tm-text-2;
			opacity: 0.8;
		}
	}

	/* 年度 / 月度 */
	.seg {
		display: inline-flex;
		margin-top: 28rpx;
		padding: 6rpx;
		border-radius: 20rpx;
		background: #f0ece7;

		.seg-item {
			min-width: 108rpx;
			height: 60rpx;
			line-height: 60rpx;
			text-align: center;
			border-radius: 16rpx;
			font-size: 26rpx;
			color: $tm-text-2;
			transition: all 0.2s;

			&.active {
				background: $tm-card;
				color: $tm-text;
				font-weight: 600;
				box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.06);
			}
		}
	}

	/* 图表 */
	.chart-card {
		margin-top: 24rpx;
		padding: 32rpx 30rpx 24rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
	}

	.chart-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.chart-period {
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.period-text {
		font-size: 32rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.year-nav {
		width: 48rpx;
		height: 48rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-right: 4rpx;

		&--right {
			margin-right: 0;
			margin-left: 4rpx;
		}

		&.disabled {
			opacity: 0.25;
		}
	}

	.year-nav-icon {
		width: 26rpx;
		height: 26rpx;
	}

	.chart-amount {
		font-size: 40rpx;
		font-weight: 600;
		line-height: 1;
		color: $tm-primary;
	}

	.chart-meta {
		display: block;
		margin-top: 8rpx;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.chart {
		display: flex;
		align-items: flex-end;
		height: 210rpx;
		margin-top: 28rpx;
	}

	.chart-col {
		flex: 1;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		min-width: 0;

		.chart-bar {
			width: 26rpx;
			border-radius: 8rpx 8rpx 4rpx 4rpx;
			background: #ffd9c8;
			transition: height 0.2s ease, background-color 0.2s ease;
		}

		.chart-label {
			margin-top: 12rpx;
			font-size: 22rpx;
			line-height: 1;
			color: $tm-text-2;
			white-space: nowrap;
		}

		&.selected {
			.chart-bar {
				background: $tm-primary;
			}

			.chart-label {
				color: $tm-text;
				font-weight: 600;
			}
		}

		&.empty {
			.chart-bar {
				background: $tm-divider;
			}
		}
	}

	/* 列表 */
	.section-title {
		margin: 40rpx 0 20rpx;
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text-2;
	}

	.trip-card {
		margin-bottom: 24rpx;
		padding: 28rpx 30rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;

		.trip-place {
			display: block;
			font-size: 34rpx;
			font-weight: 600;
			line-height: 1.4;
			color: $tm-text;
			word-break: break-word;
		}

		.trip-foot {
			display: flex;
			align-items: flex-end;
			justify-content: space-between;
			margin-top: 10rpx;
		}

		.trip-meta {
			flex: 1;
			min-width: 0;
			margin-right: 20rpx;
			font-size: 24rpx;
			line-height: 1.4;
			color: $tm-text-2;
			word-break: break-word;
		}

		.trip-amount {
			flex-shrink: 0;
			font-size: 36rpx;
			font-weight: 600;
			line-height: 1;
			color: $tm-primary;
		}
	}

	.loading {
		padding: 200rpx 0;
		text-align: center;
		font-size: 26rpx;
		color: $tm-text-2;
	}

	.load-error {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 220rpx 48rpx;
		text-align: center;
	}

	.load-error-icon {
		font-size: 80rpx;
		margin-bottom: 24rpx;
	}

	.load-error-title {
		margin-bottom: 28rpx;
		font-size: 28rpx;
		color: $tm-text-2;
	}
</style>
