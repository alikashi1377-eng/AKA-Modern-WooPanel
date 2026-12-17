/**
 * AKA Modern WooPanel — Dashboard, Cash vs BNPL Analytics & Today's Action Center
 *
 * Consumes `GET /analytics/overview` (including `payment_group`, `payment_breakdown`,
 * and `action_counts`) and quick-restock `PATCH /products/quick-update`.
 */

import { api } from '../core/api.js';
import { attachJalaliPicker, getPresetRange, isoToJalali, jalaliToIso } from '../core/jalali.js';
import { navigate, setState } from '../core/store.js';
import {
  escapeHtml,
  exportToCsv,
  formatCurrency,
  formatNumber,
  formatPercent,
  getPaymentCategoryMeta,
  toEnglishDigits,
  toPersianDigits,
} from '../core/utils.js';
import { renderDashboardSkeleton, showToast } from '../components/ui.js';

/**
 * Render dual-series responsive SVG chart (`net_sales` vs `net_profit`) with hover tooltips.
 */
function buildChartMarkup(dailyData) {
  if (!Array.isArray(dailyData) || dailyData.length === 0) {
    return `<div style="padding:36px;text-align:center;color:var(--akap-text-subtle);font-size:13px;">در این بازه زمانی تراکنشی ثبت نشده است.</div>`;
  }

  const width = 860;
  const height = 250;
  const padLeft = 24;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...dailyData.map((d) => Math.max(Number(d.net_sales || 0), Number(d.net_profit || 0)))
  );

  const count = dailyData.length;
  const xStep = count > 1 ? plotW / (count - 1) : 0;

  const salesPoints = [];
  const profitPoints = [];

  dailyData.forEach((d, idx) => {
    const x = count === 1 ? padLeft + plotW / 2 : padLeft + idx * xStep;
    const ySales = padTop + plotH - (Number(d.net_sales || 0) / maxVal) * plotH;
    const yProfit = padTop + plotH - (Number(d.net_profit || 0) / maxVal) * plotH;
    salesPoints.push({ x, y: ySales, d });
    profitPoints.push({ x, y: yProfit, d });
  });

  const toPath = (pts) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const salesPath = toPath(salesPoints);
  const profitPath = toPath(profitPoints);
  const areaPath =
    salesPoints.length > 1
      ? `${salesPath} L ${salesPoints[salesPoints.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${salesPoints[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = padTop + plotH - ratio * plotH;
      return `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--akap-border)" stroke-dasharray="3 3" stroke-width="1" />`;
    })
    .join('');

  const xLabelStride = Math.max(1, Math.ceil(count / 7));
  const xLabels = salesPoints
    .filter((_, idx) => idx % xLabelStride === 0 || idx === count - 1)
    .map(
      (p) =>
        `<text x="${p.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10.5" fill="var(--akap-text-subtle)">${escapeHtml(
          toPersianDigits(p.d.jalali_date.slice(5))
        )}</text>`
    )
    .join('');

  const hoverColumns = salesPoints
    .map((p, idx) => {
      const prof = profitPoints[idx];
      return `
        <g class="akap-chart-node" data-chart-idx="${idx}" style="cursor:pointer;">
          <rect x="${Math.max(0, p.x - Math.max(12, xStep / 2)).toFixed(1)}" y="${padTop}" width="${Math.max(24, xStep).toFixed(1)}" height="${plotH}" fill="transparent" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#4f46e5" stroke="#ffffff" stroke-width="1.5" />
          <circle cx="${prof.x.toFixed(1)}" cy="${prof.y.toFixed(1)}" r="4" fill="#059669" stroke="#ffffff" stroke-width="1.5" />
        </g>
      `;
    })
    .join('');

  return `
    <div style="position:relative;">
      <svg viewBox="0 0 ${width} ${height}" width="100%" style="height:240px;display:block;overflow:visible;">
        <defs>
          <linearGradient id="akapSalesGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.18" />
            <stop offset="100%" stop-color="#4f46e5" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        ${gridLines}
        ${areaPath ? `<path d="${areaPath}" fill="url(#akapSalesGrad)" />` : ''}
        ${salesPoints.length > 1 ? `<path d="${salesPath}" fill="none" stroke="#4f46e5" stroke-width="2.5" stroke-linecap="round" />` : ''}
        ${profitPoints.length > 1 ? `<path d="${profitPath}" fill="none" stroke="#059669" stroke-width="2.5" stroke-linecap="round" />` : ''}
        ${xLabels}
        ${hoverColumns}
      </svg>
      <div id="akap-chart-tooltip" style="display:none;position:absolute;top:10px;left:14px;background:var(--akap-surface);border:1px solid var(--akap-border);border-radius:10px;padding:10px 14px;box-shadow:0 8px 24px rgba(15,23,42,0.14);font-size:12px;z-index:10;pointer-events:none;min-width:210px;"></div>
    </div>
  `;
}

export async function renderDashboard(container) {
  const initialRange = getPresetRange('30d');
  const filterState = {
    period: '30d',
    start_date: initialRange.start_date,
    end_date: initialRange.end_date,
    payment_group: 'all',
    fresh: false,
  };

  let overviewData = null;
  let cacheHeader = null;

  const loadData = async (bypassCache = false) => {
    filterState.fresh = bypassCache;
    renderLoading();
    try {
      const res = await api.get('analytics/overview', {
        period: filterState.period,
        start_date: filterState.start_date,
        end_date: filterState.end_date,
        payment_group: filterState.payment_group !== 'all' ? filterState.payment_group : undefined,
        fresh: bypassCache ? 'true' : undefined,
      });
      overviewData = res.data;
      cacheHeader = res.meta.cache;
      const ac = overviewData?.action_counts;
      if (ac) {
        setState({
          openOrdersCount: Number(ac.processing_orders || 0) + Number(ac.on_hold_orders || 0),
        });
      }
      renderContent();
    } catch {
      renderError();
    }
  };

  const renderLoading = () => {
    container.innerHTML = `
      ${renderFilterBar()}
      ${renderDashboardSkeleton()}
    `;
    bindFilterEvents();
  };

  const renderError = () => {
    container.innerHTML = `
      ${renderFilterBar()}
      <div class="akap-card" style="padding:28px;text-align:center;">
        <p style="margin:0 0 12px;font-size:14px;color:var(--akap-danger);">دریافت اطلاعات تحلیلی با خطا مواجه شد.</p>
        <button type="button" id="akap-retry-dash" class="akap-btn akap-btn-primary">تلاش مجدد</button>
      </div>
    `;
    bindFilterEvents();
    container.querySelector('#akap-retry-dash')?.addEventListener('click', () => loadData(true));
  };

  const renderFilterBar = () => {
    const presets = [
      { id: 'today', label: 'امروز' },
      { id: '7d', label: '۷ روز گذشته' },
      { id: '30d', label: '۳۰ روز گذشته' },
      { id: '90d', label: '۹۰ روز گذشته' },
      { id: 'custom', label: 'بازه دلخواه شمسی' },
    ];
    const payGroups = [
      { id: 'all', label: 'همه پرداخت‌ها' },
      { id: 'online', label: 'نقدی آنلاین' },
      { id: 'bnpl', label: 'اقساطی (BNPL)' },
      { id: 'offline', label: 'کارت‌به‌کارت / محل' },
    ];

    const startJalali = isoToJalali(filterState.start_date);
    const endJalali = isoToJalali(filterState.end_date);
    const cacheStatusText = overviewData
      ? (overviewData.cache?.hit || cacheHeader === 'HIT'
          ? `کش: HIT (v${toPersianDigits(overviewData.cache?.version || 1)})`
          : `کش: تازه (v${toPersianDigits(overviewData.cache?.version || 1)})`)
      : '';

    return `
      <div class="akap-card" style="padding:14px 16px;margin-bottom:16px;display:grid;gap:12px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
            ${presets
              .map(
                (p) => `
              <button type="button" data-dash-period="${p.id}" class="akap-btn ${
                  filterState.period === p.id ? 'akap-btn-indigo' : 'akap-btn-ghost'
                }" style="padding:6px 11px;font-size:12px;">
                ${p.label}
              </button>
            `
              )
              .join('')}
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            ${
              filterState.period === 'custom'
                ? `
              <input type="text" id="akap-dash-jstart" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(startJalali)}" placeholder="1405/08/25" style="width:118px;text-align:center;" />
              <span style="font-size:12px;color:var(--akap-text-subtle);">تا</span>
              <input type="text" id="akap-dash-jend" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(endJalali)}" placeholder="1405/09/24" style="width:118px;text-align:center;" />
              <button type="button" id="akap-dash-apply-custom" class="akap-btn akap-btn-primary" style="padding:7px 12px;font-size:12px;">اعمال</button>
            `
                : `<span style="font-size:12px;color:var(--akap-text-subtle);" class="akap-tabular">
                    بازه: ${escapeHtml(toPersianDigits(overviewData?.range?.start_jalali || startJalali))} تا ${escapeHtml(toPersianDigits(overviewData?.range?.end_jalali || endJalali))}
                  </span>`
            }

            ${
              cacheStatusText
                ? `<span class="akap-hide-xs" style="font-size:11.5px;color:var(--akap-text-subtle);padding:0 4px;">· ${escapeHtml(cacheStatusText)}</span>`
                : ''
            }

            <button type="button" id="akap-dash-fresh" class="akap-btn akap-btn-ghost" style="padding:6px 11px;font-size:12px;">
              به‌روزرسانی آنی
            </button>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding-top:10px;border-top:1px solid var(--akap-border);">
          <span style="font-size:11.5px;font-weight:700;color:var(--akap-text-subtle);margin-left:4px;">نوع پرداخت:</span>
          ${payGroups
            .map(
              (pg) => `
            <button type="button" data-dash-paygroup="${pg.id}" class="akap-btn ${
                filterState.payment_group === pg.id ? 'akap-btn-primary' : 'akap-btn-ghost'
              }" style="padding:5px 11px;font-size:11.5px;">
              ${pg.label}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  };

  const renderActionCenter = (ac) => {
    const tiles = [
      {
        id: 'processing',
        title: 'منتظر بسته‌بندی و ارسال',
        count: Number(ac.processing_orders || 0),
        unit: 'سفارش',
        accent: '#4f46e5',
      },
      {
        id: 'on-hold',
        title: 'بررسی فیش کارت‌به‌کارت',
        count: Number(ac.on_hold_orders || 0),
        unit: 'سفارش',
        accent: '#d97706',
      },
      {
        id: 'low-stock',
        title: 'هشدار موجودی کم',
        count: Number(ac.low_stock_count || 0),
        unit: 'کالا',
        accent: '#dc2626',
      },
      {
        id: 'missing-cost',
        title: 'کالاهای بدون قیمت خرید',
        count: Number(ac.missing_cost_count || 0),
        unit: 'کالا',
        accent: '#b45309',
      },
      {
        id: 'new-product',
        title: 'ثبت محصول جدید',
        count: null,
        unit: 'ویرایشگر سریع',
        accent: '#059669',
      },
    ];

    return `
      <section aria-label="کارهای فوری امروز" style="margin-bottom:18px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <h2 style="margin:0;font-size:13.5px;font-weight:800;color:var(--akap-text-muted);">دسترسی سریع و کارهای فوری امروز</h2>
        </div>
        <div class="akap-action-strip">
          ${tiles
            .map(
              (t) => `
            <button type="button" class="akap-action-tile akap-touch-target" data-action-tile="${t.id}">
              <div>
                <div style="font-size:12px;font-weight:700;color:var(--akap-text);">${escapeHtml(t.title)}</div>
                <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;">${escapeHtml(t.unit)}</div>
              </div>
              <span class="akap-tabular" style="font-size:17px;font-weight:800;color:${t.accent};">
                ${t.count !== null ? toPersianDigits(t.count) : '+'}
              </span>
            </button>
          `
            )
            .join('')}
        </div>
      </section>
    `;
  };

  const renderPaymentBreakdownCard = (pb) => {
    const gateways = pb?.gateways || [];
    const totalPay = Number(pb?.cash_online_total || 0) + Number(pb?.bnpl_total || 0) + Number(pb?.offline_total || 0);
    const bnplShare = totalPay > 0 ? Math.round((Number(pb?.bnpl_total || 0) / totalPay) * 100) : 0;

    return `
      <div class="akap-card" style="padding:18px 20px;margin-bottom:20px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
          <div>
            <h2 style="margin:0;font-size:15px;font-weight:700;">تفکیک فروش نقدی در برابر اقساطی (BNPL) و کارمزد درگاه‌ها</h2>
            <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);" class="akap-tabular">
              سهم خریدهای اقساطی (ترب‌پی، اسنپ‌پی، دیجی‌پی، تارا...) از کل فروش موفق: <strong style="color:#7c3aed;">${toPersianDigits(bnplShare)}٪</strong>
            </p>
          </div>
          <button type="button" id="akap-dash-gw-settings" class="akap-btn akap-btn-ghost" style="font-size:12px;padding:6px 11px;">
            تنظیم درصد کارمزد درگاه‌ها
          </button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;margin-bottom:14px;">
          <div style="padding:12px 14px;border:1px solid var(--akap-border);border-radius:10px;background:var(--akap-surface-muted);">
            <div style="font-size:11.5px;color:var(--akap-text-subtle);">فروش نقدی آنلاین</div>
            <div class="akap-tabular" style="font-size:16px;font-weight:800;color:#059669;margin-top:4px;">${formatCurrency(pb?.cash_online_total || 0)}</div>
          </div>
          <div style="padding:12px 14px;border:1px solid var(--akap-border);border-radius:10px;background:var(--akap-surface-muted);">
            <div style="font-size:11.5px;color:var(--akap-text-subtle);">فروش اقساطی و اعتباری (BNPL)</div>
            <div class="akap-tabular" style="font-size:16px;font-weight:800;color:#7c3aed;margin-top:4px;">${formatCurrency(pb?.bnpl_total || 0)}</div>
          </div>
          <div style="padding:12px 14px;border:1px solid var(--akap-border);border-radius:10px;background:var(--akap-surface-muted);">
            <div style="font-size:11.5px;color:var(--akap-text-subtle);">کارت‌به‌کارت و پرداخت در محل</div>
            <div class="akap-tabular" style="font-size:16px;font-weight:800;color:#b45309;margin-top:4px;">${formatCurrency(pb?.offline_total || 0)}</div>
          </div>
          <div style="padding:12px 14px;border:1px solid var(--akap-border);border-radius:10px;background:var(--akap-surface-muted);">
            <div style="font-size:11.5px;color:var(--akap-text-subtle);">جمع کارمزد تخمینی درگاه‌ها</div>
            <div class="akap-tabular" style="font-size:16px;font-weight:800;color:var(--akap-danger);margin-top:4px;">${formatCurrency(pb?.total_gateway_fees || 0)}</div>
          </div>
        </div>

        ${
          gateways.length === 0
            ? `<div style="padding:14px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">در این بازه تراکنشی روی درگاه‌ها ثبت نشده است.</div>`
            : `<div class="akap-desktop-only" style="overflow-x:auto;">
                <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                  <thead>
                    <tr style="background:var(--akap-surface-muted);color:var(--akap-text-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
                      <th style="padding:9px 12px;">درگاه پرداخت</th>
                      <th style="padding:9px 10px;">نوع</th>
                      <th style="padding:9px 10px;">سفارش‌ها</th>
                      <th style="padding:9px 10px;">فروش ناخالص</th>
                      <th style="padding:9px 10px;">نرخ کارمزد</th>
                      <th style="padding:9px 10px;">کارمزد کسرشده</th>
                      <th style="padding:9px 12px;">خالص پس از کارمزد</th>
                      <th style="padding:9px 12px;text-align:left;">سفارش‌ها</th>
                    </tr>
                  </thead>
                  <tbody class="akap-tabular">
                    ${gateways
                      .map((gw) => {
                        const catMeta = getPaymentCategoryMeta(gw.category);
                        return `
                          <tr style="border-top:1px solid var(--akap-border);">
                            <td style="padding:10px 12px;font-weight:700;">${escapeHtml(gw.title)}</td>
                            <td style="padding:10px;"><span style="font-weight:700;color:${catMeta.color};">${escapeHtml(catMeta.label)}</span></td>
                            <td style="padding:10px;">${formatNumber(gw.orders_count)}</td>
                            <td style="padding:10px;">${formatCurrency(gw.gross_sales, false)}</td>
                            <td style="padding:10px;">${formatPercent(gw.fee_percent)}</td>
                            <td style="padding:10px;color:var(--akap-danger);">${formatCurrency(gw.estimated_fee, false)}</td>
                            <td style="padding:10px 12px;font-weight:700;color:var(--akap-primary);">${formatCurrency(gw.net_after_fee)}</td>
                            <td style="padding:10px 12px;text-align:left;">
                              <button type="button" class="akap-btn akap-btn-ghost" data-dash-gw-orders="${escapeHtml(gw.canonical_id || gw.id)}" style="padding:4px 9px;font-size:11.5px;">مشاهده</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="akap-mobile-cards">
                ${gateways
                  .map((gw) => {
                    const catMeta = getPaymentCategoryMeta(gw.category);
                    return `
                      <div style="padding:12px;border:1px solid var(--akap-border);border-radius:10px;display:grid;gap:6px;">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                          <strong style="font-size:13px;">${escapeHtml(gw.title)}</strong>
                          <span style="font-size:11.5px;font-weight:700;color:${catMeta.color};">${escapeHtml(catMeta.label)}</span>
                        </div>
                        <div class="akap-tabular" style="display:flex;justify-content:space-between;font-size:12px;color:var(--akap-text-muted);">
                          <span>${formatNumber(gw.orders_count)} سفارش · کارمزد ${formatPercent(gw.fee_percent)}</span>
                          <strong style="color:var(--akap-primary);">${formatCurrency(gw.net_after_fee)}</strong>
                        </div>
                        <button type="button" class="akap-btn akap-btn-ghost akap-touch-target" data-dash-gw-orders="${escapeHtml(gw.canonical_id || gw.id)}" style="width:100%;font-size:12px;">
                          مشاهده سفارش‌های این درگاه
                        </button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;
  };

  const bindFilterEvents = () => {
    container.querySelectorAll('[data-dash-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPeriod = btn.getAttribute('data-dash-period');
        filterState.period = nextPeriod;
        if (nextPeriod !== 'custom') {
          const range = getPresetRange(nextPeriod);
          filterState.start_date = range.start_date;
          filterState.end_date = range.end_date;
          loadData(false);
        } else {
          renderContent();
        }
      });
    });

    container.querySelectorAll('[data-dash-paygroup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterState.payment_group = btn.getAttribute('data-dash-paygroup') || 'all';
        loadData(false);
      });
    });

    const jStartEl = container.querySelector('#akap-dash-jstart');
    const jEndEl = container.querySelector('#akap-dash-jend');
    if (jStartEl) attachJalaliPicker(jStartEl);
    if (jEndEl) attachJalaliPicker(jEndEl);

    container.querySelector('#akap-dash-apply-custom')?.addEventListener('click', () => {
      const isoStart = jalaliToIso(jStartEl?.value || '');
      const isoEnd = jalaliToIso(jEndEl?.value || '');
      if (!isoStart || !isoEnd) {
        showToast('لطفاً تاریخ شمسی معتبر با فرمت ۱۴۰۵/۰۹/۲۴ وارد کنید.', 'warning');
        return;
      }
      filterState.start_date = isoStart;
      filterState.end_date = isoEnd;
      loadData(false);
    });

    container.querySelector('#akap-dash-fresh')?.addEventListener('click', () => loadData(true));
  };

  const renderContent = () => {
    if (!overviewData) return;
    const s = overviewData.summary || {};
    const pb = overviewData.payment_breakdown || {};
    const ac = overviewData.action_counts || {};
    const chartData = overviewData.daily_sales_chart || [];
    const topProducts = overviewData.top_selling_products || [];
    const lowStock = overviewData.low_stock_items || [];
    const deadStock = overviewData.dead_stock_products || [];

    const feeNote =
      s.deduct_gateway_fees && Number(s.estimated_gateway_fees) > 0
        ? `حاشیه سود: ${formatPercent(s.profit_margin_percent)} (پس از کسر ${formatCurrency(s.estimated_gateway_fees)} کارمزد)`
        : `حاشیه سود: ${formatPercent(s.profit_margin_percent)}`;

    const kpis = [
      {
        title: 'فروش ناخالص',
        value: formatCurrency(s.gross_sales),
        sub: `بهای تمام‌شده: ${formatCurrency(s.total_cost_of_goods)}`,
        accent: 'var(--akap-text)',
      },
      {
        title: 'فروش خالص',
        value: formatCurrency(s.net_sales),
        sub: 'پس از کسر تخفیف، مالیات، ارسال و مرجوعی',
        accent: 'var(--akap-accent)',
      },
      {
        title: 'سود خالص واقعی',
        value: formatCurrency(s.calculated_net_profit),
        sub: feeNote,
        accent: 'var(--akap-primary)',
      },
      {
        title: 'تعداد سفارش‌ها',
        value: `${formatNumber(s.total_orders_count)} سفارش`,
        sub: `${formatNumber(s.paid_orders_count)} سفارش موفق و جاری`,
        accent: 'var(--akap-text)',
      },
      {
        title: 'میانگین سبد خرید',
        value: formatCurrency(s.average_order_value),
        sub: 'میانگین ارزش هر سفارش موفق',
        accent: 'var(--akap-text)',
      },
      {
        title: 'نرخ لغو و مرجوعی',
        value: formatPercent(s.failed_cancelled_rate),
        sub: `${formatNumber(s.failed_cancelled_count)} سفارش لغو، ناموفق یا مستردشده`,
        accent: Number(s.failed_cancelled_rate) > 15 ? 'var(--akap-danger)' : 'var(--akap-warning)',
      },
    ];

    container.innerHTML = `
      ${renderActionCenter(ac)}
      ${renderFilterBar()}

      <!-- 6 KPI Cards -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:14px;margin-bottom:20px;">
        ${kpis
          .map(
            (k) => `
          <div class="akap-card" style="padding:16px 18px;">
            <div style="font-size:12px;color:var(--akap-text-subtle);margin-bottom:8px;">${escapeHtml(k.title)}</div>
            <div class="akap-tabular" style="font-size:19px;font-weight:800;color:${k.accent};margin-bottom:6px;">${escapeHtml(k.value)}</div>
            <div style="font-size:11.5px;color:var(--akap-text-muted);">${escapeHtml(k.sub)}</div>
          </div>
        `
          )
          .join('')}
      </div>

      ${renderPaymentBreakdownCard(pb)}

      <!-- Dual-Series Sales & Net Profit Chart -->
      <div class="akap-card" style="padding:18px 20px;margin-bottom:20px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
          <div>
            <h2 style="margin:0;font-size:15px;font-weight:700;">روند روزانه فروش خالص در برابر سود خالص</h2>
            <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">برای مشاهده فروش ناخالص و تعداد سفارش هر روز، نشانگر را روی نقاط نمودار ببرید.</p>
          </div>
          <div style="display:flex;align-items:center;gap:16px;font-size:12px;">
            <span style="display:inline-flex;align-items:center;gap:6px;"><span style="width:10px;height:10px;border-radius:3px;background:#4f46e5;display:inline-block;"></span>فروش خالص</span>
            <span style="display:inline-flex;align-items:center;gap:6px;"><span style="width:10px;height:10px;border-radius:3px;background:#059669;display:inline-block;"></span>سود خالص</span>
          </div>
        </div>
        ${buildChartMarkup(chartData)}
      </div>

      <!-- Actionable Widgets Grid -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(285px,1fr));gap:16px;">
        <!-- Top 5 Selling Products -->
        <div class="akap-card" style="overflow:hidden;">
          <div style="padding:14px 16px;border-bottom:1px solid var(--akap-border);display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <h3 style="margin:0;font-size:14px;font-weight:700;">پرفروش‌ترین محصولات</h3>
              <span style="font-size:11.5px;color:var(--akap-text-subtle);">${toPersianDigits(topProducts.length)} کالا</span>
            </div>
            <button type="button" id="akap-export-top-csv" class="akap-btn akap-btn-ghost" style="padding:5px 9px;font-size:11px;">خروجی CSV</button>
          </div>
          <div style="overflow-x:auto;">
            ${
              topProducts.length === 0
                ? `<div style="padding:24px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">فروشی در این بازه ثبت نشده است.</div>`
                : `<table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                    <thead>
                      <tr style="background:var(--akap-surface-muted);color:var(--akap-text-muted);text-align:right;">
                        <th style="padding:9px 14px;">محصول</th>
                        <th style="padding:9px 10px;">تعداد</th>
                        <th style="padding:9px 10px;">درآمد</th>
                        <th style="padding:9px 14px;">سود</th>
                      </tr>
                    </thead>
                    <tbody class="akap-tabular">
                      ${topProducts
                        .map(
                          (p) => `
                        <tr style="border-top:1px solid var(--akap-border);">
                          <td style="padding:10px 14px;">
                            <div style="font-weight:600;">${escapeHtml(p.name)}</div>
                            <div class="akap-ltr" style="font-size:11px;color:var(--akap-text-subtle);text-align:right;">${escapeHtml(p.sku || `#${p.product_id}`)} · موجودی: ${p.stock_quantity === null ? 'نامحدود' : toPersianDigits(p.stock_quantity)}</div>
                          </td>
                          <td style="padding:10px;">${formatNumber(p.qty_sold)}</td>
                          <td style="padding:10px;">${formatCurrency(p.revenue, false)}</td>
                          <td style="padding:10px 14px;color:var(--akap-primary);font-weight:700;">${formatCurrency(p.net_profit, false)}</td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>`
            }
          </div>
        </div>

        <!-- Low Stock Items + Inline Restock -->
        <div id="akap-dash-lowstock" class="akap-card" style="overflow:hidden;">
          <div style="padding:14px 16px;border-bottom:1px solid var(--akap-border);display:flex;align-items:center;justify-content:space-between;">
            <h3 style="margin:0;font-size:14px;font-weight:700;">هشدار اتمام موجودی</h3>
            <span style="font-size:11.5px;color:var(--akap-warning);font-weight:600;">${toPersianDigits(lowStock.length)} مورد</span>
          </div>
          <div style="padding:10px 14px;display:flex;flex-direction:column;gap:10px;">
            ${
              lowStock.length === 0
                ? `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">تمام محصولات بالای آستانه هشدار موجودی دارند.</div>`
                : lowStock
                    .map(
                      (item) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--akap-border);border-radius:8px;">
                    <div style="min-width:0;">
                      <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.name)}</div>
                      <div style="font-size:11px;color:var(--akap-text-subtle);" class="akap-tabular">
                        موجودی: <strong style="color:${item.stock_quantity <= 0 ? 'var(--akap-danger)' : 'var(--akap-warning)'};">${toPersianDigits(item.stock_quantity)}</strong> / آستانه: ${toPersianDigits(item.threshold)}
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                      <input type="number" min="0" data-restock-input="${item.product_id}" value="${Number(item.stock_quantity) + 10}" class="akap-input akap-tabular" style="width:66px;padding:6px 8px;text-align:center;" />
                      <button type="button" data-restock-btn="${item.product_id}" class="akap-btn akap-btn-primary akap-touch-target" style="padding:6px 12px;font-size:11.5px;">شارژ</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>

        <!-- Dead-Stock Radar -->
        <div class="akap-card" style="overflow:hidden;">
          <div style="padding:14px 16px;border-bottom:1px solid var(--akap-border);display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <h3 style="margin:0;font-size:14px;font-weight:700;">رادار کالاهای راکد</h3>
              <span style="font-size:11.5px;color:var(--akap-danger);font-weight:600;">${toPersianDigits(deadStock.length)} کالا بدون فروش</span>
            </div>
            <button type="button" id="akap-export-dead-csv" class="akap-btn akap-btn-ghost" style="padding:5px 9px;font-size:11px;">خروجی CSV</button>
          </div>
          <div style="padding:10px 14px;display:flex;flex-direction:column;gap:10px;">
            ${
              deadStock.length === 0
                ? `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">کالای راکد بالای ۴۵ روز یافت نشد.</div>`
                : deadStock
                    .map(
                      (item) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--akap-border);border-radius:8px;">
                    <div style="min-width:0;">
                      <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.name)}</div>
                      <div style="font-size:11px;color:var(--akap-text-subtle);" class="akap-tabular">
                        ${toPersianDigits(item.days_without_sales)} روز بدون فروش · موجودی: ${toPersianDigits(item.stock_quantity)} عدد
                      </div>
                      <div style="font-size:11.5px;color:var(--akap-danger);font-weight:700;margin-top:2px;" class="akap-tabular">
                        سرمایه راکد: ${formatCurrency(item.locked_capital)}
                      </div>
                    </div>
                    <button type="button" data-open-dead="${item.product_id}" class="akap-btn akap-btn-ghost akap-touch-target" style="padding:6px 10px;font-size:11.5px;">حراج / ویرایش</button>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    bindFilterEvents();

    // Today's Action Center shortcuts
    container.querySelectorAll('[data-action-tile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-action-tile');
        if (target === 'processing') {
          navigate('orders', { preset: { status: 'processing' } });
        } else if (target === 'on-hold') {
          navigate('orders', { preset: { status: 'on-hold' } });
        } else if (target === 'low-stock') {
          container.querySelector('#akap-dash-lowstock')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (target === 'missing-cost') {
          navigate('products', { preset: { missing_cost: '1' } });
        } else if (target === 'new-product') {
          navigate('product-editor', { id: null });
        }
      });
    });

    container.querySelector('#akap-dash-gw-settings')?.addEventListener('click', () => {
      navigate('settings');
    });

    container.querySelectorAll('[data-dash-gw-orders]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gwId = btn.getAttribute('data-dash-gw-orders');
        navigate('orders', { preset: { payment_method: gwId } });
      });
    });

    container.querySelector('#akap-export-top-csv')?.addEventListener('click', () => {
      if (!topProducts.length) return showToast('داده‌ای برای خروجی وجود ندارد.', 'warning');
      exportToCsv(
        'aka-top-products.csv',
        ['شناسه', 'نام محصول', 'SKU', 'تعداد فروش', 'درآمد', 'سود خالص', 'موجودی فعلی'],
        topProducts.map((p) => [p.product_id, p.name, p.sku, p.qty_sold, p.revenue, p.net_profit, p.stock_quantity ?? 'نامحدود'])
      );
    });

    container.querySelector('#akap-export-dead-csv')?.addEventListener('click', () => {
      if (!deadStock.length) return showToast('کالای راکدی برای خروجی وجود ندارد.', 'warning');
      exportToCsv(
        'aka-dead-stock.csv',
        ['شناسه', 'نام محصول', 'SKU', 'روز بدون فروش', 'موجودی', 'سرمایه راکد'],
        deadStock.map((d) => [d.product_id, d.name, d.sku, d.days_without_sales, d.stock_quantity, d.locked_capital])
      );
    });

    // Chart hover tooltip binding
    const tooltip = container.querySelector('#akap-chart-tooltip');
    container.querySelectorAll('.akap-chart-node').forEach((node) => {
      node.addEventListener('mouseenter', () => {
        const idx = Number(node.getAttribute('data-chart-idx'));
        const d = chartData[idx];
        if (!d || !tooltip) return;
        tooltip.style.display = 'block';
        tooltip.innerHTML = `
          <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(toPersianDigits(d.jalali_date))}</div>
          <div style="display:flex;justify-content:space-between;gap:12px;"><span>فروش ناخالص:</span><strong class="akap-tabular">${formatCurrency(d.gross_sales)}</strong></div>
          <div style="display:flex;justify-content:space-between;gap:12px;color:#4f46e5;"><span>فروش خالص:</span><strong class="akap-tabular">${formatCurrency(d.net_sales)}</strong></div>
          <div style="display:flex;justify-content:space-between;gap:12px;color:#059669;"><span>سود خالص:</span><strong class="akap-tabular">${formatCurrency(d.net_profit)}</strong></div>
          <div style="display:flex;justify-content:space-between;gap:12px;margin-top:4px;border-top:1px solid var(--akap-border);padding-top:4px;"><span>تعداد سفارش:</span><strong class="akap-tabular">${formatNumber(d.orders_count)}</strong></div>
        `;
      });
      node.addEventListener('mouseleave', () => {
        if (tooltip) tooltip.style.display = 'none';
      });
    });

    // Quick inline restock handler
    container.querySelectorAll('[data-restock-btn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = Number(btn.getAttribute('data-restock-btn'));
        const input = container.querySelector(`[data-restock-input="${pid}"]`);
        const nextQty = Number(toEnglishDigits(input?.value || '0'));
        btn.disabled = true;
        try {
          await api.patch('products/quick-update', {
            items: [{ id: pid, stock_quantity: Math.max(0, nextQty) }],
          });
          showToast(`موجودی محصول #${toPersianDigits(pid)} با موفقیت به‌روزرسانی شد.`, 'success');
          await loadData(true);
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Dead-stock -> navigate directly to Product Editor
    container.querySelectorAll('[data-open-dead]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-open-dead'));
        navigate('product-editor', { id: pid });
      });
    });
  };

  await loadData(false);
}
