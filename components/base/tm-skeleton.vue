<template>
	<view
		class="tm-skeleton"
		:class="{ 'is-circle': circle, 'is-pulse': animated }"
		:style="skeletonStyle"
	></view>
</template>

<script setup>
	import { computed } from 'vue'

	const props = defineProps({
		width: { type: String, default: '100%' },
		height: { type: String, default: '32rpx' },
		radius: { type: String, default: '8rpx' },
		circle: { type: Boolean, default: false },
		animated: { type: Boolean, default: true }
	})

	const skeletonStyle = computed(() => ({
		width: props.width,
		height: props.height,
		borderRadius: props.circle ? '50%' : props.radius
	}))
</script>

<style lang="scss" scoped>
	.tm-skeleton {
		display: block;
		flex-shrink: 0;
		background: #EFECE8;
	}

	.tm-skeleton.is-pulse {
		animation: tm-skeleton-pulse 1.4s ease-in-out infinite;
	}

	@keyframes tm-skeleton-pulse {
		0%,
		100% {
			opacity: 0.55;
		}

		50% {
			opacity: 1;
		}
	}
</style>