<template>
	<view class="weather-card" v-if="visible">
		<!-- 标题 -->
		<view class="wc-head">
			<view class="wc-head-left">
				<text class="wc-title">旅途天气</text>
				<text v-if="rangeText" class="wc-range">{{ rangeText }}</text>
			</view>
			<view
				class="wc-refresh"
				:class="{ busy: loading }"
				hover-class="wc-refresh-hover"
				:aria-label="loading ? '正在刷新天气' : '刷新天气'"
				@click="load(true)"
			>
				<image class="wc-refresh-icon" src="/static/icons/ui/refresh.png" mode="aspectFit" />
			</view>
		</view>

		<!-- 数据来源说明 -->
		<view v-if="sourceText" class="wc-source">
			<text class="wc-source-text">{{ sourceText }}</text>
		</view>

		<!-- 加载中 -->
		<view v-if="loading && !payload" class="wc-loading">
			<tm-skeleton v-for="i in 3" :key="i" width="100%" height="28rpx" radius="8rpx" />
			<text class="wc-loading-text">正在获取行程天气…</text>
		</view>

		<!-- 获取失败（可重试，不影响行程计划） -->
		<view v-else-if="failed" class="wc-state">
			<text class="wc-state-title">天气暂时获取失败</text>
			<text class="wc-state-desc">请检查网络后重试，行程计划不受影响。</text>
			<view class="wc-retry" @click="load(true)">重试</view>
		</view>

		<!-- 尚未进入预报窗口 -->
		<view v-else-if="status === 'not_started'" class="wc-state">
			<text class="wc-state-title">暂无行程日期的可用预报</text>
			<text class="wc-state-desc">{{ notStartedDesc }}</text>
		</view>

		<!-- 正常 / 部分缺省 -->
		<view v-else class="wc-rows">
			<view class="wc-row" v-for="r in rows" :key="r.key">
				<text class="wc-date" :class="{ today: r.isToday }">{{ r.md }}</text>
				<view class="wc-city-wrap">
					<text class="wc-city">{{ r.name }}</text>
					<text v-if="r.source === 'manual'" class="wc-tag" @click="removeManual(r)">手动 ×</text>
				</view>
				<template v-if="r.beyond">
					<text class="wc-beyond-text">临近出发再查看</text>
				</template>
				<template v-else>
					<view class="wc-cond">
						<image class="wc-icon" :src="iconSrc(r.icon)" mode="aspectFit" />
						<text class="wc-cond-text">{{ r.condition || '暂无预报' }}</text>
					</view>
					<view class="wc-temp" v-if="r.high !== null && r.low !== null">
						<text class="wc-high">{{ r.high }}</text>
						<text class="wc-slash">/</text>
						<text class="wc-low">{{ r.low }}</text>
						<text class="wc-unit">°C</text>
					</view>
					<text v-else class="wc-temp wc-temp-empty">—</text>
				</template>
			</view>

			<view
				class="wc-row wc-row-pending"
				v-for="p in pending"
				:key="p.key"
			>
				<text class="wc-date">{{ p.md }}</text>
				<text class="wc-pending-text">{{ p.text }}</text>
				<text v-if="p.type === 'unknown'" class="wc-pending-link" @click="openPicker(p.date)">补充当天目的地</text>
			</view>

		</view>

		<!-- 补充当天目的地 -->
		<view v-if="pickerVisible" class="wc-mask" @click="pickerVisible = false">
			<view class="wc-sheet" @click.stop>
				<view class="wc-sheet-title">补充当天目的地</view>
				<view v-if="unknownDays.length > 1" class="wc-sheet-days">
					<view
						v-for="d in unknownDays"
						:key="d.date"
						class="wc-sheet-day"
						:class="{ active: pickerDate === d.date }"
						@click="pickerDate = d.date"
					>{{ d.md }}</view>
				</view>
				<input
					class="wc-sheet-input"
					v-model="pickerKeyword"
					maxlength="20"
					placeholder="搜索城市或地点，如 厦门"
					confirm-type="search"
					@confirm="doSearch"
				/>
				<view class="wc-sheet-hint" v-if="pickerSearching">搜索中…</view>
				<view class="wc-sheet-results" v-else>
					<view class="wc-sheet-result" v-for="s in pickerResults" :key="s.adcode + s.name" @click="pickDest(s)">
						<text class="wc-sheet-result-name">{{ s.name }}</text>
						<text class="wc-sheet-result-district">{{ s.district }}</text>
					</view>
					<view v-if="pickerSearched && !pickerResults.length" class="wc-sheet-empty">没有找到，换个关键词试试</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed, watch, onMounted } from 'vue'
	import { userStore } from '@/store/index.js'
	import { ensureLogin } from '@/utils/api.js'
	import { readPanelCache, writePanelCache, isFresh, takeInflight, setInflight, clearInflight } from '@/utils/weatherCache.js'

	const props = defineProps({
		tripId: { type: String, default: '' },
		trip: { type: Object, default: null },
		active: { type: Boolean, default: true },
		// 行程变化（增删改计划）时递增，用于触发重新拉取
		revision: { type: [String, Number], default: '' },
		// 已结束（已结清 / status=ended），由页面显式告知
		ended: { type: Boolean, default: false }
	})

	const loading = ref(false)
	const failed = ref(false)
	const payload = ref(null)
	let loadedKey = ''

	const status = computed(() => (payload.value && payload.value.status) || 'ok')

	// 预报窗口天数以后端返回为准（旧版本云函数会是 3）
	const windowDays = computed(() => Number(payload.value && payload.value.windowDays) || 16)

	const notStartedDesc = computed(() => {
		const start = props.trip && props.trip.start_date ? dotText(props.trip.start_date) : ''
		if (start) return `行程将于 ${start} 开始，进入未来${windowDays.value}天后才能查看天气。`
		return `行程尚未进入未来${windowDays.value}天，临近出发再查看。`
	})
	const rows = computed(() => (payload.value && payload.value.rows) || [])
	const pending = computed(() => (payload.value && payload.value.pending) || [])
	const unknownDays = computed(() => pending.value.filter((p) => p.type === 'unknown'))

	// 数据来源：高德为默认，超出 4 天窗口的日期由 Open-Meteo 补位
	const sourceText = computed(() => {
		const used = new Set(rows.value.map((r) => r.dataSource).filter(Boolean))
		if (!used.size) return ''
		const hasAmap = used.has('amap')
		const hasOpenMeteo = used.has('open-meteo')
		if (hasAmap && hasOpenMeteo) return '数据来源：高德天气 + Open-Meteo'
		if (hasOpenMeteo) return '数据来源：Open-Meteo'
		return '数据来源：高德天气'
	})

	function todayKeyLocal() {
		const d = new Date()
		const p = (n) => (n < 10 ? '0' + n : '' + n)
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
	}

	// 已结束的旅程不展示天气（也不发请求）
	// 「已结束」在列表页的口径是「已结清」，同时兼容 status=ended 与结束日期已过
	const tripEnded = computed(() => {
		if (props.ended) return true
		const t = props.trip
		if (!t) return false
		if (t.status === 'ended') return true
		if (t.isSettled) return true
		const end = t.end_date ? String(t.end_date).slice(0, 10) : ''
		if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return false
		return end < todayKeyLocal()
	})

	// 没有任何可展示内容（例如计划里只有「亚朵酒店」且无行程城市）时整卡隐藏
	const visible = computed(() => {
		if (!props.tripId) return false
		if (tripEnded.value) return false
		// 首次加载：先显示卡片骨架
		if (!payload.value) return true
		if (status.value === 'no_dates' || status.value === 'ended') return false
		if (status.value !== 'ok') return true
		return rows.value.length > 0 || pending.value.length > 0
	})

	const rangeText = computed(() => {
		if (payload.value && payload.value.rangeText) return payload.value.rangeText
		const t = props.trip
		if (!t) return ''
		const a = dotText(t.start_date)
		const b = dotText(t.end_date)
		if (!a && !b) return ''
		if (!a) return b
		if (!b || a === b) return a
		return `${a}—${b}`
	})

	function dotText(d) {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''))
		return m ? `${Number(m[2])}.${Number(m[3])}` : ''
	}

	function rawCall(action, data) {
		return new Promise((resolve) => {
			const payloadData = { action, ...data }
			if (userStore.token) payloadData.token = userStore.token
			uniCloud.callFunction({
				name: 'weather',
				data: payloadData,
				success: (res) => resolve((res && res.result) || null),
				fail: () => resolve(null)
			})
		})
	}

	// 静默调用：天气失败不弹 toast、不打断行程计划；
	// 401 时复用全局静默登录重试一次（与 utils/api.js 行为一致）
	async function silentCall(action, data, allowRetry = true) {
		const r = await rawCall(action, data)
		if (!r) return null
		if (r.code === 0) return r.data
		if (r.code === 401 && allowRetry) {
			const ok = await ensureLogin(true)
			if (ok) return silentCall(action, data, false)
		}
		return null
	}

	// 客户端时区偏移（分钟，东为正；北京 = 480），让后端按用户看到的日期算窗口
	function tzOffsetMinutes() {
		return -new Date().getTimezoneOffset()
	}

	function cacheKey() {
		return `${props.tripId}|${props.revision}`
	}

	function hydrate(hit) {
		payload.value = hit.payload
		failed.value = !!hit.payload.failed
		loadedKey = hit.key
	}

	async function fetchSummary(key) {
		const running = takeInflight(key)
		if (running) return running
		const task = silentCall('summary', { trip_id: props.tripId, window_days: 16, tz_offset: tzOffsetMinutes() })
		setInflight(key, task)
		try {
			return await task
		} finally {
			clearInflight(key)
		}
	}

	async function load(force = false) {
		if (!props.tripId) return
		if (tripEnded.value) {
			payload.value = null
			loading.value = false
			return
		}
		const key = cacheKey()

		if (!force) {
			const hit = readPanelCache(key)
			if (hit) {
				// 先渲染缓存，避免页签来回切换时闪烁
				hydrate(hit)
				// 1 小时内直接用，不再请求
				if (isFresh(hit)) return
				// 过期：保留旧数据展示，后台静默刷新
			}
		}

		loading.value = true
		failed.value = false
		const res = await fetchSummary(key)
		loading.value = false
		if (!res) {
			failed.value = true
			return
		}
		payload.value = res
		failed.value = !!res.failed
		loadedKey = key
		writePanelCache(key, res)
	}

	function maybeLoad() {
		if (!props.active) return
		load(false)
	}

	// 天气图标：sunny/cloudy/rain 来自 Figma，partly/overcast/thunder/snow/fog/wind 为同风格补齐
	const ICON_SRC = {
		sunny: '/static/icons/weather/sunny.png',
		partly: '/static/icons/weather/partly.png',
		cloudy: '/static/icons/weather/cloudy.png',
		overcast: '/static/icons/weather/overcast.png',
		rain: '/static/icons/weather/rain.png',
		thunder: '/static/icons/weather/thunder.png',
		snow: '/static/icons/weather/snow.png',
		fog: '/static/icons/weather/fog.png',
		wind: '/static/icons/weather/wind.png',
		unknown: '/static/icons/weather/cloudy.png'
	}

	function iconSrc(key) {
		return ICON_SRC[key] || ICON_SRC.cloudy
	}

	onMounted(maybeLoad)
	watch(() => props.active, (v) => { if (v) maybeLoad() })
	watch(() => props.tripId, () => { if (props.active) load(false) })
	// 行程内容变化（增删改计划）才强制刷新
	watch(() => props.revision, () => { if (props.active) load(true) })

	// ===== 补充当天目的地 =====
	const pickerVisible = ref(false)
	const pickerDate = ref('')
	const pickerKeyword = ref('')
	const pickerResults = ref([])
	const pickerSearching = ref(false)
	const pickerSearched = ref(false)

	function openPicker(date) {
		pickerDate.value = date || (unknownDays.value[0] && unknownDays.value[0].date) || ''
		pickerKeyword.value = ''
		pickerResults.value = []
		pickerSearched.value = false
		pickerVisible.value = true
	}

	async function doSearch() {
		const kw = String(pickerKeyword.value || '').trim()
		if (!kw) return
		pickerSearching.value = true
		const list = await silentCall('search', { keywords: kw, trip_id: props.tripId })
		pickerSearching.value = false
		pickerSearched.value = true
		pickerResults.value = Array.isArray(list) ? list : []
	}

	async function pickDest(item) {
		if (!pickerDate.value) return
		const res = await silentCall('addDest', {
			trip_id: props.tripId,
			date: pickerDate.value,
			name: item.name
		})
		if (!res) {
			uni.showToast({ title: '保存失败，请重试', icon: 'none' })
			return
		}
		pickerVisible.value = false
		await load(true)
	}

	function removeManual(row) {
		uni.showModal({
			title: '移除手动目的地',
			content: `移除后将按行程计划重新匹配；如果无法匹配，会提示你重新选择地点。`,
			success: async (r) => {
				if (!r.confirm) return
				await silentCall('removeDest', { trip_id: props.tripId, date: row.date, name: row.planName || row.name })
				await load(true)
			}
		})
	}

	defineExpose({ load })
</script>

<style lang="scss" scoped>
	.weather-card {
		padding: 32rpx;
		margin-bottom: 36rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius-xl;
	}

	.wc-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 28rpx;
	}

	.wc-head-left {
		display: flex;
		align-items: baseline;
		gap: 12rpx;
		min-width: 0;
	}

	.wc-refresh {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 56rpx;
		height: 56rpx;
		border-radius: 50%;
		background: $tm-primary-soft;
	}

	.wc-refresh-hover {
		opacity: 0.7;
	}

	.wc-refresh.busy {
		opacity: 0.6;
	}

	.wc-refresh-icon {
		width: 32rpx;
		height: 32rpx;
	}

	.wc-refresh.busy .wc-refresh-icon {
		animation: wc-spin 900ms linear infinite;
	}

	@keyframes wc-spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.wc-title {
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.wc-range {
		font-size: 24rpx;
		color: $tm-text-2;
	}

	/* ===== 状态 ===== */
	.wc-source {
		margin: -12rpx 0 16rpx;
	}

	.wc-source-text {
		display: block;
		font-size: 20rpx;
		line-height: 1.4;
		color: $tm-text-2;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.wc-loading {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
	}

	.wc-loading-text {
		margin-top: 4rpx;
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.wc-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 20rpx 0 12rpx;
		text-align: center;
	}

	.wc-state-title {
		font-size: 26rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.wc-state-desc {
		margin-top: 10rpx;
		font-size: 22rpx;
		line-height: 1.5;
		color: $tm-text-2;
	}

	.wc-retry {
		margin-top: 20rpx;
		padding: 12rpx 40rpx;
		border-radius: 100rpx;
		background: $tm-primary-soft;
		color: $tm-primary;
		font-size: 24rpx;
		font-weight: 600;
	}

	/* ===== 行 ===== */
	.wc-rows {
		display: flex;
		flex-direction: column;
		gap: 20rpx;
	}

	.wc-row {
		display: flex;
		align-items: center;
		min-height: 44rpx;
	}

	.wc-date {
		width: 76rpx;
		margin-right: 12rpx;
		flex: none;
		font-size: 24rpx;
		line-height: 40rpx;
		color: $tm-text-2;
		white-space: nowrap;
	}

	.wc-date.today {
		color: $tm-primary;
		font-weight: 600;
	}

	.wc-city-wrap {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		margin-right: 12rpx;
	}

	.wc-city {
		font-size: 26rpx;
		line-height: 40rpx;
		font-weight: 600;
		color: $tm-text;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.wc-tag {
		flex: none;
		padding: 2rpx 8rpx;
		border-radius: 6rpx;
		background: $tm-bg;
		color: $tm-text-2;
		font-size: 20rpx;
		font-weight: 400;
		white-space: nowrap;
	}

	.wc-cond {
		display: flex;
		align-items: center;
		width: 190rpx;
		flex: none;
		margin-right: 12rpx;
	}

	.wc-cond-text {
		font-size: 24rpx;
		line-height: 32rpx;
		color: $tm-text;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.wc-temp {
		width: 128rpx;
		flex: none;
		text-align: right;
		font-size: 26rpx;
		line-height: 40rpx;
	}

	.wc-high {
		color: $tm-text;
		font-weight: 700;
	}

	.wc-slash {
		padding: 0 2rpx;
		color: $tm-text-2;
	}

	.wc-low {
		color: $tm-text-2;
	}

	.wc-unit {
		margin-left: 2rpx;
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.wc-temp-empty {
		color: $tm-text-2;
	}

	.wc-beyond-text {
		flex: 1;
		font-size: 24rpx;
		color: $tm-text-2;
		text-align: right;
	}

	/* ===== 待补充 / 超窗行 ===== */
	.wc-row-pending {
		padding-top: 16rpx;
		border-top: 2rpx dashed $tm-divider;
	}

	/* 超窗提示的日期段可能是「10/31—11/01」，不沿用固定宽度 */
	.wc-row-pending .wc-date {
		width: auto;
		min-width: 76rpx;
		flex: none;
	}

	.wc-pending-text {
		flex: 1;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.wc-pending-link {
		flex: none;
		font-size: 24rpx;
		color: $tm-primary;
	}

	/* ===== 天气图标（Figma 导出，static/icons/weather） ===== */
	.wc-icon {
		display: block;
		width: 32rpx;
		height: 32rpx;
		margin-right: 8rpx;
		flex: none;
	}

	/* ===== 补充目的地弹层 ===== */
	.wc-mask {
		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		z-index: 90;
		display: flex;
		align-items: flex-end;
		background: rgba(0, 0, 0, 0.4);
	}

	.wc-sheet {
		width: 100%;
		padding: 32rpx 40rpx calc(32rpx + env(safe-area-inset-bottom));
		background: $tm-card;
		border-radius: 32rpx 32rpx 0 0;
	}

	.wc-sheet-title {
		font-size: 32rpx;
		font-weight: 600;
		color: $tm-text;
		text-align: center;
	}

	.wc-sheet-days {
		display: flex;
		gap: 16rpx;
		margin-top: 24rpx;
	}

	.wc-sheet-day {
		padding: 10rpx 24rpx;
		border-radius: 100rpx;
		background: $tm-bg;
		color: $tm-text-2;
		font-size: 24rpx;
	}

	.wc-sheet-day.active {
		background: $tm-primary-soft;
		color: $tm-primary;
		font-weight: 600;
	}

	.wc-sheet-input {
		height: 84rpx;
		margin-top: 24rpx;
		padding: 0 24rpx;
		border-radius: 16rpx;
		background: $tm-bg;
		font-size: 28rpx;
		color: $tm-text;
	}

	.wc-sheet-hint,
	.wc-sheet-empty {
		padding: 32rpx 0;
		text-align: center;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.wc-sheet-results {
		max-height: 480rpx;
		overflow-y: auto;
	}

	.wc-sheet-result {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		padding: 24rpx 0;
		border-bottom: 2rpx solid $tm-divider;
	}

	.wc-sheet-result-name {
		font-size: 28rpx;
		color: $tm-text;
	}

	.wc-sheet-result-district {
		font-size: 22rpx;
		color: $tm-text-2;
	}
</style>
