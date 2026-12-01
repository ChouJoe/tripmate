# trivalMate（账游记）代码 Review：可增强点与功能扩展建议

> Review 时间：2026-10-27 · 范围：前端页面/组件 + uniCloud 云函数 + 数据库 Schema + utils/store，对照 `TripMate_PD_Design.md`（含 R1–R20 决议）
> 代码规模：约 12.7k 行（前端 15 页面 / 10 组件，后端 8 云函数，8 张表 Schema）

---

## 0. 总体评价

工程素养在 uni-app 项目里属于**中上水平**，有几个明显做对的地方：

| 亮点 | 位置 |
|---|---|
| 金额统一以「分」整数存储，`parseYuanInput` 严格正则拒绝 1e3/科学计数/第三位小数 | `utils/money.js`、`expense/money.js` |
| 前后端 money/split 实现有**交叉断言测试** | `tests/money-split.test.mjs` |
| 统一 `callFun` 封装 + 401 自动重登重试、临时 URL 两级缓存（内存+storage，TTL 50min） | `utils/api.js:13-223` |
| 自建组件体系（tm-nav/tm-button/tm-sheet/tm-skeleton/tm-avatar…）+ easycom 注册 | `components/`、`pages.json:89-101` |
| Schema `permission` 全 false，客户端无法直连库 | `uniCloud-alipay/database/*.schema.json` |
| 全部云函数走 `uni-id-common.checkToken`，不信任 `event.openid` | 8 个云函数 |

主要债务集中在三条线：**① 安全与资金一致性的高危漏洞（后端）；② 巨型页面文件与大量复制粘贴（前端）；③ 错误处理被 `callFun` 统一吞掉导致全局空态/白屏**。

---

## 1. P0 — 必须先修：安全与资金正确性（后端）

> 这些是上线阻断项，建议**当天止血**。

### 1.1 mock 云函数是「免鉴权删库 + 身份伪造」后门 🔴
- `mock/index.js:175-194` `cleanup`：**零鉴权**，任何人传 `trip_id` + `confirm:true` 即可删光该团全部业务数据。
- `mock/index.js:154-158` `seed`：任意登录用户可批量写 `uni-id-users` 并**为假用户签发真实可用 token**，进而冒充成员调用所有业务函数。
- 文件注释自己写着「上线前请删除」，但无任何环境开关，部署即暴露。
- **建议**：直接删除该云函数；若需保留联调能力，必须 ① `checkToken` + initiator 校验；② 入口判 `process.env.NODE_ENV === 'production'` 直接拒绝；③ mock 数据单独部署到 dev 空间。

### 1.2 「邀请制」实际失效：拿到链接 = 入团 🔴
- `trip/index.js:282-300` `join` **只凭 trip_id 入团**，不校验邀请码、不校验审批；而 trip_id 出现在分享 URL 中（`pages/trip/join.vue:84`）。PRD R3 的「仅受邀制」在服务端没有落地。
- `trip/index.js:251-255` `detail` 对**非成员**直接返回 `code: t.code`（邀请码是入团唯一秘密，泄露即穿透）。
- `trip/index.js:303-321` `joinByCode` 无速率限制/失败锁定；邀请码用 `Math.random().toString(36)` 生成（非密码学随机，且长度不保证 8 位）。
- **建议**：分享链接入团也必须携带并校验邀请码（或 inviter 签名）；`detail` 非成员视角不得返回 code；码改用 `crypto` 随机 + 固定 8 位；joinByCode 加失败计数限流。

### 1.3 云存储 fileID 越权删除链 🔴
- `trip/index.js:441` `update` 接受任意 `cover` 字符串且不校验归属 → 攻击者把 cover 设为他人云文件 fileID，再触发 `delete`（`trip/index.js:340,354-360`）即可**删除别人的云文件**。
- `photo/index.js:82,186-192` 同理：`add` 不验证 fileID 是否由调用者本次上传、是否属于该 trip，`remove` 按记录删云文件。
- **建议**：fileID 必须校验 `cloud://` 前缀且路径含本次调用者身份/该 trip 目录；`deleteFile` 只允许删校验通过的文件。

### 1.4 `trip_id` 未做类型校验 → 潜在跨团数据读取 🔴
- 除 `expense/index.js:130` 外，所有入口的 `trip_id` 都不校验类型即进 `memberOf(tripId, openid)`（settle:311、photo:103、timeline:68、itinerary:103 等）。若 `undefined` 被条件对象序列化丢弃，`where({openid})` 会命中「该用户任意一条成员记录」，后续查询可能退化为跨团读取。
- **建议**：统一入口守卫强制 `typeof trip_id === 'string' && trip_id`（见 §2.1 的 `withAuth` 包装器）。

### 1.5 资金一致性：全程无事务、无唯一索引 🔴
- `grep startTransaction` 全项目 0 处。高危点：
  - `expense/index.js:203-220,413-424`：先删/建 shares → 最后才写 expense，中途失败 → **shares 与金额不一致，Σbalance ≠ 0，结算永远打不平**。
  - `settle/index.js:343-348` `markTransferCleared`：读-改-写全量覆盖 `items`，`version` 只写不比（无 CAS）→ 并发标记**丢失更新**。
  - `trip/index.js:344-352` `delete` 级联 7 集合顺序删除无事务 → 半删「孤儿团」。
- 8 个 Schema **全部无 `indexes`**：`expense_shares(expense_id, openid)`、`trip_members(trip_id, openid)`、`trips.code`、`uni-id-users.wx_openid` 均无唯一索引 → 并发 join 重复成员、并发记账重复分摊行（**金额直接翻倍**）、并发登录重复用户。
- **建议**：补唯一索引；`expense.add/update`、`trip.delete`、`resetSettlement` 改用 `db.startTransaction()`（支付宝云支持，事务超时 10s）；`markTransferCleared` 改条件更新（CAS）；`computeBalances` 后**断言 Σbalance === 0** 才允许生成结算。

### 1.6 「默认 100 条截断」导致结算金额静默算错 🔴
- uniCloud 云函数端 `.get()` **默认最多返回 100 条**。以下查询无 `.limit()`：
  - `settle/index.js:135-140` `loadCurrent` → **超过 100 笔账的团，结算金额与转账关系直接算错**；
  - `trip/index.js:91` `tripStats`、`trip/index.js:200-215` `list`、`expense/index.js:433` `all` → 统计/列表静默截断。
- `expense/index.js:228-232` `list` 硬编码 `limit(100)` 且无 page/skip/count → 第 101 笔「看不见但算钱」。
- **建议**：显式 `limit(1000)` + 分页循环，或在 `trips` 上冗余 `total_fen/expense_count` 聚合字段；`expense.list` 补 page/count。

### 1.7 权限口径不一致（中危）
- `settle/index.js:357-387,389-394`：`markAllCleared` / `reopen` **任意成员**可操作，而同类管理操作（trip.markEnd/delete/update/removeMember）限定 initiator —— 与 PRD R4 矩阵口径不一致。
- `photo/index.js:217-226` `unlink` 服务端只校验「是成员」，而 `detail` 给出的 `can_unlink` 仅是前端展示 → 服务端与展示逻辑不一致。

---

## 2. P1 — 架构与可维护性

### 2.1 后端：建 `cloudfunctions/common/` 公共模块（一箭双雕）
当前**没有 common 目录**，同一批样板被复制 6–8 份：
- `getDocRaw` ×8（含同样的「把 DB 故障伪装成记录不存在」吞异常 bug）
- `resolveAuth` ×6、`memberOf/isMember` ×6、`getUserMap` ×5、`assertTripNotSettled` ×3、`ok/fail` ×6
- **余额口径 3 份实现**：`trip/index.js:37` `calculateStats`、`trip/index.js:90` `tripStats`、`settle/index.js:72` `computeBalances`，注释自己承认靠人肉同步（`trip:89`「口径与 settle 完全一致」）。

**建议**：抽 `common/{auth,base-db,balance,split,money}.js`，做一层 `withAuth({ actions 白名单, tripId 必须 string, requireMember, requireInitiator })` 包装器 —— 同时修掉 §1.4 的越权根因，并让三份余额实现合并为唯一真源。`expense/split.js` 与 `utils/split.js` 保持现有测试交叉断言的双份实现即可（前端预览用），但语义差异（后端 `validateCustomShares` 期望已 normalize 列表，前端内部去重）需在注释里写死。

### 2.2 前端：拆两个 1000+ 行巨型文件 🔴
| 文件 | 问题 |
|---|---|
| `pages/trip/detail.vue`（1555 行） | 混 6 大职责：头部/Tab、计划 Tab、动态 Tab、账单 Tab、计划编辑弹层（105-149 模板 + 678-787 逻辑 + 1443-1542 样式，本身就是独立组件体量，却手写 sheet 不用现成 `tm-sheet`）、照片压缩上传流水线 |
| `pages/bill/add.vue`（1099 行） | 混 4 大职责：新建表单、编辑模式 hydrate、照片上传、自定义分摊「草稿双状态机」（`customValues` 与 `draftCustomValues` 两套并行 map + 8 个函数） |

**建议**：抽 `tm-plan-editor`（改用 tm-sheet）、`trip-bill-tab`、`trip-feed-tab`、`tm-split-editor` 组件 + `usePhotoUpload()` composable，目标两个文件降到 400 行内。

### 2.3 前端：重复代码热点（可一次消除约 15 处）
- **图片「压缩+上传」样板重复 6 处**（chooseMedia → compressImage(80) → fail 兜底原图 → uploadFile）：`trip/detail.vue:565-581`、`bill/add.vue:528-558`、`create.vue:119-143`、`edit.vue:168-199`、`mine.vue:165-193`、`tm-profile-sheet.vue:89-117` → 抽 `usePhotoUpload()`。
- **日期工具 5 份实现**：`cnDate`×3、`pad`×3、`dateInputValue`≈`fmtDate`、`historyTime` 自拼、`mdText` → 收敛进 `utils/date.js`。
- `loadVersion` 竞态守卫重复 7 次 → 抽 `useLoadVersion()`。
- `confirmColor:'#FF6B6B'` 字面量 ×8、`DEFAULT_COVER` ×4、分享 path 拼接 ×3 → 常量化/工具化。
- `bill/detail.vue:160-167` 前端靠「比金额是否相等」**反推**分摊方式 —— 业务规则泄漏到展示层，应让服务端下发 `split_mode`。
- `fenToYuanInput`（money.js）与 `fenToYuanPlain`（util.js）同功能两份；`yuanToFen`（util.js:4-7）是浮点乘法且**已无人调用**，留着会诱导误用，删除。

### 2.4 前端：状态管理形同虚设
- `store/index.js:40` `useUser()` 全项目零引用（死代码）；trip 数据/成员缓存/账单全是页面本地 ref + 三套手写缓存（`tripCache.js` 内存、api.js URL 缓存、storage focus 标记），跨页一致性靠散落的 `removeStorageSync` 手工维护。
- `pages/index/index.vue:209-214` 读 `tm_trips_cache` 做首屏加速，但**全项目没有任何地方写入该 key** —— 永远不命中的死缓存（PRD R16 要求的「先渲染缓存再静默刷新」未真正落地）。
- 刷新策略由 `skipNextLoad` 布尔旗标 + 3 个 storage focus 标记拼凑，建议引入轻量 tripStore（或统一用 `uni.$emit` 事件总线）。

### 2.5 前端：有轮子不用
- 计划弹层手写 sheet（~150 行模板+样式），`tm-sheet` 现成可用。
- 5 个页面各自覆盖全局 `.bottom-bar` → 抽 `tm-bottom-bar`。
- 头像上传编辑在 `mine.vue` 与 `tm-profile-sheet.vue` 是同功能两份实现。
- 头像组（重叠圆+取色+slice(0,4)）两处两种实现。
- `uni_modules` 全量引入几十个未用组件撑包体（PRD R16 要求主包 ≤2MB）。

---

## 3. P2 — 错误处理、性能与体验

### 3.1 `callFun` 吞掉一切错误 → 全局空态/白屏 🔴
- `utils/api.js:13-53` 把网络失败/业务错/超时统一吞成 `null` + toast，调用方**无法区分「接口失败」与「无数据」**。
- 后果实例：
  - `pages/bill/detail.vue:38-103`：加载失败 → skeleton/bill/无 三分支全不命中 → **整页纯白**，无提示无重试；
  - `pages/index/index.vue:102-113`：网络失败也显示「还没有旅行」，误导用户；
  - `pages/bill/add.vue:292-304`：编辑态加载失败后 `if (!d) return`，用户继续保存会提交**空 payload 的 update**。
- **建议**：`callFun` 返回 `{ok, data, error}`（或抛出可捕获错误），页面区分「空态 / 错误态+重试」；参考 `settle.vue:38-42` 已有的正确模式。

### 3.2 性能
| 问题 | 位置 | 建议 |
|---|---|---|
| **timeline N+1 查询**：30 条账单各调一次 `getUserMap` + 各查一次照片，最坏 **90+ 次 DB 查询**，逼近 5s 单请求超时 | `timeline/index.js:81-161` | 聚合全部 openid 一次 `getUserMap`、照片按 `bill_id in(...)` 一次查，压到 4~5 次 |
| 每次 onShow 全量重拉 trip detail + expense list + timeline 三个云函数 | `trip/detail.vue:508-529` | 按 Tab 懒加载 + 写操作后定向失效 |
| `trip.list` 一次拉用户所有团的全部账单+shares 内存逐团统计，O(团数×账单数) | `trip/index.js:216-234` | 冗余统计字段或聚合表 |
| 账单/动态列表**无分页**（onReachBottom 零引用，uni-load-more 引入了没用），文案却写「向上滑动查看全部」 | `trip/detail.vue:170-297` | 补分页（R16 要求） |
| 缩略图直接用原图 tempFileURL，未加云存储图片处理参数，无 lazy-load | `trip/detail.vue:174,190` 等 | 缩放参数 + `lazy-load` |
| shares 逐条 `add`（N 次往返） | `expense/index.js:212-219,414-421` | 批量写入 |
| 首页每次 onShow（含 tabbar 切换）全量重拉+重解析全部封面 URL | `index.vue:207-216` | 缓存先行（落地 R16） |

### 3.3 功能 bug（用户可见）
- **封面渲染失败**：`join.vue:7`、`summary.vue:28`、`photo/detail.vue` 的 `trip.cover` 直接绑 `<image>`，**漏走 `resolveFileURL`**（其他页都解析了）→ 云 fileID 大概率渲染失败。
- `bill/add.vue:541,545` 云存储路径 `Date.now()+'.jpg'`：多选照片**同毫秒文件名碰撞覆盖**（`trip/detail.vue:567` 用了 random 后缀，add.vue 没有）。
- `mine.vue:209-216`：「历史旅行」「待结算提醒」「默认记账设置」「使用帮助」菜单**三项都只是 switchTab 回首页**，PRD §5 的「我的」页功能是占位未完成。
- 首页空态卡写死 `activeSeg === 'active'`：切「已结束」无数据时**纯空白**无提示。
- `settle.vue:300-305` 分享 path 指向首页而非行程详情，好友点开无上下文。
- 照片删除同步动态页有 **storage + 事件双通道重复**做同一件事（`photo/detail.vue:96,99` ↔ `trip/detail.vue:367-374,509-513`）。

### 3.4 可观测性与工程化
- **全后端 0 处 `console.*`**：零日志零埋点，线上无法排障（R19 要求依赖云函数日志监控，当前无从谈起）。
- catch 统一 `fail('服务错误：' + e.message)`：**DB 内部错误原文返回客户端**（信息泄露）。建议服务端 `console.error` 记录 action/uid/tripId/stack，客户端只给稳定错误码（参数错/未登录/非成员/业务冲突/系统错分层）。
- `getDocRaw` ×8 的 `catch { data: null }` 把读故障伪装成「记录不存在」→ 用户可能误判数据丢失并触发重删/重传。
- 云存储**无任何孤儿文件清理/对账机制**：上传成功但 `photo.add` 失败、`trip.delete` 的 `fileList.slice(0,50)` 明确不清理超 50 的文件。
- Schema 全部无 `required`、属性无 `bsonType`。
- 微信特有 API（`provider:'weixin'`、`open-type="chooseAvatar"`、`chooseMedia`、`type="nickname"`）在支付宝/H5 端会断 —— 按 PRD R1 本项目只面向微信小程序，若维持该定位建议明确放弃多端宣传；否则需加平台降级。

---

## 4. 值得扩展的功能点

### 4.1 先补 PRD 承诺但未落地的（性价比最高）
| 功能 | PRD 依据 | 现状 |
|---|---|---|
| 「我的」页：待结算提醒 / 默认记账设置 / 使用帮助 | §5、§6 页面13 前置菜单 | 全部占位，跳同一首页（`mine.vue:209-216`） |
| 旅行列表本地缓存先行渲染 + 静默刷新 | R16 | 读了一个从未被写入的 key（死代码） |
| 滚动分页（时间线/账单） | R16 | 未实现 |
| 网络失败 → 重试按钮；并发冲突 → 提示刷新 | R17 | 统一 toast，无重试 |
| 小程序码扫码加入（scene=tripId 短码映射） | R3 | 未实现（目前只有分享链接+手动邀请码） |
| 账单备注等内容安全检测（msgSecCheck） | R18 | 未实现（提审合规风险） |
| 隐私政策/用户协议 + 相册用途声明 | R18 | 未见 |
| 「上传即表示已获得合影人同意」提示 | R18 | 未见 |
| 旅行总结卡「保存图片」 | §6 页面12 | 需确认 `canvas` 绘图分享海报是否完整 |
| 结清后自动引导「查看旅行总结」闭环 | §6 页面9、§7 | 结算完成后的回忆闭环体验可加强 |

### 4.2 低垂果实（小成本、高感知）
1. **分类智能推荐**：`utils/util.js:141` 已有 `guessCategory` 但记账页没用 —— 输入名称时自动预选分类，强化「10 秒记一笔」（R7）。
2. **首页下拉刷新**：目前仅 trip/detail 开启（`pages.json:2-78`），列表页补上。
3. **编辑账单骨架屏**：新建/编辑共用空表单直接弹出，与其他页骨架屏标准不一致。
4. **账单筛选 Chips 的持久化** +「我的筛选」记忆。
5. **删除照片二次确认**（当前 `@click` 直接 splice，误触即丢）。
6. **行程内搜索**：账单/计划关键词搜索（数据量上来后刚需）。
7. **记账快捷入口**：行程详情外的全局「快速记一笔」（从微信下拉最近使用直达）。

### 4.3 中期功能扩展（守住产品边界：不做社交/内容社区/支付）
1. **预算与花费预警**：行程设总预算/分类预算，接近时动态流置顶提醒 —— 与「省心记账」定位强相关。
2. **外币/多币种的轻量支持**：出境游高频，MVP 明确不做（§10），但可作为后续版本核心卖点（记账时选币种 + 汇率快照，结算仍按人民币）。
3. **账单导出**：行程账单/结算清单导出为图片长图或 CSV，发微信群对账 —— 复用总结卡的 canvas 管线。
4. **AA 记账的「复用模板」**：常去的餐厅/景点分类、常用备注词、固定同行组合（家庭/同事团）一键建团。
5. **照片时间线增强**：当前照片仅凭证用途（R11 一对一账单）；可扩展「按天聚合的相册墙 + 拍摄时间归入行程日历」，强化「回忆感」定位（仍是私人照片，不涉社区）。
6. **行程提醒**：出发倒计时、当天计划 push（订阅消息）、结算未清的定期温和提醒（对应「甩手掌柜」用户画像）。
7. **结算体验升级**：
   - 单笔转账「复制金额/复制留言」按钮；
   - 转账清单分享为图片（微信转账不便贴文本时）；
   - 结算后自动生成「回忆时间线」聚合页（总花费/人均/照片精选/足迹城市），承接 §6 页面12 并往 App 级体验拉。
8. **足迹页扩展**：目前是年/月柱状图 + 旅行列表（`mine/travel.vue`）；可加「城市点亮地图」（纯 view 或轻量 canvas，不引地图 SDK 以控包体）—— 与「旅行回忆」调性契合。
9. **H5 端 Web 分享版**：支付宝/H5 若作为目标，需要登录降级（如授权临时身份）+ 分享页 H5 化；当前多端是断的（§3.4），做之前先决条件是平台适配层。
10. **工程侧扩展（给团队）**：云函数公共模块（§2.1）、E2E 冒烟（现有测试只覆盖 money/split）、云函数 CI 部署脚本、uniCloud 云函数超时/并发监控告警。

### 4.4 明确不建议做的（产品边界）
- 真实支付/转账分账、社交动态/评论点赞/内容广场、攻略社区 —— PRD §1/§10/§12 明确排除，涉及类目资质与审核风险（R18 建议类目「工具>记账」）。扩展功能时守住「私人结伴记账工具」这条线。

---

## 5. 建议的行动路线图

| 阶段 | 动作 | 目标 |
|---|---|---|
| **止血（1 天）** | 下线 mock；join/detail 邀请码收口；fileID 归属校验；trip_id 类型守卫；修 3 处封面 resolveFileURL；settle/tripStats 显式 limit | 堵住删库/越权/算错钱 |
| **第 1 周** | `cloudfunctions/common/` + `withAuth`；补唯一索引；expense/trip.delete 上事务；Σbalance===0 断言；`callFun` 错误契约 + bill/detail 错误态 | 资金一致性 + 错误可见 |
| **第 2 周** | 拆 detail.vue / bill/add.vue；抽 usePhotoUpload / useLoadVersion / utils/date.js；timeline N+1 优化；落地首页缓存 + 分页 | 可维护性 + 性能 |
| **第 3 周起** | 「我的」页三个占位功能；下拉刷新/重试；分类推荐；总结卡保存图片；隐私合规材料 | 体验与合规，冲提审 |
| **迭代期** | 预算、账单导出、订阅消息提醒、足迹地图、结算图片分享 | 产品扩展 |

---

## 6. 附：问题严重度速查

| 级别 | 数量 | 代表问题 |
|---|---|---|
| 🔴 高 | ~15 | mock 邀权删库、join 无码、fileID 越权删文件、无事务/无唯一索引、100 条截断算错结算、timeline N+1、callFun 吞错白屏、封面渲染 bug |
| 🟡 中 | ~30 | trip_id 类型、权限口径不一、巨型文件、3 份余额实现、死缓存、onShow 全量重拉、无分页、schema 无索引/必填 |
| 🟢 低 | ~20 | 硬编码颜色、魔法延时、死代码（yuanToFen/useUser）、console.log 残留、未用样式类、getSystemInfoSync 过时 API |

> 本文档由对全部 15 个页面、10 个组件、8 个云函数、8 个 Schema 及 `TripMate_PD_Design.md` 的逐行走查生成；高危项（§1.1–1.6）均已对照源码核实。行号基于 2026-10-27 的工作区代码。
