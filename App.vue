<script>
	import { ensureLogin } from '@/utils/api.js'

	export default {
		onLaunch: function() {
			console.log('账游记 App Launch')
			// R2 静默登录：进入即登录（无感，不弹授权窗）
			ensureLogin()
		},
		onShow: function() {
		},
		onHide: function() {
		}
	}
</script>

<style lang="scss">
	/*每个页面公共css */
	@import '@/uni_modules/uni-scss/index.scss';
	/* #ifndef APP-NVUE */
	@import '@/static/customicons.css';
	// 设置整个项目的背景色
	page {
		background-color: $tm-bg;
		color: $tm-text;
		font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'PingFang SC',
			'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
		font-size: 28rpx;
		line-height: 1.6;
	}

	/* 通用容器 */
	.container {
		padding: 24rpx 32rpx;
		box-sizing: border-box;
	}

	/* 通用卡片：圆角16px白底 */
	.card {
		background: $tm-card;
		border-radius: $tm-radius-xl;
		padding: 32rpx;
		box-shadow: 0 4rpx 20rpx rgba(36, 36, 36, 0.04);
		box-sizing: border-box;
	}

	/* 底部固定操作区（按钮使用 tm-button 组件） */
	.bottom-bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		gap: 24rpx;
		padding: 16rpx 32rpx;
		padding-bottom: calc(16rpx + env(safe-area-inset-bottom));
		background: rgba(255, 255, 255, 0.96);
		box-shadow: 0 -4rpx 20rpx rgba(0, 0, 0, 0.04);
		z-index: 100;

		/* 小程序端自定义组件的宿主节点才是 flex item，需显式撑满 */
		tm-button {
			flex: 1;
		}
	}

	/* 金额大字粗体 */
	.amount {
		font-weight: $tm-font-amount;
		letter-spacing: 0.5rpx;
	}

	.text-secondary {
		color: $tm-text-2;
	}

	.text-primary {
		color: $tm-primary;
	}

	.text-green {
		color: $tm-green;
	}

	.text-coral {
		color: $tm-coral;
	}

	.text-sm {
		font-size: 24rpx;
	}

	.text-xs {
		font-size: 22rpx;
	}

	.flex {
		display: flex;
		align-items: center;
	}

	.flex-between {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.ellipsis {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	/* Segmented control（进行中/已结束、计划/动态/账单） */
	.tm-seg {
		display: flex;
		background: #f0ece7;
		border-radius: $tm-radius;
		padding: 6rpx;

		.tm-seg-item {
			flex: 1;
			text-align: center;
			height: 68rpx;
			line-height: 68rpx;
			font-size: 28rpx;
			color: $tm-text-2;
			border-radius: 20rpx;
			transition: all 0.2s;

			&.active {
				background: #fff;
				color: $tm-text;
				font-weight: 600;
				box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.06);
			}
		}
	}

	/* 分割线 */
	.divider {
		height: 1rpx;
		background: $tm-divider;
		margin: 24rpx 0;
	}

	/* 页面底部留白（避免被 bottom-bar / FAB 遮挡） */
	.page-bottom-space {
		height: 180rpx;
	}
	/* #endif */
</style>
