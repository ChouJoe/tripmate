<template>
	<view v-if="show" class="tm-sheet-mask" @click="onMask">
		<view class="tm-sheet" @click.stop>
			<view class="tm-sheet-top">
				<view class="tm-sheet-handle"></view>
				<view class="tm-sheet-head">
					<view class="tm-sheet-heading">
						<text class="tm-sheet-title">{{ title }}</text>
						<view class="tm-sheet-close" @click="emit('close')">
							<image class="tm-sheet-close-icon" src="/static/icons/ui/close.png" mode="aspectFit" />
						</view>
					</view>
					<text v-if="subtitle" class="tm-sheet-subtitle">{{ subtitle }}</text>
				</view>
			</view>
			<view class="tm-sheet-body">
				<slot />
			</view>
		</view>
	</view>
</template>

<script setup>
	defineProps({
		show: { type: Boolean, default: false },
		title: { type: String, default: '' },
		subtitle: { type: String, default: '' }
	})
	const emit = defineEmits(['close', 'update:show'])

	function onMask() {
		emit('close')
	}
</script>

<style lang="scss" scoped>
	.tm-sheet-mask {
		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		z-index: 300;
		display: flex;
		align-items: flex-end;
		background: rgba(36, 36, 36, 0.42);
	}

	.tm-sheet {
		width: 100%;
		max-height: 88vh;
		display: flex;
		flex-direction: column;
		gap: 40rpx;
		padding: 28rpx 40rpx calc(28rpx + env(safe-area-inset-bottom));
		background: $tm-card;
		border-radius: 48rpx 48rpx 0 0;
		box-sizing: border-box;
	}

	.tm-sheet-top {
		display: flex;
		flex-direction: column;
		gap: 28rpx;
		flex-shrink: 0;
	}

	.tm-sheet-handle {
		width: 64rpx;
		height: 8rpx;
		margin: 0 auto;
		border-radius: 100rpx;
		background: #D9D5CF;
		flex-shrink: 0;
	}

	.tm-sheet-head {
		display: flex;
		flex-direction: column;
		gap: 28rpx;
		flex-shrink: 0;
	}

	.tm-sheet-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.tm-sheet-title {
		font-size: 38rpx;
		font-weight: 700;
		line-height: 1.45;
		color: $tm-text;
	}

	.tm-sheet-close {
		width: 48rpx;
		height: 48rpx;
		display: flex;
		align-items: center;
		justify-content: flex-end;
	}

	.tm-sheet-close-icon {
		width: 36rpx;
		height: 36rpx;
	}

	.tm-sheet-subtitle {
		font-size: 22rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	.tm-sheet-body {
		display: flex;
		flex-direction: column;
		gap: 40rpx;
		min-height: 0;
	}
</style>