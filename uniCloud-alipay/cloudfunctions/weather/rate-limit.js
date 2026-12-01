// 请求节流（按「服务」维度）
// 高德个人账号各服务的并发量上限是 3 次/秒；实测按窗口计数且偶发抖动，
// 因此这里用「串行 + 固定最小间隔」做确定性节流，保证任何 1 秒窗口内不超过 3 次。
'use strict'

function createPacer(opts = {}) {
  const minInterval = Number(opts.minIntervalMs) > 0 ? Number(opts.minIntervalMs) : 340
  const clock = typeof opts.clock === 'function' ? opts.clock : () => Date.now()
  const sleepFn = typeof opts.sleep === 'function'
    ? opts.sleep
    : (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  let nextAt = 0

  async function take() {
    const now = clock()
    const waitMs = Math.max(0, nextAt - now)
    // 先占位再等待，保证并发调用也会排队
    nextAt = Math.max(now, nextAt) + minInterval
    if (waitMs > 0) await sleepFn(waitMs)
  }

  return { take, get minIntervalMs() { return minInterval } }
}

module.exports = { createPacer }