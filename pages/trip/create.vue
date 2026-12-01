<template>
	<view class="page">
		<tm-nav title="创建旅行" back />

		<view class="container">
			<!-- 封面图 -->
			<view class="cover-wrap" @click="pickCover">
				<image v-if="coverUrl" class="cover-img" :src="coverUrl" mode="aspectFill" />
				<view v-else class="cover-placeholder">
					<uni-icons type="camera" size="40" color="#FF8A5B" />
					<text class="text-secondary text-sm">添加封面（可选）</text>
				</view>
			</view>

			<view class="form card">
				<view class="form-item">
					<text class="form-label">旅行名称</text>
					<input
						class="form-input"
						v-model="form.name"
						placeholder="例如：十一川西之旅"
						maxlength="30"
					/>
				</view>

				<view class="form-item">
					<text class="form-label">目的地（可选）</text>
					<input
						class="form-input"
						v-model="form.destination"
						placeholder="例如：成都 · 稻城"
						maxlength="30"
					/>
				</view>

				<view class="form-item">
					<text class="form-label">日期范围（可选）</text>
					<view class="date-range" @click="showDatePicker = true">
						<text :class="form.start_date ? 'date-text' : 'placeholder'">
							{{ form.start_date ? cnDate(form.start_date) : '开始日期' }}
						</text>
						<text class="date-sep">—</text>
						<text :class="form.end_date ? 'date-text' : 'placeholder'">
							{{ form.end_date ? cnDate(form.end_date) : '结束日期' }}
						</text>
					</view>
					<text v-if="dateError" class="date-error">{{ dateError }}</text>
				</view>

				<view class="form-item">
					<text class="form-label">一句话备注（可选）</text>
					<input
						class="form-input"
						v-model="form.note"
						placeholder="说点什么，例如：说走就走的旅行"
						maxlength="100"
					/>
				</view>
			</view>
		</view>

		<tm-date-picker
			:show="showDatePicker"
			@update:show="showDatePicker = $event"
			:start="form.start_date"
			:end="form.end_date"
			range
			start-label="出发"
			end-label="返程"
			@confirm="onDateConfirm"
		/>

		<view class="bottom-bar">
			<tm-button
				variant="primary"
				:loading="submitting"
				loading-text="创建中…"
				text="创建旅行"
				@click="submit"
			/>
		</view>
	</view>
</template>

<script setup>
	import { reactive, ref, computed } from 'vue'
	import { callFun, uploadFile, resolveFileURL, showLoading, hideLoading } from '@/utils/api.js'
	import { pickImages, compressIfPossible } from '@/utils/image.js'

	const form = reactive({
		name: '',
		destination: '',
		start_date: '',
		end_date: '',
		note: ''
	})
	const cover = ref('')
	const coverUrl = ref('')
	const submitting = ref(false)
	const showDatePicker = ref(false)

	function cnDate(dateStr) {
		const p = String(dateStr || '').split('-')
		if (p.length < 3) return ''
		return Number(p[1]) + '月' + Number(p[2]) + '日'
	}

	const dateError = computed(() => {
		if (form.start_date && form.end_date && form.start_date > form.end_date) {
			return '结束日期不能早于开始日期'
		}
		return ''
	})

	function onDateConfirm({ start, end }) {
		form.start_date = start || ''
		form.end_date = end || ''
	}

	async function pickCover() {
		const [localPath] = await pickImages({ count: 1 })
		if (!localPath) return

		// 先本地预览，避免上传/取 URL 期间看着像「没反应」
		coverUrl.value = localPath
		showLoading('上传封面…')
		try {
			const compressed = await compressIfPossible(localPath)
			const fileID = await uploadFile(compressed, 'covers/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg')
			if (!fileID) {
				coverUrl.value = ''
				return
			}
			cover.value = fileID
			const url = await resolveFileURL(fileID)
			coverUrl.value = url || localPath
		} finally {
			hideLoading()
		}
	}

	async function submit() {
		if (submitting.value) return
		if (!form.name.trim()) {
			uni.showToast({ title: '请填写旅行名称', icon: 'none' })
			return
		}
		if (dateError.value) {
			uni.showToast({ title: dateError.value, icon: 'none' })
			return
		}
		submitting.value = true
		showLoading('创建中…')
		const res = await callFun('trip', 'create', {
			name: form.name,
			destination: form.destination,
			start_date: form.start_date,
			end_date: form.end_date,
			note: form.note,
			cover: cover.value
		})
		hideLoading()
		submitting.value = false
		if (res && res._id) {
			uni.redirectTo({ url: '/pages/trip/create-success?trip_id=' + res._id })
		}
	}
</script>

<style lang="scss" scoped>
	.cover-wrap {
		width: 100%;
		height: 280rpx;
		border-radius: $tm-radius-xl;
		overflow: hidden;
		margin-bottom: 28rpx;
		background: $tm-primary-soft;
	}

	.cover-img {
		width: 100%;
		height: 100%;
	}

	.cover-placeholder {
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16rpx;
	}

	.form-item {
		padding: 24rpx 0;
		border-bottom: 1rpx solid $tm-divider;

		&:last-child {
			border-bottom: none;
		}

		.form-label {
			font-size: 26rpx;
			color: $tm-text-2;
			display: block;
			margin-bottom: 12rpx;
		}

		.form-input {
			font-size: 32rpx;
			width: 100%;
		}
	}

	.date-range {
		display: flex;
		align-items: center;
		min-height: 48rpx;

		.date-text {
			font-size: 32rpx;
			color: $tm-text;
		}

		.placeholder {
			font-size: 32rpx;
			color: #b8b6b2;
		}

		.date-sep {
			margin: 0 16rpx;
			font-size: 30rpx;
			color: $tm-text-2;
		}
	}

	.date-error {
		display: block;
		margin-top: 12rpx;
		font-size: 22rpx;
		color: $tm-coral;
	}

	.date-picker {
		flex: 1;
		text-align: center;
		background: $tm-bg;
		border-radius: 16rpx;
		height: 72rpx;
		line-height: 72rpx;
		margin: 0 16rpx;
	}

	.placeholder {
		color: #c0bcb6;
	}
</style>
