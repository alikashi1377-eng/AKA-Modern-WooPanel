import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';

interface LivePanelPreviewProps {
  sandboxNonce: string;
  onSwitchTab: (tab: 'code' | 'playground' | 'architecture') => void;
}

declare global {
  interface Window {
    tailwind?: Record<string, unknown>;
    akaWooPanelConfig?: Record<string, unknown>;
  }
}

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

function buildSandboxConfig(
  sandboxNonce: string,
  onFallbackNavigate: (target: string) => void
): Record<string, unknown> {
  const now = new Date();
  const [jy, jm, jd] = gregorianToJalali(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate()
  );
  const months = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
  ];

  return {
    version: '1.0.0',
    restUrl: '/api/wp-json/aka-panel/v1/',
    nonce: sandboxNonce,
    currencyCode: 'IRT',
    currencySymbol: 'تومان',
    wpAdminUrl: '#code',
    wcOrdersUrl: '#playground',
    wcProductsUrl: '#playground',
    siteName: 'فروشگاه اینترنتی آکا مدرن',
    locale: 'fa_IR',
    isRtl: true,
    settings: {
      lowStockThreshold: 5,
      currencyDisplayMode: 'toman',
    },
    jalali: {
      enabled: true,
      todayIso: now.toISOString().slice(0, 10),
      todayJalali: `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`,
      todayHuman: `${jd} ${months[jm - 1]} ${jy}`,
      currentYear: jy,
      currentMonth: jm,
      currentDay: jd,
      months,
      weekdays: ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'],
      firstDayOfWeek: 6,
    },
    onFallbackNavigate,
  };
}

function ensurePanelStylesAndTailwind(): void {
  if (!document.getElementById('akap-panel-css')) {
    const link = document.createElement('link');
    link.id = 'akap-panel-css';
    link.rel = 'stylesheet';
    link.href = '/wp-content/plugins/aka-woopanel/assets/css/panel.css';
    document.head.appendChild(link);
  }

  window.tailwind = window.tailwind || {};
  window.tailwind.config = {
    prefix: 'akap-',
    important: '#aka-woopanel-app',
    darkMode: 'class',
    corePlugins: { preflight: false },
    theme: {
      extend: {
        fontFamily: {
          sans: ['Vazirmatn', 'Tahoma', 'sans-serif'],
        },
      },
    },
  };

  if (!document.getElementById('akap-tailwind-cdn')) {
    const script = document.createElement('script');
    script.id = 'akap-tailwind-cdn';
    script.src = 'https://cdn.tailwindcss.com';
    script.async = true;
    document.head.appendChild(script);
  }
}

export function LivePanelPreview({ sandboxNonce, onSwitchTab }: LivePanelPreviewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [mountError, setMountError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [bootKey, setBootKey] = useState(0);

  useEffect(() => {
    let active = true;
    let teardown: (() => void) | undefined;

    ensurePanelStylesAndTailwind();

    const config = buildSandboxConfig(sandboxNonce, (target) => {
      if (target === 'orders' || target === 'products') {
        onSwitchTab('playground');
      } else {
        onSwitchTab('code');
      }
    });

    window.akaWooPanelConfig = config;

    const modulePath = '/wp-content/plugins/aka-woopanel/assets/js/app.js';
    import(/* @vite-ignore */ modulePath)
      .then((mod: { mountWooPanel?: (el: HTMLElement, cfg: Record<string, unknown>) => () => void }) => {
        if (!active || !mountRef.current) return;
        if (typeof mod.mountWooPanel === 'function') {
          teardown = mod.mountWooPanel(mountRef.current, config);
        }
        setMountError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setMountError(err instanceof Error ? err.message : 'خطا در بارگذاری ماژول ES6 پنل فروشگاه');
      });

    return () => {
      active = false;
      if (typeof teardown === 'function') {
        teardown();
      }
    };
  }, [sandboxNonce, bootKey, onSwitchTab]);

  const handleResetSandbox = async () => {
    setResetting(true);
    try {
      await fetch('/api/sandbox/reset', { method: 'POST' });
      window.location.hash = '#dashboard';
      setBootKey((k) => k + 1);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Slim Live Sandbox Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white border border-slate-200 rounded-xl">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-600" />
          <span className="font-semibold text-slate-800">محیط زنده و ایزوله پنل فروشگاه</span>
          <span className="text-slate-400">·</span>
          <span>متصل به اندپوینت‌های واقعی <code dir="ltr" className="font-mono text-teal-700">/api/wp-json/aka-panel/v1/</code></span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSwitchTab('playground')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>بازرسی JSON در آزمایشگاه API</span>
          </button>
          <button
            type="button"
            onClick={handleResetSandbox}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
            <span>{resetting ? 'در حال بازنشانی...' : 'بازنشانی داده‌های فروشگاه'}</span>
          </button>
        </div>
      </div>

      {mountError ? (
        <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          {mountError}
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm bg-white">
          <div id="aka-woopanel-app" ref={mountRef} className="aka-woopanel-mount" dir="rtl" />
        </div>
      )}
    </div>
  );
}
