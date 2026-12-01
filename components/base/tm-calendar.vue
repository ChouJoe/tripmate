<template>
	<view class="tm-cal">
		<!-- 月份切换 -->
		<view class="cal-head">
			<view class="cal-nav" @click="shiftMonth(-1)">
				<image class="cal-nav-icon" src="/static/icons/ui/chevron-left.png" mode="aspectFit" />
			</view>
			<text class="cal-month">{{ cursor.y }} 年 {{ cursor.m }} 月</text>
			<view class="cal-nav cal-nav--right" @click="shiftMonth(1)">
				<image class="cal-nav-icon" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
			</view>
		</view>

		<!-- 周标题 -->
		<view class="cal-week">
			<text v-for="w in WEEK" :key="w" class="cal-week-item">{{ w }}</text>
		</view>

		<!-- 日期网格 -->
		<view class="cal-grid">
			<view v-for="(c, i) in cells" :key="i" class="cal-cell" @click="onPick(c)">
				<view v-if="c" class="cal-inner" :class="markClass(c)">
					<text class="cal-day" :class="{ 'is-white': isActive(c) }">{{ c.day }}</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'

	const props = defineProps({
		/** 开始日期 / 单选日期 YYYY-MM-DD */
		start: { type: String, default: '' },
		/** 结束日期（传了即为区间选择） */
		end: { type: String, default: '' },
		/** 可选范围（含） */
		min: { type: String, default: '' },
		max: { type: String, default: '' }
	})
	const emit = defineEmits(['pick'])

	const WEEK = ['一', '二', '三', '四', '五', '六', '日']

	function pad(n) {
		return n < 10 ? '0' + n : '' + n
	}
	function ymd(d) {
		return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
	}
	function monthOf(dateStr) {
		const p = String(dateStr || '').split('-')
		return { y: Number(p[0]) || new Date().getFullYear(), m: Number(p[1]) || new Date().getMonth() + 1 }
	}

	const todayStr = ymd(new Date())
	const cursor = ref(monthOf(props.start || props.end || todayStr))

	const cells = computed(() => {
		const { y, m } = cursor.value
		const first = new Date(y, m - 1, 1)
		// 周一为一周第一天
		const offset = (first.getDay() + 6) % 7
		const days = new Date(y, m, 0).getDate()
		const arr = []
		for (let i = 0; i < offset; i++) arr.push(null)
		for (let d = 1; d <= days; d++) arr.push({ day: d, date: y + '-' + pad(m) + '-' + pad(d) })
		while (arr.length % 7) arr.push(null)
		return arr
	})

	function inRange(c) {
		return !!(props.start && props.end && c.date >= props.start && c.date <= props.end)
	}
	function isActive(c) {
		return inRange(c) || c.date === props.start
	}
	function isDisabled(c) {
		return (props.min && c.date < props.min) || (props.max && c.date > props.max)
	}

	function markClass(c) {
		const single = c.date === props.start && !props.end
		const isStart = c.date === props.start
		const isEnd = !!props.end && c.date === props.end
		return {
			'is-single': single,
			'is-range': inRange(c),
			'is-range-start': inRange(c) && isStart,
			'is-range-end': inRange(c) && isEnd,
			'is-today': c.date === todayStr && !isActive(c),
			'is-disabled': isDisabled(c)
		}
	}

	function shiftMonth(step) {
		let { y, m } = cursor.value
		m += step
		if (m < 1) {
			m = 12
			y -= 1
		} else if (m > 12) {
			m = 1
			y += 1
		}
		cursor.value = { y, m }
	}

	function onPick(c) {
		if (!c || isDisabled(c)) return
		emit('pick', c.date)
	}
</script>

<style lang="scss" scoped>
	.tm-cal {
		width: 100%;
	}

	/* 月份 */
	.cal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 44rpx;
	}

	.cal-nav {
		width: 120rpx;
		height: 44rpx;
		display: flex;
		align-items: center;

		&--right {
			justify-content: flex-end;
		}
	}

	.cal-nav-icon {
		width: 28rpx;
		height: 28rpx;
	}

	.cal-month {
		font-size: 24rpx;
		font-weight: 600;
		color: $tm-text;
	}

	/* 周标题 */
	.cal-week {
		display: flex;
		margin-top: 24rpx;
	}

	.cal-week-item {
		flex: 1;
		text-align: center;
		font-size: 22rpx;
		line-height: 40rpx;
		color: $tm-text-2;
	}

	/* 日期 */
	.cal-grid {
		display: flex;
		flex-wrap: wrap;
		margin-top: 27rpx;
	}

	.cal-cell {
		width: 14.2857%;
		height: 80rpx;
		padding: 4rpx 0;
		box-sizing: border-box;
	}

	.cal-inner {
		width: 100%;
		height: 72rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;

		&.is-single {
			width: 72rpx;
			margin: 0 auto;
			border-radius: 50%;
			background: $tm-primary;
		}

		&.is-range {
			background: $tm-primary;
		}

		&.is-range-start {
			border-top-left-radius: 32rpx;
			border-bottom-left-radius: 32rpx;
		}

		&.is-range-end {
			border-top-right-radius: 32rpx;
			border-bottom-right-radius: 32rpx;
		}
	}

	.cal-day {
		font-size: 28rpx;
		line-height: 1;
		color: $tm-text;

		&.is-white {
			color: #fff;
			font-weight: 600;
		}
	}

	.cal-inner.is-today .cal-day {
		color: $tm-primary;
		font-weight: 700;
	}

	.cal-inner.is-disabled .cal-day {
		color: #c9c7c3;
	}
</style>