import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const AUDIT_SQL = `CREATE TABLE {prefix}aka_audit_logs (
    id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
    product_id BIGINT(20) UNSIGNED NOT NULL,
    user_id BIGINT(20) UNSIGNED NOT NULL DEFAULT 0,
    action_type VARCHAR(50) NOT NULL,
    old_value VARCHAR(191) DEFAULT NULL,
    new_value VARCHAR(191) DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY  (id),
    KEY idx_product_id (product_id),
    KEY idx_user_id (user_id),
    KEY idx_action_type (action_type),
    KEY idx_created_at (created_at)
);`;

const SMS_HOOK_SNIPPET = `add_action( 'aka_woopanel_tracking_added', function ( int $order_id, string $tracking_code, WC_Order $order ): void {
    $phone = $order->get_billing_phone();
    $name  = $order->get_billing_first_name();

    // ارسال کد رهگیری از طریق پنل پیامکی (ملی‌پیامک، کاوه‌نگار، فرازاس‌ام‌اس و...)
    // my_sms_gateway_send_pattern( $phone, 'tracking_pattern', [
    //     'name'     => $name,
    //     'order_id' => $order_id,
    //     'tracking' => $tracking_code,
    // ] );
}, 10, 3 );`;

const LOCALIZE_SNIPPET = `window.akaWooPanelConfig = {
  version: "1.0.0",
  restUrl: "https://example.ir/wp-json/aka-panel/v1/",
  nonce: "wp_rest_nonce_token",
  currencyCode: "IRT",
  currencySymbol: "تومان",
  wpAdminUrl: "https://example.ir/wp-admin/",
  jalali: {
    enabled: true,
    todayIso: "2026-12-15",
    todayJalali: "1405/09/24",
    todayHuman: "۲۴ آذر ۱۴۰۵",
    months: ["فروردین", "اردیبهشت", "..."],
    firstDayOfWeek: 6
  }
};`;

export function ArchitectureReference() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copySnippet = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Architecture Pillars */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-bold text-slate-900 mb-4">
          الزامات معماری، امنیت و سازگاری با HPOS
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-xs leading-6">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۱. سازگاری کامل با HPOS و CRUD رسمی
            </h3>
            <p className="text-slate-600">
              اعلام رسمی سازگاری از طریق <code className="font-mono text-teal-800" dir="ltr">FeaturesUtil::declare_compatibility(&apos;custom_order_tables&apos;)</code> و استفاده انحصاری از <code className="font-mono" dir="ltr">wc_get_orders()</code> و کلاس‌های <code className="font-mono" dir="ltr">WC_Product_*</code> بدون هیچ کوئری مستقیم SQL روی جداول ووکامرس.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۲. امنیت دوگانه در همه اندپوینت‌ها
            </h3>
            <p className="text-slate-600">
              تمامی کنترلرها از <code className="font-mono text-teal-800" dir="ltr">BaseController</code> ارث‌بری می‌کنند و روی هر درخواست، هم سطح دسترسی <code className="font-mono" dir="ltr">manage_woocommerce</code> و هم اعتبار هدر <code className="font-mono" dir="ltr">X-WP-Nonce</code> بررسی می‌شود.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۳. اتولودر PSR-4 بدون وابستگی Composer
            </h3>
            <p className="text-slate-600">
              فضای نام <code className="font-mono text-teal-800" dir="ltr">AKA\WooPanel\</code> توسط کلاس <code className="font-mono" dir="ltr">Autoloader.php</code> مستقیماً روی پوشه <code className="font-mono" dir="ltr">/includes</code> نگاشت شده است تا نصب با فایل ZIP روی هر هاست اشتراکی بی‌دردسر باشد.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۴. کش هوشمند Transient و ابطال نسخه‌ای
            </h3>
            <p className="text-slate-600">
              گزارش‌های سنگین سود خالص و کالای راکد ۴۵ روزه با کلیدهای نسخه‌بندی‌شده در Transient کش می‌شوند و با هر تغییر سفارش، قیمت یا موجودی، نسخه کش به‌صورت اتمیک افزایش یافته و کش فوراً تازه می‌شود.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۵. پاکسازی خودکار لاگ‌ها با WP-Cron
            </h3>
            <p className="text-slate-600">
              رویداد روزانه <code className="font-mono text-teal-800" dir="ltr">aka_woopanel_prune_audit_logs</code> رکوردهای قدیمی‌تر از بازه نگهداری (پیش‌فرض ۹۰ روز) را از جدول لاگ حذف کرده و در زمان غیرفعال‌سازی پلاگین پاکسازی می‌شود.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              ۶. ایزوله‌سازی کامل صفحه مدیریت فروشگاه
            </h3>
            <p className="text-slate-600">
              منوی «مدیریت فروشگاه» درست بالای ووکامرس (موقعیت ۵۵) ثبت می‌شود و صرفاً در اسکرین <code className="font-mono" dir="ltr">toplevel_page_aka-woopanel</code> استایل‌ها و نوتیس‌های مزاحم افزونه‌های جانبی حذف می‌شوند در حالی که منوهای کلاسیک وردپرس و ووکامرس دست‌نخورده باقی می‌مانند.
            </p>
          </div>
        </div>
      </section>

      {/* Database & Hooks Code Blocks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">ساختار جدول اختصاصی لاگ تغییرات</h3>
              <p className="text-xs text-slate-500">ایجاد خودکار با dbDelta در زمان فعال‌سازی پلاگین</p>
            </div>
            <button
              type="button"
              onClick={() => copySnippet('sql', AUDIT_SQL)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              {copiedId === 'sql' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'sql' ? 'کپی شد' : 'کپی SQL'}</span>
            </button>
          </div>
          <pre dir="ltr" className="p-4 bg-[#0F172A] text-slate-100 text-xs font-mono leading-6 overflow-x-auto code-scroll">
            {AUDIT_SQL}
          </pre>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">اتصال افزونه‌های پیامکی به کد رهگیری</h3>
              <p className="text-xs text-slate-500">هوک اکشن aka_woopanel_tracking_added</p>
            </div>
            <button
              type="button"
              onClick={() => copySnippet('sms', SMS_HOOK_SNIPPET)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              {copiedId === 'sms' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'sms' ? 'کپی شد' : 'کپی PHP'}</span>
            </button>
          </div>
          <pre dir="ltr" className="p-4 bg-[#0F172A] text-slate-100 text-xs font-mono leading-6 overflow-x-auto code-scroll">
            {SMS_HOOK_SNIPPET}
          </pre>
        </section>
      </div>

      {/* Localized Script Payload */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">آبجکت تزریق‌شده به فرانت‌اند (wp_localize_script)</h3>
            <p className="text-xs text-slate-500">ارسال خودکار restUrl، nonce، واحد پول و ابزارهای تقویم شمسی روی کانتینر #aka-woopanel-app</p>
          </div>
          <button
            type="button"
            onClick={() => copySnippet('localize', LOCALIZE_SNIPPET)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
          >
            {copiedId === 'localize' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'localize' ? 'کپی شد' : 'کپی JS'}</span>
          </button>
        </div>
        <pre dir="ltr" className="p-4 bg-[#0F172A] text-slate-100 text-xs font-mono leading-6 overflow-x-auto code-scroll">
          {LOCALIZE_SNIPPET}
        </pre>
      </section>
    </div>
  );
}
