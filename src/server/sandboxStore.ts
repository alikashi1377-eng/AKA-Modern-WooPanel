import express, { type Request, type Response, type Router } from 'express';

interface Variation {
  id: number;
  sku: string;
  status: string;
  attributes: Record<string, string>;
  regular_price: string;
  sale_price: string;
  price: string;
  _aka_cost_price: string;
  profit_margin_percent: number | null;
  manage_stock: boolean;
  stock_quantity: number | null;
  stock_status: string;
  weight: string;
  image_id: number;
}

interface ProductAttr {
  id: number;
  name: string;
  label: string;
  is_taxonomy: boolean;
  position: number;
  visible: boolean;
  variation: boolean;
  options: Array<{ id: number; name: string; slug: string } | string>;
}

interface Product {
  id: number;
  name: string;
  slug: string;
  status: string;
  type: 'simple' | 'variable' | 'grouped' | 'external';
  sku: string;
  description: string;
  short_description: string;
  regular_price: string;
  sale_price: string;
  sale_dates: { from: string | null; to: string | null; from_jalali: string; to_jalali: string };
  _aka_cost_price: string;
  manage_stock: boolean;
  stock_quantity: number | null;
  stock_status: 'instock' | 'outofstock' | 'onbackorder';
  backorders: 'no' | 'notify' | 'yes';
  weight: string;
  dimensions: { length: string; width: string; height: string };
  shipping_class_id: number;
  shipping_class: string;
  categories: Array<{ id: number; name: string; slug: string }>;
  tags: Array<{ id: number; name: string; slug: string }>;
  image_id: number;
  image_url: string;
  gallery_ids: number[];
  attributes: ProductAttr[];
  variations: Variation[];
  grouped_products: number[];
  external_url: string;
  button_text: string;
  upsell_ids: number[];
  cross_sell_ids: number[];
  virtual: boolean;
  downloadable: boolean;
  downloads: Array<{ id: string; name: string; file: string }>;
  download_limit: number;
  download_expiry: number;
  purchase_note: string;
  date_created: string;
  date_modified: string;
  days_since_last_sale: number;
}

interface OrderLineItem {
  item_id: number;
  product_id: number;
  variation_id: number;
  name: string;
  sku: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  total: number;
  tax: number;
  unit_cost: number;
  estimated_profit: number;
}

interface Order {
  id: number;
  order_number: string;
  status: 'processing' | 'on-hold' | 'pending' | 'completed' | 'cancelled' | 'refunded' | 'failed';
  currency: string;
  payment_method: string;
  payment_method_title: string;
  transaction_id: string;
  shipping_method: string;
  subtotal: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  total: number;
  total_refunded: number;
  _aka_tracking_code: string;
  customer_note: string;
  date_created: string;
  customer: {
    user_id: number;
    full_name: string;
    phone: string;
    email: string;
    city: string;
  };
  billing: Record<string, string>;
  shipping: Record<string, string>;
  line_items: OrderLineItem[];
  order_notes: Array<{
    id: number;
    content: string;
    author: string;
    customer_note: boolean;
    date_created: string;
    jalali_date: string;
  }>;
}

interface AuditLogEntry {
  id: number;
  product_id: number;
  product_name: string;
  product_sku: string;
  user_id: number;
  user_display_name: string;
  action_type: string;
  action_label: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
  jalali_date: string;
}

interface CategoryItem {
  id: number;
  name: string;
  slug: string;
  parent: number;
  description: string;
  count: number;
  thumbnail_id: number;
}

interface TagItem {
  id: number;
  name: string;
  slug: string;
  description: string;
  count: number;
}

interface GlobalAttrItem {
  id: number;
  name: string;
  slug: string;
  raw_slug: string;
  type: string;
  order_by: string;
  has_archives: boolean;
  terms: Array<{ id: number; name: string; slug: string; count: number }>;
}

const VALID_SANDBOX_NONCE = 'aka_wp_rest_nonce_9f42b7c1';

const STATUS_LABELS_FA: Record<string, string> = {
  processing: 'در حال انجام',
  'on-hold': 'در انتظار بررسی',
  pending: 'در انتظار پرداخت',
  completed: 'تکمیل شده',
  cancelled: 'لغو شده',
  refunded: 'مسترد شده',
  failed: 'ناموفق',
};

const ACTION_LABELS_FA: Record<string, string> = {
  regular_price: 'تغییر قیمت اصلی',
  sale_price: 'تغییر قیمت فروش ویژه',
  cost_price: 'تغییر قیمت خرید',
  stock_quantity: 'تغییر تعداد موجودی',
  stock_status: 'تغییر وضعیت انبار',
};

function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

function formatJalali(iso: string, includeTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const [jy, jm, jd] = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  const base = `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  if (!includeTime) return base;
  return `${base} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function computeMargin(priceStr: string, costStr: string): { profit_amount: number | null; profit_margin_percent: number | null } {
  const price = Number(priceStr) || 0;
  const cost = Number(costStr) || 0;
  if (price <= 0 || cost <= 0) return { profit_amount: null, profit_margin_percent: null };
  return {
    profit_amount: Math.round(price - cost),
    profit_margin_percent: Math.round(((price - cost) / price) * 10000) / 100,
  };
}

function activePrice(p: { regular_price: string; sale_price: string }): string {
  return p.sale_price && Number(p.sale_price) > 0 ? p.sale_price : p.regular_price;
}

type PaymentCategory = 'bnpl' | 'online' | 'offline';

const KNOWN_GATEWAYS: Record<string, { title_fa: string; category: PaymentCategory; default_fee: number; keywords: string[] }> = {
  torobpay: { title_fa: 'ترب‌پی (پرداخت اقساطی ترب)', category: 'bnpl', default_fee: 4.0, keywords: ['torobpay', 'torob', 'ترب'] },
  snapppay: { title_fa: 'اسنپ‌پی (پرداخت اقساطی اسنپ)', category: 'bnpl', default_fee: 4.0, keywords: ['snapppay', 'snapp', 'اسنپ'] },
  digipay: { title_fa: 'دیجی‌پی (اعتباری و اقساطی)', category: 'bnpl', default_fee: 4.0, keywords: ['digipay', 'دیجی'] },
  tara: { title_fa: 'تارا (پرداخت اقساطی)', category: 'bnpl', default_fee: 3.5, keywords: ['tara', 'تارا'] },
  azkivam: { title_fa: 'ازکی‌وام (خرید اقساطی)', category: 'bnpl', default_fee: 4.5, keywords: ['azkivam', 'azki', 'ازکی'] },
  lendo: { title_fa: 'لندو (تسهیلات اقساطی)', category: 'bnpl', default_fee: 4.5, keywords: ['lendo', 'لندو'] },
  zarinpal: { title_fa: 'زرین‌پال (پرداخت نقدی آنلاین)', category: 'online', default_fee: 1.0, keywords: ['zarinpal', 'زرین'] },
  zibal: { title_fa: 'زیبال (پرداخت نقدی آنلاین)', category: 'online', default_fee: 1.0, keywords: ['zibal', 'زیبال'] },
  idpay: { title_fa: 'آیدی‌پی (پرداخت نقدی آنلاین)', category: 'online', default_fee: 1.0, keywords: ['idpay', 'آیدی'] },
  mellat: { title_fa: 'به‌پرداخت ملت (شاپرک)', category: 'online', default_fee: 0.0, keywords: ['mellat', 'ملت'] },
  saman: { title_fa: 'سپ / بانک سامان (شاپرک)', category: 'online', default_fee: 0.0, keywords: ['saman', 'سامان'] },
  bacs: { title_fa: 'انتقال مستقیم بانکی / کارت به کارت', category: 'offline', default_fee: 0.0, keywords: ['bacs', 'کارت به کارت'] },
  cod: { title_fa: 'پرداخت در محل', category: 'offline', default_fee: 0.0, keywords: ['cod', 'پرداخت در محل'] },
};

function getCategoryLabel(cat: PaymentCategory): string {
  if (cat === 'bnpl') return 'اقساطی / اعتباری (BNPL)';
  if (cat === 'offline') return 'آفلاین / کارت‌به‌کارت';
  return 'نقدی آنلاین';
}

function classifyGateway(gatewayId: string, title = '') {
  const cleanId = gatewayId.trim().toLowerCase();
  const hay = `${cleanId} ${title}`.toLowerCase();
  if (cleanId && KNOWN_GATEWAYS[cleanId]) {
    const m = KNOWN_GATEWAYS[cleanId];
    return { canonical_id: cleanId, category: m.category, category_label: getCategoryLabel(m.category), default_fee_percent: m.default_fee };
  }
  for (const [slug, m] of Object.entries(KNOWN_GATEWAYS)) {
    if (m.keywords.some((kw) => hay.includes(kw.toLowerCase()))) {
      return { canonical_id: slug, category: m.category, category_label: getCategoryLabel(m.category), default_fee_percent: m.default_fee };
    }
  }
  return { canonical_id: cleanId || 'online', category: 'online' as PaymentCategory, category_label: getCategoryLabel('online'), default_fee_percent: 1.0 };
}

function resolveGatewayFeePercent(gatewayId: string, settings: Record<string, any>, title = ''): number {
  const fees = settings.gateway_fees && typeof settings.gateway_fees === 'object' ? settings.gateway_fees : {};
  const cleanId = gatewayId.trim().toLowerCase();
  const cls = classifyGateway(gatewayId, title);
  if (cleanId && fees[cleanId] !== undefined && !Number.isNaN(Number(fees[cleanId]))) {
    return Math.max(0, Math.min(25, Number(fees[cleanId])));
  }
  if (fees[cls.canonical_id] !== undefined && !Number.isNaN(Number(fees[cls.canonical_id]))) {
    return Math.max(0, Math.min(25, Number(fees[cls.canonical_id])));
  }
  return cls.default_fee_percent;
}

class WooPanelSandbox {
  public products: Product[] = [];
  public orders: Order[] = [];
  public logs: AuditLogEntry[] = [];
  public categories: CategoryItem[] = [];
  public tags: TagItem[] = [];
  public attributes: GlobalAttrItem[] = [];
  public settings: Record<string, any> = {};
  public cacheVersion = 1;
  private analyticsCache = new Map<string, { version: number; payload: any }>();
  private nextId = 5000;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.cacheVersion = 1;
    this.analyticsCache.clear();
    this.nextId = 5000;

    this.categories = [
      { id: 12, name: 'گوشی و لوازم دیجیتال', slug: 'digital-gadgets', parent: 0, description: 'انواع گوشی، ساعت هوشمند و لوازم جانبی', count: 3, thumbnail_id: 101 },
      { id: 15, name: 'کفش و پوشاک ورزشی', slug: 'sportswear', parent: 0, description: 'کتانی و پوشاک تخصصی دویدن', count: 2, thumbnail_id: 102 },
      { id: 18, name: 'لوازم خانه و قهوه', slug: 'home-coffee', parent: 0, description: 'اسپرسوساز، آسیاب و تجهیزات دم‌آوری', count: 2, thumbnail_id: 103 },
    ];

    this.tags = [
      { id: 31, name: 'پرفروش', slug: 'bestseller', description: 'محصولات پرتقاضای ماه', count: 4 },
      { id: 32, name: 'ارسال سریع', slug: 'fast-ship', description: 'تحویل یک‌روزه در تهران', count: 5 },
      { id: 33, name: 'گارانتی ۱۸ ماهه', slug: 'warranty-18m', description: 'دارای ضمانت‌نامه شرکتی', count: 3 },
    ];

    this.attributes = [
      {
        id: 1,
        name: 'رنگ',
        slug: 'pa_color',
        raw_slug: 'color',
        type: 'select',
        order_by: 'menu_order',
        has_archives: false,
        terms: [
          { id: 201, name: 'مشکی تیتانیوم', slug: 'black-titanium', count: 3 },
          { id: 202, name: 'سفید یخی', slug: 'ice-white', count: 2 },
          { id: 203, name: 'سرمه‌ای', slug: 'navy-blue', count: 2 },
        ],
      },
      {
        id: 2,
        name: 'سایز',
        slug: 'pa_size',
        raw_slug: 'size',
        type: 'select',
        order_by: 'menu_order',
        has_archives: false,
        terms: [
          { id: 211, name: '41', slug: '41', count: 1 },
          { id: 212, name: '42', slug: '42', count: 2 },
          { id: 213, name: '43', slug: '43', count: 2 },
        ],
      },
    ];

    this.products = [
      {
        id: 101,
        name: 'هدفون بی‌سیم سونی WH-1000XM5',
        slug: 'sony-wh-1000xm5',
        status: 'publish',
        type: 'simple',
        sku: 'SNY-XM5-BLK',
        description: 'هدفون دورگوشی حرفه‌ای با حذف نویز فعال چندمیکروفونه و شارژدهی ۳۰ ساعته.',
        short_description: 'حذف نویز پیشرفته، بلوتوث ۵.۲ و گارانتی ۱۸ ماهه',
        regular_price: '16800000',
        sale_price: '15900000',
        sale_dates: { from: '2026-12-01', to: '2026-12-30', from_jalali: formatJalali('2026-12-01'), to_jalali: formatJalali('2026-12-30') },
        _aka_cost_price: '12400000',
        manage_stock: true,
        stock_quantity: 4,
        stock_status: 'instock',
        backorders: 'no',
        weight: '0.25',
        dimensions: { length: '22', width: '18', height: '8' },
        shipping_class_id: 1,
        shipping_class: 'fragile-express',
        categories: [{ id: 12, name: 'گوشی و لوازم دیجیتال', slug: 'digital-gadgets' }],
        tags: [
          { id: 31, name: 'پرفروش', slug: 'bestseller' },
          { id: 33, name: 'گارانتی ۱۸ ماهه', slug: 'warranty-18m' },
        ],
        image_id: 401,
        image_url: '',
        gallery_ids: [402, 403],
        attributes: [],
        variations: [],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [102],
        cross_sell_ids: [104],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: 'کارت گارانتی داخل جعبه قرار دارد.',
        date_created: '2026-10-15T09:00:00Z',
        date_modified: '2026-12-14T11:20:00Z',
        days_since_last_sale: 1,
      },
      {
        id: 102,
        name: 'کفش دویدن نایکی Pegasus 41',
        slug: 'nike-pegasus-41',
        status: 'publish',
        type: 'variable',
        sku: 'NKE-PEG41',
        description: 'کفش تخصصی دویدن روزانه با فوم ReactX و کپسول Air Zoom دوگانه.',
        short_description: 'سبک، تنفس‌پذیر و مناسب مسافت طولانی',
        regular_price: '7900000',
        sale_price: '',
        sale_dates: { from: null, to: null, from_jalali: '', to_jalali: '' },
        _aka_cost_price: '5400000',
        manage_stock: false,
        stock_quantity: null,
        stock_status: 'instock',
        backorders: 'no',
        weight: '0.62',
        dimensions: { length: '33', width: '21', height: '12' },
        shipping_class_id: 2,
        shipping_class: 'standard-post',
        categories: [{ id: 15, name: 'کفش و پوشاک ورزشی', slug: 'sportswear' }],
        tags: [{ id: 32, name: 'ارسال سریع', slug: 'fast-ship' }],
        image_id: 410,
        image_url: '',
        gallery_ids: [411, 412],
        attributes: [
          {
            id: 1,
            name: 'pa_color',
            label: 'رنگ',
            is_taxonomy: true,
            position: 0,
            visible: true,
            variation: true,
            options: [
              { id: 201, name: 'مشکی تیتانیوم', slug: 'black-titanium' },
              { id: 203, name: 'سرمه‌ای', slug: 'navy-blue' },
            ],
          },
          {
            id: 2,
            name: 'pa_size',
            label: 'سایز',
            is_taxonomy: true,
            position: 1,
            visible: true,
            variation: true,
            options: [
              { id: 212, name: '42', slug: '42' },
              { id: 213, name: '43', slug: '43' },
            ],
          },
        ],
        variations: [
          {
            id: 1021,
            sku: 'NKE-PEG41-BLK-42',
            status: 'publish',
            attributes: { pa_color: 'black-titanium', pa_size: '42' },
            regular_price: '7900000',
            sale_price: '',
            price: '7900000',
            _aka_cost_price: '5400000',
            profit_margin_percent: 31.65,
            manage_stock: true,
            stock_quantity: 11,
            stock_status: 'instock',
            weight: '0.62',
            image_id: 411,
          },
          {
            id: 1022,
            sku: 'NKE-PEG41-NVY-43',
            status: 'publish',
            attributes: { pa_color: 'navy-blue', pa_size: '43' },
            regular_price: '8100000',
            sale_price: '7850000',
            price: '7850000',
            _aka_cost_price: '5500000',
            profit_margin_percent: 29.94,
            manage_stock: true,
            stock_quantity: 3,
            stock_status: 'instock',
            weight: '0.64',
            image_id: 412,
          },
        ],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [],
        cross_sell_ids: [101],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: '',
        date_created: '2026-10-22T08:00:00Z',
        date_modified: '2026-12-13T16:40:00Z',
        days_since_last_sale: 2,
      },
      {
        id: 103,
        name: 'اسپرسوساز نیمه‌صنعتی دلونگی Dedica EC685',
        slug: 'delonghi-dedica-ec685',
        status: 'publish',
        type: 'simple',
        sku: 'DLG-EC685-SLV',
        description: 'بدنه استیل باریک با فشار بخار ۱۵ بار و نازل بخار حرفه‌ای.',
        short_description: 'طراحی ایتالیایی، فشار ۱۵ بار',
        regular_price: '11500000',
        sale_price: '10800000',
        sale_dates: { from: null, to: null, from_jalali: '', to_jalali: '' },
        _aka_cost_price: '8600000',
        manage_stock: true,
        stock_quantity: 9,
        stock_status: 'instock',
        backorders: 'no',
        weight: '4.2',
        dimensions: { length: '33', width: '15', height: '30' },
        shipping_class_id: 1,
        shipping_class: 'fragile-express',
        categories: [{ id: 18, name: 'لوازم خانه و قهوه', slug: 'home-coffee' }],
        tags: [{ id: 31, name: 'پرفروش', slug: 'bestseller' }],
        image_id: 420,
        image_url: '',
        gallery_ids: [421],
        attributes: [],
        variations: [],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [104],
        cross_sell_ids: [],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: 'پیش از استفاده اولیه، مخزن آب را شستشو دهید.',
        date_created: '2026-09-10T10:15:00Z',
        date_modified: '2026-12-11T10:00:00Z',
        days_since_last_sale: 4,
      },
      {
        id: 104,
        name: 'آسیاب قهوه برقی باراتزا Encore ESP',
        slug: 'baratza-encore-esp',
        status: 'publish',
        type: 'simple',
        sku: 'BRT-ENC-ESP',
        description: 'آسیاب تخصصی اسپرسو و قهوه دمی با تیغه مخروطی فولادی ۴۰ میلی‌متری.',
        short_description: '۴۰ درجه تنظیم دقیق آسیاب',
        regular_price: '9400000',
        sale_price: '',
        sale_dates: { from: null, to: null, from_jalali: '', to_jalali: '' },
        _aka_cost_price: '7200000',
        manage_stock: true,
        stock_quantity: 14,
        stock_status: 'instock',
        backorders: 'no',
        weight: '3.1',
        dimensions: { length: '16', width: '12', height: '35' },
        shipping_class_id: 2,
        shipping_class: 'standard-post',
        categories: [{ id: 18, name: 'لوازم خانه و قهوه', slug: 'home-coffee' }],
        tags: [],
        image_id: 430,
        image_url: '',
        gallery_ids: [],
        attributes: [],
        variations: [],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [],
        cross_sell_ids: [],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: '',
        date_created: '2026-08-05T12:00:00Z',
        date_modified: '2026-10-01T08:00:00Z',
        days_since_last_sale: 63,
      },
      {
        id: 105,
        name: 'پاوربانک انکر 737 با توان ۱۴۰ وات',
        slug: 'anker-737-powercore-24k',
        status: 'publish',
        type: 'simple',
        sku: 'ANK-737-24K',
        description: 'پاوربانک ۲۴۰۰۰ میلی‌آمپر با نمایشگر هوشمند دیجیتال و پشتیبانی از شارژ لپ‌تاپ.',
        short_description: 'خروجی ۱۴۰ وات PD 3.1',
        regular_price: '6900000',
        sale_price: '',
        sale_dates: { from: null, to: null, from_jalali: '', to_jalali: '' },
        _aka_cost_price: '5100000',
        manage_stock: true,
        stock_quantity: 18,
        stock_status: 'instock',
        backorders: 'no',
        weight: '0.63',
        dimensions: { length: '15.5', width: '5.5', height: '4.9' },
        shipping_class_id: 2,
        shipping_class: 'standard-post',
        categories: [{ id: 12, name: 'گوشی و لوازم دیجیتال', slug: 'digital-gadgets' }],
        tags: [{ id: 33, name: 'گارانتی ۱۸ ماهه', slug: 'warranty-18m' }],
        image_id: 440,
        image_url: '',
        gallery_ids: [],
        attributes: [],
        variations: [],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [],
        cross_sell_ids: [],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: '',
        date_created: '2026-07-12T14:00:00Z',
        date_modified: '2026-09-20T09:00:00Z',
        days_since_last_sale: 58,
      },
      {
        id: 106,
        name: 'دسته بازی بی‌سیم DualSense پلی‌استیشن ۵',
        slug: 'ps5-dualsense-controller',
        status: 'publish',
        type: 'simple',
        sku: 'SNY-DS5-WHT',
        description: 'کنترلر اصلی PS5 با بازخورد لمسی هپتیک و تریگرهای تطبیق‌پذیر.',
        short_description: 'رنگ سفید، نسخه اورجینال',
        regular_price: '5400000',
        sale_price: '',
        sale_dates: { from: null, to: null, from_jalali: '', to_jalali: '' },
        _aka_cost_price: '',
        manage_stock: true,
        stock_quantity: 12,
        stock_status: 'instock',
        backorders: 'no',
        weight: '0.28',
        dimensions: { length: '18', width: '16', height: '7' },
        shipping_class_id: 2,
        shipping_class: 'standard-post',
        categories: [{ id: 12, name: 'گوشی و لوازم دیجیتال', slug: 'digital-gadgets' }],
        tags: [{ id: 32, name: 'ارسال سریع', slug: 'fast-ship' }],
        image_id: 403,
        image_url: '',
        gallery_ids: [],
        attributes: [],
        variations: [],
        grouped_products: [],
        external_url: '',
        button_text: '',
        upsell_ids: [],
        cross_sell_ids: [],
        virtual: false,
        downloadable: false,
        downloads: [],
        download_limit: -1,
        download_expiry: -1,
        purchase_note: '',
        date_created: '2026-12-02T10:00:00Z',
        date_modified: '2026-12-10T10:00:00Z',
        days_since_last_sale: 5,
      },
    ];

    this.orders = [
      {
        id: 8423,
        order_number: '8423',
        status: 'processing',
        currency: 'IRT',
        payment_method: 'snapppay',
        payment_method_title: 'اسنپ‌پی (پرداخت اقساطی ۴ قسطه)',
        transaction_id: 'SNP-7721094',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 15900000,
        discount_total: 0,
        shipping_total: 85000,
        tax_total: 0,
        total: 15985000,
        total_refunded: 0,
        _aka_tracking_code: '',
        customer_note: 'سفارش اقساطی اسنپ‌پی - ارسال سریع',
        date_created: '2026-12-15T10:40:00Z',
        customer: {
          user_id: 61,
          full_name: 'نیما کاظمی',
          phone: '09128899001',
          email: 'nima.kazemi@example.ir',
          city: 'شیراز',
        },
        billing: {
          first_name: 'نیما',
          last_name: 'کاظمی',
          state: 'فارس',
          city: 'شیراز',
          address_1: 'بلوار ستارخان، کوچه ۱۲، پلاک ۴۴',
          postcode: '7188743211',
          phone: '09128899001',
          email: 'nima.kazemi@example.ir',
        },
        shipping: {
          first_name: 'نیما',
          last_name: 'کاظمی',
          state: 'فارس',
          city: 'شیراز',
          address_1: 'بلوار ستارخان، کوچه ۱۲، پلاک ۴۴',
          postcode: '7188743211',
          phone: '09128899001',
        },
        line_items: [
          {
            item_id: 10,
            product_id: 101,
            variation_id: 0,
            name: 'هدفون بی‌سیم سونی WH-1000XM5',
            sku: 'SNY-XM5-BLK',
            quantity: 1,
            unit_price: 15900000,
            subtotal: 15900000,
            total: 15900000,
            tax: 0,
            unit_cost: 12400000,
            estimated_profit: 3500000,
          },
        ],
        order_notes: [
          {
            id: 910,
            content: 'تایید اعتبار و قسط اول اسنپ‌پی دریافت شد.',
            author: 'سیستم',
            customer_note: false,
            date_created: '2026-12-15T10:41:00Z',
            jalali_date: formatJalali('2026-12-15T10:41:00Z', true),
          },
        ],
      },
      {
        id: 8422,
        order_number: '8422',
        status: 'completed',
        currency: 'IRT',
        payment_method: 'torobpay',
        payment_method_title: 'ترب‌پی (پرداخت اقساطی ترب)',
        transaction_id: 'TRB-3319820',
        shipping_method: 'تیپاکس اکسپرس',
        subtotal: 10800000,
        discount_total: 0,
        shipping_total: 120000,
        tax_total: 0,
        total: 10920000,
        total_refunded: 0,
        _aka_tracking_code: '67982001458932998811',
        customer_note: '',
        date_created: '2026-12-14T15:10:00Z',
        customer: {
          user_id: 62,
          full_name: 'الهام شریفی',
          phone: '09153337788',
          email: 'elham.sharifi@example.ir',
          city: 'مشهد',
        },
        billing: {
          first_name: 'الهام',
          last_name: 'شریفی',
          state: 'خراسان رضوی',
          city: 'مشهد',
          address_1: 'بلوار وکیل‌آباد، هنرستان ۱۶، پلاک ۹',
          postcode: '9178854321',
          phone: '09153337788',
          email: 'elham.sharifi@example.ir',
        },
        shipping: {
          first_name: 'الهام',
          last_name: 'شریفی',
          state: 'خراسان رضوی',
          city: 'مشهد',
          address_1: 'بلوار وکیل‌آباد، هنرستان ۱۶، پلاک ۹',
          postcode: '9178854321',
          phone: '09153337788',
        },
        line_items: [
          {
            item_id: 11,
            product_id: 103,
            variation_id: 0,
            name: 'اسپرسوساز نیمه‌صنعتی دلونگی Dedica EC685',
            sku: 'DLG-EC685-SLV',
            quantity: 1,
            unit_price: 10800000,
            subtotal: 10800000,
            total: 10800000,
            tax: 0,
            unit_cost: 8600000,
            estimated_profit: 2200000,
          },
        ],
        order_notes: [],
      },
      {
        id: 8421,
        order_number: '8421',
        status: 'processing',
        currency: 'IRT',
        payment_method: 'zarinpal',
        payment_method_title: 'درگاه پرداخت امن زرین‌پال',
        transaction_id: 'ZP-994827165',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 23800000,
        discount_total: 900000,
        shipping_total: 85000,
        tax_total: 0,
        total: 22985000,
        total_refunded: 0,
        _aka_tracking_code: '',
        customer_note: 'لطفاً پیش از ارسال هماهنگ شود.',
        date_created: '2026-12-15T08:15:00Z',
        customer: {
          user_id: 42,
          full_name: 'مهدی رضایی‌پور',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
          city: 'تهران',
        },
        billing: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
        },
        shipping: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
        },
        line_items: [
          {
            item_id: 1,
            product_id: 101,
            variation_id: 0,
            name: 'هدفون بی‌سیم سونی WH-1000XM5',
            sku: 'SNY-XM5-BLK',
            quantity: 1,
            unit_price: 15900000,
            subtotal: 15900000,
            total: 15000000,
            tax: 0,
            unit_cost: 12400000,
            estimated_profit: 2600000,
          },
          {
            item_id: 2,
            product_id: 102,
            variation_id: 1021,
            name: 'کفش دویدن نایکی Pegasus 41 - مشکی تیتانیوم، سایز 42',
            sku: 'NKE-PEG41-BLK-42',
            quantity: 1,
            unit_price: 7900000,
            subtotal: 7900000,
            total: 7900000,
            tax: 0,
            unit_cost: 5400000,
            estimated_profit: 2500000,
          },
        ],
        order_notes: [
          {
            id: 901,
            content: 'پرداخت با موفقیت از طریق زرین‌پال تایید شد. کد پیگیری: ZP-994827165',
            author: 'سیستم',
            customer_note: false,
            date_created: '2026-12-15T08:16:00Z',
            jalali_date: formatJalali('2026-12-15T08:16:00Z', true),
          },
        ],
      },
      {
        id: 8420,
        order_number: '8420',
        status: 'completed',
        currency: 'IRT',
        payment_method: 'zarinpal',
        payment_method_title: 'درگاه پرداخت امن زرین‌پال',
        transaction_id: 'ZP-994810221',
        shipping_method: 'تیپاکس اکسپرس',
        subtotal: 10800000,
        discount_total: 0,
        shipping_total: 120000,
        tax_total: 0,
        total: 10920000,
        total_refunded: 0,
        _aka_tracking_code: '67982001458932104512',
        customer_note: '',
        date_created: '2026-12-13T14:30:00Z',
        customer: {
          user_id: 42,
          full_name: 'مهدی رضایی‌پور',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
          city: 'تهران',
        },
        billing: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
        },
        shipping: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
        },
        line_items: [
          {
            item_id: 3,
            product_id: 103,
            variation_id: 0,
            name: 'اسپرسوساز نیمه‌صنعتی دلونگی Dedica EC685',
            sku: 'DLG-EC685-SLV',
            quantity: 1,
            unit_price: 10800000,
            subtotal: 10800000,
            total: 10800000,
            tax: 0,
            unit_cost: 8600000,
            estimated_profit: 2200000,
          },
        ],
        order_notes: [],
      },
      {
        id: 8419,
        order_number: '8419',
        status: 'completed',
        currency: 'IRT',
        payment_method: 'zibal',
        payment_method_title: 'درگاه پرداخت زیبال',
        transaction_id: 'ZB-44510299',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 15900000,
        discount_total: 0,
        shipping_total: 85000,
        tax_total: 0,
        total: 15985000,
        total_refunded: 0,
        _aka_tracking_code: '67982001458932001190',
        customer_note: '',
        date_created: '2026-12-11T10:10:00Z',
        customer: {
          user_id: 42,
          full_name: 'مهدی رضایی‌پور',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
          city: 'تهران',
        },
        billing: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
          email: 'mahdi.rezaei@example.ir',
        },
        shipping: {
          first_name: 'مهدی',
          last_name: 'رضایی‌پور',
          state: 'تهران',
          city: 'تهران',
          address_1: 'خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۲۴۱۲، واحد ۵',
          postcode: '1511943811',
          phone: '09123456789',
        },
        line_items: [
          {
            item_id: 4,
            product_id: 101,
            variation_id: 0,
            name: 'هدفون بی‌سیم سونی WH-1000XM5',
            sku: 'SNY-XM5-BLK',
            quantity: 1,
            unit_price: 15900000,
            subtotal: 15900000,
            total: 15900000,
            tax: 0,
            unit_cost: 12400000,
            estimated_profit: 3500000,
          },
        ],
        order_notes: [],
      },
      {
        id: 8418,
        order_number: '8418',
        status: 'on-hold',
        currency: 'IRT',
        payment_method: 'bacs',
        payment_method_title: 'کارت به کارت بانکی',
        transaction_id: '',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 7850000,
        discount_total: 0,
        shipping_total: 75000,
        tax_total: 0,
        total: 7925000,
        total_refunded: 0,
        _aka_tracking_code: '',
        customer_note: 'فیش واریزی در واتساپ ارسال شد.',
        date_created: '2026-12-10T17:45:00Z',
        customer: {
          user_id: 57,
          full_name: 'سارا محمدی',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
          city: 'اصفهان',
        },
        billing: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
        },
        shipping: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
        },
        line_items: [
          {
            item_id: 5,
            product_id: 102,
            variation_id: 1022,
            name: 'کفش دویدن نایکی Pegasus 41 - سرمه‌ای، سایز 43',
            sku: 'NKE-PEG41-NVY-43',
            quantity: 1,
            unit_price: 7850000,
            subtotal: 7850000,
            total: 7850000,
            tax: 0,
            unit_cost: 5500000,
            estimated_profit: 2350000,
          },
        ],
        order_notes: [],
      },
      {
        id: 8417,
        order_number: '8417',
        status: 'cancelled',
        currency: 'IRT',
        payment_method: 'zarinpal',
        payment_method_title: 'درگاه پرداخت امن زرین‌پال',
        transaction_id: '',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 7850000,
        discount_total: 0,
        shipping_total: 75000,
        tax_total: 0,
        total: 7925000,
        total_refunded: 0,
        _aka_tracking_code: '',
        customer_note: '',
        date_created: '2026-12-08T09:20:00Z',
        customer: {
          user_id: 57,
          full_name: 'سارا محمدی',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
          city: 'اصفهان',
        },
        billing: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
        },
        shipping: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
        },
        line_items: [
          {
            item_id: 6,
            product_id: 102,
            variation_id: 1022,
            name: 'کفش دویدن نایکی Pegasus 41 - سرمه‌ای، سایز 43',
            sku: 'NKE-PEG41-NVY-43',
            quantity: 1,
            unit_price: 7850000,
            subtotal: 7850000,
            total: 7850000,
            tax: 0,
            unit_cost: 5500000,
            estimated_profit: 2350000,
          },
        ],
        order_notes: [],
      },
      {
        id: 8416,
        order_number: '8416',
        status: 'refunded',
        currency: 'IRT',
        payment_method: 'zarinpal',
        payment_method_title: 'درگاه پرداخت امن زرین‌پال',
        transaction_id: 'ZP-994701122',
        shipping_method: 'پست پیشتاز جمهوری اسلامی ایران',
        subtotal: 7900000,
        discount_total: 0,
        shipping_total: 75000,
        tax_total: 0,
        total: 7975000,
        total_refunded: 7975000,
        _aka_tracking_code: '',
        customer_note: '',
        date_created: '2026-12-03T11:05:00Z',
        customer: {
          user_id: 57,
          full_name: 'سارا محمدی',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
          city: 'اصفهان',
        },
        billing: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
          email: 'sara.mohammadi@example.ir',
        },
        shipping: {
          first_name: 'سارا',
          last_name: 'محمدی',
          state: 'اصفهان',
          city: 'اصفهان',
          address_1: 'خیابان چهارباغ بالا، مجتمع کوثر، طبقه ۳',
          postcode: '8163645129',
          phone: '09132224455',
        },
        line_items: [
          {
            item_id: 7,
            product_id: 102,
            variation_id: 1021,
            name: 'کفش دویدن نایکی Pegasus 41 - مشکی تیتانیوم، سایز 42',
            sku: 'NKE-PEG41-BLK-42',
            quantity: 1,
            unit_price: 7900000,
            subtotal: 7900000,
            total: 7900000,
            tax: 0,
            unit_cost: 5400000,
            estimated_profit: 2500000,
          },
        ],
        order_notes: [],
      },
    ];

    this.logs = [
      {
        id: 1,
        product_id: 101,
        product_name: 'هدفون بی‌سیم سونی WH-1000XM5',
        product_sku: 'SNY-XM5-BLK',
        user_id: 1,
        user_display_name: 'علی کاشی (مدیر فروشگاه)',
        action_type: 'sale_price',
        action_label: ACTION_LABELS_FA.sale_price,
        old_value: '16400000',
        new_value: '15900000',
        created_at: '2026-12-14 11:20:00',
        jalali_date: formatJalali('2026-12-14T11:20:00Z', true),
      },
      {
        id: 2,
        product_id: 1022,
        product_name: 'کفش دویدن نایکی Pegasus 41 - سرمه‌ای، 43',
        product_sku: 'NKE-PEG41-NVY-43',
        user_id: 0,
        user_display_name: 'سیستم / خودکار (کسر موجودی سفارش #8418)',
        action_type: 'stock_quantity',
        action_label: ACTION_LABELS_FA.stock_quantity,
        old_value: '4',
        new_value: '3',
        created_at: '2026-12-10 17:45:00',
        jalali_date: formatJalali('2026-12-10T17:45:00Z', true),
      },
      {
        id: 3,
        product_id: 103,
        product_name: 'اسپرسوساز نیمه‌صنعتی دلونگی Dedica EC685',
        product_sku: 'DLG-EC685-SLV',
        user_id: 1,
        user_display_name: 'علی کاشی (مدیر فروشگاه)',
        action_type: 'cost_price',
        action_label: ACTION_LABELS_FA.cost_price,
        old_value: '8300000',
        new_value: '8600000',
        created_at: '2026-12-09 09:10:00',
        jalali_date: formatJalali('2026-12-09T09:10:00Z', true),
      },
    ];

    this.settings = {
      low_stock_threshold: 5,
      dead_stock_days: 45,
      audit_retention_days: 90,
      analytics_cache_ttl: 900,
      currency_display_mode: 'toman',
      jalali_calendar_enabled: true,
      delete_data_on_uninstall: false,
      deduct_gateway_fees: true,
      gateway_fees: {
        torobpay: 4.0,
        snapppay: 4.0,
        digipay: 4.0,
        tara: 3.5,
        azkivam: 4.5,
        lendo: 4.5,
        zarinpal: 1.0,
        zibal: 1.0,
        idpay: 1.0,
        mellat: 0.0,
        saman: 0.0,
        bacs: 0.0,
        cod: 0.0,
      },
      sender: {
        store_name: 'فروشگاه اینترنتی آکا مدرن',
        province: 'تهران',
        city: 'تهران',
        address: 'خیابان مطهری، نرسیده به میرزای شیرازی، پلاک ۱۸۲، طبقه ۲',
        postal_code: '1587544123',
        phone: '02188776655',
        economic_code: '411654321987',
        national_id: '14008765432',
      },
      payment_gateways: [
        { id: 'torobpay', title: 'ترب‌پی (پرداخت اقساطی ترب)', method_title: 'TorobPay BNPL', enabled: true },
        { id: 'snapppay', title: 'اسنپ‌پی (پرداخت اقساطی اسنپ)', method_title: 'SnappPay BNPL', enabled: true },
        { id: 'digipay', title: 'دیجی‌پی (اعتباری و اقساطی)', method_title: 'DigiPay', enabled: false },
        { id: 'tara', title: 'تارا (پرداخت اقساطی)', method_title: 'Tara BNPL', enabled: false },
        { id: 'zarinpal', title: 'درگاه پرداخت امن زرین‌پال', method_title: 'ZarinPal', enabled: true },
        { id: 'zibal', title: 'درگاه پرداخت زیبال', method_title: 'Zibal', enabled: true },
        { id: 'bacs', title: 'انتقال مستقیم بانکی / کارت به کارت', method_title: 'BACS', enabled: true },
        { id: 'cod', title: 'پرداخت در محل (تهران)', method_title: 'COD', enabled: false },
      ],
      shipping_methods: [
        { instance_id: 1, method_id: 'flat_rate', title: 'پست پیشتاز جمهوری اسلامی ایران', method_title: 'Flat Rate', zone_id: 1, zone_name: 'سراسر ایران', enabled: true },
        { instance_id: 2, method_id: 'flat_rate', title: 'تیپاکس اکسپرس', method_title: 'Flat Rate', zone_id: 1, zone_name: 'سراسر ایران', enabled: true },
        { instance_id: 3, method_id: 'free_shipping', title: 'ارسال رایگان سفارش‌های بالای ۵ میلیون تومان', method_title: 'Free Shipping', zone_id: 1, zone_name: 'سراسر ایران', enabled: true },
      ],
    };
  }

  public addLog(productId: number, productName: string, sku: string, actionType: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal) return;
    const nowIso = new Date().toISOString();
    this.logs.unshift({
      id: this.logs.length > 0 ? Math.max(...this.logs.map((l) => l.id)) + 1 : 1,
      product_id: productId,
      product_name: productName,
      product_sku: sku,
      user_id: 1,
      user_display_name: 'علی کاشی (مدیر فروشگاه)',
      action_type: actionType,
      action_label: ACTION_LABELS_FA[actionType] ?? actionType,
      old_value: oldVal,
      new_value: newVal,
      created_at: nowIso.replace('T', ' ').slice(0, 19),
      jalali_date: formatJalali(nowIso, true),
    });
    this.invalidateCache();
  }

  public invalidateCache(): void {
    this.cacheVersion += 1;
    this.analyticsCache.clear();
  }

  public serializeProductSummary(p: Product) {
    const price = activePrice(p);
    const margin = computeMargin(price, p._aka_cost_price);
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      status: p.status,
      type: p.type,
      sku: p.sku,
      regular_price: p.regular_price,
      sale_price: p.sale_price,
      price,
      _aka_cost_price: p._aka_cost_price,
      profit_amount: margin.profit_amount,
      profit_margin_percent: margin.profit_margin_percent,
      manage_stock: p.manage_stock,
      stock_quantity: p.stock_quantity,
      stock_status: p.stock_status,
      image_url: p.image_url,
      categories: p.categories,
      date_modified: p.date_modified,
      jalali_modified: formatJalali(p.date_modified, true),
    };
  }

  public computeCrmBadge(order: Order) {
    const related = this.orders.filter(
      (o) =>
        (order.customer.user_id > 0 && o.customer.user_id === order.customer.user_id) ||
        (order.customer.phone && o.customer.phone === order.customer.phone) ||
        (order.customer.email && o.customer.email === order.customer.email)
    );
    let completed = 0;
    let cancelledRefunded = 0;
    let totalSpent = 0;
    for (const r of related) {
      if (r.status === 'completed') {
        completed += 1;
        totalSpent += r.total;
      } else if (r.status === 'cancelled' || r.status === 'refunded') {
        cancelledRefunded += 1;
      }
    }
    return {
      completed_orders_count: completed,
      cancelled_refunded_count: cancelledRefunded,
      total_spent: totalSpent,
      loyalty_tier: completed >= 5 ? 'vip' : completed >= 2 ? 'returning' : 'new',
      high_return_risk: cancelledRefunded >= 2 && cancelledRefunded >= completed,
    };
  }

  public getEnrichedSettings() {
    const installedGateways = (this.settings.payment_gateways || []).map((gw: any) => {
      const cls = classifyGateway(gw.id, gw.title);
      return {
        ...gw,
        canonical_id: cls.canonical_id,
        category: cls.category,
        category_label: cls.category_label,
        fee_percent: resolveGatewayFeePercent(gw.id, this.settings, gw.title),
        installed: true,
      };
    });
    const matched = new Set(installedGateways.map((g: any) => g.canonical_id));
    const bnplCatalog = [...installedGateways];
    for (const [slug, meta] of Object.entries(KNOWN_GATEWAYS)) {
      if (matched.has(slug)) continue;
      bnplCatalog.push({
        id: slug,
        canonical_id: slug,
        title: meta.title_fa,
        method_title: meta.title_fa,
        category: meta.category,
        category_label: getCategoryLabel(meta.category),
        fee_percent: resolveGatewayFeePercent(slug, this.settings, meta.title_fa),
        installed: false,
        enabled: false,
      });
    }
    return {
      ...this.settings,
      payment_gateways: installedGateways,
      bnpl_catalog: bnplCatalog,
      system: {
        hpos_enabled: true,
        cache_version: this.cacheVersion,
        next_log_prune_ts: Math.floor(Date.now() / 1000) + 43200,
      },
    };
  }

  public computeAnalytics(startDate: string, endDate: string, period: string, fresh: boolean, paymentGroup = 'all') {
    const cleanGroup = ['all', 'bnpl', 'online', 'offline'].includes(paymentGroup) ? paymentGroup : 'all';
    const key = `${startDate}_${endDate}_${period}_${cleanGroup}`;
    const cached = this.analyticsCache.get(key);
    if (!fresh && cached && cached.version === this.cacheVersion) {
      return {
        hit: true,
        payload: {
          ...cached.payload,
          cache: { hit: true, version: this.cacheVersion, ttl: this.settings.analytics_cache_ttl },
        },
      };
    }

    const paidStatuses = new Set(['processing', 'completed', 'on-hold']);
    const failedStatuses = new Set(['cancelled', 'failed', 'refunded']);
    const deductFees = Boolean(this.settings.deduct_gateway_fees ?? true);

    let grossSales = 0;
    let netSales = 0;
    let totalCogs = 0;
    let grossProfitBeforeFee = 0;
    let estimatedGatewayFees = 0;
    let totalOrdersCount = 0;
    let paidCount = 0;
    let failedCount = 0;

    let cashOnlineTotal = 0;
    let bnplTotal = 0;
    let offlineTotal = 0;
    let allGatewayFeesTotal = 0;

    const gatewayMap = new Map<string, any>();
    const productSales = new Map<number, { product_id: number; name: string; sku: string; qty_sold: number; revenue: number; net_profit: number; stock_quantity: number | null }>();
    const dailyMap = new Map<string, { date: string; jalali_date: string; gross_sales: number; net_sales: number; net_profit: number; orders_count: number }>();

    for (const o of this.orders) {
      const cls = classifyGateway(o.payment_method, o.payment_method_title);
      const matchesGroup = cleanGroup === 'all' || cls.category === cleanGroup;

      if (matchesGroup) totalOrdersCount += 1;

      if (failedStatuses.has(o.status)) {
        if (matchesGroup) failedCount += 1;
        continue;
      }
      if (!paidStatuses.has(o.status)) continue;

      const oGross = Math.max(0, o.total - o.total_refunded);
      const oNet = Math.max(0, o.total - o.total_refunded - o.tax_total - o.shipping_total);
      const feePct = resolveGatewayFeePercent(o.payment_method, this.settings, o.payment_method_title);
      const oFee = Math.round((oGross * feePct) / 100);

      if (cls.category === 'bnpl') bnplTotal += oGross;
      else if (cls.category === 'offline') offlineTotal += oGross;
      else cashOnlineTotal += oGross;
      allGatewayFeesTotal += oFee;

      const gwKey = o.payment_method || cls.canonical_id;
      const existingGw = gatewayMap.get(gwKey) ?? {
        id: gwKey,
        canonical_id: cls.canonical_id,
        title: o.payment_method_title || gwKey,
        category: cls.category,
        category_label: cls.category_label,
        orders_count: 0,
        gross_sales: 0,
        fee_percent: feePct,
        estimated_fee: 0,
        net_after_fee: 0,
      };
      existingGw.orders_count += 1;
      existingGw.gross_sales += oGross;
      existingGw.estimated_fee += oFee;
      existingGw.net_after_fee += Math.max(0, oGross - oFee);
      gatewayMap.set(gwKey, existingGw);

      if (!matchesGroup) continue;

      paidCount += 1;
      let oCogs = 0;
      let oProfit = 0;
      for (const item of o.line_items) {
        const lineCogs = item.unit_cost * item.quantity;
        const lineProfit = item.total - lineCogs;
        oCogs += lineCogs;
        oProfit += lineProfit;
        const existing = productSales.get(item.product_id);
        const prod = this.products.find((p) => p.id === item.product_id);
        if (existing) {
          existing.qty_sold += item.quantity;
          existing.revenue += item.total;
          existing.net_profit += lineProfit;
        } else {
          productSales.set(item.product_id, {
            product_id: item.product_id,
            name: prod ? prod.name : item.name,
            sku: prod ? prod.sku : item.sku,
            qty_sold: item.quantity,
            revenue: item.total,
            net_profit: lineProfit,
            stock_quantity: prod ? prod.stock_quantity : null,
          });
        }
      }
      const oProfitFinal = deductFees ? oProfit - oFee : oProfit;
      grossSales += oGross;
      netSales += oNet;
      totalCogs += oCogs;
      grossProfitBeforeFee += oProfit;
      estimatedGatewayFees += oFee;

      const day = o.date_created.slice(0, 10);
      const dayRow = dailyMap.get(day) ?? {
        date: day,
        jalali_date: formatJalali(day),
        gross_sales: 0,
        net_sales: 0,
        net_profit: 0,
        orders_count: 0,
      };
      dayRow.gross_sales += oGross;
      dayRow.net_sales += oNet;
      dayRow.net_profit += oProfitFinal;
      dayRow.orders_count += 1;
      dailyMap.set(day, dayRow);
    }

    const netProfit = deductFees ? grossProfitBeforeFee - estimatedGatewayFees : grossProfitBeforeFee;

    const threshold = Number(this.settings.low_stock_threshold ?? 5);
    const deadDays = Number(this.settings.dead_stock_days ?? 45);

    const lowStock: any[] = [];
    for (const p of this.products) {
      if (p.manage_stock && p.stock_quantity !== null && p.stock_quantity <= threshold) {
        lowStock.push({
          product_id: p.id,
          parent_id: 0,
          name: p.name,
          sku: p.sku,
          type: p.type,
          stock_quantity: p.stock_quantity,
          stock_status: p.stock_status,
          threshold,
        });
      }
      for (const v of p.variations) {
        if (v.manage_stock && v.stock_quantity !== null && v.stock_quantity <= threshold) {
          lowStock.push({
            product_id: v.id,
            parent_id: p.id,
            name: `${p.name} (${Object.values(v.attributes).join(' / ')})`,
            sku: v.sku,
            type: 'variation',
            stock_quantity: v.stock_quantity,
            stock_status: v.stock_status,
            threshold,
          });
        }
      }
    }

    const deadStock = this.products
      .filter((p) => p.days_since_last_sale >= deadDays && (p.stock_quantity ?? 0) > 0)
      .map((p) => {
        const qty = p.stock_quantity ?? 0;
        const cost = Number(p._aka_cost_price) || 0;
        const reg = Number(p.regular_price) || 0;
        return {
          product_id: p.id,
          name: p.name,
          sku: p.sku,
          type: p.type,
          stock_quantity: qty,
          regular_price: reg,
          _aka_cost_price: cost,
          locked_capital: (cost > 0 ? cost : reg) * qty,
          days_without_sales: p.days_since_last_sale,
        };
      });

    const missingCostCount = this.products.filter((p) => !p._aka_cost_price || Number(p._aka_cost_price) <= 0).length;

    const payload = {
      range: {
        period: period || '30d',
        payment_group: cleanGroup,
        start_date: startDate || '2026-11-16',
        end_date: endDate || '2026-12-15',
        start_jalali: formatJalali(startDate || '2026-11-16'),
        end_jalali: formatJalali(endDate || '2026-12-15'),
      },
      currency: { code: 'IRT', symbol: 'تومان' },
      summary: {
        gross_sales: grossSales,
        net_sales: netSales,
        total_cost_of_goods: totalCogs,
        gross_profit_before_fees: grossProfitBeforeFee,
        estimated_gateway_fees: estimatedGatewayFees,
        deduct_gateway_fees: deductFees,
        calculated_net_profit: netProfit,
        profit_margin_percent: netSales > 0 ? Math.round((netProfit / netSales) * 10000) / 100 : 0,
        total_orders_count: totalOrdersCount,
        paid_orders_count: paidCount,
        failed_cancelled_count: failedCount,
        failed_cancelled_rate: totalOrdersCount > 0 ? Math.round((failedCount / totalOrdersCount) * 10000) / 100 : 0,
        average_order_value: paidCount > 0 ? Math.round(netSales / paidCount) : 0,
      },
      payment_breakdown: {
        cash_online_total: cashOnlineTotal,
        bnpl_total: bnplTotal,
        offline_total: offlineTotal,
        total_gateway_fees: allGatewayFeesTotal,
        gateways: Array.from(gatewayMap.values()).sort((a, b) => b.gross_sales - a.gross_sales),
      },
      action_counts: {
        processing_orders: this.orders.filter((o) => o.status === 'processing').length,
        on_hold_orders: this.orders.filter((o) => o.status === 'on-hold').length,
        low_stock_count: lowStock.length,
        missing_cost_count: missingCostCount,
        dead_stock_count: deadStock.length,
      },
      daily_sales_chart: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      top_selling_products: Array.from(productSales.values())
        .sort((a, b) => b.qty_sold - a.qty_sold || b.revenue - a.revenue)
        .slice(0, 5),
      low_stock_items: lowStock,
      dead_stock_products: deadStock,
      cache: { hit: false, version: this.cacheVersion, ttl: this.settings.analytics_cache_ttl },
    };

    this.analyticsCache.set(key, { version: this.cacheVersion, payload });
    return { hit: false, payload };
  }

  public nextEntityId(): number {
    this.nextId += 1;
    return this.nextId;
  }
}

export function createSandboxRouter(): { router: Router; sandbox: WooPanelSandbox } {
  const router = express.Router();
  const sandbox = new WooPanelSandbox();

  // Security middleware replicating PHP BaseController::check_permissions (manage_woocommerce + X-WP-Nonce).
  router.use((req: Request, res: Response, next) => {
    const nonce = (req.header('X-WP-Nonce') || (req.query._wpnonce as string) || '').trim();
    if (!nonce || nonce !== VALID_SANDBOX_NONCE) {
      res.status(403).json({
        code: 'aka_invalid_nonce',
        message: 'توکن امنیتی درخواست (X-WP-Nonce) نامعتبر یا منقضی شده است.',
        data: { status: 403, expected_sandbox_nonce: VALID_SANDBOX_NONCE },
      });
      return;
    }
    next();
  });

  // 1. GET /analytics/overview
  router.get('/analytics/overview', (req, res) => {
    const startDate = String(req.query.start_date || '2026-11-16');
    const endDate = String(req.query.end_date || '2026-12-15');
    const period = String(req.query.period || '30d');
    const paymentGroup = String(req.query.payment_group || 'all');
    const fresh = req.query.fresh === 'true' || req.query.fresh === '1';

    const { hit, payload } = sandbox.computeAnalytics(startDate, endDate, period, fresh, paymentGroup);
    res.setHeader('X-AKA-Cache', hit ? 'HIT' : 'MISS');
    res.json({ success: true, data: payload });
  });

  // 2. GET /products
  router.get('/products', (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page || 20)));
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const stockStatus = String(req.query.stock_status || '').trim();
    const type = String(req.query.type || '').trim();
    const status = String(req.query.status || '').trim();
    const missingCost = String(req.query.missing_cost || '').trim();
    const orderby = String(req.query.orderby || 'date').trim();
    const order = String(req.query.order || 'DESC').trim().toUpperCase();

    let filtered = [...sandbox.products];
    if (search) {
      filtered = filtered.filter(
        (p) => p.name.toLowerCase().includes(search) || p.sku.toLowerCase().includes(search)
      );
    }
    if (category) {
      filtered = filtered.filter((p) =>
        p.categories.some((c) => c.slug === category || String(c.id) === category)
      );
    }
    if (stockStatus) {
      filtered = filtered.filter((p) => p.stock_status === stockStatus);
    }
    if (type) {
      filtered = filtered.filter((p) => p.type === type);
    }
    if (status && status !== 'any') {
      filtered = filtered.filter((p) => p.status === status);
    }
    if (missingCost === '1' || missingCost === 'true' || missingCost === 'yes') {
      filtered = filtered.filter((p) => !p._aka_cost_price || Number(p._aka_cost_price) <= 0);
    }

    const dir = order === 'ASC' ? 1 : -1;
    filtered.sort((a, b) => {
      if (orderby === 'price') {
        const pa = Number(activePrice(a)) || 0;
        const pb = Number(activePrice(b)) || 0;
        return (pa - pb) * dir;
      }
      if (orderby === 'title') {
        return a.name.localeCompare(b.name, 'fa') * dir;
      }
      if (orderby === 'stock') {
        return ((a.stock_quantity ?? 0) - (b.stock_quantity ?? 0)) * dir;
      }
      return a.date_created.localeCompare(b.date_created) * dir;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const items = filtered.slice((page - 1) * perPage, page * perPage).map((p) => sandbox.serializeProductSummary(p));

    res.setHeader('X-WP-Total', String(total));
    res.setHeader('X-WP-TotalPages', String(totalPages));
    res.json({
      success: true,
      data: { items, total, page, per_page: perPage, total_pages: totalPages },
    });
  });

  // PATCH /products/quick-update
  router.patch('/products/quick-update', (req, res) => {
    const body = req.body || {};
    const updatedItems: any[] = [];
    const errors: any[] = [];

    const applyFields = (pid: number, fields: Record<string, any>) => {
      const product = sandbox.products.find((p) => p.id === pid);
      if (!product) {
        errors.push({ id: pid, message: `محصول #${pid} یافت نشد.` });
        return;
      }
      if (fields.regular_price !== undefined) {
        sandbox.addLog(product.id, product.name, product.sku, 'regular_price', product.regular_price, String(fields.regular_price));
        product.regular_price = String(fields.regular_price);
      }
      if (fields.sale_price !== undefined) {
        sandbox.addLog(product.id, product.name, product.sku, 'sale_price', product.sale_price, String(fields.sale_price));
        product.sale_price = String(fields.sale_price);
      }
      if (fields._aka_cost_price !== undefined) {
        sandbox.addLog(product.id, product.name, product.sku, 'cost_price', product._aka_cost_price, String(fields._aka_cost_price));
        product._aka_cost_price = String(fields._aka_cost_price);
      }
      if (fields.stock_quantity !== undefined && fields.stock_quantity !== null) {
        const prevQty = product.stock_quantity === null ? '' : String(product.stock_quantity);
        const nextQty = Number(fields.stock_quantity);
        sandbox.addLog(product.id, product.name, product.sku, 'stock_quantity', prevQty, String(nextQty));
        product.manage_stock = true;
        product.stock_quantity = nextQty;
        product.stock_status = nextQty > 0 ? 'instock' : 'outofstock';
      }
      if (fields.status) {
        product.status = String(fields.status);
      }
      product.date_modified = new Date().toISOString();
      updatedItems.push(sandbox.serializeProductSummary(product));
    };

    if (Array.isArray(body.items)) {
      for (const entry of body.items) {
        if (entry?.id) applyFields(Number(entry.id), entry);
      }
    }

    if (Array.isArray(body.product_ids)) {
      for (const pid of body.product_ids) {
        applyFields(Number(pid), body);
      }
    }

    let bulkAdjustment: any = null;
    if (body.bulk_category_adjustment) {
      const rule = body.bulk_category_adjustment;
      const catId = Number(rule.category_id);
      const op = String(rule.operation || '');
      const amount = Number(rule.amount || 0);
      const field = String(rule.target_field || 'regular_price');
      const roundTo = Number(rule.round_to || 0);
      const cat = sandbox.categories.find((c) => c.id === catId);
      if (!cat || amount <= 0) {
        res.status(400).json({ code: 'aka_invalid_bulk_rule', message: 'پارامترهای تغییر قیمت گروهی نامعتبر است.' });
        return;
      }

      const affected: any[] = [];
      for (const p of sandbox.products) {
        if (!p.categories.some((c) => c.id === catId)) continue;
        const currRaw = field === 'sale_price' ? p.sale_price : field === '_aka_cost_price' ? p._aka_cost_price : p.regular_price;
        const curr = Number(currRaw);
        if (!curr) continue;
        let next = curr;
        if (op === 'increase_percent') next = curr * (1 + amount / 100);
        if (op === 'decrease_percent') next = curr * Math.max(0, 1 - amount / 100);
        if (op === 'increase_fixed') next = curr + amount;
        if (op === 'decrease_fixed') next = Math.max(0, curr - amount);
        if (roundTo > 0) next = Math.round(next / roundTo) * roundTo;
        else next = Math.round(next);

        applyFields(p.id, { [field]: String(next) });
        affected.push(sandbox.serializeProductSummary(p));
      }

      bulkAdjustment = {
        category_id: catId,
        category_name: cat.name,
        operation: op,
        amount,
        target_field: field,
        affected_count: affected.length,
      };
    }

    res.json({
      success: true,
      data: {
        updated_count: updatedItems.length,
        updated_items: updatedItems,
        bulk_adjustment: bulkAdjustment,
        errors,
      },
    });
  });

  // GET /products/:id
  router.get('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const product = sandbox.products.find((p) => p.id === id);
    if (!product) {
      res.status(404).json({ code: 'aka_product_not_found', message: 'محصول مورد نظر یافت نشد.' });
      return;
    }
    const summary = sandbox.serializeProductSummary(product);
    res.json({
      success: true,
      data: {
        ...product,
        ...summary,
        jalali_created: formatJalali(product.date_created, true),
      },
    });
  });

  // POST /products
  router.post('/products', (req, res) => {
    const body = req.body || {};
    if (!body.name) {
      res.status(400).json({ code: 'aka_missing_product_name', message: 'نام محصول برای ایجاد الزامی است.' });
      return;
    }
    const id = sandbox.nextEntityId();
    const now = new Date().toISOString();
    const catIds: number[] = Array.isArray(body.categories) ? body.categories.map(Number) : [];
    const cats = sandbox.categories
      .filter((c) => catIds.includes(c.id))
      .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
    const tagIds: number[] = Array.isArray(body.tags) ? body.tags.map(Number) : [];
    const prodTags = sandbox.tags
      .filter((t) => tagIds.includes(t.id))
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug }));

    const fromDate = body.sale_dates?.from || null;
    const toDate = body.sale_dates?.to || null;

    const created: Product = {
      id,
      name: String(body.name),
      slug: String(body.slug || `product-${id}`),
      status: String(body.status || 'publish'),
      type: (['simple', 'variable', 'grouped', 'external'].includes(body.type) ? body.type : 'simple'),
      sku: String(body.sku || `AKA-${id}`),
      description: String(body.description || ''),
      short_description: String(body.short_description || ''),
      regular_price: String(body.regular_price ?? '0'),
      sale_price: String(body.sale_price ?? ''),
      sale_dates: {
        from: fromDate,
        to: toDate,
        from_jalali: fromDate ? formatJalali(fromDate) : '',
        to_jalali: toDate ? formatJalali(toDate) : '',
      },
      _aka_cost_price: String(body._aka_cost_price ?? ''),
      manage_stock: Boolean(body.manage_stock ?? true),
      stock_quantity: body.stock_quantity !== undefined && body.stock_quantity !== null ? Number(body.stock_quantity) : 10,
      stock_status: (body.stock_status || 'instock'),
      backorders: body.backorders || 'no',
      weight: String(body.weight || ''),
      dimensions: body.dimensions || { length: '', width: '', height: '' },
      shipping_class_id: Number(body.shipping_class_id || 0),
      shipping_class: String(body.shipping_class || ''),
      categories: cats,
      tags: prodTags,
      image_id: Number(body.image_id || 0),
      image_url: String(body.image_url || ''),
      gallery_ids: Array.isArray(body.gallery_ids) ? body.gallery_ids.map(Number) : [],
      attributes: Array.isArray(body.attributes) ? body.attributes : [],
      variations: Array.isArray(body.variations) ? body.variations : [],
      grouped_products: Array.isArray(body.grouped_products) ? body.grouped_products.map(Number) : [],
      external_url: String(body.external_url || ''),
      button_text: String(body.button_text || ''),
      upsell_ids: Array.isArray(body.upsell_ids) ? body.upsell_ids.map(Number) : [],
      cross_sell_ids: Array.isArray(body.cross_sell_ids) ? body.cross_sell_ids.map(Number) : [],
      virtual: Boolean(body.virtual),
      downloadable: Boolean(body.downloadable),
      downloads: Array.isArray(body.downloads) ? body.downloads : [],
      download_limit: -1,
      download_expiry: -1,
      purchase_note: String(body.purchase_note || ''),
      date_created: now,
      date_modified: now,
      days_since_last_sale: 0,
    };

    sandbox.products.unshift(created);
    sandbox.invalidateCache();
    res.status(201).json({ success: true, data: { ...created, ...sandbox.serializeProductSummary(created) } });
  });

  // PUT /products/:id
  router.put('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const product = sandbox.products.find((p) => p.id === id);
    if (!product) {
      res.status(404).json({ code: 'aka_product_not_found', message: 'محصول مورد نظر برای ویرایش یافت نشد.' });
      return;
    }
    const b = req.body || {};
    if (b.regular_price !== undefined) {
      sandbox.addLog(product.id, product.name, product.sku, 'regular_price', product.regular_price, String(b.regular_price));
      product.regular_price = String(b.regular_price);
    }
    if (b.sale_price !== undefined) {
      sandbox.addLog(product.id, product.name, product.sku, 'sale_price', product.sale_price, String(b.sale_price));
      product.sale_price = String(b.sale_price);
    }
    if (b._aka_cost_price !== undefined) {
      sandbox.addLog(product.id, product.name, product.sku, 'cost_price', product._aka_cost_price, String(b._aka_cost_price));
      product._aka_cost_price = String(b._aka_cost_price);
    }
    if (b.stock_quantity !== undefined && b.stock_quantity !== null) {
      sandbox.addLog(product.id, product.name, product.sku, 'stock_quantity', String(product.stock_quantity ?? ''), String(b.stock_quantity));
      product.stock_quantity = Number(b.stock_quantity);
    }
    if (b.stock_status !== undefined && b.stock_status !== product.stock_status) {
      sandbox.addLog(product.id, product.name, product.sku, 'stock_status', product.stock_status, String(b.stock_status));
      product.stock_status = b.stock_status;
    }

    if (b.name !== undefined) product.name = String(b.name);
    if (b.slug !== undefined) product.slug = String(b.slug);
    if (b.status !== undefined) product.status = String(b.status);
    if (b.type !== undefined && ['simple', 'variable', 'grouped', 'external'].includes(b.type)) {
      product.type = b.type;
    }
    if (b.sku !== undefined) product.sku = String(b.sku);
    if (b.description !== undefined) product.description = String(b.description);
    if (b.short_description !== undefined) product.short_description = String(b.short_description);
    if (b.sale_dates && typeof b.sale_dates === 'object') {
      const fromDate = b.sale_dates.from || null;
      const toDate = b.sale_dates.to || null;
      product.sale_dates = {
        from: fromDate,
        to: toDate,
        from_jalali: fromDate ? formatJalali(fromDate) : '',
        to_jalali: toDate ? formatJalali(toDate) : '',
      };
    }
    if (b.manage_stock !== undefined) product.manage_stock = Boolean(b.manage_stock);
    if (b.backorders !== undefined) product.backorders = b.backorders;
    if (b.weight !== undefined) product.weight = String(b.weight);
    if (b.dimensions && typeof b.dimensions === 'object') {
      product.dimensions = {
        length: String(b.dimensions.length ?? ''),
        width: String(b.dimensions.width ?? ''),
        height: String(b.dimensions.height ?? ''),
      };
    }
    if (b.shipping_class_id !== undefined) product.shipping_class_id = Number(b.shipping_class_id);
    if (Array.isArray(b.categories)) {
      const catIds = b.categories.map((c: any) => (typeof c === 'object' ? Number(c.id) : Number(c)));
      product.categories = sandbox.categories
        .filter((c) => catIds.includes(c.id))
        .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
    }
    if (Array.isArray(b.tags)) {
      const tagIds = b.tags.map((t: any) => (typeof t === 'object' ? Number(t.id) : Number(t)));
      product.tags = sandbox.tags
        .filter((t) => tagIds.includes(t.id))
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }));
    }
    if (b.image_id !== undefined) product.image_id = Number(b.image_id);
    if (b.image_url !== undefined) product.image_url = String(b.image_url);
    if (Array.isArray(b.gallery_ids)) product.gallery_ids = b.gallery_ids.map(Number);
    if (Array.isArray(b.attributes)) product.attributes = b.attributes;
    if (Array.isArray(b.variations)) {
      product.variations = b.variations.map((v: any) => {
        const reg = String(v.regular_price ?? '0');
        const sale = String(v.sale_price ?? '');
        const eff = sale && Number(sale) > 0 ? sale : reg;
        const cost = String(v._aka_cost_price ?? '');
        const m = computeMargin(eff, cost);
        return {
          ...v,
          id: Number(v.id || sandbox.nextEntityId()),
          regular_price: reg,
          sale_price: sale,
          price: eff,
          _aka_cost_price: cost,
          profit_margin_percent: m.profit_margin_percent,
          stock_quantity: v.stock_quantity !== null && v.stock_quantity !== undefined ? Number(v.stock_quantity) : null,
          stock_status: v.stock_quantity !== null && Number(v.stock_quantity) <= 0 ? 'outofstock' : (v.stock_status || 'instock'),
        };
      });
    }
    if (Array.isArray(b.grouped_products)) product.grouped_products = b.grouped_products.map(Number);
    if (b.external_url !== undefined) product.external_url = String(b.external_url);
    if (b.button_text !== undefined) product.button_text = String(b.button_text);
    if (Array.isArray(b.upsell_ids)) product.upsell_ids = b.upsell_ids.map(Number);
    if (Array.isArray(b.cross_sell_ids)) product.cross_sell_ids = b.cross_sell_ids.map(Number);
    if (b.virtual !== undefined) product.virtual = Boolean(b.virtual);
    if (b.downloadable !== undefined) product.downloadable = Boolean(b.downloadable);
    if (Array.isArray(b.downloads)) product.downloads = b.downloads;
    if (b.purchase_note !== undefined) product.purchase_note = String(b.purchase_note);

    product.date_modified = new Date().toISOString();
    sandbox.invalidateCache();
    res.json({ success: true, data: { ...product, ...sandbox.serializeProductSummary(product) } });
  });

  // POST /products/:id/generate-variations
  router.post('/products/:id/generate-variations', (req, res) => {
    const id = Number(req.params.id);
    const product = sandbox.products.find((p) => p.id === id);
    if (!product || product.type !== 'variable') {
      res.status(400).json({ code: 'aka_not_variable_product', message: 'تولید خودکار متغیر فقط برای محصولات متغیر امکان‌پذیر است.' });
      return;
    }
    const b = req.body || {};
    const sets: Array<[string, string[]]> = Array.isArray(b.attributes)
      ? b.attributes.map((a: any) => [String(a.name), (a.options || []).map(String)])
      : product.attributes
          .filter((a) => a.variation)
          .map((a) => [a.name, a.options.map((o) => (typeof o === 'string' ? o : o.slug))]);

    let combos: Array<Record<string, string>> = [{}];
    for (const [key, vals] of sets) {
      const next: Array<Record<string, string>> = [];
      for (const c of combos) {
        for (const v of vals) {
          next.push({ ...c, [key]: v });
        }
      }
      combos = next;
    }

    const existingSigs = new Set(
      product.variations.map((v) => JSON.stringify(Object.entries(v.attributes).sort()))
    );
    const createdIds: number[] = [];
    let skipped = 0;

    for (const combo of combos) {
      const sig = JSON.stringify(Object.entries(combo).sort());
      if (existingSigs.has(sig)) {
        skipped += 1;
        continue;
      }
      const vid = sandbox.nextEntityId();
      const reg = String(b.default_regular_price ?? product.regular_price ?? '0');
      const cost = String(b.default_cost_price ?? product._aka_cost_price ?? '0');
      const qty = b.default_stock_quantity !== undefined ? Number(b.default_stock_quantity) : 5;
      const m = computeMargin(reg, cost);
      product.variations.push({
        id: vid,
        sku: `${product.sku}-${Object.values(combo).join('-').toUpperCase()}`,
        status: 'publish',
        attributes: combo,
        regular_price: reg,
        sale_price: '',
        price: reg,
        _aka_cost_price: cost,
        profit_margin_percent: m.profit_margin_percent,
        manage_stock: true,
        stock_quantity: qty,
        stock_status: qty > 0 ? 'instock' : 'outofstock',
        weight: product.weight,
        image_id: product.image_id,
      });
      createdIds.push(vid);
    }

    sandbox.invalidateCache();
    res.status(201).json({
      success: true,
      data: {
        product_id: product.id,
        created_count: createdIds.length,
        skipped_count: skipped,
        created_ids: createdIds,
        variations: product.variations,
      },
    });
  });

  // POST /products/:id/duplicate
  router.post('/products/:id/duplicate', (req, res) => {
    const id = Number(req.params.id);
    const src = sandbox.products.find((p) => p.id === id);
    if (!src) {
      res.status(404).json({ code: 'aka_product_not_found', message: 'محصول مبدا برای کپی یافت نشد.' });
      return;
    }
    const newId = sandbox.nextEntityId();
    const copy: Product = structuredClone(src);
    copy.id = newId;
    copy.name = `${src.name} (کپی)`;
    copy.slug = `${src.slug}-copy-${newId}`;
    copy.status = 'draft';
    copy.sku = src.sku ? `${src.sku}-COPY-${newId}` : '';
    copy.variations = copy.variations.map((v) => ({
      ...v,
      id: sandbox.nextEntityId(),
      sku: v.sku ? `${v.sku}-COPY` : '',
    }));
    copy.date_created = new Date().toISOString();
    copy.date_modified = copy.date_created;
    sandbox.products.unshift(copy);
    sandbox.invalidateCache();
    res.status(201).json({ success: true, data: { ...copy, ...sandbox.serializeProductSummary(copy) } });
  });

  // DELETE /products/:id
  router.delete('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const force = req.query.force === 'true' || req.query.force === '1';
    const idx = sandbox.products.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ code: 'aka_product_not_found', message: 'محصول مورد نظر برای حذف یافت نشد.' });
      return;
    }
    const [removed] = sandbox.products.splice(idx, 1);
    sandbox.invalidateCache();
    res.json({ success: true, data: { deleted: true, force, product_id: id, name: removed.name } });
  });

  // 3. GET /orders
  router.get('/orders', (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page || 20)));
    const status = String(req.query.status || 'all');
    const search = String(req.query.search || '').trim().toLowerCase();
    const paymentGroup = String(req.query.payment_group || 'all').trim().toLowerCase();
    const paymentMethod = String(req.query.payment_method || '').trim().toLowerCase();

    let filtered = [...sandbox.orders];
    if (status && status !== 'all') {
      filtered = filtered.filter((o) => o.status === status);
    }
    if (paymentGroup && paymentGroup !== 'all') {
      filtered = filtered.filter((o) => classifyGateway(o.payment_method, o.payment_method_title).category === paymentGroup);
    }
    if (paymentMethod) {
      filtered = filtered.filter((o) => {
        const cls = classifyGateway(o.payment_method, o.payment_method_title);
        return o.payment_method.toLowerCase() === paymentMethod || cls.canonical_id === paymentMethod;
      });
    }
    if (search) {
      filtered = filtered.filter(
        (o) =>
          String(o.id).includes(search.replace('#', '')) ||
          o.customer.full_name.toLowerCase().includes(search) ||
          o.customer.phone.includes(search)
      );
    }

    const tabs = ['processing', 'on-hold', 'pending', 'completed', 'cancelled', 'refunded'];
    const statusCounts: Record<string, number> = {};
    for (const t of tabs) {
      statusCounts[t] = sandbox.orders.filter((o) => o.status === t).length;
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const items = filtered.slice((page - 1) * perPage, page * perPage).map((o) => {
      const cls = classifyGateway(o.payment_method, o.payment_method_title);
      const feePct = resolveGatewayFeePercent(o.payment_method, sandbox.settings, o.payment_method_title);
      return {
        id: o.id,
        order_number: o.order_number,
        status: o.status,
        status_label: STATUS_LABELS_FA[o.status] ?? o.status,
        total: o.total,
        currency: o.currency,
        items_count: o.line_items.reduce((sum, i) => sum + i.quantity, 0),
        payment_method: o.payment_method,
        payment_method_title: o.payment_method_title,
        payment_category: cls.category,
        payment_category_label: cls.category_label,
        fee_percent: feePct,
        estimated_gateway_fee: Math.round((o.total * feePct) / 100),
        _aka_tracking_code: o._aka_tracking_code,
        customer: o.customer,
        crm_badge: sandbox.computeCrmBadge(o),
        date_created: o.date_created,
        jalali_date: formatJalali(o.date_created, true),
      };
    });

    res.json({
      success: true,
      data: { items, total, page, per_page: perPage, total_pages: totalPages, status_counts: statusCounts },
    });
  });

  // GET /orders/:id
  router.get('/orders/:id', (req, res) => {
    const id = Number(req.params.id);
    const o = sandbox.orders.find((ord) => ord.id === id);
    if (!o) {
      res.status(404).json({ code: 'aka_order_not_found', message: 'سفارش مورد نظر یافت نشد.' });
      return;
    }
    const cls = classifyGateway(o.payment_method, o.payment_method_title);
    const feePct = resolveGatewayFeePercent(o.payment_method, sandbox.settings, o.payment_method_title);
    res.json({
      success: true,
      data: {
        ...o,
        status_label: STATUS_LABELS_FA[o.status] ?? o.status,
        payment_category: cls.category,
        payment_category_label: cls.category_label,
        fee_percent: feePct,
        estimated_gateway_fee: Math.round((o.total * feePct) / 100),
        crm_badge: sandbox.computeCrmBadge(o),
        jalali_date: formatJalali(o.date_created, true),
      },
    });
  });

  // PATCH /orders/:id/status
  router.patch('/orders/:id/status', (req, res) => {
    const id = Number(req.params.id);
    const o = sandbox.orders.find((ord) => ord.id === id);
    if (!o) {
      res.status(404).json({ code: 'aka_order_not_found', message: 'سفارش مورد نظر یافت نشد.' });
      return;
    }
    const b = req.body || {};
    const prevStatus = o.status;
    let trackingFired = false;

    const tracking = String(b._aka_tracking_code ?? b.tracking_code ?? '').trim();
    if (tracking) {
      o._aka_tracking_code = tracking;
      trackingFired = true;
      o.order_notes.unshift({
        id: sandbox.nextEntityId(),
        content: `کد رهگیری پستی ثبت شد: ${tracking}`,
        author: 'AKA WooPanel',
        customer_note: true,
        date_created: new Date().toISOString(),
        jalali_date: formatJalali(new Date().toISOString(), true),
      });
    }

    if (b.status && STATUS_LABELS_FA[b.status]) {
      o.status = b.status;
    }

    const note = String(b.note ?? '').trim();
    if (note) {
      const nowIso = new Date().toISOString();
      o.order_notes.unshift({
        id: sandbox.nextEntityId(),
        content: note,
        author: 'علی کاشی (مدیر فروشگاه)',
        customer_note: Boolean(b.customer_note),
        date_created: nowIso,
        jalali_date: formatJalali(nowIso, true),
      });
    }

    sandbox.invalidateCache();
    res.json({
      success: true,
      data: {
        order_id: o.id,
        previous_status: prevStatus,
        status: o.status,
        status_label: STATUS_LABELS_FA[o.status] ?? o.status,
        _aka_tracking_code: o._aka_tracking_code,
        tracking_hook_fired: trackingFired,
        hook_name: trackingFired ? 'aka_woopanel_tracking_added' : null,
        updated_at: new Date().toISOString(),
      },
    });
  });

  // GET /orders/:id/print-data
  router.get('/orders/:id/print-data', (req, res) => {
    const id = Number(req.params.id);
    const o = sandbox.orders.find((ord) => ord.id === id);
    if (!o) {
      res.status(404).json({ code: 'aka_order_not_found', message: 'سفارش برای دریافت اطلاعات چاپ یافت نشد.' });
      return;
    }

    res.json({
      success: true,
      data: {
        order_id: o.id,
        order_number: o.order_number,
        invoice_no: `AKA-${o.order_number}`,
        dates: {
          iso: o.date_created,
          jalali: formatJalali(o.date_created, true),
          jalali_human: '۲۴ آذر ۱۴۰۵',
          printed_at: formatJalali(new Date().toISOString(), true),
        },
        currency: { code: 'IRT', symbol: 'تومان' },
        sender: sandbox.settings.sender,
        recipient: {
          full_name: o.customer.full_name,
          province: o.shipping.state || o.billing.state,
          city: o.shipping.city || o.billing.city,
          address: o.shipping.address_1 || o.billing.address_1,
          postal_code: o.shipping.postcode || o.billing.postcode,
          phone: o.shipping.phone || o.billing.phone,
          email: o.customer.email,
        },
        invoice: {
          items: o.line_items.map((item, idx) => ({
            row: idx + 1,
            product_id: item.product_id,
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            discount: Math.max(0, item.subtotal - item.total),
            tax: item.tax,
            line_total: item.total + item.tax,
          })),
          subtotal: o.subtotal,
          discount_total: o.discount_total,
          shipping_total: o.shipping_total,
          tax_total: o.tax_total,
          grand_total: o.total,
          payment_method: o.payment_method_title,
          is_paid: o.status === 'processing' || o.status === 'completed',
          customer_note: o.customer_note,
        },
        shipping_label: {
          carrier: o.shipping_method,
          tracking_code: o._aka_tracking_code,
          barcode_value: o._aka_tracking_code || `AKA${String(o.id).padStart(10, '0')}`,
          package_weight: 0.87,
          weight_unit: 'kg',
          cod_amount: o.payment_method === 'cod' ? o.total : 0,
          items_count: o.line_items.reduce((s, i) => s + i.quantity, 0),
        },
      },
    });
  });

  // 4. Taxonomies CRUD
  router.get('/taxonomies/categories', (req, res) => {
    const q = String(req.query.search || '').trim().toLowerCase();
    const list = q
      ? sandbox.categories.filter((c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q))
      : sandbox.categories;
    res.json({ success: true, data: { items: list, total: list.length } });
  });
  router.post('/taxonomies/categories', (req, res) => {
    const b = req.body || {};
    if (!b.name) {
      res.status(400).json({ code: 'aka_missing_name', message: 'نام دسته‌بندی الزامی است.' });
      return;
    }
    const item: CategoryItem = {
      id: sandbox.nextEntityId(),
      name: String(b.name),
      slug: String(b.slug || `cat-${Date.now()}`),
      parent: Number(b.parent || 0),
      description: String(b.description || ''),
      count: 0,
      thumbnail_id: Number(b.thumbnail_id || 0),
    };
    sandbox.categories.push(item);
    res.status(201).json({ success: true, data: item });
  });
  router.put('/taxonomies/categories/:id', (req, res) => {
    const cat = sandbox.categories.find((c) => c.id === Number(req.params.id));
    if (!cat) {
      res.status(404).json({ code: 'aka_category_not_found', message: 'دسته‌بندی یافت نشد.' });
      return;
    }
    if (req.body?.name) cat.name = String(req.body.name);
    if (req.body?.slug) cat.slug = String(req.body.slug);
    if (req.body?.parent !== undefined) cat.parent = Number(req.body.parent);
    if (req.body?.description !== undefined) cat.description = String(req.body.description);
    if (req.body?.thumbnail_id !== undefined) cat.thumbnail_id = Number(req.body.thumbnail_id);
    res.json({ success: true, data: cat });
  });
  router.delete('/taxonomies/categories/:id', (req, res) => {
    const idx = sandbox.categories.findIndex((c) => c.id === Number(req.params.id));
    if (idx === -1) {
      res.status(404).json({ code: 'aka_category_not_found', message: 'دسته‌بندی یافت نشد.' });
      return;
    }
    sandbox.categories.splice(idx, 1);
    res.json({ success: true, data: { deleted: true, id: Number(req.params.id) } });
  });

  router.get('/taxonomies/tags', (req, res) => {
    const q = String(req.query.search || '').trim().toLowerCase();
    const list = q
      ? sandbox.tags.filter((t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q))
      : sandbox.tags;
    res.json({ success: true, data: { items: list, total: list.length } });
  });
  router.post('/taxonomies/tags', (req, res) => {
    const b = req.body || {};
    if (!b.name) {
      res.status(400).json({ code: 'aka_missing_tag_name', message: 'نام برچسب الزامی است.' });
      return;
    }
    const tag: TagItem = {
      id: sandbox.nextEntityId(),
      name: String(b.name),
      slug: String(b.slug || `tag-${Date.now()}`),
      description: String(b.description || ''),
      count: 0,
    };
    sandbox.tags.push(tag);
    res.status(201).json({ success: true, data: tag });
  });
  router.put('/taxonomies/tags/:id', (req, res) => {
    const tag = sandbox.tags.find((t) => t.id === Number(req.params.id));
    if (!tag) {
      res.status(404).json({ code: 'aka_tag_not_found', message: 'برچسب یافت نشد.' });
      return;
    }
    if (req.body?.name) tag.name = String(req.body.name);
    if (req.body?.slug) tag.slug = String(req.body.slug);
    if (req.body?.description !== undefined) tag.description = String(req.body.description);
    res.json({ success: true, data: tag });
  });
  router.delete('/taxonomies/tags/:id', (req, res) => {
    const idx = sandbox.tags.findIndex((t) => t.id === Number(req.params.id));
    if (idx === -1) {
      res.status(404).json({ code: 'aka_tag_not_found', message: 'برچسب یافت نشد.' });
      return;
    }
    sandbox.tags.splice(idx, 1);
    res.json({ success: true, data: { deleted: true, id: Number(req.params.id) } });
  });

  router.get('/taxonomies/attributes', (_req, res) => {
    res.json({ success: true, data: { items: sandbox.attributes, total: sandbox.attributes.length } });
  });
  router.post('/taxonomies/attributes', (req, res) => {
    const b = req.body || {};
    if (!b.name) {
      res.status(400).json({ code: 'aka_missing_attr_name', message: 'عنوان ویژگی الزامی است.' });
      return;
    }
    const rawSlug = String(b.slug || b.name).replace(/^pa_/, '').toLowerCase();
    const attr: GlobalAttrItem = {
      id: sandbox.nextEntityId(),
      name: String(b.name),
      slug: `pa_${rawSlug}`,
      raw_slug: rawSlug,
      type: String(b.type || 'select'),
      order_by: 'menu_order',
      has_archives: Boolean(b.has_archives),
      terms: Array.isArray(b.terms)
        ? b.terms.map((t: string) => ({ id: sandbox.nextEntityId(), name: String(t), slug: String(t).toLowerCase(), count: 0 }))
        : [],
    };
    sandbox.attributes.push(attr);
    res.status(201).json({ success: true, data: attr });
  });
  router.put('/taxonomies/attributes/:id', (req, res) => {
    const attr = sandbox.attributes.find((a) => a.id === Number(req.params.id));
    if (!attr) {
      res.status(404).json({ code: 'aka_attr_not_found', message: 'ویژگی مورد نظر یافت نشد.' });
      return;
    }
    if (req.body?.name) attr.name = String(req.body.name);
    if (req.body?.type) attr.type = String(req.body.type);
    if (req.body?.order_by) attr.order_by = String(req.body.order_by);
    if (req.body?.has_archives !== undefined) attr.has_archives = Boolean(req.body.has_archives);
    res.json({ success: true, data: attr });
  });
  router.delete('/taxonomies/attributes/:id', (req, res) => {
    const idx = sandbox.attributes.findIndex((a) => a.id === Number(req.params.id));
    if (idx === -1) {
      res.status(404).json({ code: 'aka_attr_not_found', message: 'ویژگی مورد نظر یافت نشد.' });
      return;
    }
    sandbox.attributes.splice(idx, 1);
    res.json({ success: true, data: { deleted: true, id: Number(req.params.id) } });
  });
  router.post('/taxonomies/attributes/:id/terms', (req, res) => {
    const attr = sandbox.attributes.find((a) => a.id === Number(req.params.id));
    if (!attr) {
      res.status(404).json({ code: 'aka_attr_not_found', message: 'ویژگی مورد نظر یافت نشد.' });
      return;
    }
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ code: 'aka_missing_term_name', message: 'نام مقدار ویژگی الزامی است.' });
      return;
    }
    const term = { id: sandbox.nextEntityId(), name, slug: String(req.body?.slug || name.toLowerCase()), count: 0 };
    attr.terms.push(term);
    res.status(201).json({ success: true, data: { ...term, taxonomy: attr.slug } });
  });
  router.delete('/taxonomies/attributes/:id/terms/:term_id', (req, res) => {
    const attr = sandbox.attributes.find((a) => a.id === Number(req.params.id));
    if (!attr) {
      res.status(404).json({ code: 'aka_attr_not_found', message: 'ویژگی مورد نظر یافت نشد.' });
      return;
    }
    const tid = Number(req.params.term_id);
    const idx = attr.terms.findIndex((t) => t.id === tid);
    if (idx === -1) {
      res.status(404).json({ code: 'aka_term_not_found', message: 'مقدار ویژگی یافت نشد.' });
      return;
    }
    attr.terms.splice(idx, 1);
    res.json({ success: true, data: { deleted: true, id: tid } });
  });

  // 5. GET /logs & POST /logs/prune
  router.get('/logs', (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page || 20)));
    const productId = Number(req.query.product_id || 0);
    const actionType = String(req.query.action_type || '');
    const startDate = String(req.query.start_date || '').trim();
    const endDate = String(req.query.end_date || '').trim();

    let filtered = [...sandbox.logs];
    if (productId > 0) filtered = filtered.filter((l) => l.product_id === productId);
    if (actionType) filtered = filtered.filter((l) => l.action_type === actionType);
    if (startDate) filtered = filtered.filter((l) => l.created_at.slice(0, 10) >= startDate);
    if (endDate) filtered = filtered.filter((l) => l.created_at.slice(0, 10) <= endDate);

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const items = filtered.slice((page - 1) * perPage, page * perPage);

    res.setHeader('X-WP-Total', String(total));
    res.setHeader('X-WP-TotalPages', String(totalPages));
    res.json({
      success: true,
      data: { items, total, page, per_page: perPage, total_pages: totalPages },
    });
  });

  router.post('/logs/prune', (req, res) => {
    const retentionDays = Number(req.body?.retention_days ?? sandbox.settings.audit_retention_days ?? 90);
    res.json({
      success: true,
      data: { pruned_rows: 0, retention_days: retentionDays, message: 'پاکسازی لاگ‌های قدیمی‌تر از بازه نگهداری اجرا شد.' },
    });
  });

  // 6. GET /settings, POST /settings, POST /settings/flush-cache
  router.get('/settings', (_req, res) => {
    res.json({
      success: true,
      data: sandbox.getEnrichedSettings(),
    });
  });

  router.post('/settings', (req, res) => {
    const b = req.body || {};
    if (b.low_stock_threshold !== undefined) sandbox.settings.low_stock_threshold = Number(b.low_stock_threshold);
    if (b.dead_stock_days !== undefined) sandbox.settings.dead_stock_days = Number(b.dead_stock_days);
    if (b.audit_retention_days !== undefined) sandbox.settings.audit_retention_days = Number(b.audit_retention_days);
    if (b.analytics_cache_ttl !== undefined) sandbox.settings.analytics_cache_ttl = Number(b.analytics_cache_ttl);
    if (b.deduct_gateway_fees !== undefined) sandbox.settings.deduct_gateway_fees = Boolean(b.deduct_gateway_fees);
    if (b.gateway_fees && typeof b.gateway_fees === 'object') {
      for (const [k, v] of Object.entries(b.gateway_fees)) {
        const num = Number(v);
        if (!Number.isNaN(num)) {
          sandbox.settings.gateway_fees[k] = Math.round(Math.max(0, Math.min(25, num)) * 100) / 100;
        }
      }
    }
    if (b.sender && typeof b.sender === 'object') {
      sandbox.settings.sender = { ...sandbox.settings.sender, ...b.sender };
    }
    if (Array.isArray(b.payment_gateways)) {
      for (const gw of b.payment_gateways) {
        if (gw.fee_percent !== undefined && !Number.isNaN(Number(gw.fee_percent))) {
          sandbox.settings.gateway_fees[gw.id] = Math.round(Math.max(0, Math.min(25, Number(gw.fee_percent))) * 100) / 100;
        }
        const target = sandbox.settings.payment_gateways.find((g: any) => g.id === gw.id);
        if (target && gw.enabled !== undefined) target.enabled = Boolean(gw.enabled);
      }
    }
    if (Array.isArray(b.shipping_methods)) {
      for (const sm of b.shipping_methods) {
        const target = sandbox.settings.shipping_methods.find((m: any) => m.instance_id === Number(sm.instance_id));
        if (target) target.enabled = Boolean(sm.enabled);
      }
    }
    sandbox.invalidateCache();
    res.json({
      success: true,
      data: sandbox.getEnrichedSettings(),
    });
  });

  router.post('/settings/flush-cache', (_req, res) => {
    sandbox.invalidateCache();
    res.json({
      success: true,
      data: { flushed: true, deleted_keys: 4, cache_version: sandbox.cacheVersion },
    });
  });

  return { router, sandbox };
}

export { VALID_SANDBOX_NONCE };
