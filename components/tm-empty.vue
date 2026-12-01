<template>
	<view class="tm-empty">
		<view class="tm-empty-icon">{{ icon }}</view>
		<view class="tm-empty-title">{{ title }}</view>
		<view v-if="desc" class="tm-empty-desc">{{ desc }}</view>
		<view v-if="btnText" class="tm-empty-btn" @click="$emit('action')">{{ btnText }}</view>
	</view>
</template>

<script setup>
	defineProps({
		icon: { type: String, default: '🗺️' },
		title: { type: String, default: '暂无内容' },
		desc: { type: String, default: '' },
		btnText: { type: String, default: '' }
	})
	defineEmits(['action'])
</script>

<style lang="scss" scoped>
	.tm-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 120rpx 40rpx;
		text-align: center;
	}

	.tm-empty-icon {
		font-size: 100rpx;
		margin-bottom: 24rpx;
	}

	.tm-empty-title {
		font-size: 32rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.tm-empty-desc {
		margin-top: 12rpx;
		font-size: 26rpx;
		color: $tm-text-2;
	}

	.tm-empty-btn {
		margin-top: 48rpx;
		padding: 20rpx 72rpx;
		background: $tm-primary;
		color: #fff;
		border-radius: $tm-radius;
		font-size: 30rpx;
		font-weight: 600;
	}
</style>