# GooseOps 前端维护索引

6.3.5 沿用按业务拆分的经典脚本，部分页面首次打开时加载。运行方式仍为 Node.js 20+ 和 `npm start`，无需构建。沿用原有一键更新入口。

## 在哪里改

`public/index.html` 放页面骨架、弹窗容器、样式和脚本加载顺序。下表是 `public/workbench/` 下的文件。

| 需求 | 文件 | 入口 |
| --- | --- | --- |
| 全局状态、站点合并、筛选、通用指标 | core.js | S、getData、computeSignals |
| 按需加载、重复请求合并与失败重试 | page-loader.js | workbenchPages.ready |
| 页面和菜单分发、全局重绘 | navigation.js | renderSide、renderHubTabs、render |
| 今日工作台、单品决策台 | today.js | rToday、rSkuDesk |
| 待办与复盘列表 | daily.js | rDaily |
| 广告总览、否词、批量导出与广告快照 | ads-tools.js | renderAdsViz、exportSpBulkCsv、recordAdSnap |
| 广告面板 | ads.js | rAds |
| 控速与货件 | pacing.js | rPacing |
| 库存、采购看板、物流抽屉 | inventory.js | rInventory、rPoDrawer |
| 上新与图片进度 | listing.js | rListing |
| 利润异常与 FBM 利润明细 | profit-anomaly.js | rAnomaly、rFbmProfit |
| 新品评分和利润列表 | profit.js | rProfit |
| 备货预测、新品早期反应 | forecast.js | buildForecastModel、evaluateEarlyReaction |
| 新品定价和运费 | pricing.js | rPricing、calcRowPricing |
| FBM 售后与邮件模板 | fbm.js | rFbmAnomaly、rFbmMailDrawer |
| 年度目标和季节推演 | goals.js | rGoals、buildGoalSeasonForecast |
| 跨页操作、复盘编辑、搜索和手机访问 | actions.js | goTab、updTaskRev、renderGSearch、openMobileModal |
| 领星同步、缓存与启动 | sync.js | loadLive、pollSyncStatus、applyBundlePayload |
| 基础样式 | base.css | 导航、表格、抽屉和响应式布局 |

外层样式与动画仍在 `public/goose-ui.css` 和 `public/goose-ui.js`。记录合并与暂存由 `public/ops-save.js` 处理，系统管理使用 `public/system-panel.js` 和同名 CSS。

## 修改后如何验证

- 页面使用按顺序执行的经典 defer 脚本，仍共享 S、DATA 和全局函数。HTML 内的 onclick 依赖这些函数，单独改成 type="module" 会导致按钮找不到处理函数。
- 首页必需的脚本在 sync.js 前注册。广告、控速、上新、利润异常、预测、FBM 售后和目标在 index.html 的 pageAssets 模板中登记。data-page 对应 S.tab，data-entry 对应全局入口。被多个页面直接调用的函数放在首屏公共脚本，避免在文件顶层请求数据或启动定时器。加入导航时一并检查 navigation.js 的菜单、标题与 render 分支。样式按 base.css、goose-ui.css、system-panel.css 的顺序加载。
- 在仓库根目录运行 `npm test`。前端测试以模拟数据覆盖美站、加站和合并站的 13 个页面。修改筛选或计算口径时补充对应的非空数据和边界值用例。
- 运行 `npm start` 后在浏览器检查变更页面的真实交互、窄屏和刷新。自动化测试使用简化 DOM，无法代替浏览器视觉验收。

## 服务端维护与检查

- server/dataService.mjs 负责读取、分批处理、缓存校验和发布。server/workbenchModel.mjs 用同一轮输入构造两站商品、广告、库存台账和定价目录。优先在模型层处理聚合，避免在其中发起网络请求。
- server/readQueue.mjs 按客户端限制并发，默认同时 4 个读取、最多 64 个排队。相同配置、工具和参数的进行中请求共享一次读取。订单利润和 FBA 库存允许单轮内复用，按原来的店铺范围和币种分别处理。不要跨轮保留报表。
- server/metrics.mjs 统一数字转换、舍入、占比和广告成本计算。有花费但无销售时原本标记 999 的场景保留该标记，原本按 0 展示的视图仍按 0 展示。修改指标时同时核对 gooseEngine、opsEngine 和两站输出。
- server/assetCache.mjs 限制静态压缩缓存为 64 项、4 MiB，超过上限时按最近使用时间淘汰。工作台 JSON 仅长期保留最新一份压缩响应。上述上限不代表 Node 进程总内存上限。
- 运行 npm test 检查业务、同步和前端。测试在临时目录和模拟 DOM 中执行。首屏脚本体积统计使用 gzip 级别 6，不包含接口、图片和浏览器布局耗时。真实设备的启动、切页、搜索和连续运行表现需另外观测。
