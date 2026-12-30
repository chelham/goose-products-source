import { writeStore } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';

const STORE_PATH = path.join(ROOT_DIR, 'data', 'fbm-anomalies.json');

// Lingxing logistics tracking dashboard statuses we track for FBM after-sales
export const FBM_TRACK_STATUSES = [
  { code: 7, name: '物流异常' },
  { code: 6, name: '投递失败' },
  { code: 4, name: '到达待取' },
];

export const FBM_HANDLE_STATUSES = [
  { id: 'pending', label: '待处理', tag: 'tag-dg' },
  { id: 'contacted', label: '已发邮件', tag: 'tag-in' },
  { id: 'watching', label: '观察中', tag: 'tag-wn' },
  { id: 'reshipped', label: '已补发', tag: 'tag-ac' },
  { id: 'refunded', label: '已退款', tag: 'tag-n' },
  { id: 'resolved', label: '已完结', tag: 'tag-ok' },
];

export const FBM_SCENARIO_META = {
  no_access: {
    id: 'no_access',
    label: '门禁受限 / 无法进入投递',
    shortLabel: '门禁受限',
    urgency: 'high',
    needsAction: true,
    tag: 'tag-dg',
    actionHint: '温和提醒买家快递无法进入投递点，附上单号与尾程联系方式方便约重派或留门禁码',
  },
  delivery_failed_retry: {
    id: 'delivery_failed_retry',
    label: '投递失败 / 待重派或核实',
    shortLabel: '投递失败',
    urgency: 'high',
    needsAction: true,
    tag: 'tag-dg',
    actionHint: '告知投递未成功，提供尾程联系方式并请买家确认地址，必要时协助联系或安排补发',
  },
  disposed_or_invalid_address: {
    id: 'disposed_or_invalid_address',
    label: '地址无效 / 包裹销毁或无法投递',
    shortLabel: '地址无效/销毁',
    urgency: 'high',
    needsAction: true,
    tag: 'tag-dg',
    actionHint: '主动致歉并请买家核对收件地址，直接提供免费补发或全额退款二选一，避免差评/A-Z',
  },
  returned_to_sender: {
    id: 'returned_to_sender',
    label: '包裹已退回发件人 / 海外仓',
    shortLabel: '已退回发件人',
    urgency: 'high',
    needsAction: true,
    tag: 'tag-dg',
    actionHint: '温和同步包裹已被快递退回，请买家告知更希望确认地址后补发还是直接退款',
  },
  awaiting_pickup: {
    id: 'awaiting_pickup',
    label: '已到邮局 / 自提点待取',
    shortLabel: '到达待自提',
    urgency: 'medium',
    needsAction: true,
    tag: 'tag-wn',
    actionHint: '贴心提醒包裹已到附近邮局/自提点（防超期退件），附上单号与地点信息',
  },
  transit_delay_stalled: {
    id: 'transit_delay_stalled',
    label: '尾程延误 / 派送超时滞留',
    shortLabel: '延误/滞留',
    urgency: 'medium',
    needsAction: true,
    tag: 'tag-wn',
    actionHint: '发一封简短安抚邮件告知正在跟进尾程延误，稳住情绪，若几天内仍未到再补发/退款',
  },
  out_for_delivery: {
    id: 'out_for_delivery',
    label: '尾程派送中（暂无需打扰）',
    shortLabel: '派送中·观察',
    urgency: 'low',
    needsAction: false,
    tag: 'tag-in',
    actionHint: '领星归类在“到达待取”，但实际轨迹显示正在正常派送中，暂无需发邮件，次日未签收再处理',
  },
  delivered_after_exception: {
    id: 'delivered_after_exception',
    label: '异常后已补投签收（已妥投）',
    shortLabel: '异常后已妥投',
    urgency: 'info',
    needsAction: false,
    tag: 'tag-ok',
    actionHint: '轨迹显示虽曾出现退回站点异常，但后续已成功妥投，核实无客诉即可直接标为已完结',
  },
};

// Concise, warm, reassuring Amazon Buyer-Seller Messaging templates (short & gentle tone)
export const FBM_EMAIL_TEMPLATES = {
  no_access: {
    id: 'no_access',
    name: '门禁受限 / 无法进入投递',
    cnSummary: '语气缓和告知快递未能进入投递点，给出单号和尾程联系方式方便留门禁码/约重派，并表示随时可协助。',
    subject: 'Quick delivery update for your order {{orderId}}',
    body: `{{greeting}}

Just a quick note regarding your order #{{orderId}}. The carrier noted they had trouble accessing the delivery location on the recent attempt (Tracking: {{trackingNo}}).

If convenient, you may reach out to {{carrierContact}} to share any gate/access instructions or arrange a redelivery. You are also very welcome to reply here with any delivery notes, and we will gladly follow up for you.

Thank you for your patience!

Warm regards,
Customer Support`,
  },
  delivery_failed_retry: {
    id: 'delivery_failed_retry',
    name: '投递失败 / 待重派或核实',
    cnSummary: '简短告知本次投递未能完成，附上单号与尾程客服，请买家顺便确认收件地址，说明需要帮忙随时回复。',
    subject: 'Delivery update for your Amazon order {{orderId}}',
    body: `{{greeting}}

We noticed a delivery attempt for your order #{{orderId}} could not be completed (Tracking: {{trackingNo}}).

Could you please double-check that the shipping address on the order is accurate? You may also contact {{carrierContact}} directly for the quickest redelivery update, or simply reply to us here and we will be happy to assist or arrange another solution for you.

Thank you so much for your understanding!

Warm regards,
Customer Support`,
  },
  awaiting_pickup: {
    id: 'awaiting_pickup',
    name: '已到邮局 / 自提点待取',
    cnSummary: '温柔提醒包裹已到达附近自提点/邮局并留了通知单，避免超期被退回，不催促不生硬。',
    subject: 'Friendly reminder: your package is ready for pickup ({{orderId}})',
    body: `{{greeting}}

Just a friendly heads-up that your order #{{orderId}} has arrived and is waiting for pickup{{locationPhrase}} (Tracking: {{trackingNo}}).

Please feel free to collect it at your convenience before the local post office returns it to sender. If you need any help locating the pickup point or have any trouble with it, just reply here and we will gladly look into it for you.

Thank you and have a wonderful day!

Warm regards,
Customer Support`,
  },
  disposed_or_invalid_address: {
    id: 'disposed_or_invalid_address',
    name: '地址无效 / 包裹无法投递或已销毁',
    cnSummary: '诚恳致歉但不啰嗦，直接给买家“核实地址后免费补发”或“全额退款”两个省心选项，降低差评和 A-Z 风险。',
    subject: 'Regarding delivery of your order {{orderId}} – we are here to help',
    body: `{{greeting}}

We are so sorry for the inconvenience—the carrier informed us that your package for order #{{orderId}} (Tracking: {{trackingNo}}) could not be delivered due to an address issue.

We would love to make this right for you right away. Please let us know whether you prefer a full refund or a free replacement (if replacement, kindly confirm your preferred shipping address).

Thank you for your patience, and we look forward to helping you!

Warm regards,
Customer Support`,
  },
  returned_to_sender: {
    id: 'returned_to_sender',
    name: '包裹已退回发件人 / 海外仓',
    cnSummary: '温和同步包裹被快递退回的情况，直接询问买家倾向确认地址补发还是全额退款。',
    subject: 'Update on your order {{orderId}} – package returned by carrier',
    body: `{{greeting}}

We noticed from tracking ({{trackingNo}}) that your package for order #{{orderId}} was unexpectedly returned by the carrier. We sincerely apologize for the wait.

Please let us know if you would like us to issue a full refund or send out a replacement—if you prefer a replacement, just confirm your shipping address and we will take care of it promptly.

Thank you for your understanding!

Warm regards,
Customer Support`,
  },
  transit_delay_stalled: {
    id: 'transit_delay_stalled',
    name: '尾程延误 / 派送超时滞留',
    cnSummary: '简短安抚邮件：主动说明看到快递略有延迟并正在盯进，承诺若几天内没到会妥善处理，先稳住买家情绪。',
    subject: 'Quick check-in on your order {{orderId}}',
    body: `{{greeting}}

We noticed your order #{{orderId}} (Tracking: {{trackingNo}}) is experiencing a brief delay in final delivery, and we wanted to let you know we are keeping a close eye on it.

It should continue moving shortly, and we truly appreciate your patience. If it does not arrive within the next few days, please just reply here and we will gladly take care of a replacement or refund for you right away.

Warm regards,
Customer Support`,
  },
  general_check: {
    id: 'general_check',
    name: '通用温和关切（已签收确认 / 派送跟进）',
    cnSummary: '极简温和的通用跟进模板，适合派送观察或确认买家是否顺利收到包裹。',
    subject: 'Checking in on your Amazon order {{orderId}}',
    body: `{{greeting}}

Just checking in on your order #{{orderId}} (Tracking: {{trackingNo}}) to make sure everything is going smoothly with the delivery.

If you have any questions or haven't received the package as expected, please feel free to reply here anytime—we are always happy to help.

Warm regards,
Customer Support`,
  },
};

function defaultStore() {
  return {
    version: 1,
    lastSyncAt: null,
    lastSyncError: null,
    statusTotals: {},
    lastSyncSummary: {
      fetched: 0,
      activeCount: 0,
      needsActionCount: 0,
      archivedCount: 0,
      byStatus: { 7: 0, 6: 0, 4: 0 },
    },
    records: {},
  };
}

export function loadFbmAnomalies() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8'));
      if (parsed && typeof parsed === 'object' && parsed.records) {
        return { ...defaultStore(), ...parsed };
      }
    }
  } catch {}
  return defaultStore();
}

export function saveFbmAnomalies(store) {
  const dir = path.dirname(STORE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  writeStore(STORE_PATH, store);
}

function unixToDateStr(ts, withTime = false) {
  const n = Number(ts || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (!withTime) return `${y}-${m}-${day}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function extractFirstName(fullName) {
  const raw = String(fullName || '').trim();
  if (!raw) return '';
  // Skip obvious usernames/handles without spaces that look all-lowercase/gibberish or too long
  const parts = raw.split(/\s+/).filter(Boolean);
  const first = parts[0] || '';
  if (!first || first.length < 2 || first.length > 20 || /\d/.test(first)) return '';
  // Capitalize first letter nicely if all lowercase
  if (first === first.toLowerCase()) {
    return first.charAt(0).toUpperCase() + first.slice(1);
  }
  return first;
}

function cleanLocation(loc) {
  const raw = String(loc || '').trim();
  if (!raw || /^[,\s-]+$/.test(raw)) return '';
  return raw
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .replace(/,{2,}/g, ', ')
    .replace(/(\b\d{5})\s+\1\b/g, '$1')
    .trim();
}

function extractCarrierContact(events, lastDesc, fallbackCarrier) {
  const texts = [String(lastDesc || '')];
  for (const e of (events || []).slice(0, 6)) {
    if (e?.description || e?.desc) texts.push(String(e.description || e.desc));
  }
  const combined = texts.join('\n');

  let lastMileCarrier = '';
  const carrierPatterns = [
    [/\bGOFO\b/i, 'GOFO'],
    [/\bSwiftX\b/i, 'SwiftX'],
    [/\bUniUni\b/i, 'UniUni'],
    [/\bCanada\s*Post\b/i, 'Canada Post'],
    [/\bUSPS\b/i, 'USPS'],
    [/\bIntelcom\b/i, 'Intelcom'],
    [/\bDragonfly\b/i, 'Dragonfly'],
    [/\bSpeedX\b/i, 'SpeedX'],
    [/\bPiggyShip\b/i, 'PiggyShip'],
    [/\bOnTrac\b/i, 'OnTrac'],
    [/\bLaserShip\b/i, 'LaserShip'],
    [/\bUPS\b/, 'UPS'],
    [/\bFedEx\b/i, 'FedEx'],
    [/\bDHL\b/, 'DHL'],
  ];
  for (const [re, name] of carrierPatterns) {
    if (re.test(combined)) {
      lastMileCarrier = name;
      break;
    }
  }
  // Heuristic for Canada Post notice card wording
  if (!lastMileCarrier && /NOTICE CARD LEFT INDICATING WHERE AND WHEN TO PICK UP ITEM/i.test(combined)) {
    lastMileCarrier = 'Canada Post';
  }
  // Heuristic for USPS PO Box / Original Sender wording
  if (!lastMileCarrier && /Distribution to PO Box|Delivered,\s*To Original Sender/i.test(combined)) {
    lastMileCarrier = 'USPS';
  }

  let carrierPhone = '';
  const phoneMatch = combined.match(/(\+1[\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{4}|\b1-\d{3}-\d{3}-\d{4}\b)/);
  if (phoneMatch) carrierPhone = phoneMatch[1].trim();

  let carrierEmail = '';
  const emailMatch = combined.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
  if (emailMatch) carrierEmail = emailMatch[1].trim();

  return {
    lastMileCarrier: lastMileCarrier || String(fallbackCarrier || '').trim(),
    carrierPhone,
    carrierEmail,
  };
}

export function classifyFbmScenario({ status, lastDesc, trackDetail, stayedDays }) {
  const events = Array.isArray(trackDetail) ? trackDetail : [];
  const topEvent = events[0] || {};
  const topDesc = String(topEvent.desc || topEvent.description || lastDesc || '').trim();
  const topSub = String(topEvent.sub || topEvent.third_sub_status || '').trim().toUpperCase();
  const recentText = [topDesc, String(lastDesc || ''), ...events.slice(0, 4).map((e) => String(e.desc || e.description || ''))].join(' | ');
  const recentSubs = [topSub, ...events.slice(0, 4).map((e) => String(e.sub || e.third_sub_status || '').toUpperCase())];
  const st = Number(status || 0);
  const stayed = Number(stayedDays || 0);

  // 1. Returned to original sender / shipper (check BEFORE generic "Delivered" because USPS says "Delivered, To Original Sender"!)
  if (
    /returned\s+to\s+(sender|shipper)|to\s+original\s+sender|return\s+to\s+sender|rts\b/i.test(topDesc)
    || topSub === 'ABNORMAL_06'
    || (/returned\s+to\s+(sender|shipper)|to\s+original\s+sender/i.test(String(lastDesc || '')))
  ) {
    return FBM_SCENARIO_META.returned_to_sender;
  }

  // 2. Parcel disposed / destroyed / invalid or insufficient address
  if (
    /parcel\s*disposal|disposed|destroyed|invalid\s*address|insufficient\s*address|undeliverable\s*as\s*addressed|no\s*such\s*number|unknown\s*recipient|incorrect\s*address|wrong\s*address/i.test(recentText)
  ) {
    return FBM_SCENARIO_META.disposed_or_invalid_address;
  }

  // 3. Delivered AFTER earlier exception (false alarm still stuck in Lingxing status=7)
  if (
    (topSub === 'DELIVERED_01' || /^delivered\b/i.test(topDesc))
    && !/original\s+sender|return/i.test(topDesc)
  ) {
    return FBM_SCENARIO_META.delivered_after_exception;
  }

  // 4. No access / gate code / business closed
  if (/no\s*access|gate\s*code|business\s*closed|premises\s*closed|unable\s*to\s*access|receptacle\s*(full|blocked)/i.test(recentText)) {
    return FBM_SCENARIO_META.no_access;
  }

  // 5. Genuine awaiting pickup / held at post office / notice card left
  if (
    topSub === 'WAITING_DELIVERY_03'
    || /notice\s*card\s*left|pick\s*up|pickup|available\s*for\s*pick|held\s*at\s*post\s*office|ready\s*for\s*pick|parcel\s*locker|access\s*point|awaiting\s*collection/i.test(topDesc)
  ) {
    return FBM_SCENARIO_META.awaiting_pickup;
  }

  // 6. Delivery failed / attempted delivery (including recent attempt followed by return to local terminal)
  const top2Text = [topDesc, String(lastDesc || ''), String(events[1]?.desc || events[1]?.description || '')].join(' | ');
  if (
    st === 6
    || topSub.startsWith('DELIVERY_FAILED')
    || recentSubs.some((s) => s.startsWith('DELIVERY_FAILED'))
    || /delivery\s*failed|attempted\s*delivery|delivery\s*attempt|delivery\s*exception|could\s*not\s*be\s*completed|undeliverable/i.test(top2Text)
  ) {
    return FBM_SCENARIO_META.delivery_failed_retry;
  }

  // 7. Out for delivery vs stalled/delayed
  const isOutForDelivery = topSub === 'WAITING_DELIVERY_01'
    || /out\s*for\s*delivery|en\s*route\s*to\s*delivery/i.test(topDesc);
  if (isOutForDelivery) {
    if (stayed >= 2) return FBM_SCENARIO_META.transit_delay_stalled;
    return FBM_SCENARIO_META.out_for_delivery;
  }

  // 8. Explicit transit delay / customs / abnormal / long stay
  if (
    topSub === 'ABNORMAL_08'
    || topSub.startsWith('ABNORMAL_')
    || /delay|exception|customs|hold|held|damaged|lost|missing|unable/i.test(topDesc)
    || (st === 7)
    || (st === 4 && stayed >= 4)
  ) {
    return FBM_SCENARIO_META.transit_delay_stalled;
  }

  // Default for status=4 fresh transit station scan (stayed < 4)
  if (st === 4 && stayed < 4) {
    return FBM_SCENARIO_META.out_for_delivery;
  }

  return FBM_SCENARIO_META.transit_delay_stalled;
}

export function renderEmailForRecord(record, templateId) {
  const tpl = FBM_EMAIL_TEMPLATES[templateId]
    || FBM_EMAIL_TEMPLATES[record?.scenario]
    || FBM_EMAIL_TEMPLATES.general_check;

  const firstName = record?.buyerFirstName || extractFirstName(record?.buyerName);
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,';
  const orderId = record?.platformNo || '[Order ID]';
  const trackingNo = record?.queryNo || '[Tracking Number]';

  let carrierContact = 'the local carrier';
  const cName = record?.lastMileCarrier && !/^递四方|4PX$/i.test(record.lastMileCarrier)
    ? record.lastMileCarrier
    : '';
  const contactBits = [record?.carrierPhone, record?.carrierEmail].filter(Boolean);
  if (cName && contactBits.length) {
    carrierContact = `${cName} (${contactBits.join(' / ')})`;
  } else if (cName) {
    carrierContact = cName;
  } else if (contactBits.length) {
    carrierContact = `the local carrier (${contactBits.join(' / ')})`;
  }

  const loc = cleanLocation(record?.lastLocation);
  const locationPhrase = loc ? ` (${loc})` : '';

  const fill = (s) => String(s || '')
    .replace(/\{\{greeting\}\}/g, greeting)
    .replace(/\{\{orderId\}\}/g, orderId)
    .replace(/\{\{trackingNo\}\}/g, trackingNo)
    .replace(/\{\{carrierContact\}\}/g, carrierContact)
    .replace(/\{\{locationPhrase\}\}/g, locationPhrase);

  return {
    templateId: tpl.id,
    templateName: tpl.name,
    cnSummary: tpl.cnSummary,
    subject: fill(tpl.subject),
    body: fill(tpl.body),
  };
}

function parseShopAndSite(storeName, siteCode, country) {
  const st = String(storeName || '').trim();
  const shopGroup = /ingozen/i.test(st) ? 'InGozen' : (/giga/i.test(st) ? 'Giga' : (st || 'Other'));
  let site = String(country || '').toUpperCase();
  if (!site && siteCode) {
    const m = String(siteCode).match(/-([A-Z]{2})$/i);
    if (m) site = m[1].toUpperCase();
  }
  if (!site && /-(CA|US|UK|DE)$/i.test(st)) {
    site = st.slice(-2).toUpperCase();
  }
  return { shopGroup, site: site || 'US' };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function formatDateYmd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function syncFbmAnomaliesFromLingxing(client, { forceDetail = false } = {}) {
  if (!client || !client.isConfigured()) {
    return { ok: false, error: '领星 OpenMCP Key 未配置', store: loadFbmAnomalies() };
  }

  const store = loadFbmAnomalies();
  const nowIso = new Date().toISOString();

  // 1. Fetch dashboard status totals
  const statusTotals = {};
  try {
    const totResp = await client.action('logistics_tracking_dashboard_status_total', { search: {} });
    const list = totResp?.statuses || totResp?.list || (Array.isArray(totResp) ? totResp : []);
    for (const s of list) {
      if (s && s.status !== undefined) {
        statusTotals[String(s.status)] = {
          status: Number(s.status),
          name: s.status_name || '',
          total: Number(s.total || 0),
        };
      }
    }
  } catch (err) {
    console.warn('[FBM Anomaly] status_total failed:', err.message);
  }

  // 2. Fetch all records in statuses [7, 6, 4]
  const liveRawRecords = [];
  const byStatus = { 7: 0, 6: 0, 4: 0 };

  for (const stDef of FBM_TRACK_STATUSES) {
    let page = 1;
    const length = 100;
    while (page <= 5) {
      const resp = await client.action('logistics_tracking_dashboard_list', {
        search: { status: stDef.code, page, length },
      });
      const recs = resp?.records || resp?.list || [];
      for (const r of recs) liveRawRecords.push(r);
      byStatus[stDef.code] = Number(resp?.total ?? recs.length);
      if (recs.length < length || liveRawRecords.length >= 500) break;
      page += 1;
    }
  }

  // Deduplicate by platform_no (or record_id fallback) — prioritize higher severity (7 > 6 > 4)
  const prio = { 7: 3, 6: 2, 4: 1 };
  const liveMap = new Map();
  for (const r of liveRawRecords) {
    const key = String(r.platform_no || r.record_id || '').trim();
    if (!key) continue;
    const prev = liveMap.get(key);
    if (!prev || (prio[r.status] || 0) > (prio[prev.status] || 0)) {
      liveMap.set(key, r);
    }
  }

  // 3. Fetch logistics_tracking_record_detail sequentially (Lingxing silently drops track_detail under concurrency!)
  const detailMap = new Map();
  let detailFetched = 0;
  for (const [key, r] of liveMap.entries()) {
    const existing = store.records[key];
    const unchanged = !forceDetail
      && existing
      && existing.lastStayedAtRaw === Number(r.last_stayed_at || 0)
      && Array.isArray(existing.trackDetail)
      && existing.trackDetail.length > 0;
    if (unchanged) {
      detailMap.set(key, existing.trackDetail);
      continue;
    }
    try {
      const dResp = await client.action('logistics_tracking_record_detail', {
        search: { record_id: String(r.record_id) },
      });
      const det = dResp?.record_details || dResp || {};
      const td = Array.isArray(det.track_detail) ? det.track_detail : [];
      detailMap.set(
        key,
        td.slice(0, 30).map((e) => ({
          time: String(e.triggered_time || ''),
          sub: String(e.third_sub_status || ''),
          loc: cleanLocation(e.location_name),
          desc: String(e.description || ''),
        }))
      );
      detailFetched += 1;
      await sleep(70);
    } catch (err) {
      console.warn(`[FBM Anomaly] detail failed for ${key}:`, err.message);
      if (existing?.trackDetail) detailMap.set(key, existing.trackDetail);
    }
  }

  // 4. Batch enrich SKU / MSKU / item title / order amount / buyerEmail / return flags via amazon_sales_order_list
  const orderIds = Array.from(liveMap.values())
    .map((r) => String(r.platform_no || '').trim())
    .filter((id) => /^\d{3}-\d{7}-\d{7}$/.test(id));
  const orderInfoMap = new Map();
  const startD = new Date(Date.now() - 120 * 86400000);
  const endD = new Date(Date.now() + 2 * 86400000);
  const startDate = formatDateYmd(startD);
  const endDate = formatDateYmd(endD);

  for (let i = 0; i < orderIds.length; i += 40) {
    const batch = orderIds.slice(i, i + 40);
    try {
      const oResp = await client.action('amazon_sales_order_list', {
        startDate,
        endDate,
        searchField: 'amazonOrderId',
        exactSearch: 1,
        searchValue: batch.join(','),
        isMcfOrder: '0',
        pageNo: 1,
        pageSize: 100,
      });
      const rows = oResp?.data || oResp?.list || [];
      for (const row of rows) {
        const oid = String(row.amazonOrderId || '').trim();
        if (!oid) continue;
        const slist = Array.isArray(row.slist) ? row.slist : [];
        orderInfoMap.set(oid, {
          sid: row.sid || null,
          orderStatus: String(row.orderStatus || ''),
          orderTotalAmount: String(row.orderTotalAmount || ''),
          marketplace: String(row.marketplace || ''),
          buyerEmail: String(row.buyerEmail || ''),
          isReturn: Boolean(Number(row.isReturn || row.isReturnOrder || 0)),
          isReplacementOrder: Boolean(Number(row.isReplacementOrder || 0)),
          isReplacedOrder: Boolean(Number(row.isReplacedOrder || 0)),
          orderRemark: String(row.remark || '').trim(),
          items: slist.map((it) => ({
            asin: String(it.asin || ''),
            msku: String(it.sellerSku || ''),
            sku: String(it.sku || ''),
            qty: Number(it.quantityOrdered || 1),
            title: String(it.title || ''),
            productName: String(it.productName || ''),
            picUrl: String(it.picUrl || ''),
          })),
        });
      }
    } catch (err) {
      console.warn('[FBM Anomaly] order enrichment batch failed:', err.message);
    }
  }

  // 5. Merge into persistent store while preserving historical records & after-sales states
  const activeKeys = new Set();
  for (const [key, r] of liveMap.entries()) {
    activeKeys.add(key);
    const prev = store.records[key] || {};
    const trackDetail = detailMap.get(key) || prev.trackDetail || [];
    const topEvent = trackDetail[0] || {};
    const { shopGroup, site } = parseShopAndSite(r.store_name, r.site_code, r.receive_country_code);
    const contact = extractCarrierContact(trackDetail, r.last_stayed_description, r.track_supplier_carrier_name);
    const scenarioMeta = classifyFbmScenario({
      status: r.status,
      lastDesc: r.last_stayed_description,
      trackDetail,
      stayedDays: r.stayed_days,
    });
    const ord = orderInfoMap.get(String(r.platform_no || '').trim()) || null;
    const queryNo = String(r.query_no || prev.queryNo || '').trim();
    const lastLocation = topEvent.loc || cleanLocation(trackDetail.find((e) => e.loc)?.loc || '') || prev.lastLocation || '';

    // Auto-default handleStatus for brand-new records or untouched watched parcels that later escalate
    let handleStatus = prev.handleStatus || 'pending';
    if (!prev.handleStatus && scenarioMeta.id === 'delivered_after_exception') {
      handleStatus = 'resolved';
    } else if (!prev.handleStatus && scenarioMeta.id === 'out_for_delivery') {
      handleStatus = 'watching';
    } else if (prev.handleStatus === 'watching' && !prev.updatedAt && scenarioMeta.needsAction) {
      handleStatus = 'pending';
    }

    store.records[key] = {
      key,
      recordId: String(r.record_id || prev.recordId || ''),
      orderNo: String(r.order_no || prev.orderNo || ''),
      platformNo: String(r.platform_no || prev.platformNo || key),
      storeName: String(r.store_name || prev.storeName || ''),
      shopGroup,
      site,
      country: String(r.receive_country_code || site || 'US').toUpperCase(),
      buyerName: String(r.buyer_name || prev.buyerName || ''),
      buyerFirstName: extractFirstName(r.buyer_name || prev.buyerName),
      buyerEmail: ord?.buyerEmail || prev.buyerEmail || '',
      queryNo,
      providerName: String(r.logistics_provider_name || prev.providerName || ''),
      channelName: String(r.logistics_type_name || prev.channelName || ''),
      carrierName: String(r.track_supplier_carrier_name || prev.carrierName || ''),
      lastMileCarrier: contact.lastMileCarrier || prev.lastMileCarrier || '',
      carrierPhone: contact.carrierPhone || prev.carrierPhone || '',
      carrierEmail: contact.carrierEmail || prev.carrierEmail || '',
      trackingUrl: queryNo ? `https://t.17track.net/en#nums=${encodeURIComponent(queryNo)}` : '',
      lingxingStatus: Number(r.status || 0),
      lingxingStatusName: String(r.status_name || FBM_TRACK_STATUSES.find((s) => s.code === Number(r.status))?.name || ''),
      stayedDays: Number(r.stayed_days || 0),
      deliveredDays: Number(r.delivered_days || 0),
      purchasedAt: unixToDateStr(r.purchased_at) || prev.purchasedAt || '',
      shippedAt: unixToDateStr(r.shipped_at) || prev.shippedAt || '',
      lastStayedAtRaw: Number(r.last_stayed_at || 0),
      lastEventAt: topEvent.time || unixToDateStr(r.last_stayed_at, true) || prev.lastEventAt || '',
      lastEventDesc: topEvent.desc || String(r.last_stayed_description || prev.lastEventDesc || ''),
      listLastDesc: String(r.last_stayed_description || prev.listLastDesc || ''),
      lastEventSubStatus: topEvent.sub || prev.lastEventSubStatus || '',
      lastLocation,
      trackDetail,
      // Order/SKU enrichment
      orderStatus: ord?.orderStatus || prev.orderStatus || '',
      orderTotalAmount: ord?.orderTotalAmount || prev.orderTotalAmount || '',
      currency: site === 'CA' ? 'CA$' : '$',
      isReturn: ord ? ord.isReturn : Boolean(prev.isReturn),
      isReplacementOrder: ord ? ord.isReplacementOrder : Boolean(prev.isReplacementOrder),
      isReplacedOrder: ord ? ord.isReplacedOrder : Boolean(prev.isReplacedOrder),
      orderRemark: ord?.orderRemark ?? prev.orderRemark ?? '',
      items: (ord?.items && ord.items.length ? ord.items : prev.items) || [],
      // Classification
      scenario: scenarioMeta.id,
      scenarioLabel: scenarioMeta.label,
      urgency: scenarioMeta.urgency,
      needsAction: scenarioMeta.needsAction,
      suggestedAction: scenarioMeta.actionHint,
      // Preservation metadata
      activeInLingxing: true,
      firstSeenAt: prev.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      archivedAt: null,
      // User after-sales state (strictly preserved!)
      handleStatus,
      handleNote: prev.handleNote || '',
      emailedAt: prev.emailedAt || null,
      updatedAt: prev.updatedAt || null,
    };
  }

  // Mark previously seen records that left status 7/6/4 as archived (preserved for history!)
  let archivedCount = 0;
  let activeCount = 0;
  let needsActionCount = 0;
  for (const [key, rec] of Object.entries(store.records)) {
    if (!activeKeys.has(key)) {
      if (rec.activeInLingxing) {
        rec.activeInLingxing = false;
        rec.archivedAt = nowIso;
      }
      archivedCount += 1;
    } else {
      activeCount += 1;
      if (rec.needsAction && !['resolved', 'refunded', 'reshipped'].includes(rec.handleStatus)) {
        needsActionCount += 1;
      }
    }
  }

  store.lastSyncAt = nowIso;
  store.lastSyncError = null;
  store.statusTotals = statusTotals;
  store.lastSyncSummary = {
    fetched: liveMap.size,
    detailFetched,
    enrichedOrders: orderInfoMap.size,
    activeCount,
    needsActionCount,
    archivedCount,
    byStatus,
  };

  saveFbmAnomalies(store);
  return { ok: true, store, payload: buildFbmAnomaliesPayload(store) };
}

export function updateFbmAnomalyRecord({ key, handleStatus, handleNote, markEmailed }) {
  const k = String(key || '').trim();
  if (!k) return { ok: false, error: '缺少订单标识 key' };
  const store = loadFbmAnomalies();
  const rec = store.records[k];
  if (!rec) return { ok: false, error: `未找到记录：${k}` };

  const validStatuses = new Set(FBM_HANDLE_STATUSES.map((s) => s.id));
  if (handleStatus !== undefined) {
    if (!validStatuses.has(handleStatus)) {
      return { ok: false, error: `无效的售后状态：${handleStatus}` };
    }
    rec.handleStatus = handleStatus;
  }
  if (handleNote !== undefined) {
    rec.handleNote = String(handleNote || '').slice(0, 1000);
  }
  if (markEmailed) {
    rec.emailedAt = new Date().toISOString();
    if (rec.handleStatus === 'pending' || rec.handleStatus === 'watching') {
      rec.handleStatus = 'contacted';
    }
  }
  rec.updatedAt = new Date().toISOString();

  // Refresh needsActionCount summary
  let needsActionCount = 0;
  for (const r of Object.values(store.records)) {
    if (r.activeInLingxing && r.needsAction && !['resolved', 'refunded', 'reshipped'].includes(r.handleStatus)) {
      needsActionCount += 1;
    }
  }
  store.lastSyncSummary = { ...(store.lastSyncSummary || {}), needsActionCount };

  saveFbmAnomalies(store);
  return { ok: true, record: rec, payload: buildFbmAnomaliesPayload(store) };
}

export function buildFbmAnomaliesPayload(storeInput) {
  const store = storeInput || loadFbmAnomalies();
  const urgRank = { high: 4, medium: 3, low: 2, info: 1 };
  const stRank = { pending: 5, watching: 4, contacted: 3, reshipped: 2, refunded: 2, resolved: 1 };

  const records = Object.values(store.records || {}).sort((a, b) => {
    if (a.activeInLingxing !== b.activeInLingxing) return a.activeInLingxing ? -1 : 1;
    const ua = urgRank[a.urgency] || 0;
    const ub = urgRank[b.urgency] || 0;
    if (ua !== ub) return ub - ua;
    const sa = stRank[a.handleStatus] || 0;
    const sb = stRank[b.handleStatus] || 0;
    if (sa !== sb) return sb - sa;
    return String(b.lastEventAt || '').localeCompare(String(a.lastEventAt || ''));
  });

  const active = records.filter((r) => r.activeInLingxing);
  const counts = {
    activeTotal: active.length,
    archivedTotal: records.length - active.length,
    status7: active.filter((r) => r.lingxingStatus === 7).length,
    status6: active.filter((r) => r.lingxingStatus === 6).length,
    status4: active.filter((r) => r.lingxingStatus === 4).length,
    needsAction: active.filter((r) => r.needsAction && !['resolved', 'refunded', 'reshipped'].includes(r.handleStatus)).length,
    pendingAction: active.filter((r) => r.needsAction && r.handleStatus === 'pending').length,
    contacted: active.filter((r) => r.handleStatus === 'contacted').length,
    resolved: records.filter((r) => ['resolved', 'refunded', 'reshipped'].includes(r.handleStatus)).length,
    byScenario: {},
  };
  for (const r of active) {
    counts.byScenario[r.scenario] = (counts.byScenario[r.scenario] || 0) + 1;
  }

  return {
    ok: true,
    lastSyncAt: store.lastSyncAt,
    lastSyncError: store.lastSyncError,
    statusTotals: store.statusTotals || {},
    lastSyncSummary: store.lastSyncSummary || {},
    counts,
    scenarios: FBM_SCENARIO_META,
    handleStatuses: FBM_HANDLE_STATUSES,
    templates: FBM_EMAIL_TEMPLATES,
    records,
  };
}

export function getFbmAnomalySummary() {
  const store = loadFbmAnomalies();
  const payload = buildFbmAnomaliesPayload(store);
  return {
    lastSyncAt: payload.lastSyncAt,
    counts: payload.counts,
    topUrgent: payload.records
      .filter((r) => r.activeInLingxing && r.needsAction && !['resolved', 'refunded', 'reshipped'].includes(r.handleStatus))
      .slice(0, 5)
      .map((r) => ({
        key: r.key,
        platformNo: r.platformNo,
        storeName: r.storeName,
        shopGroup: r.shopGroup,
        site: r.site,
        buyerName: r.buyerName,
        queryNo: r.queryNo,
        scenario: r.scenario,
        scenarioLabel: r.scenarioLabel,
        urgency: r.urgency,
        stayedDays: r.stayedDays,
        lastEventDesc: r.lastEventDesc,
        handleStatus: r.handleStatus,
        msku: r.items?.[0]?.msku || r.items?.[0]?.sku || '',
      })),
  };
}
