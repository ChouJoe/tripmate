<template>
	<view class="transfer-section">
		<template v-if="loading">
			<view class="section-head">
				<tm-skeleton width="260rpx" height="32rpx" radius="8rpx" />
				<tm-skeleton width="180rpx" height="24rpx" radius="6rpx" />
			</view>
			<view class="transfer-card skeleton-card" v-for="i in 3" :key="i">
				<view class="person">
					<tm-skeleton width="48rpx" height="48rpx" circle />
					<tm-skeleton width="80rpx" height="24rpx" radius="6rpx" />
				</view>
				<tm-skeleton class="t-arrow" width="28rpx" height="24rpx" radius="4rpx" />
				<view class="person">
					<tm-skeleton width="48rpx" height="48rpx" circle />
					<tm-skeleton width="80rpx" height="24rpx" radius="6rpx" />
				</view>
				<tm-skeleton class="t-amount" width="100rpx" height="28rpx" radius="6rpx" />
			</view>
		</template>

		<template v-else-if="transfers.length">
			<view class="section-head">
				<text class="section-title">{{ isSettled ? 'AA 转账明细' : '剩余 ' + pendingCount + ' 笔转账' }}</text>
				<text class="section-note">
					{{ isSettled ? '已全部结清' : (clearedCount ? '已结清 ' + clearedCount + ' 笔' : '已为你合并到最少') }}
				</text>
			</view>

			<view class="transfer-card" v-for="(t, i) in transfers" :key="i">
				<view class="person">
					<tm-avatar :src="t.from_avatar" :name="t.from_nickname" :bg-color="softColor(t.from_index)" soft :size="48" />
					<text class="p-name">{{ t.from_nickname }}</text>
				</view>
				<text class="t-arrow">→</text>
				<view class="person">
					<tm-avatar :src="t.to_avatar" :name="t.to_nickname" :bg-color="softColor(t.to_index)" soft :size="48" />
					<text class="p-name">{{ t.to_nickname }}</text>
				</view>
				<view class="t-right">
					<text class="t-amount">¥{{ fenToYuanText(t.amount_fen) }}</text>
					<text v-if="t.cleared" class="t-status">已结清</text>
					<text v-else class="t-action" @click.stop="$emit('markCleared', t)">标记已结清</text>
				</view>
			</view>
		</template>
	</view>
</template>

<script setup>
	import { fenToYuanText, AVATAR_SOFT_COLORS } from '@/utils/util.js'

	const props = defineProps({
		transfers: { type: Array, default: () => [] },
		isSettled: { type: Boolean, default: false },
		pendingCount: { type: Number, default: 0 },
		clearedCount: { type: Number, default: 0 },
		loading: { type: Boolean, default: false }
	})
	defineEmits(['markCleared'])

	function softColor(index) {
		const i = Number(index) || 0
		return AVATAR_SOFT_COLORS[i % AVATAR_SOFT_COLORS.length]
	}
</script>

<style lang="scss" scoped>
	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 28rpx 0;

		.section-title {
			font-size: 30rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.section-note {
			font-size: 21rpx;
			color: $tm-text-2;
		}
	}

	/* 转账卡 */
	.transfer-card {
		display: flex;
		align-items: center;
		height: 100rpx;
		padding: 0 26rpx;
		margin-bottom: 28rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;

		.person {
			display: flex;
			align-items: center;
			gap: 20rpx;
		}

		.p-name {
			font-size: 26rpx;
			font-weight: 600;
			color: $tm-text;
			max-width: 140rpx;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.t-arrow {
			margin: 0 21rpx;
			font-size: 30rpx;
			line-height: 1;
			color: $tm-text-2;
		}

		.t-amount {
			margin-left: auto;
			font-size: 38rpx;
			font-weight: 600;
			color: $tm-primary;
		}

		.t-right {
			margin-left: auto;
			display: flex;
			flex-direction: column;
			align-items: flex-end;
			gap: 4rpx;

			.t-amount {
				margin-left: 0;
			}
		}

		.t-status {
			font-size: 20rpx;
			line-height: 1.3;
			color: $tm-green;
		}

		.t-action {
			font-size: 20rpx;
			line-height: 1.3;
			color: $tm-primary;
		}
	}

	.skeleton-card {
		gap: 12rpx;
	}
</style>