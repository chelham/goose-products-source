# GooseOps · 季节性门廊鹅服美加双站运营提效工作台

对接 **领星 OpenMCP（严格只读白名单）** 的门廊鹅服（Porch Goose Outfits）专属实时运营工作台，支持 **美国站（US · USD）+ 加拿大站（CA · CAD）+ 美加合并汇总**，零外部 CDN 依赖，本机开箱即用。

## 核心功能

1. **美加双站无缝切换 (`Giga-US` / `Giga-CA` / `美加合并`)**
   - 自动拉取双站产品表现、FBA 库存、**领星订单利润报表 (`query_order_profit_list`)**、广告商品/广告组报表与搜索词报表。
   - 所有利润与毛利率均以 **订单利润口径** 为准（告别新品结算利润未结失真），并自动带入真实单件采购成本与头程物流成本。
2. **广告优化中心（清晰分级视图）**
   - **按 ASIN 看各个广告组 & 一键诊断**：每个 ASIN 下全部 SP/SB 广告组明细、超出预算标红、对照单品盈亏线 ACoS 给出逐组一目了然的优化建议（止血降价 / 加预算放量 / 否跨季无关词 / 提精准好词）。
   - **按产品类型集合 · 统一投词 / 否词**：按春季、情人节、ST.P、复活节、圣诞节、冬季等季节类型聚合全部 ASIN，置顶拦截**跨季节完全不相关词**（如春季款跑出 `winter` / `christmas`），并提供前置词组否定词根库与同品类可复用优质投词池。
   - **N-gram 词根聚合 & 全量搜索词**：支持一键复制与导出 Amazon 批量 CSV。
3. **新品分级与返单（严格只看新品 + 详情主图）**
   - 专注近 30/60/90/120 天新品（默认排除 >150 评老品翻新），按转化率 CVR × 订单毛利率四象限分级。
   - 点击新品即可在抽屉查看**高清实拍主图**（支持点击放大）与**海运 vs 空运返单利润 & 剩余旺季封顶模拟器**。
4. **全年季节运营日历**：自动追踪 14 个节日/季节窗口的备货期、旺季、截单区与清仓期。

## 本机运行指南（无需安装第三方 npm 依赖，Node.js 18+ 即可）

### 1. 克隆项目
```bash
git clone https://github.com/chelham/goose-products-source.git
cd goose-products-source
```

### 2. 配置领星只读 MCP 密钥
- **Mac / Linux**：
  ```bash
  cp .env.example .env
  ```
- **Windows (PowerShell / CMD)**：
  ```powershell
  copy .env.example .env
  ```
打开 `.env`，填入你的 `LINGXING_MCP_KEY` 并保存。

### 3. 启动并在本机浏览器打开
```bash
npm start
```
终端显示 `GooseOps Workbench server running at http://localhost:3456` 后，在本机浏览器打开：
`http://localhost:3456`

> **安全说明**：`.env`、本地缓存 (`data/cache.json`) 与本地配置均已加入 `.gitignore`，不会提交到 GitHub；服务端 `server/mcpClient.mjs` 内置严格只读工具白名单，绝不会触发任何写操作。
