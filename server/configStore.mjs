import { writeStore } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';

const DATA_DIR = path.join(ROOT_DIR, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'user-config.json');

export const MSKU_PREFIX_OWNERS = {
  CCT: '车翠婷',
  GKY: '郭可盈',
};

export const DEFAULT_SEASONS = [
  {
    id: 'christmas',
    name: '圣诞节',
    lingxingCategories: ['鹅服\\圣诞节鹅服'],
    titleKeywords: ['christmas', 'xmas', 'santa', 'elf', 'reindeer', 'grinch', 'gingerbread', 'nutcracker', 'holiday tree', 'mrs claus', 'nativity', 'candy cane'],
    crossSeasonRoots: ['christmas', 'xmas', 'santa', 'grinch', 'reindeer', 'gingerbread', 'elf', 'nutcracker'],
    compatibleSeasons: ['winter', 'new_year'],
    startMonthDay: '10-15',
    peakEndMonthDay: '12-19',
    isEvergreen: false,
    color: '#B91C1C',
  },
  {
    id: 'new_year',
    name: '新年',
    lingxingCategories: ['鹅服\\新年鹅服'],
    titleKeywords: ['new year', 'new years', 'champagne', 'countdown'],
    crossSeasonRoots: ['new year', 'countdown'],
    compatibleSeasons: ['christmas', 'winter'],
    startMonthDay: '12-01',
    peakEndMonthDay: '12-30',
    isEvergreen: false,
    color: '#D97706',
  },
  {
    id: 'winter',
    name: '冬季',
    lingxingCategories: ['鹅服\\冬季鹅服'],
    titleKeywords: ['winter', 'snow', 'snowman', 'scarf', 'puffer', 'beanie', 'fleece', 'earmuff', 'snowflake', 'ski'],
    crossSeasonRoots: ['winter', 'snow', 'snowman', 'snowflake', 'scarf', 'puffer', 'earmuff'],
    compatibleSeasons: ['christmas', 'new_year'],
    startMonthDay: '11-01',
    peakEndMonthDay: '02-15',
    isEvergreen: false,
    color: '#0369A1',
  },
  {
    id: 'valentine',
    name: '情人节',
    lingxingCategories: ['鹅服\\情人节鹅服'],
    titleKeywords: ['valentine', 'valentines', 'cupid', 'pink heart', 'red heart', 'be mine', 'galentine'],
    crossSeasonRoots: ['valentine', 'valentines', 'cupid', 'galentine'],
    compatibleSeasons: [],
    startMonthDay: '01-05',
    peakEndMonthDay: '02-11',
    isEvergreen: false,
    color: '#BE185D',
  },
  {
    id: 'st_patrick',
    name: '圣帕特里克 (ST.P)',
    lingxingCategories: ['鹅服\\ST.P鹅服'],
    titleKeywords: ['st patrick', 'patrick', 'patricks', 'shamrock', 'irish', 'leprechaun', 'clover', 'lucky', 'st paddy'],
    crossSeasonRoots: ['st patrick', 'patrick', 'shamrock', 'leprechaun', 'irish', 'clover'],
    compatibleSeasons: ['spring'],
    startMonthDay: '02-01',
    peakEndMonthDay: '03-14',
    isEvergreen: false,
    color: '#15803D',
  },
  {
    id: 'easter',
    name: '复活节',
    lingxingCategories: ['鹅服\\复活节鹅服'],
    titleKeywords: ['easter', 'bunny', 'rabbit', 'egg', 'pastel', 'carrot'],
    crossSeasonRoots: ['easter', 'bunny', 'rabbit', 'easter egg'],
    compatibleSeasons: ['spring'],
    startMonthDay: '02-20',
    peakEndMonthDay: '04-08',
    isEvergreen: false,
    color: '#7C3AED',
  },
  {
    id: 'spring',
    name: '春季 / 春季派对',
    lingxingCategories: ['鹅服\\春季鹅服', '鹅服\\春季派对鹅服'],
    titleKeywords: ['spring', 'floral', 'flower', 'gardener', 'bee', 'butterfly', 'daisy', 'tulip', 'graduation', 'mother', 'mardi gras', 'cinco', 'ladybug', 'strawberry', 'frog', 'mushroom'],
    crossSeasonRoots: ['spring', 'floral', 'tulip', 'daisy', 'butterfly', 'graduation'],
    compatibleSeasons: ['easter', 'st_patrick'],
    startMonthDay: '03-01',
    peakEndMonthDay: '05-25',
    isEvergreen: false,
    color: '#0D9488',
  },
  {
    id: 'patriotic',
    name: '爱国日 / 独立日',
    lingxingCategories: ['鹅服\\爱国日鹅服'],
    titleKeywords: ['4th of july', 'july 4', 'fourth of july', 'patriotic', 'usa', 'american flag', 'uncle sam', 'independence', 'memorial'],
    crossSeasonRoots: ['4th of july', 'fourth of july', 'patriotic', 'uncle sam', 'independence'],
    compatibleSeasons: ['summer'],
    startMonthDay: '05-10',
    peakEndMonthDay: '07-01',
    isEvergreen: false,
    color: '#1D4ED8',
  },
  {
    id: 'summer',
    name: '夏季',
    lingxingCategories: ['鹅服\\夏季鹅服'],
    titleKeywords: ['summer', 'beach', 'hawaiian', 'swim', 'bikini', 'flamingo', 'pineapple', 'aloha', 'pool', 'luau', 'watermelon', 'ice cream', 'lemonade'],
    crossSeasonRoots: ['summer', 'beach', 'hawaiian', 'flamingo', 'aloha', 'bikini'],
    compatibleSeasons: ['patriotic'],
    startMonthDay: '05-15',
    peakEndMonthDay: '08-20',
    isEvergreen: false,
    color: '#EA580C',
  },
  {
    id: 'back_to_school',
    name: '开学季',
    lingxingCategories: ['鹅服\\开学季鹅服'],
    titleKeywords: ['school', 'teacher', 'backpack', 'pencil', 'apple', 'bus'],
    crossSeasonRoots: ['back to school', 'teacher', 'backpack'],
    compatibleSeasons: ['fall'],
    startMonthDay: '07-15',
    peakEndMonthDay: '09-10',
    isEvergreen: false,
    color: '#CA8A04',
  },
  {
    id: 'fall',
    name: '秋季',
    lingxingCategories: ['鹅服\\秋季鹅服'],
    titleKeywords: ['fall', 'autumn', 'maple', 'harvest', 'flannel', 'plaid', 'scarecrow', 'sunflower', 'acorn'],
    crossSeasonRoots: ['fall', 'autumn', 'harvest', 'scarecrow', 'maple'],
    compatibleSeasons: ['halloween', 'thanksgiving'],
    startMonthDay: '08-20',
    peakEndMonthDay: '11-18',
    isEvergreen: false,
    color: '#B45309',
  },
  {
    id: 'halloween',
    name: '万圣节',
    lingxingCategories: ['鹅服\\万圣节鹅服'],
    titleKeywords: ['halloween', 'witch', 'ghost', 'pumpkin', 'skeleton', 'vampire', 'spooky', 'bat', 'spider', 'pirate', 'mummy'],
    crossSeasonRoots: ['halloween', 'witch', 'ghost', 'pumpkin', 'skeleton', 'spooky', 'vampire'],
    compatibleSeasons: ['fall'],
    startMonthDay: '08-25',
    peakEndMonthDay: '10-27',
    isEvergreen: false,
    color: '#9A3412',
  },
  {
    id: 'thanksgiving',
    name: '感恩节',
    lingxingCategories: ['鹅服\\感恩节鹅服'],
    titleKeywords: ['thanksgiving', 'turkey', 'pilgrim', 'grateful'],
    crossSeasonRoots: ['thanksgiving', 'turkey', 'pilgrim'],
    compatibleSeasons: ['fall'],
    startMonthDay: '10-15',
    peakEndMonthDay: '11-22',
    isEvergreen: false,
    color: '#92400E',
  },
  {
    id: 'evergreen',
    name: '四季常青 / 组合装 / 配件',
    lingxingCategories: ['鹅服\\四季鹅服', '鹅服\\组合装鹅服', '鹅服\\鹅服配件'],
    titleKeywords: ['raincoat', 'bathrobe', 'hoodie', 'chef', 'birthday', 'welcome', 'everyday', 'set of', 'pack', 'hat', 'sunglass'],
    crossSeasonRoots: [],
    compatibleSeasons: [],
    startMonthDay: '01-01',
    peakEndMonthDay: '12-31',
    isEvergreen: true,
    color: '#0F766E',
  },
];

export const DEFAULT_NEGATIVE_ROOTS = [
  { root: 'canada', category: '品牌误伤', reason: 'Canada Goose 羽绒服品牌词，几乎零转化' },
  { root: 'jacket', category: '人穿服饰', reason: '用户大概率找人穿夹克/羽绒服' },
  { root: 'shirt', category: '人穿服饰', reason: 'Silly goose T-shirt 等人穿服装词' },
  { root: 'sweatshirt', category: '人穿服饰', reason: '人穿卫衣词，注意区分 goose outfit' },
  { root: 'toddler', category: '人群错配', reason: '婴幼儿服装词' },
  { root: 'baby', category: '人群错配', reason: '婴儿服装词' },
  { root: 'adult', category: '人群错配', reason: '成人万圣节/派对服词' },
  { root: 'women', category: '人群错配', reason: '女装词' },
  { root: 'mens', category: '人群错配', reason: '男装词' },
  { root: 'dog', category: '宠物错配', reason: '宠物狗衣服词' },
  { root: 'cat', category: '宠物错配', reason: '宠物猫衣服词' },
  { root: 'statue', category: '鹅本体词', reason: '单独搜 concrete/plastic goose statue 多为买鹅本体' },
  { root: 'concrete', category: '鹅本体词', reason: '买水泥鹅本体意图强，若不带 outfit/clothes 转化极低' },
  { root: 'desk', category: '尺寸错配', reason: '7寸桌面小鹅配件，与23寸门廊鹅尺寸不匹配' },
  { root: 'mini', category: '尺寸错配', reason: '迷你/桌面小鹅，尺寸错配高退货风险' },
  { root: '7 inch', category: '尺寸错配', reason: '7寸小鹅专用词' },
  { root: '17 inch', category: '尺寸错配', reason: '17寸中号鹅，非23寸标准门廊鹅' },
  { root: 'plush', category: '品类错配', reason: '毛绒玩具鹅/公仔衣服' },
  { root: 'stuffed', category: '品类错配', reason: '毛绒公仔衣服' },
  { root: 'doll', category: '品类错配', reason: '娃娃衣服' },
  { root: 'pattern', category: 'DIY图纸', reason: '缝纫纸样/编织教程，非成品' },
  { root: 'crochet', category: 'DIY图纸', reason: '钩针编织图纸/手工类' },
  { root: 'sewing', category: 'DIY图纸', reason: '自制缝纫教程词' },
];

export const DEFAULT_CONFIG = {
  adRules: {
    negateMinClicks: 10,
    negateMinSpend: 8,
    negateAcosMultiplier: 1.25, // ACoS > breakEvenAcos * 1.25 且花费达标
    negateHighAcosMinSpend: 15,
    harvestMinOrders: 2,
    harvestMinCvr: 10, // %
    harvestMaxAcosRatio: 0.9, // <= breakEvenAcos * 0.9
    defaultBreakEvenAcos: 32, // % fallback when product margin unavailable
  },
  restockRules: {
    goodCvrThreshold: 9, // %
    goodMarginThreshold: 22, // %
    highReturnThreshold: 6, // %
    newProductDays: 45,
    productionDays: 12,
    seaShippingDays: 28,
    airShippingDays: 10,
    airExtraCostPerUnit: 2.2, // USD extra per unit vs sea
    minSafeAirMargin: 15, // %
    evergreenTargetDays: 60,
    safetyBufferDays: 10,
  },
  autoSync: {
    enabled: true,
    intervalMinutes: 30,
  },
  procurementBoard: {
    url: 'http://localhost:3500',
    passcode: 'cg2026',
    autoSync: true,
  },
  seasons: DEFAULT_SEASONS,
  negativeRoots: DEFAULT_NEGATIVE_ROOTS,
  skuOverrides: {}, // { [asin]: { seasonId, customPeakEnd, productionDays, seaCost, airCost, note } }
  keywordDecisions: {}, // { [key]: { status: 'done'|'ignored', action: 'negate'|'harvest'|'route', updatedAt } }
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadConfig() {
  ensureDir();
  if (!fs.existsSync(CONFIG_PATH)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    return {
      ...structuredClone(DEFAULT_CONFIG),
      ...raw,
      adRules: { ...DEFAULT_CONFIG.adRules, ...(raw.adRules || {}) },
      restockRules: { ...DEFAULT_CONFIG.restockRules, ...(raw.restockRules || {}) },
      autoSync: { ...DEFAULT_CONFIG.autoSync, ...(raw.autoSync || {}) },
      procurementBoard: { ...DEFAULT_CONFIG.procurementBoard, ...(raw.procurementBoard || {}) },
      seasons: (Array.isArray(raw.seasons) && raw.seasons.length ? raw.seasons : structuredClone(DEFAULT_SEASONS)).map((s) => (
        s && s.id === 'valentine' && Array.isArray(s.titleKeywords)
          ? { ...s, titleKeywords: s.titleKeywords.filter((kw) => kw !== 'heart' && kw !== 'rose') }
          : s
      )),
      negativeRoots: Array.isArray(raw.negativeRoots) ? raw.negativeRoots : structuredClone(DEFAULT_NEGATIVE_ROOTS),
      skuOverrides: raw.skuOverrides || {},
      keywordDecisions: raw.keywordDecisions || {},
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(nextConfig) {
  ensureDir();
  writeStore(CONFIG_PATH, nextConfig);
  return nextConfig;
}
