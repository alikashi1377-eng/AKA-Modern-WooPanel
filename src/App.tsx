import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { CodeExplorer } from './components/CodeExplorer';
import { ApiPlayground } from './components/ApiPlayground';
import { ArchitectureReference } from './components/ArchitectureReference';
import { LivePanelPreview } from './components/LivePanelPreview';
import type { PluginFilesResponse } from './types/plugin';

type ActiveTab = 'live-panel' | 'code' | 'playground' | 'architecture';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('live-panel');
  const [pluginData, setPluginData] = useState<PluginFilesResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<boolean>(false);

  const loadPluginFiles = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/plugin/files');
      if (!res.ok) {
        throw new Error('خطا در دریافت لیست فایل‌های پلاگین از سرور');
      }
      const json: PluginFilesResponse = await res.json();
      setPluginData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای غیرمنتظره');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPluginFiles();
  }, []);

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/api/plugin/download.zip');
      if (!res.ok) throw new Error('خطا در ساخت فایل ZIP');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'aka-woopanel.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'دانلود ZIP ناموفق بود');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <span
            dir="ltr"
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            AKA Modern WooPanel
          </span>

          {/* Zone 2: Clean Text Navigation Links */}
          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('live-panel')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'live-panel'
                  ? 'border-teal-700 text-teal-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              پیش‌نمایش زنده پنل
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('code')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'code'
                  ? 'border-teal-700 text-teal-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              مرورگر کد پلاگین
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('playground')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'playground'
                  ? 'border-teal-700 text-teal-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              آزمایشگاه زنده REST API
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('architecture')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'architecture'
                  ? 'border-teal-700 text-teal-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              معماری، دیتابیس و هوک‌ها
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'در حال بسته‌بندی...' : 'دانلود پکیج ZIP'}</span>
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 space-y-5">
        {/* Concise Context Bar (Unboxed Metadata) */}
        <section className="flex flex-wrap items-baseline justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {activeTab === 'live-panel' && 'پیش‌نمایش زنده پنل مدیریت فروشگاه (Zero-Build ES6 SPA)'}
              {activeTab === 'code' && 'کد کامل هسته PHP، کنترلرهای REST و رابط کاربری ES6'}
              {activeTab === 'playground' && 'آزمایشگاه زنده و حالت‌مند اندپوینت‌های aka-panel/v1'}
              {activeTab === 'architecture' && 'مرجع معماری HPOS، جدول ممیزی و هوک‌های بومی'}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500 tabular-nums">
              <span>استاندارد PSR-4 + ES6 بدون بیلد</span>
              <span aria-hidden="true">·</span>
              <span>PHP 8.1+ و WordPress 6.5+</span>
              <span aria-hidden="true">·</span>
              <span>سازگاری کامل HPOS</span>
              <span aria-hidden="true">·</span>
              <span>تقویم شمسی و فاکتور چاپی</span>
              {pluginData && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {pluginData.stats.fileCount} فایل ({pluginData.stats.totalLines.toLocaleString('fa-IR')} خط)
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="text-xs text-slate-500 font-mono" dir="ltr">
            Text Domain: aka-woopanel · Namespace: AKA\WooPanel\
          </div>
        </section>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-4 text-xs text-red-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadPluginFiles}
              className="px-3 py-1.5 font-medium bg-white border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {loading && !pluginData ? (
          <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-5">
            <div className="h-[520px] bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-[520px] bg-slate-900 border border-slate-800 rounded-xl animate-pulse" />
          </div>
        ) : pluginData ? (
          <>
            {activeTab === 'live-panel' && (
              <LivePanelPreview
                sandboxNonce={pluginData.plugin.sandboxNonce}
                onSwitchTab={(tab) => setActiveTab(tab)}
              />
            )}
            {activeTab === 'code' && (
              <CodeExplorer
                files={pluginData.files}
                totalLines={pluginData.stats.totalLines}
                totalBytes={pluginData.stats.totalBytes}
              />
            )}
            {activeTab === 'playground' && (
              <ApiPlayground sandboxNonce={pluginData.plugin.sandboxNonce} />
            )}
            {activeTab === 'architecture' && <ArchitectureReference />}
          </>
        ) : null}
      </main>
    </div>
  );
}
