// 天气现象 -> 图标族（与 components/tm-weather-panel.vue 的 wi-* 类一一对应）
// 高德天气现象枚举见 lbs.amap.com/api/webservice/guide/tools/weather-code
'use strict'

const RULES = [
  { key: 'thunder', re: /雷/ },
  { key: 'snow', re: /雪|冻雨|冰雹/ },
  { key: 'rain', re: /雨/ },
  { key: 'fog', re: /雾|霾|浮尘|扬沙|沙尘/ },
  { key: 'wind', re: /风|风暴|飓风|龙卷/ },
  { key: 'overcast', re: /^阴$/ },
  { key: 'partly', re: /少云|晴间多云/ },
  { key: 'cloudy', re: /多云/ },
  { key: 'sunny', re: /^晴$/ }
]

/**
 * 天气文字 -> 图标族 key
 * 无法识别时返回 unknown，调用方用兜底图标渲染
 */
function iconOf(condition) {
  const s = String(condition || '').trim()
  if (!s) return 'unknown'
  for (const rule of RULES) {
    if (rule.re.test(s)) return rule.key
  }
  return 'unknown'
}

module.exports = { iconOf }