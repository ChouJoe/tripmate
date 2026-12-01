<template>
	<view class="feed-wrap">
		<view v-if="loading && !timeline.length" class="feed-skeleton">
			<view class="feed-item card" v-for="i in 2" :key="i">
				<tm-skeleton height="240rpx" radius="24rpx" />
				<view class="skeleton-feed-meta">
					<tm-skeleton width="160rpx" height="30rpx" radius="8rpx" />
					<tm-skeleton width="220rpx" height="22rpx" radius="6rpx" />
				</view>
			</view>
		</view>

		<view v-else-if="timeline.length">
			<view v-for="(e, i) in timeline" :key="feedKey(e, i)">
				<!-- 记账卡片 -->
				<view v-if="e.type === 'expense'" class="feed-item card" @click="$emit('openExpense', e.expense_id)">
					<image v-if="e.photo" class="feed-photo" :src="e.photo" mode="aspectFill" />
					<view class="flex-between">
						<view>
							<view class="feed-name">{{ e.name }}</view>
							<view class="text-secondary text-xs">{{ e.payer_nickname }}支付 · {{ e.split_count }}人分摊</view>
						</view>
						<view class="amount text-primary">¥{{ fenToYuanText(e.amount_fen) }}</view>
					</view>
					<view class="feed-time text-xs text-secondary">{{ fmtDateTime(e.bill_time) }}</view>
					<view v-if="e.note" class="feed-note text-secondary text-xs">{{ e.note }}</view>
				</view>

				<!-- 照片动态 -->
				<view v-else-if="e.type === 'photo'" class="feed-item card photo-feed" @click="$emit('openPhoto', e.photo_id)">
					<image v-if="e.photo" class="feed-photo" :src="e.photo" mode="aspectFill" />
					<view class="photo-share-line">
						<text class="photo-share-name">{{ e.upload_by_nickname }}</text>
						<text class="photo-share-text">分享了一张照片</text>
					</view>
					<view class="feed-time text-xs text-secondary">{{ fmtDateTime(e.shot_at || e.time) }}</view>
				</view>

				<!-- 系统事件 -->
				<view v-else class="feed-event">
					<text class="text-secondary text-sm">{{ eventText(e) }}</text>
					<text class="text-xs text-secondary" v-if="e.amount_fen !== undefined"> · ¥{{ fenToYuanText(e.amount_fen) }}</text>
					<text class="text-xs text-secondary" v-if="e.detail"> · {{ e.detail }}</text>
					<view class="feed-event-time text-xs">{{ fmtDateTime(e.time) }}</view>
				</view>
			</view>
		</view>

		<tm-empty
			v-else
			icon="🌤️"
			:title="isSettled ? '这次旅行没有动态' : '旅途刚开始'"
			:desc="isSettled ? '旅行已经结束，回看账单和照片吧' : '记一笔或分享照片，动态会出现在这里'"
		/>
	</view>
</template>

<script setup>
	import { fenToYuanText, fmtDateTime } from '@/utils/util.js'

	defineProps({
		timeline: { type: Array, default: () => [] },
		loading: { type: Boolean, default: false },
		isSettled: { type: Boolean, default: false }
	})
	defineEmits(['openExpense', 'openPhoto'])

	/** 系统事件文案：操作人 + 事件标题 */
	function eventText(e) {
		const parts = [e && e.operator, e && e.title].filter(Boolean)
		return parts.join(' ') || '有新的动态'
	}

	function feedKey(e, index) {
		if (e && e.type === 'photo' && e.photo_id) return 'photo-' + e.photo_id
		if (e && e.type === 'expense' && e.expense_id) return 'expense-' + e.expense_id
		return 'event-' + (e && e.type ? e.type : 'unknown') + '-' + (e && e.time ? e.time : index) + '-' + index
	}
</script>

<style lang="scss" scoped>
	.feed-item {
		margin-bottom: 20rpx;
	}

	.feed-photo {
		width: 100%;
		height: 240rpx;
		border-radius: $tm-radius;
		margin-bottom: 16rpx;
		background: #f0ece7;
	}

	.feed-name {
		font-size: 32rpx;
		font-weight: 700;
	}

	.feed-time {
		margin-top: 12rpx;
	}

	.feed-note {
		margin-top: 6rpx;
	}

	.feed-event {
		padding: 20rpx 32rpx;
		border-left: 4rpx solid $tm-divider;
		margin-left: 24rpx;

		.feed-event-time {
			color: $tm-text-2;
			margin-top: 6rpx;
		}
	}

	.feed-skeleton .skeleton-feed-meta {
		display: flex;
		flex-direction: column;
		gap: 12rpx;
	}

	.photo-share-line {
		display: flex;
		align-items: baseline;
		gap: 8rpx;
	}

	.photo-share-name {
		font-size: 28rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.photo-share-text {
		font-size: 24rpx;
		color: $tm-text-2;
	}
</style>