# GooseOps 前端维护索引

6.4.2 沿用按业务拆分的经典脚本，部分页面首次打开时加载。运行方式仍为 Node.js 20+ 和 `npm start`，无需构建。沿用原有一键更新入口。

[给 Antigravity 的维护交接](#handoff) · [备份、恢复与更新](RECOVERY.md)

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

<a id="handoff"></a>

## 给 Antigravity 的维护交接

截至 6.4.2（7762e11）。项目面向季节性门廊鹅服运营，领星提供原始报表，工作台负责把多店铺数据整理成可操作的库存、广告和利润信息。运营人员自己填写的跟进记录尤其需要保护，重新拉取领星无法补回这些记录。

### 建议先读的改动

| 版本与提交 | 解决的问题 | 后续修改时如何验证 |
| --- | --- | --- |
| 6.1.0 `01dd040`、6.1.1 `b54ad81` | 保存等待服务端确认。多窗口修改不同记录可合并，同一记录冲突时保留草稿，允许查看差异。关键报表失败时保留上次可用缓存。 | 看 `public/ops-save.js`、`server/opsStore.mjs` 和 `test/reliability.test.mjs`。用两页分别测试同一条和不同条记录。区分“成功返回零销量”和“请求失败”，避免沿用旧销量或清空整店。 |
| 6.1.2 `3d293ab`、6.1.3 `58beed2` | 一键更新先验证候选代码，启动检查失败时尝试回退。系统管理集中展示同步、备份和手机连接状态。 | 看 `server/updater.mjs` 和 [恢复手册](RECOVERY.md)。分别覆盖 Git 与 ZIP 安装。保留 Windows 入口、本机配置和业务数据。手机隧道需验证登录页后再显示地址。 |
| 6.2.0 `72eadd3`、6.3.5 `d545100` | 前端按业务模块拆分，低频页面按需加载。后端分离模型构建、数值计算、读取调度和缓存管理。候选更新先跑测试。 | 从上方索引定位模块。新增页面检查首次直达、连续切换、加载失败重试。相同请求可以合并，店铺、日期、币种、连接配置和同步轮次必须分清。 |
| 6.4.0 `3184ce5`、6.4.1 `24c04f6`、6.4.2 `7762e11` | 优化搜索、同步进度、宽表定位、状态颜色、抽屉和键盘焦点。普通导出不再占用风险色。 | 业务页样式限在 `#app.ops-view`。保留首页与单品决策台原布局。检查宽表横滚、弹窗叠加、Esc 逐层关闭、触屏和减少动态效果设置。 |

### 量化结果与复测方法

- 6.1.0 到 6.4.2，`public/index.html` 从 10,598 行拆到 213 行。业务代码移入独立文件，收益是缩小修改范围和方便查找，不能用入口行数推断项目总代码量。
- 6.2.0 到 6.4.2，首屏 defer 脚本由 20 个降至 13 个，逐文件 gzip 后合计从 225,966 字节降至 101,418 字节，减少 55.1%。按 `test/performance.test.mjs` 中的首屏统计方法比较两版。该数字只反映脚本传输量，实际加载时间还受网络、接口与浏览器渲染影响。
- 同两版对照，固定时间，用测试中的四店模拟输入分别调用 `getV4Bundle`，统计模拟客户端 `action` 调用，77 次降至 70 次。去掉 `serverVersion` 和 `syncMeta` 后，两版业务结果逐字节一致。该样本不能代表所有真实店铺，也不能证明旧公式正确。
- 6.4.2 本次运行 `npm test`，97 项通过。另用相同样本对照 6.4.1 与 6.4.2 的 13 页内容，生成的页面主体 HTML 一致。页面样式和浏览器行为仍需真机验收。

### 建议沿用的交付步骤

1. 先记录问题、输入和预期结果。涉及公式时写明站点、店铺、时间窗、币种、分母为零和数据缺失时的处理。
2. 先用脱敏样本复现，再改对应模块。重构前后对比同一份输入的业务输出。发现差异时列出受影响的 SKU 和计算步骤，把公式变更单独提交。
3. 运行 `npm test`。涉及更新流程时再运行 `node server/updater.mjs --dry-run`，确认检查的是预期候选版本。用隔离环境测试断网、保存冲突、更新失败和重启恢复。不要用生产数据演练故障。
4. 发布说明分开写清仓库提交、自动测试、真实浏览器验收和实际部署状态。保留手填 MCP、一键更新和现有权限。不要提交本机配置、密钥、运营记录或备份。

### 仍待处理

- 手机访问目前使用临时隧道，进程停止后原链接失效。固定地址尚未实施。切换网址前先处理旧网址未保存的草稿。
- 本机备份与原文件可能在同一块硬盘上。仍需单独考虑异盘备份和恢复演练。
- UI 暂停。下一阶段建议先审计库存与在途去重、50 天跨年推演、广告零销售时 0 与 999 的含义、利润费用是否重复扣除、多店同款合并和节日销售窗口。上述是核查项，未确认存在计算错误。先给出样本、差异和影响，再由负责人确认业务口径。
