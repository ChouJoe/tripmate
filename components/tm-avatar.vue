<template>
	<view class="tm-avatar" :style="{ width: size + 'rpx', height: size + 'rpx', borderRadius: shape === 'round' ? '50%' : '12rpx' }">
		<image v-if="displayUrl" class="tm-avatar-img" :src="displayUrl" mode="aspectFill" />
		<view v-else class="tm-avatar-fallback" :style="{ background: bg }">
			<text class="tm-avatar-text" :style="{ fontSize: (size * 0.42) + 'rpx', color: soft ? '#242424' : '#FFFFFF' }">{{ initialsText }}</text>
		</view>
		<image v-if="badgeSrc" class="tm-avatar-badge" :src="badgeSrc" mode="aspectFit" />
	</view>
</template>

<script setup>
	import { computed, ref, watch } from 'vue'
	import { resolveFileURL, getCachedFileURL } from '@/utils/api.js'
	import { avatarColor, avatarSoftColor, initials } from '@/utils/util.js'

	const props = defineProps({
		src: { type: String, default: '' },
		name: { type: String, default: '旅伴' },
		size: { type: Number, default: 64 }, // rpx
		shape: { type: String, default: 'round' },
		soft: { type: Boolean, default: false },
		bgColor: { type: String, default: '' },
		label: { type: String, default: '' },
		// 咕咕形态等级：lv1 ~ lv5，空表示无挂件
		badgeKey: { type: String, default: '' }
	})

	const badgeSrc = computed(() => {
		const key = String(props.badgeKey || '')
		return /^lv[1-5]$/.test(key) ? `/static/pigeon/${key}.png` : ''
	})

	const bg = computed(() => props.bgColor || (props.soft ? avatarSoftColor(props.name) : avatarColor(props.name)))
	const initialsText = computed(() => props.label || initials(props.name))
	// 命中缓存时同步赋值，避免二次进入时先渲染占位图再闪成头像
	const displayUrl = ref(getCachedFileURL(props.src))
	let resolveVersion = 0
	watch(() => props.src, async (src) => {
		const version = ++resolveVersion
		const cached = getCachedFileURL(src)
		if (cached) {
			displayUrl.value = cached
			return
		}
		displayUrl.value = ''
		const url = await resolveFileURL(src)
		if (version === resolveVersion) displayUrl.value = url
	}, { immediate: true })
</script>

<style lang="scss" scoped>
	.tm-avatar {
		position: relative;
		overflow: hidden;
		flex-shrink: 0;
	}

	.tm-avatar-img {
		width: 100%;
		height: 100%;
	}

	.tm-avatar-fallback {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.tm-avatar-text {
		color: #fff;
		font-weight: 700;
	}

	.tm-avatar-badge {
		position: absolute;
		right: 10%;
		bottom: 10%;
		width: 36%;
		height: 36%;
	}
</style>
