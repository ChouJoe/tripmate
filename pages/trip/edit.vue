<template>
	<view class="page">
		<tm-nav title="编辑旅行" back />

		<view v-if="loading" class="container">
			<tm-skeleton height="280rpx" radius="32rpx" />
			<view class="form card skeleton-form">
				<view class="skeleton-field" v-for="i in 4" :key="i">
					<tm-skeleton width="140rpx" height="24rpx" radius="6rpx" />
					<tm-skeleton width="70%" height="34rpx" radius="8rpx" />
				</view>
			</view>
		</view>

		<view v-else class="container">
			<view class="cover-wrap" @click="pickCover">
				<image v-if="coverUrl" class="cover-img" :src="coverUrl" mode="aspectFill" />
				<view v-else class="cover-placeholder">
					<uni-icons type="camera" size="40" color="#FF8A5B" />
					<text class="text-secondary text-sm">{{ cover ? '封面加载失败，点击重新上传' : '添加封面' }}</text>
				</view>
				<view v-if="canEdit" class="cover-edit">
					<uni-icons type="camera" size="16" color="#FFFFFF" />
					<text>更换封面</text>
				</view>
			</view>

			<view v-if="!canEdit" class="notice">仅发起人可编辑旅行信息</view>

			<view class="form card">
				<view class="form-item">
					<text class="form-label">旅行名称</text>
					<input
						class="form-input"
						v-model="form.name"
						placeholder="例如：十一川西之旅"
						maxlength="30"
						:disabled="!canEdit"
					/>
				</view>

				<view class="form-item">
					<text class="form-label">目的地（可选）</text>
					<input
						class="form-input"
						v-model="form.destination"
						placeholder="例如：成都 · 稻城"
						maxlength="30"
						:disabled="!canEdit"
					/>
				</view>

				<view class="form-item">
					<text class="form-label">日期范围（可选）</text>
					<view class="date-range" @click="openDatePicker">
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
						:disabled="!canEdit"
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

		<view v-if="!loading && canEdit" class="bottom-bar">
			<tm-button
				variant="primary"
				:loading="submitting"
				loading-text="保存中…"
				text="保存修改"
				@click="submit"
			/>
		</view>
	</view>
</template>

<script setup>
	import { reactive, ref, computed } from 'vue'
	import { onLoad } from '@dcloudio/uni-app'
	import { callFun, ensureLogin, uploadFile, resolveFileURL, resolveFileURLs, showLoading, hideLoading } from '@/utils/api.js'
	import { pickImages, compressIfPossible } from '@/utils/image.js'

	const trip = ref(null)
	const form = reactive({
		name: '',
		destination: '',
		start_date: '',
		end_date: '',
		note: ''
	})
	const cover = ref('')
	const coverUrl = ref('')
	// 只有用户主动换过封面才回写，避免「没取到地址」时把已有封面清空
	const coverDirty = ref(false)
	const loading = ref(true)
	const submitting = ref(false)
	const showDatePicker = ref(false)
	let trip_id = ''

	const canEdit = computed(() => !!trip.value && trip.value.my_role === 'initiator')

	const dateError = computed(() => {
		if (form.start_date && form.end_date && form.start_date > form.end_date) {
			return '结束日期不能早于开始日期'
		}
		return ''
	})

	onLoad(async (options) => {
		trip_id = options.trip_id || ''
		await ensureLogin()
		await load()
		loading.value = false
	})

	async function load() {
		if (!trip_id) return
		const res = await callFun('trip', 'detail', { trip_id })
		if (!res) return
		trip.value = res
		form.name = res.name || ''
		form.destination = res.destination || ''
		form.start_date = res.start_date || ''
		form.end_date = res.end_date || ''
		form.note = res.note || ''
		cover.value = res.cover || ''
		coverUrl.value = await resolveCover(res.cover || '')
	}

	function cnDate(dateStr) {
		const p = String(dateStr || '').split('-')
		if (p.length < 3) return ''
		return Number(p[1]) + '月' + Number(p[2]) + '日'
	}

	function openDatePicker() {
		if (canEdit.value) showDatePicker.value = true
	}

	function onDateConfirm({ start, end }) {
		form.start_date = start || ''
		form.end_date = end || ''
	}

	// 封面地址解析：单文件接口偶发返回空，再走一次批量接口兜底
	async function resolveCover(fileID) {
		if (!fileID) return ''
		const single = await resolveFileURL(fileID)
		if (single) return single
		const [batchUrl] = await resolveFileURLs([fileID])
		if (batchUrl) return batchUrl
		console.warn('[edit] 封面地址解析失败', fileID)
		return ''
	}

	async function pickCover() {
		if (!canEdit.value) return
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
			coverDirty.value = true
			const url = await resolveCover(fileID)
			coverUrl.value = url || localPath
		} finally {
			hideLoading()
		}
	}

	async function submit() {
		if (!canEdit.value || submitting.value) return
		if (!form.name.trim()) {
			uni.showToast({ title: '请填写旅行名称', icon: 'none' })
			return
		}
		if (dateError.value) {
			uni.showToast({ title: dateError.value, icon: 'none' })
			return
		}
		submitting.value = true
		showLoading('保存中…')
		const payload = {
			trip_id,
			name: form.name.trim(),
			destination: form.destination.trim(),
			start_date: form.start_date,
			end_date: form.end_date,
			note: form.note.trim()
		}
		// 只有主动更换过封面才回写，避免误清空
		if (coverDirty.value) payload.cover = cover.value
		const res = await callFun('trip', 'update', payload)
		hideLoading()
		submitting.value = false
		if (res) {
			uni.removeStorageSync('tm_trips_cache')
			uni.showToast({ title: '已保存', icon: 'success' })
			setTimeout(() => uni.navigateBack(), 400)
		}
	}
</script>

<style lang="scss" scoped>
	.container {
		padding: 24rpx 32rpx calc(200rpx + env(safe-area-inset-bottom));
	}

	.cover-wrap {
		position: relative;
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

	.cover-edit {
		position: absolute;
		right: 20rpx;
		bottom: 20rpx;
		display: flex;
		align-items: center;
		gap: 8rpx;
		padding: 10rpx 20rpx;
		border-radius: 100rpx;
		background: rgba(36, 36, 36, 0.55);
		color: #FFFFFF;
		font-size: 22rpx;
	}

	.notice {
		margin-bottom: 20rpx;
		padding: 20rpx 24rpx;
		border-radius: 16rpx;
		background: $tm-primary-soft;
		color: $tm-primary;
		font-size: 24rpx;
	}

	.form {
		padding: 8rpx 32rpx;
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

	.skeleton-form {
		display: flex;
		flex-direction: column;
		gap: 34rpx;
		padding: 32rpx;
	}

	.skeleton-field {
		display: flex;
		flex-direction: column;
		gap: 14rpx;
	}
</style>