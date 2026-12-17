import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Play,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { API_ENDPOINTS, ENDPOINT_GROUPS } from '../data/endpoints';
import type { EndpointSpec, HttpMethod } from '../types/plugin';

interface ApiPlaygroundProps {
  sandboxNonce: string;
}

interface ApiExecutionResult {
  status: number;
  elapsedMs: number;
  cacheHeader: string | null;
  totalHeader: string | null;
  body: any;
  endpointId: string;
  url: string;
  method: HttpMethod;
}

const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: 'text-emerald-700',
  POST: 'text-teal-700',
  PUT: 'text-amber-700',
  PATCH: 'text-amber-700',
  DELETE: 'text-red-700',
};

function formatCurrency(val: number): string {
  return Number(val || 0).toLocaleString('fa-IR');
}

export function ApiPlayground({ sandboxNonce }: ApiPlaygroundProps) {
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointSpec>(API_ENDPOINTS[0]);
  const [customPath, setCustomPath] = useState<string>(API_ENDPOINTS[0].path);
  const [queryString, setQueryString] = useState<string>(API_ENDPOINTS[0].defaultQuery ?? '');
  const [requestBody, setRequestBody] = useState<string>(
    API_ENDPOINTS[0].defaultBody ? JSON.stringify(API_ENDPOINTS[0].defaultBody, null, 2) : ''
  );
  const [useValidNonce, setUseValidNonce] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);
  const [result, setResult] = useState<ApiExecutionResult | null>(null);
  const [responseTab, setResponseTab] = useState<'json' | 'print'>('json');
  const [copiedJson, setCopiedJson] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const handleSelectEndpoint = (ep: EndpointSpec) => {
    setSelectedEndpoint(ep);
    setCustomPath(ep.path);
    setQueryString(ep.defaultQuery ?? '');
    setRequestBody(ep.defaultBody ? JSON.stringify(ep.defaultBody, null, 2) : '');
    setJsonError(null);
    setResponseTab('json');
  };

  const handleExecute = async () => {
    setJsonError(null);
    let parsedBody: unknown = undefined;

    if (selectedEndpoint.method !== 'GET' && selectedEndpoint.method !== 'DELETE' && requestBody.trim()) {
      try {
        parsedBody = JSON.parse(requestBody);
      } catch {
        setJsonError('فرمت بدنه JSON معتبر نیست. لطفاً سینتکس را بررسی کنید.');
        return;
      }
    }

    const cleanPath = customPath.startsWith('/') ? customPath : `/${customPath}`;
    const fullUrl = `/api/wp-json/aka-panel/v1${cleanPath}${queryString.trim() ? `?${queryString.trim()}` : ''}`;

    setLoading(true);
    const start = performance.now();
    try {
      const res = await fetch(fullUrl, {
        method: selectedEndpoint.method,
        headers: {
          'Content-Type': 'application/json',
          'X-WP-Nonce': useValidNonce ? sandboxNonce : 'invalid_tampered_nonce',
        },
        body: parsedBody !== undefined ? JSON.stringify(parsedBody) : undefined,
      });

      const elapsedMs = Math.max(1, Math.round(performance.now() - start));
      const data = await res.json();

      setResult({
        status: res.status,
        elapsedMs,
        cacheHeader: res.headers.get('X-AKA-Cache'),
        totalHeader: res.headers.get('X-WP-Total'),
        body: data,
        endpointId: selectedEndpoint.id,
        url: `/wp-json/aka-panel/v1${cleanPath}${queryString.trim() ? `?${queryString.trim()}` : ''}`,
        method: selectedEndpoint.method,
      });

      if (selectedEndpoint.id === 'orders-print' && res.ok) {
        setResponseTab('print');
      } else {
        setResponseTab('json');
      }
    } catch (err) {
      setResult({
        status: 500,
        elapsedMs: Math.round(performance.now() - start),
        cacheHeader: null,
        totalHeader: null,
        body: { error: err instanceof Error ? err.message : 'Network error' },
        endpointId: selectedEndpoint.id,
        url: fullUrl,
        method: selectedEndpoint.method,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleResetSandbox = async () => {
    setResetting(true);
    try {
      await fetch('/api/sandbox/reset', { method: 'POST' });
      setResult(null);
    } finally {
      setResetting(false);
    }
  };

  const handleCopyResponse = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(JSON.stringify(result.body, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const hasPrintPreview = useMemo(() => {
    return (
      result?.status === 200 &&
      result.body?.data?.invoice &&
      result.body?.data?.shipping_label
    );
  }, [result]);

  const showBodyEditor = selectedEndpoint.method !== 'GET' && selectedEndpoint.method !== 'DELETE';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-5 items-start">
      {/* Endpoint Sidebar */}
      <aside className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">اندپوینت‌های REST API</h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono" dir="ltr">
              aka-panel/v1 ({API_ENDPOINTS.length})
            </p>
          </div>

          <button
            type="button"
            onClick={handleResetSandbox}
            disabled={resetting}
            title="بازنشانی داده‌های آزمایشگاه"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
            <span>بازنشانی</span>
          </button>
        </div>

        <div className="max-h-[700px] overflow-y-auto panel-scroll divide-y divide-slate-100">
          {ENDPOINT_GROUPS.map((group) => {
            const items = API_ENDPOINTS.filter((ep) => ep.group === group.id);
            return (
              <div key={group.id} className="p-2.5 space-y-1">
                <div className="px-2 py-1 text-xs font-semibold text-slate-500">
                  {group.label}
                </div>
                {items.map((ep) => {
                  const active = selectedEndpoint.id === ep.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => handleSelectEndpoint(ep)}
                      className={`w-full text-right px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-50 text-teal-950'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2" dir="ltr">
                        <span className={`font-mono text-[11px] font-semibold ${METHOD_COLORS[ep.method]}`}>
                          {ep.method}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600 truncate">
                          {ep.path}
                        </span>
                      </div>
                      <div className="text-xs mt-1 font-medium text-slate-800 truncate">
                        {ep.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Request Composer & Response Viewer */}
      <section className="space-y-5 min-w-0">
        {/* Request Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h3 className="text-base font-semibold text-slate-900">{selectedEndpoint.title}</h3>
              <p className="text-xs leading-6 text-slate-600">{selectedEndpoint.description}</p>
            </div>

            <button
              type="button"
              onClick={() => setUseValidNonce((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                useValidNonce
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-red-50 text-red-800 border-red-200'
              }`}
            >
              {useValidNonce ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>
                {useValidNonce ? 'هدر X-WP-Nonce معتبر' : 'شبیه‌سازی Nonce نامعتبر (403)'}
              </span>
            </button>
          </div>

          {/* URL Bar */}
          <div className="flex flex-col sm:flex-row items-stretch gap-2.5" dir="ltr">
            <div className="flex items-center flex-1 bg-slate-50 border border-slate-200 rounded-lg overflow-hidden focus-within:border-teal-600 focus-within:bg-white transition-colors">
              <span
                className={`px-3 py-2.5 text-xs font-mono font-semibold border-r border-slate-200 bg-slate-100/70 ${METHOD_COLORS[selectedEndpoint.method]}`}
              >
                {selectedEndpoint.method}
              </span>
              <span className="pl-3 pr-1 text-xs font-mono text-slate-400 select-none whitespace-nowrap">
                /wp-json/aka-panel/v1
              </span>
              <input
                type="text"
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                className="flex-1 py-2.5 pr-3 text-xs font-mono text-slate-900 bg-transparent focus:outline-none min-w-0"
              />
            </div>

            <button
              type="button"
              onClick={handleExecute}
              disabled={loading}
              dir="rtl"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{loading ? 'در حال ارسال...' : 'ارسال درخواست'}</span>
            </button>
          </div>

          {/* Query Params */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                پارامترهای کوئری (Query String)
              </label>
              <input
                type="text"
                dir="ltr"
                value={queryString}
                onChange={(e) => setQueryString(e.target.value)}
                placeholder="page=1&per_page=20"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                هدر امنیتی ارسالی (X-WP-Nonce)
              </label>
              <input
                type="text"
                dir="ltr"
                readOnly
                value={useValidNonce ? sandboxNonce : 'invalid_tampered_nonce'}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-100 text-slate-600 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* JSON Body Editor */}
          {showBodyEditor && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-600">
                  بدنه درخواست (JSON Body)
                </label>
                {jsonError && <span className="text-xs text-red-600">{jsonError}</span>}
              </div>
              <textarea
                dir="ltr"
                rows={9}
                value={requestBody}
                onChange={(e) => setRequestBody(e.target.value)}
                spellCheck={false}
                className="w-full p-3.5 text-xs font-mono leading-6 bg-[#0F172A] text-slate-100 border border-slate-800 rounded-lg focus:outline-none focus:border-teal-500 code-scroll"
              />
            </div>
          )}
        </div>

        {/* Response Panel */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="font-semibold text-slate-900">پاسخ سرور</span>
              {result && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span
                    dir="ltr"
                    className={`font-mono font-semibold ${
                      result.status >= 200 && result.status < 300
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    HTTP {result.status}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono text-slate-600">{result.elapsedMs} ms</span>
                  {result.cacheHeader && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        dir="ltr"
                        className={`font-mono font-medium ${
                          result.cacheHeader === 'HIT' ? 'text-teal-700' : 'text-amber-700'
                        }`}
                      >
                        X-AKA-Cache: {result.cacheHeader}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {hasPrintPreview && (
                <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setResponseTab('json')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      responseTab === 'json'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    خروجی JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setResponseTab('print')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      responseTab === 'print'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>پیش‌نمایش فاکتور و برچسب پستی</span>
                  </button>
                </div>
              )}

              {result && (
                <button
                  type="button"
                  onClick={handleCopyResponse}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedJson ? 'کپی شد' : 'کپی JSON'}</span>
                </button>
              )}
            </div>
          </div>

          {!result ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                برای مشاهده خروجی زنده اندپوینت، دکمه «ارسال درخواست» را بزنید.
              </p>
              <p className="text-xs text-slate-500">
                تمام تغییرات مانند ویرایش سریع قیمت، تولید متغیر یا تغییر وضعیت سفارش در حافظه نشست ذخیره شده و در اندپوینت <span className="font-mono" dir="ltr">GET /logs</span> و <span className="font-mono" dir="ltr">GET /analytics/overview</span> منعکس می‌شوند.
              </p>
            </div>
          ) : responseTab === 'print' && hasPrintPreview ? (
            <PrintPreview data={result.body.data} />
          ) : (
            <pre
              dir="ltr"
              className="max-h-[480px] overflow-auto code-scroll p-5 bg-[#0F172A] text-slate-100 text-[12.5px] leading-6 font-mono"
            >
              {JSON.stringify(result.body, null, 2)}
            </pre>
          )}
        </div>
      </section>
    </div>
  );
}

function PrintPreview({ data }: { data: any }) {
  const { sender, recipient, invoice, shipping_label, dates, invoice_no, currency } = data;

  return (
    <div className="p-6 space-y-6 bg-white">
      {/* Persian Invoice */}
      <div className="border border-slate-300 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h4 className="text-base font-bold text-slate-900">فاکتور فروش رسمی — {sender.store_name}</h4>
            <p className="text-xs text-slate-500 mt-1">
              شماره فاکتور: <span className="font-mono">{invoice_no}</span> · تاریخ صدور: {dates.jalali}
            </p>
          </div>
          <div className="text-xs text-slate-600 text-left">
            <div>تلفن فروشگاه: <span className="font-mono" dir="ltr">{sender.phone}</span></div>
            <div>کد اقتصادی: <span className="font-mono" dir="ltr">{sender.economic_code}</span></div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="font-semibold text-slate-900">مشخصات فروشنده</div>
            <div className="text-slate-600">{sender.province}، {sender.city} — {sender.address}</div>
            <div className="text-slate-500 tabular-nums">کد پستی: {sender.postal_code}</div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="font-semibold text-slate-900">مشخصات خریدار / گیرنده</div>
            <div className="text-slate-700 font-medium">{recipient.full_name} · {recipient.phone}</div>
            <div className="text-slate-600">{recipient.province}، {recipient.city} — {recipient.address}</div>
            <div className="text-slate-500 tabular-nums">کد پستی: {recipient.postal_code}</div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-y border-slate-200">
                <th className="py-2 px-3 text-right font-semibold">ردیف</th>
                <th className="py-2 px-3 text-right font-semibold">شرح کالا</th>
                <th className="py-2 px-3 text-center font-semibold">تعداد</th>
                <th className="py-2 px-3 text-left font-semibold">مبلغ واحد ({currency.symbol})</th>
                <th className="py-2 px-3 text-left font-semibold">تخفیف</th>
                <th className="py-2 px-3 text-left font-semibold">جمع کل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums">
              {invoice.items.map((item: any) => (
                <tr key={item.row}>
                  <td className="py-2.5 px-3">{item.row}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {item.name}
                    <span className="block text-[11px] font-mono text-slate-400">{item.sku}</span>
                  </td>
                  <td className="py-2.5 px-3 text-center">{item.quantity}</td>
                  <td className="py-2.5 px-3 text-left">{formatCurrency(item.unit_price)}</td>
                  <td className="py-2.5 px-3 text-left text-red-700">{formatCurrency(item.discount)}</td>
                  <td className="py-2.5 px-3 text-left font-semibold">{formatCurrency(item.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200 text-xs tabular-nums">
          <div className="text-slate-600">
            روش پرداخت: <span className="font-medium text-slate-900">{invoice.payment_method}</span>
          </div>
          <div className="space-y-1 text-left">
            <div>هزینه ارسال: {formatCurrency(invoice.shipping_total)} {currency.symbol}</div>
            <div className="text-sm font-bold text-teal-800">
              مبلغ قابل پرداخت: {formatCurrency(invoice.grand_total)} {currency.symbol}
            </div>
          </div>
        </div>
      </div>

      {/* Iranian Post Shipping Label */}
      <div className="border-2 border-dashed border-slate-400 rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="text-sm font-bold text-slate-900">برچسب پستی مرسوله — {shipping_label.carrier}</div>
          <div className="font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
            BARCODE: {shipping_label.barcode_value}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-slate-500">فرستنده:</div>
            <div className="font-bold text-slate-900">{sender.store_name}</div>
            <div className="text-slate-700">{sender.province}، {sender.city}، {sender.address}</div>
            <div className="tabular-nums text-slate-600">کد پستی: {sender.postal_code} · تلفن: {sender.phone}</div>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-500">گیرنده:</div>
            <div className="font-bold text-slate-900">{recipient.full_name}</div>
            <div className="text-slate-700">{recipient.province}، {recipient.city}، {recipient.address}</div>
            <div className="tabular-nums text-slate-600">کد پستی: {recipient.postal_code} · موبایل: {recipient.phone}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
