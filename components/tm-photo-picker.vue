<template>
	<view class="photo-section">
		<view class="photo-head">
			<text class="photo-title">照片凭证</text>
			<text class="photo-hint">{{ hint }}</text>
		</view>

		<view v-if="!modelValue.length" class="photo-upload" @click="add">
			<image class="upload-icon" src="/static/icons/ui/camera.png" mode="aspectFit" />
			<text class="upload-text">拍张照片，留住这一餐</text>
		</view>

		<view v-else class="photo-list">
			<view class="photo-item" v-for="(p, i) in modelValue" :key="p">
				<image :src="urls[i] || ''" mode="aspectFill" class="photo-thumb" />
				<view v-if="!disabled" class="photo-del" @click.stop="remove(i)">×</view>
			</view>
			<view v-if="!disabled && modelValue.length < max" class="photo-add" @click="add">
				<image class="photo-add-icon" src="/static/icons/ui/camera.png" mode="aspectFit" />
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed, watch, onMounted } from 'vue'
	import { resolveFileURLs } from '@/utils/api.js'
	import { pickAndUploadImage } from '@/utils/image.js'

	const props = defineProps({
		// 已选照片的云文件 ID 列表
		modelValue: { type: Array, default: () => [] },
		tripId: { type: String, default: '' },
		max: { type: Number, default: 9 },
		disabled: { type: Boolean, default: false }
	})
	const emit = defineEmits(['update:modelValue'])

	const urls = ref([])
	let resolveVersion = 0

	const hint = computed(() => (props.disabled ? '不可修改' : `选填 · 最多 ${props.max} 张`))

	async function refreshUrls() {
		const version = ++resolveVersion
		const list = await resolveFileURLs(props.modelValue)
		if (version === resolveVersion) urls.value = list
	}

	watch(() => props.modelValue, refreshUrls, { deep: true })
	onMounted(refreshUrls)

	async function add() {
		if (props.disabled) return
		const remain = props.max - props.modelValue.length
		if (remain <= 0) return
		const res = await pickAndUploadImage({
			dir: 'trips/' + props.tripId + '/photos',
			count: remain,
			loadingText: '上传中…'
		})
		const ids = Array.isArray(res) ? res : (res ? [res] : [])
		if (!ids.length) return
		emit('update:modelValue', props.modelValue.concat(ids))
	}

	function remove(index) {
		if (props.disabled) return
		const next = props.modelValue.slice()
		next.splice(index, 1)
		emit('update:modelValue', next)
	}

	defineExpose({ refreshUrls })
</script>

<style lang="scss" scoped>
	/* ---- 照片凭证 ---- */
	.photo-section {
		display: flex;
		flex-direction: column;
		gap: 18rpx;
	}

	.photo-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.photo-title {
		font-size: 24rpx;
		font-weight: 500;
		color: $tm-text;
	}

	.photo-hint {
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.photo-upload {
		height: 136rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 18rpx;
		background: $tm-card;
		border: 2rpx dashed $tm-divider;
		border-radius: 24rpx;
		box-sizing: border-box;
	}

	.upload-icon {
		width: 40rpx;
		height: 40rpx;
	}

	.upload-text {
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.photo-list {
		display: flex;
		flex-wrap: wrap;
		gap: 16rpx;

		.photo-item,
		.photo-add {
			width: 140rpx;
			height: 140rpx;
			border-radius: 24rpx;
			position: relative;
		}

		.photo-item .photo-thumb {
			width: 100%;
			height: 100%;
			border-radius: 24rpx;
		}

		.photo-del {
			position: absolute;
			right: -8rpx;
			top: -8rpx;
			width: 36rpx;
			height: 36rpx;
			border-radius: 50%;
			background: rgba(0, 0, 0, 0.6);
			color: #fff;
			text-align: center;
			line-height: 34rpx;
			font-size: 24rpx;
		}

		.photo-add {
			display: flex;
			align-items: center;
			justify-content: center;
			background: $tm-card;
			border: 2rpx dashed $tm-divider;
			box-sizing: border-box;
		}

		.photo-add-icon {
			width: 44rpx;
			height: 44rpx;
		}
	}
</style>