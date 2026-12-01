<template>
	<view class="tm-nav" :style="{ paddingTop: statusBarHeight + 'px' }">
		<view class="tm-nav-inner" :class="{ 'is-left': align === 'left' }">
			<view class="tm-nav-side" @click="onLeft">
				<slot name="left">
					<uni-icons v-if="back" type="left" size="22" color="#242424" />
					<text v-if="backText" class="tm-nav-back-text">{{ backText }}</text>
				</slot>
			</view>
			<view class="tm-nav-title" :class="{ 'is-left': align === 'left' }">
				<slot>
					<text>{{ title }}</text>
				</slot>
			</view>
			<view class="tm-nav-side tm-nav-side-right">
				<slot name="right" />
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref } from 'vue'

	const props = defineProps({
		title: { type: String, default: '' },
		back: { type: Boolean, default: false },
		backText: { type: String, default: '' },
		transparent: { type: Boolean, default: false },
		align: { type: String, default: 'center' }
	})
	const emit = defineEmits(['nav-back'])

	const statusBarHeight = ref(20)
	try {
		const sys = uni.getSystemInfoSync()
		statusBarHeight.value = sys.statusBarHeight || 20
	} catch (e) {}

	function onLeft() {
		if (props.back) {
			emit('nav-back')
			uni.navigateBack({
				fail: () => uni.switchTab({ url: '/pages/index/index' })
			})
		}
	}
</script>

<style lang="scss" scoped>
	.tm-nav {
		position: relative;
		z-index: 90;
		background: $tm-bg;
	}

	.tm-nav-inner {
		position: relative;
		height: 88rpx;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 24rpx;

		&.is-left {
			padding: 0 40rpx;

			> .tm-nav-side:first-child {
				width: auto;
			}
		}
	}

	.tm-nav-side {
		width: 160rpx;
		display: flex;
		align-items: center;
		gap: 8rpx;
	}

	.tm-nav-side-right {
		justify-content: flex-end;
	}

	.tm-nav-back-text {
		font-size: 30rpx;
		color: $tm-text;
	}

	.tm-nav-title {
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
		font-size: 34rpx;
		font-weight: 700;
		color: $tm-text;

		&.is-left {
			position: static;
			transform: none;
			flex: 1;
			padding-left: 20rpx;
			font-size: 32rpx;
			text-align: left;
		}
	}
</style>