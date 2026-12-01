<template>
	<tm-sheet :show="show" title="结算记录" @close="$emit('close')">
		<view class="history-list">
			<view v-if="!list.length" class="history-empty">暂无结算记录</view>
			<view v-for="item in list" :key="item._id" class="history-item">
				<view>
					<text class="history-title">{{ item.void ? '已作废的结算' : (item.all_cleared ? '全部结清' : '部分结清') }}</text>
					<text class="history-time">{{ historyTime(item.created_at) }}</text>
				</view>
				<text class="history-count">{{ (item.items || []).length }} 笔</text>
			</view>
		</view>
	</tm-sheet>
</template>

<script setup>
	defineProps({
		show: { type: Boolean, default: false },
		list: { type: Array, default: () => [] }
	})
	defineEmits(['close'])

	function historyTime(ts) {
		if (!ts) return '未知时间'
		const d = new Date(ts)
		const p = (n) => String(n).padStart(2, '0')
		return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
	}
</script>

<style lang="scss" scoped>
	.history-list {
		max-height: 60vh;
		overflow-y: auto;

		.history-empty {
			padding: 48rpx 0;
			text-align: center;
			font-size: 26rpx;
			color: $tm-text-2;
		}

		.history-item {
			display: flex;
			align-items: center;
			justify-content: space-between;
			padding: 24rpx 0;
			border-bottom: 1rpx solid $tm-divider;
		}

		.history-title,
		.history-time {
			display: block;
		}

		.history-title {
			font-size: 28rpx;
			color: $tm-text;
		}

		.history-time,
		.history-count {
			margin-top: 6rpx;
			font-size: 22rpx;
			color: $tm-text-2;
		}
	}
</style>