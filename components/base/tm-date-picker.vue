<template>
	<view v-if="show" class="picker-mask" @click="close">
		<view class="picker-sheet" @click.stop>
			<view class="sheet-handle"></view>

			<view class="sheet-head">
				<text class="sheet-title">{{ title }}</text>
				<view class="sheet-close" @click="close">
					<image class="sheet-close-icon" src="/static/icons/ui/close.png" mode="aspectFit" />
				</view>
			</view>

			<!-- 已选范围 -->
			<view class="range-card">
				<view class="range-side">
					<text class="range-label">{{ startLabel }}</text>
					<text class="range-date" :class="{ 'is-empty': !draftStart }">
						{{ draftStart ? cn(draftStart) : '请选择' }}
					</text>
				</view>
				<text v-if="range" class="range-sep">—</text>
				<view v-if="range" class="range-side range-side--right">
					<text class="range-label">{{ endLabel }}</text>
					<text class="range-date" :class="{ 'is-empty': !draftEnd }">
						{{ draftEnd ? cn(draftEnd) : '请选择' }}
					</text>
				</view>
			</view>

			<text v-if="errorMsg" class="range-error">{{ errorMsg }}</text>

			<view class="cal-wrap">
				<tm-calendar
					:start="draftStart"
					:end="range ? draftEnd : ''"
					@pick="onPick"
				/>
			</view>

			<view class="sheet-foot">
				<tm-button
					variant="primary"
					:text="btnText"
					:text-size="30"
					:disabled="!canConfirm"
					@click="confirm"
				/>
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed, watch } from 'vue'

	const props = defineProps({
		show: { type: Boolean, default: false },
		title: { type: String, default: '选择日期' },
		/** 单选：start；区间：start + end */
		start: { type: String, default: '' },
		end: { type: String, default: '' },
		range: { type: Boolean, default: false },
		startLabel: { type: String, default: '出发' },
		endLabel: { type: String, default: '返程' }
	})
	const emit = defineEmits(['update:show', 'confirm'])

	const draftStart = ref('')
	const draftEnd = ref('')

	watch(
		() => props.show,
		(v) => {
			if (v) {
				draftStart.value = props.start || ''
				draftEnd.value = props.range ? (props.end || '') : ''
			}
		},
		{ immediate: true }
	)

	function pad(n) {
		return n < 10 ? '0' + n : '' + n
	}

	/** YYYY-MM-DD -> 10月16日 */
	function cn(dateStr) {
		const p = String(dateStr || '').split('-')
		if (p.length < 3) return ''
		return Number(p[1]) + '月' + Number(p[2]) + '日'
	}

	const errorMsg = computed(() => {
		if (!props.range || !draftStart.value || !draftEnd.value) return ''
		return draftStart.value > draftEnd.value ? '结束日期不能早于开始日期' : ''
	})

	const canConfirm = computed(() => {
		if (props.range) return !!(draftStart.value && draftEnd.value && !errorMsg.value)
		return !!draftStart.value
	})

	const btnText = computed(() => {
		if (!props.range) return '确定'
		if (draftStart.value && draftEnd.value && !errorMsg.value) {
			return '确定 ' + cn(draftStart.value) + ' — ' + cn(draftEnd.value)
		}
		return '确定'
	})

	function onPick(date) {
		if (!props.range) {
			draftStart.value = date
			return
		}
		// 已选完一段 → 重新选开始；否则选结束
		if (!draftStart.value || draftEnd.value) {
			draftStart.value = date
			draftEnd.value = ''
			return
		}
		draftEnd.value = date
	}

	function close() {
		emit('update:show', false)
	}

	function confirm() {
		if (!canConfirm.value) {
			if (errorMsg.value) uni.showToast({ title: errorMsg.value, icon: 'none' })
			return
		}
		emit('confirm', { start: draftStart.value, end: props.range ? draftEnd.value : '' })
		emit('update:show', false)
	}
</script>

<style lang="scss" scoped>
	.picker-mask {
		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		background: rgba(36, 36, 36, 0.45);
		z-index: 900;
		display: flex;
		align-items: flex-end;
	}

	.picker-sheet {
		width: 100%;
		background: $tm-card;
		border-radius: 32rpx 32rpx 0 0;
		padding: 0 40rpx calc(16rpx + env(safe-area-inset-bottom));
		box-sizing: border-box;
		animation: sheet-up 0.22s ease-out;
	}

	@keyframes sheet-up {
		from {
			transform: translateY(40rpx);
			opacity: 0.6;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	.sheet-handle {
		width: 64rpx;
		height: 8rpx;
		margin: 44rpx auto 0;
		border-radius: 4rpx;
		background: #e5e5e5;
	}

	.sheet-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 34rpx;
		height: 50rpx;
	}

	.sheet-title {
		font-size: 36rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.sheet-close {
		width: 44rpx;
		height: 44rpx;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.sheet-close-icon {
		width: 28rpx;
		height: 28rpx;
	}

	/* 已选范围卡 */
	.range-card {
		display: flex;
		align-items: center;
		margin-top: 40rpx;
		height: 144rpx;
		padding: 0 28rpx;
		box-sizing: border-box;
		background: #fff0e8;
		border-radius: $tm-radius;

		.range-side {
			flex: 1;
			display: flex;
			flex-direction: column;

			&--right {
				align-items: flex-end;
			}
		}

		.range-label {
			font-size: 24rpx;
			line-height: 1;
			color: $tm-text-2;
		}

		.range-date {
			margin-top: 16rpx;
			font-size: 34rpx;
			font-weight: 700;
			line-height: 1;
			color: $tm-text;

			&.is-empty {
				color: #c9c7c3;
				font-weight: 400;
			}
		}

		.range-sep {
			font-size: 24rpx;
			color: $tm-text-2;
			padding: 0 12rpx;
		}
	}

	.range-error {
		display: block;
		margin-top: 16rpx;
		font-size: 22rpx;
		line-height: 1.4;
		color: $tm-coral;
	}

	.cal-wrap {
		margin-top: 34rpx;
	}

	.sheet-foot {
		margin-top: 34rpx;
		padding-bottom: 16rpx;
	}
</style>