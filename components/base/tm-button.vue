<template>
	<button
		v-if="openType"
		class="tm-btn"
		:class="[
			'tm-btn--' + variant,
			{
				'is-block': block,
				'is-small': small,
				'is-disabled': disabled,
				'is-loading': loading
			}
		]"
		:open-type="openType"
		:disabled="disabled || loading"
		@click="onClick"
	>
		<view v-if="loading" class="tm-btn__spinner" :class="'tm-btn__spinner--' + variant"></view>
		<uni-icons v-else-if="icon" :type="icon" size="18" color="#FFFFFF" />
		<text class="tm-btn__text" :style="textSize ? { fontSize: textSize + 'rpx' } : null">
			<slot>{{ loading && loadingText ? loadingText : text }}</slot>
		</text>
	</button>
	<view
		v-else
		class="tm-btn"
		:class="[
			'tm-btn--' + variant,
			{
				'is-block': block,
				'is-small': small,
				'is-disabled': disabled,
				'is-loading': loading
			}
		]"
		:hover-class="!disabled && !loading ? 'tm-btn--hover' : 'none'"
		:hover-stay-time="80"
		@click="onClick"
	>
		<!-- Loading：旋转圆环 -->
		<view v-if="loading" class="tm-btn__spinner" :class="'tm-btn__spinner--' + variant"></view>

		<!-- 前置图标（Empty 态 add 用 plus） -->
		<uni-icons
			v-else-if="icon"
			:type="icon"
			size="18"
			color="#FFFFFF"
		/>

		<text class="tm-btn__text" :style="textSize ? { fontSize: textSize + 'rpx' } : null">
			<slot>{{ loading && loadingText ? loadingText : text }}</slot>
		</text>
	</view>
</template>

<script setup>
	defineProps({
		// primary | danger | gray | white
		variant: { type: String, default: 'primary' },
		text: { type: String, default: '' },
		icon: { type: String, default: '' }, // uni-icons 名称（如 plus）
		loading: { type: Boolean, default: false },
		loadingText: { type: String, default: '保存中…' },
		disabled: { type: Boolean, default: false },
		block: { type: Boolean, default: true },
		textSize: { type: Number, default: 0 }, // rpx，0 表示沿用默认
		small: { type: Boolean, default: false },
		openType: { type: String, default: '' }
	})
	const emit = defineEmits(['click'])

	function onClick() {
		emit('click')
	}
</script>

<style lang="scss" scoped>
	/* 尺寸：对齐 Figma 48px 高 / 12px 圆角（375 画布） */
	.tm-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10rpx;
		height: 96rpx;
		border-radius: 24rpx;
		font-size: 28rpx;
		font-weight: 700;
		line-height: 1.45;
		box-sizing: border-box;
		transition: background-color 0.15s;

		&::after,
		&.tm-btn::after {
			border: none;
		}

		&[open-type] {
			margin: 0;
			padding: 0;
			border: none;
			text-align: center;
		}

		&.is-block {
			width: 100%;
		}

		&.is-small {
			height: 72rpx;
			border-radius: 20rpx;
			font-size: 26rpx;
			padding: 0 40rpx;
			width: auto;
		}

		&.is-disabled {
			pointer-events: none;
			opacity: 1;
		}
	}

	/* Default #FF8A5B / Pressed #C75B32（Figma） */
	.tm-btn--primary {
		background: $tm-primary;
		color: #fff;

		&.is-disabled {
			background: $tm-divider;
			color: $tm-text-2;

			.tm-btn__spinner--primary {
				border-color: $tm-text-2;
				border-top-color: transparent;
			}
		}
	}

	/* Error 态 #FF6B6B */
	.tm-btn--danger {
		background: $tm-coral;
		color: #fff;

		&.is-disabled {
			background: $tm-divider;
			color: $tm-text-2;
		}
	}

	/* 中性/次按钮 */
	.tm-btn--gray {
		background: $tm-bg;
		color: $tm-text;
		border: 1rpx solid $tm-divider;

		&.is-disabled {
			opacity: 0.5;
		}
	}

	/* 白底描边（详情页次按钮） */
	.tm-btn--white {
		background: #FFFFFF;
		color: $tm-text;
		border: 1rpx solid $tm-divider;

		&.is-disabled {
			opacity: 0.5;
		}
	}

	/* Pressed hover：微信 view :hover-class 生效的背景 */
	.tm-btn--hover {
		&.tm-btn--primary {
			background: $tm-primary-pressed;
		}

		&.tm-btn--danger {
			background: #e0554f;
		}

		&.tm-btn--gray {
			background: #f0ece7;
		}

		&.tm-btn--white {
			background: #F6F3EF;
		}
	}

	.tm-btn__text {
		font-weight: 700;
	}

	/* Loading 旋转圆环 */
	.tm-btn__spinner {
		width: 32rpx;
		height: 32rpx;
		border-radius: 50%;
		border: 4rpx solid #fff;
		border-top-color: transparent;
		animation: tm-btn-spin 0.9s linear infinite;
		flex-shrink: 0;
	}

	@keyframes tm-btn-spin {
		from {
			transform: rotate(0deg);
		}

		to {
			transform: rotate(360deg);
		}
	}
</style>
