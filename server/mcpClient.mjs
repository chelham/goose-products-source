import { ReadQueue } from './readQueue.mjs';
// Strict read-only Lingxing OpenMCP client
const READ_ONLY_TOOL_ALLOWLIST = new Set([
  'ad_auth_shops',
  'amazon_sc_seller_list',
  'ad_campaign_report',
  'ad_campaign_group_report',
  'ad_campaign_keyword_report',
  'ad_campaign_product_report',
  'ad_campaign_search_term_report',
  'query_product_performance_asin_lists',
  'query_order_profit_list',
  'get_profit_report_msku',
  'query_fba_valid_list',
  'get_fba_shipment_list',
  'erp_listing',
  'products_list',
  'analytics_show_product_list',
  'inventory_detail_list',
  'purchase_order_page_list',
  'purchase_order_detail',
  'logistics_tracking_dashboard_status_total',
  'logistics_tracking_dashboard_list',
  'logistics_tracking_record_detail',
  'amazon_sales_order_list',
]);

let rpcSeq = 1;

export class LingxingMcpClient {
  constructor({ url, apiKey, timeoutMs = 45000 } = {}) {
    this.url = url || process.env.LINGXING_MCP_URL || 'https://openmcp.lingxing.com/mcp-servers/lingxing-mcp';
    this.apiKey = apiKey || process.env.LINGXING_MCP_KEY || '';
    this.timeoutMs = timeoutMs;
    this.generation = 0;
    this.reads = new ReadQueue();
  }

  configure(url,apiKey) {
    if (this.url===url && this.apiKey===apiKey) return;
    this.url=url;
    this.apiKey=apiKey;
    this.generation++;
  }

  isConfigured() {
    return Boolean(this.url && this.apiKey && this.apiKey !== 'your_lingxing_mcp_key_here');
  }

  async callRpc(method, params = {}) {
    if (!this.isConfigured()) {
      throw new Error('LINGXING_MCP_KEY is not configured in .env');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'X-Mcp-Key': this.apiKey,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: rpcSeq++,
          method,
          params,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Lingxing MCP HTTP ${res.status}: ${await res.text().catch(() => '')}`);
      }
      const json = await res.json();
      if (json.error) {
        throw new Error(`Lingxing MCP RPC error: ${json.error.message || JSON.stringify(json.error)}`);
      }
      return json.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async callTool(name, args = {}) {
    const result = await this.callRpc('tools/call', { name, arguments: args });
    const content = result?.content;
    if (Array.isArray(content) && content[0]?.type === 'text') {
      const txt = content[0].text;
      try {
        return JSON.parse(txt);
      } catch {
        return txt;
      }
    }
    return result;
  }

  async action(toolId, params = {}) {
    if (!READ_ONLY_TOOL_ALLOWLIST.has(toolId)) {
      throw new Error(`Blocked non-allowlisted or write MCP tool: ${toolId}`);
    }
    const generation=this.generation;
    const key=JSON.stringify([generation,toolId,params]);
    return this.reads.run(key,()=>this.#read(toolId,params,generation));
  }

  async #read(toolId,params,generation) {
    const retryDelays = [900, 2000, 3500];
    let lastErr = null;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        if (generation!==this.generation) throw Error('领星配置已变化');
        const resp = await this.callTool('action', { toolId, params });
        if (generation!==this.generation) throw Error('领星配置已变化');
        if (resp && typeof resp === 'object' && resp.success === false) {
          throw new Error(`Lingxing action ${toolId} failed: ${resp.msg || JSON.stringify(resp)}`);
        }
        // Unwrap nested Lingxing { code: 1, data: { code: 1, data: ... } }
        if (
          resp?.data &&
          typeof resp.data === 'object' &&
          'data' in resp.data &&
          ('success' in resp.data || 'code' in resp.data || 'traceId' in resp.data)
        ) {
          if (resp.data.success === false) {
            throw new Error(`Lingxing ${toolId} inner error: ${resp.data.msg || JSON.stringify(resp.data)}`);
          }
          return resp.data.data;
        }
        return resp?.data ?? resp;
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message || err);
        const isTransient = /内部错误|系统繁忙|服务异常|超时|timeout|abort|HTTP 5\d\d|HTTP 429|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(msg);
        if (!isTransient || attempt >= retryDelays.length) throw err;
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
      }
    }
    throw lastErr;
  }

  async getAuthShops() {
    const data = await this.action('ad_auth_shops', {});
    return Array.isArray(data) ? data : (data?.list || data?.data || []);
  }
}
