/**
 * AKA Modern WooPanel — Orders Pipeline, BNPL/Cash Filters, Mobile Cards, Slide-Over Drawer & Printable Invoice/Label
 */

import { api } from '../core/api.js';
import { consumeRoutePreset, setState } from '../core/store.js';
import {
  debounce,
  escapeHtml,
  exportToCsv,
  formatCurrency,
  formatNumber,
  formatPercent,
  getPaymentCategoryMeta,
  toEnglishDigits,
  toPersianDigits,
} from '../core/utils.js';
import { openDrawer, renderBarcodeSvg, renderSkeletonRows, showToast } from '../components/ui.js';

const STATUS_TABS = [
  { id: 'all', label: 'همه سفارش‌ها' },
  { id: 'processing', label: 'در حال انجام' },
  { id: 'pending', label: 'در انتظار پرداخت' },
  { id: 'on-hold', label: 'در انتظار بررسی' },
  { id: 'completed', label: 'تکمیل‌شده' },
  { id: 'cancelled', label: 'لغو شده' },
  { id: 'refunded', label: 'مسترد شده' },
];

const STATUS_OPTIONS = [
  { id: 'processing', label: 'در حال انجام' },
  { id: 'on-hold', label: 'در انتظار بررسی' },
  { id: 'pending', label: 'در انتظار پرداخت' },
  { id: 'completed', label: 'تکمیل شده' },
  { id: 'cancelled', label: 'لغو شده' },
  { id: 'refunded', label: 'مسترد شده' },
];

const GATEWAY_FILTER_OPTIONS = [
  { id: '', label: 'همه درگاه‌ها' },
  { id: 'torobpay', label: 'ترب‌پی (BNPL)' },
  { id: 'snapppay', label: 'اسنپ‌پی (BNPL)' },
  { id: 'digipay', label: 'دیجی‌پی (BNPL)' },
  { id: 'tara', label: 'تارا (BNPL)' },
  { id: 'azkivam', label: 'ازکی‌وام (BNPL)' },
  { id: 'zarinpal', label: 'زرین‌پال' },
  { id: 'zibal', label: 'زیبال' },
  { id: 'idpay', label: 'آیدی‌پی' },
  { id: 'bacs', label: 'کارت به کارت' },
  { id: 'cod', label: 'پرداخت در محل' },
];

function renderCrmBadge(crm) {
  if (!crm) return '';
  const parts = [];
  if (crm.loyalty_tier === 'vip') {
    parts.push(`<span style="color:#047857;font-weight:700;">مشتری VIP (${toPersianDigits(crm.completed_orders_count)} خرید)</span>`);
  } else if (crm.loyalty_tier === 'returning') {
    parts.push(`<span style="color:#4338ca;font-weight:700;">مشتری وفادار (${toPersianDigits(crm.completed_orders_count)} خرید)</span>`);
  } else {
    parts.push(`<span style="color:var(--akap-text-subtle);">خرید اول</span>`);
  }

  if (crm.high_return_risk) {
    parts.push(`<span style="color:#dc2626;font-weight:700;">· هشدار مرجوعی (${toPersianDigits(crm.cancelled_refunded_count)} لغو/مرجوعی)</span>`);
  }
  return `<div style="font-size:11px;margin-top:2px;">${parts.join(' ')}</div>`;
}

function renderStatusLabel(status, label) {
  const colors = {
    completed: '#059669',
    processing: '#4f46e5',
    'on-hold': '#d97706',
    pending: '#64748b',
    cancelled: '#dc2626',
    refunded: '#dc2626',
    failed: '#dc2626',
  };
  return `<span style="font-weight:700;color:${colors[status] || 'var(--akap-text)'};">${escapeHtml(label || status)}</span>`;
}

export async function renderOrders(container) {
  const preset = consumeRoutePreset() || {};
  let pendingOpenOrderId = preset.openOrderId ? Number(preset.openOrderId) : null;

  const filters = {
    page: 1,
    per_page: 20,
    status: preset.status || 'all',
    payment_group: preset.payment_group || '',
    payment_method: preset.payment_method || '',
    search: preset.search || '',
  };

  let items = [];
  let total = 0;
  let totalPages = 1;
  let statusCounts = {};

  const loadOrders = async () => {
    renderSkeleton();
    try {
      const res = await api.get('orders', {
        page: filters.page,
        per_page: filters.per_page,
        status: filters.status,
        payment_group: filters.payment_group || undefined,
        payment_method: filters.payment_method || undefined,
        search: filters.search || undefined,
      });
      items = res.data?.items || [];
      total = res.meta.total ?? res.data?.total ?? items.length;
      totalPages = res.meta.totalPages ?? res.data?.total_pages ?? 1;
      statusCounts = res.data?.status_counts || {};
      setState({
        openOrdersCount: Number(statusCounts.processing || 0) + Number(statusCounts['on-hold'] || 0),
      });
      renderView();

      if (pendingOpenOrderId) {
        const oid = pendingOpenOrderId;
        pendingOpenOrderId = null;
        openOrderDrawer(oid);
      }
    } catch {
      container.innerHTML = `
        <div class="akap-card" style="padding:28px;text-align:center;">
          <p style="margin:0 0 12px;color:var(--akap-danger);">خطا در دریافت لیست سفارش‌ها.</p>
          <button type="button" id="akap-ord-retry" class="akap-btn akap-btn-primary">تلاش مجدد</button>
        </div>
      `;
      container.querySelector('#akap-ord-retry')?.addEventListener('click', loadOrders);
    }
  };

  const renderHeaderAndTabs = () => `
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
      <div>
        <h2 style="margin:0;font-size:17px;font-weight:800;">مدیریت سفارش‌ها و ارسال مرسولات</h2>
        <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">تفکیک سفارش‌های نقدی و اقساطی (BNPL)، رصد وفاداری CRM و چاپ فاکتور</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:1;justify-content:flex-end;">
        <input type="text" id="akap-ord-search" class="akap-input" value="${escapeHtml(filters.search)}" placeholder="جستجو شماره سفارش، نام یا موبایل..." style="max-width:270px;min-width:180px;" />
        <button type="button" id="akap-ord-export-csv" class="akap-btn akap-btn-ghost">خروجی اکسل (CSV)</button>
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
      ${STATUS_TABS.map((tab) => {
        const active = filters.status === tab.id;
        const countVal = tab.id === 'all' ? null : statusCounts[tab.id];
        return `
          <button type="button" data-ord-tab="${tab.id}" class="akap-btn ${active ? 'akap-btn-indigo' : 'akap-btn-ghost'}" style="padding:7px 11px;font-size:12px;">
            <span>${tab.label}</span>
            ${countVal !== undefined && countVal !== null ? `<span class="akap-tabular" style="opacity:0.85;">(${toPersianDigits(countVal)})</span>` : ''}
          </button>
        `;
      }).join('')}
    </div>

    <div class="akap-card" style="padding:10px 14px;margin-bottom:16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
        <span style="font-size:11.5px;font-weight:700;color:var(--akap-text-subtle);">روش پرداخت:</span>
        ${[
          { id: '', label: 'همه' },
          { id: 'online', label: 'نقدی آنلاین' },
          { id: 'bnpl', label: 'اقساطی (BNPL)' },
          { id: 'offline', label: 'کارت‌به‌کارت / محل' },
        ]
          .map(
            (pg) => `
          <button type="button" data-ord-paygroup="${pg.id}" class="akap-btn ${filters.payment_group === pg.id ? 'akap-btn-primary' : 'akap-btn-ghost'}" style="padding:5px 10px;font-size:11.5px;">
            ${pg.label}
          </button>
        `
          )
          .join('')}
      </div>

      <div style="display:flex;align-items:center;gap:8px;">
        <select id="akap-ord-gateway" class="akap-select" style="min-width:175px;font-size:12px;padding:6px 10px;">
          ${GATEWAY_FILTER_OPTIONS.map(
            (gw) => `<option value="${gw.id}" ${filters.payment_method === gw.id ? 'selected' : ''}>${gw.label}</option>`
          ).join('')}
        </select>
        ${
          filters.payment_group || filters.payment_method || filters.search || filters.status !== 'all'
            ? `<button type="button" id="akap-ord-reset-filters" class="akap-btn akap-btn-ghost" style="padding:5px 9px;font-size:11.5px;color:var(--akap-danger);">حذف فیلتر</button>`
            : ''
        }
      </div>
    </div>
  `;

  const renderSkeleton = () => {
    container.innerHTML = `
      ${renderHeaderAndTabs()}
      <div class="akap-card" style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;">
          <tbody>${renderSkeletonRows(5, 6)}</tbody>
        </table>
      </div>
    `;
    bindHeaderEvents();
  };

  const renderMobileOrderCards = () => {
    if (items.length === 0) {
      return `<div class="akap-card" style="padding:28px;text-align:center;color:var(--akap-text-subtle);">سفارشی با این مشخصات یافت نشد.</div>`;
    }
    return items
      .map((o) => {
        const payMeta = getPaymentCategoryMeta(o.payment_category);
        return `
          <div class="akap-card" style="padding:14px;display:grid;gap:10px;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <div>
                <button type="button" data-open-order="${o.id}" style="background:none;border:none;padding:0;color:var(--akap-accent);font-weight:800;font-size:15px;cursor:pointer;" class="akap-tabular">
                  #${toPersianDigits(o.order_number)}
                </button>
                <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;" class="akap-tabular">
                  ${escapeHtml(toPersianDigits(o.jalali_date))} · ${toPersianDigits(o.items_count)} قلم کالا
                </div>
              </div>
              <div style="text-align:left;">
                ${renderStatusLabel(o.status, o.status_label)}
                <div class="akap-tabular" style="font-weight:800;font-size:14px;margin-top:2px;">${formatCurrency(o.total)}</div>
              </div>
            </div>

            <div style="padding:9px 10px;border-radius:8px;background:var(--akap-surface-muted);display:grid;gap:4px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:13px;">${escapeHtml(o.customer?.full_name || 'مشتری مهمان')}</strong>
                <span style="font-size:11.5px;color:var(--akap-text-subtle);" class="akap-tabular">${escapeHtml(o.customer?.phone || '')}</span>
              </div>
              <div style="font-size:11.5px;color:var(--akap-text-subtle);">${escapeHtml(o.customer?.city || '')}</div>
              ${renderCrmBadge(o.crm_badge)}
            </div>

            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:12px;">
              <div>
                <span>${escapeHtml(o.payment_method_title || '')}</span>
                <span style="font-weight:700;color:${payMeta.color};margin-right:6px;">(${escapeHtml(payMeta.label)})</span>
              </div>
              <div class="akap-tabular" style="font-size:11.5px;color:var(--akap-text-subtle);">
                رهگیری: ${o._aka_tracking_code ? `<strong class="akap-ltr">${escapeHtml(o._aka_tracking_code)}</strong>` : 'ثبت نشده'}
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <button type="button" data-open-order="${o.id}" class="akap-btn akap-btn-ghost akap-touch-target" style="font-size:12px;">جزئیات / کد رهگیری</button>
              <button type="button" data-print-order="${o.id}" class="akap-btn akap-btn-primary akap-touch-target" style="font-size:12px;">چاپ فاکتور و لیبل</button>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const renderView = () => {
    container.innerHTML = `
      ${renderHeaderAndTabs()}

      <div class="akap-card akap-desktop-only" style="overflow:hidden;">
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:940px;">
            <thead>
              <tr style="background:var(--akap-surface-muted);color:var(--akap-text-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
                <th style="padding:11px 14px;">سفارش</th>
                <th style="padding:11px 12px;">مشتری و نشان CRM</th>
                <th style="padding:11px 10px;">وضعیت و درگاه پرداخت</th>
                <th style="padding:11px 10px;">مبلغ کل</th>
                <th style="padding:11px 10px;">کد رهگیری پستی</th>
                <th style="padding:11px 10px;">تاریخ ثبت</th>
                <th style="padding:11px 14px;text-align:left;">عملیات</th>
              </tr>
            </thead>
            <tbody class="akap-tabular">
              ${
                items.length === 0
                  ? `<tr><td colspan="7" style="padding:36px;text-align:center;color:var(--akap-text-subtle);">سفارشی با این مشخصات یافت نشد.</td></tr>`
                  : items
                      .map((o) => {
                        const payMeta = getPaymentCategoryMeta(o.payment_category);
                        return `
                    <tr style="border-bottom:1px solid var(--akap-border);">
                      <td style="padding:12px 14px;">
                        <button type="button" data-open-order="${o.id}" style="background:none;border:none;padding:0;color:var(--akap-accent);font-weight:800;font-size:13.5px;cursor:pointer;">
                          #${toPersianDigits(o.order_number)}
                        </button>
                        <div style="font-size:11px;color:var(--akap-text-subtle);">${toPersianDigits(o.items_count)} قلم کالا</div>
                      </td>
                      <td style="padding:12px;">
                        <div style="font-weight:700;">${escapeHtml(o.customer?.full_name || 'مشتری مهمان')}</div>
                        <div style="font-size:11px;color:var(--akap-text-subtle);">${escapeHtml(o.customer?.phone || '')} · ${escapeHtml(o.customer?.city || '')}</div>
                        ${renderCrmBadge(o.crm_badge)}
                      </td>
                      <td style="padding:12px 10px;">
                        ${renderStatusLabel(o.status, o.status_label)}
                        <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;">
                          ${escapeHtml(o.payment_method_title || '')}
                        </div>
                        <div style="font-size:10.5px;font-weight:700;color:${payMeta.color};margin-top:1px;">
                          ${escapeHtml(payMeta.label)}${o.fee_percent ? ` · کارمزد ${formatPercent(o.fee_percent)}` : ''}
                        </div>
                      </td>
                      <td style="padding:12px 10px;font-weight:700;">${formatCurrency(o.total)}</td>
                      <td style="padding:12px 10px;">
                        ${
                          o._aka_tracking_code
                            ? `<span class="akap-ltr" style="font-family:monospace;font-size:12px;">${escapeHtml(o._aka_tracking_code)}</span>`
                            : `<span style="color:var(--akap-text-subtle);font-size:11.5px;">ثبت نشده</span>`
                        }
                      </td>
                      <td style="padding:12px 10px;font-size:12px;color:var(--akap-text-muted);">${escapeHtml(toPersianDigits(o.jalali_date))}</td>
                      <td style="padding:12px 14px;text-align:left;">
                        <div style="display:inline-flex;gap:6px;">
                          <button type="button" data-open-order="${o.id}" class="akap-btn akap-btn-ghost" style="padding:5px 10px;font-size:11.5px;">جزئیات / رهگیری</button>
                          <button type="button" data-print-order="${o.id}" class="akap-btn akap-btn-primary" style="padding:5px 10px;font-size:11.5px;">چاپ فاکتور و لیبل</button>
                        </div>
                      </td>
                    </tr>
                  `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Mobile Card View (< 768px) -->
      <div class="akap-mobile-cards" style="margin-bottom:12px;">
        ${renderMobileOrderCards()}
      </div>

      <div class="akap-card" style="padding:12px 16px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;">
        <span class="akap-tabular" style="color:var(--akap-text-subtle);">صفحه ${toPersianDigits(filters.page)} از ${toPersianDigits(Math.max(1, totalPages))} (${formatNumber(total)} سفارش)</span>
        <div style="display:flex;gap:6px;">
          <button type="button" id="akap-ord-prev" class="akap-btn akap-btn-ghost" style="padding:6px 12px;font-size:12px;" ${filters.page <= 1 ? 'disabled' : ''}>قبلی</button>
          <button type="button" id="akap-ord-next" class="akap-btn akap-btn-ghost" style="padding:6px 12px;font-size:12px;" ${filters.page >= totalPages ? 'disabled' : ''}>بعدی</button>
        </div>
      </div>
    `;

    bindHeaderEvents();

    container.querySelectorAll('[data-open-order]').forEach((btn) => {
      btn.addEventListener('click', () => openOrderDrawer(Number(btn.getAttribute('data-open-order'))));
    });
    container.querySelectorAll('[data-print-order]').forEach((btn) => {
      btn.addEventListener('click', () => openPrintPreview(Number(btn.getAttribute('data-print-order'))));
    });

    container.querySelector('#akap-ord-prev')?.addEventListener('click', () => {
      if (filters.page > 1) {
        filters.page -= 1;
        loadOrders();
      }
    });
    container.querySelector('#akap-ord-next')?.addEventListener('click', () => {
      if (filters.page < totalPages) {
        filters.page += 1;
        loadOrders();
      }
    });
  };

  const debouncedSearch = debounce((val) => {
    filters.search = val;
    filters.page = 1;
    loadOrders();
  }, 320);

  const bindHeaderEvents = () => {
    container.querySelector('#akap-ord-search')?.addEventListener('input', (e) => debouncedSearch(e.target.value));
    container.querySelectorAll('[data-ord-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.status = btn.getAttribute('data-ord-tab');
        filters.page = 1;
        loadOrders();
      });
    });
    container.querySelectorAll('[data-ord-paygroup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.payment_group = btn.getAttribute('data-ord-paygroup') || '';
        filters.page = 1;
        loadOrders();
      });
    });
    container.querySelector('#akap-ord-gateway')?.addEventListener('change', (e) => {
      filters.payment_method = e.target.value;
      filters.page = 1;
      loadOrders();
    });
    container.querySelector('#akap-ord-reset-filters')?.addEventListener('click', () => {
      filters.status = 'all';
      filters.payment_group = '';
      filters.payment_method = '';
      filters.search = '';
      filters.page = 1;
      loadOrders();
    });
    container.querySelector('#akap-ord-export-csv')?.addEventListener('click', () => {
      if (!items.length) return showToast('سفارشی برای خروجی وجود ندارد.', 'warning');
      exportToCsv(
        'aka-orders-export.csv',
        ['شماره سفارش', 'مشتری', 'موبایل', 'شهر', 'وضعیت', 'درگاه پرداخت', 'نوع پرداخت', 'مبلغ کل', 'کارمزد درگاه', 'کد رهگیری', 'تاریخ شمسی'],
        items.map((o) => [
          o.order_number,
          o.customer?.full_name || '',
          o.customer?.phone || '',
          o.customer?.city || '',
          o.status_label,
          o.payment_method_title || '',
          o.payment_category_label || '',
          o.total,
          o.estimated_gateway_fee ?? 0,
          o._aka_tracking_code || '',
          o.jalali_date,
        ])
      );
    });
  };

  const openOrderDrawer = async (orderId) => {
    const drawer = openDrawer({
      title: `سفارش #${toPersianDigits(orderId)}`,
      subtitle: 'در حال دریافت جزئیات کامل سفارش...',
      bodyHtml: `<div class="akap-skeleton" style="height:260px;width:100%;"></div>`,
    });

    try {
      const res = await api.get(`orders/${orderId}`);
      const o = res.data;
      const bodyEl = drawer.querySelector('[data-akap-drawer-body]');
      const footerEl = drawer.querySelector('[data-akap-drawer-footer]');

      const billingAddr = [o.billing?.state, o.billing?.city, o.billing?.address_1, o.billing?.address_2].filter(Boolean).join('، ');
      const shippingAddr = [o.shipping?.state, o.shipping?.city, o.shipping?.address_1, o.shipping?.address_2].filter(Boolean).join('، ');
      const payMeta = getPaymentCategoryMeta(o.payment_category);

      bodyEl.innerHTML = `
        <div style="display:grid;gap:16px;">
          <div class="akap-card" style="padding:14px;background:var(--akap-surface-muted);display:grid;gap:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="font-size:13px;">تغییر سریع وضعیت و ثبت کد رهگیری</strong>
              ${renderStatusLabel(o.status, o.status_label)}
            </div>
            <div class="akap-equal-2col" style="gap:8px;">
              <div>
                <label style="display:block;font-size:11.5px;margin-bottom:4px;">وضعیت جدید</label>
                <select id="akap-drw-status" class="akap-select">
                  ${STATUS_OPTIONS.map((st) => `<option value="${st.id}" ${o.status === st.id ? 'selected' : ''}>${st.label}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display:block;font-size:11.5px;margin-bottom:4px;">کد رهگیری پستی (_aka_tracking_code)</label>
                <input type="text" id="akap-drw-tracking" class="akap-input akap-ltr" value="${escapeHtml(o._aka_tracking_code || '')}" placeholder="مثلاً 6798200145893299" />
              </div>
            </div>
            <input type="text" id="akap-drw-note" class="akap-input" placeholder="یادداشت اختیاری برای ثبت در تاریخچه سفارش..." />
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
              <button type="button" id="akap-drw-save" class="akap-btn akap-btn-primary akap-touch-target">ثبت تغییرات و ارسال هوک پیامک</button>
              <button type="button" id="akap-drw-print" class="akap-btn akap-btn-ghost akap-touch-target">چاپ فاکتور و برچسب پستی</button>
            </div>
          </div>

          <div class="akap-equal-2col" style="gap:12px;font-size:12.5px;">
            <div class="akap-card" style="padding:12px;">
              <div style="font-weight:700;margin-bottom:6px;">اطلاعات خریدار و CRM</div>
              <div>${escapeHtml(o.customer?.full_name || '')}</div>
              <div style="color:var(--akap-text-muted);">${escapeHtml(o.customer?.phone || '')}</div>
              <div style="color:var(--akap-text-subtle);font-size:11.5px;">${escapeHtml(o.customer?.email || '')}</div>
              ${renderCrmBadge(o.crm_badge)}
            </div>
            <div class="akap-card" style="padding:12px;">
              <div style="font-weight:700;margin-bottom:6px;">پرداخت، کارمزد و ارسال</div>
              <div>روش: ${escapeHtml(o.payment_method_title || '')}</div>
              <div style="font-size:11.5px;font-weight:700;color:${payMeta.color};margin-top:2px;">
                ${escapeHtml(payMeta.label)} · کارمزد ${formatPercent(o.fee_percent ?? 0)} (${formatCurrency(o.estimated_gateway_fee ?? 0)})
              </div>
              <div style="font-size:11.5px;color:var(--akap-text-subtle);margin-top:2px;">کد تراکنش: <span class="akap-ltr">${escapeHtml(o.transaction_id || '-')}</span></div>
              <div style="margin-top:4px;">ارسال: ${escapeHtml(o.shipping_method || '-')}</div>
            </div>
          </div>

          <div class="akap-card" style="padding:12px;font-size:12.5px;display:grid;gap:6px;">
            <div><strong>آدرس ارسال:</strong> ${escapeHtml(shippingAddr || billingAddr)} (کد پستی: <span class="akap-tabular">${escapeHtml(o.shipping?.postcode || o.billing?.postcode || '-')}</span>)</div>
            ${o.customer_note ? `<div style="color:var(--akap-warning);"><strong>یادداشت مشتری:</strong> ${escapeHtml(o.customer_note)}</div>` : ''}
          </div>

          <div class="akap-card" style="overflow-x:auto;">
            <div style="padding:10px 14px;border-bottom:1px solid var(--akap-border);font-weight:700;font-size:13px;">اقلام سفارش و سود تخمینی</div>
            <table style="width:100%;border-collapse:collapse;font-size:12px;">
              <thead>
                <tr style="background:var(--akap-surface-muted);text-align:right;">
                  <th style="padding:8px 12px;">کالا</th>
                  <th style="padding:8px;">تعداد</th>
                  <th style="padding:8px;">مبلغ</th>
                  <th style="padding:8px 12px;">سود تخمینی</th>
                </tr>
              </thead>
              <tbody class="akap-tabular">
                ${(o.line_items || [])
                  .map(
                    (item) => `
                  <tr style="border-top:1px solid var(--akap-border);">
                    <td style="padding:8px 12px;">
                      <div style="font-weight:600;">${escapeHtml(item.name)}</div>
                      <div class="akap-ltr" style="font-size:11px;color:var(--akap-text-subtle);text-align:right;">${escapeHtml(item.sku || '')}</div>
                    </td>
                    <td style="padding:8px;">${formatNumber(item.quantity)}</td>
                    <td style="padding:8px;">${formatCurrency(item.total)}</td>
                    <td style="padding:8px 12px;color:var(--akap-primary);font-weight:700;">${formatCurrency(item.estimated_profit)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
            <div class="akap-tabular" style="padding:10px 14px;border-top:1px solid var(--akap-border);background:var(--akap-surface-muted);display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:12.5px;">
              <span>هزینه ارسال: ${formatCurrency(o.shipping_total)} · تخفیف: ${formatCurrency(o.discount_total)}</span>
              <strong>جمع کل: ${formatCurrency(o.total)}</strong>
            </div>
          </div>

          <div class="akap-card" style="padding:12px;">
            <div style="font-weight:700;font-size:13px;margin-bottom:8px;">تاریخچه یادداشت‌های سفارش</div>
            ${
              (o.order_notes || []).length === 0
                ? `<div style="font-size:12px;color:var(--akap-text-subtle);">یادداشتی ثبت نشده است.</div>`
                : `<div style="display:grid;gap:8px;">
                    ${o.order_notes
                      .map(
                        (n) => `
                      <div style="padding:8px 10px;border-radius:8px;background:var(--akap-surface-muted);font-size:12px;">
                        <div>${escapeHtml(n.content)}</div>
                        <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:4px;">${escapeHtml(n.author)} · ${escapeHtml(toPersianDigits(n.jalali_date))}</div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      `;

      if (footerEl) footerEl.remove();

      drawer.querySelector('#akap-drw-save')?.addEventListener('click', async () => {
        const nextStatus = drawer.querySelector('#akap-drw-status').value;
        const tracking = toEnglishDigits(drawer.querySelector('#akap-drw-tracking').value.trim());
        const note = drawer.querySelector('#akap-drw-note').value.trim();

        const btn = drawer.querySelector('#akap-drw-save');
        btn.disabled = true;
        try {
          const updateRes = await api.patch(`orders/${orderId}/status`, {
            status: nextStatus,
            _aka_tracking_code: tracking,
            note: note || undefined,
          });
          const hookNote = updateRes.data?.tracking_hook_fired
            ? ' و هوک پیامک رهگیری اجرا شد'
            : '';
          showToast(`سفارش #${toPersianDigits(orderId)} به‌روزرسانی شد${hookNote}.`, 'success');
          await loadOrders();
          openOrderDrawer(orderId);
        } finally {
          btn.disabled = false;
        }
      });

      drawer.querySelector('#akap-drw-print')?.addEventListener('click', () => {
        drawer.remove();
        openPrintPreview(orderId);
      });
    } catch {
      drawer.remove();
    }
  };

  const openPrintPreview = async (orderId) => {
    const root = document.getElementById('aka-woopanel-app') || document.body;
    const overlay = document.createElement('div');
    overlay.className = 'akap-print-overlay';
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 9995;
      background: rgba(15, 23, 42, 0.75);
      overflow-y: auto;
      padding: 24px 16px;
    `;
    overlay.innerHTML = `<div class="akap-card" style="max-width:860px;margin:0 auto;padding:32px;text-align:center;">در حال آماده‌سازی نسخه چاپی فاکتور و برچسب پستی...</div>`;
    root.appendChild(overlay);

    try {
      const res = await api.get(`orders/${orderId}/print-data`);
      const d = res.data;
      const { sender, recipient, invoice, shipping_label, dates, invoice_no } = d;

      overlay.innerHTML = `
        <div style="max-width:860px;margin:0 auto;">
          <div class="akap-no-print" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;background:#0f172a;color:#fff;padding:12px 18px;border-radius:10px;">
            <strong style="font-size:13.5px;">پیش‌نمایش چاپ فاکتور و برچسب پستی — سفارش #${toPersianDigits(d.order_number)}</strong>
            <div style="display:flex;gap:8px;">
              <button type="button" id="akap-trigger-print" class="akap-btn akap-btn-primary">چاپ فوری (Print)</button>
              <button type="button" id="akap-close-print" class="akap-btn akap-btn-ghost">بستن</button>
            </div>
          </div>

          <div class="akap-print-sheet" style="border:1px solid #cbd5e1;border-radius:12px;padding:24px;margin-bottom:24px;overflow-x:auto;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;border-bottom:2px solid #0f172a;padding-bottom:14px;margin-bottom:16px;">
              <div>
                <h2 style="margin:0;font-size:18px;font-weight:800;">صورتحساب فروش کالا — ${escapeHtml(sender.store_name)}</h2>
                <div style="font-size:12.5px;color:#475569;margin-top:4px;">
                  شماره فاکتور: <strong class="akap-ltr">${escapeHtml(invoice_no)}</strong> · تاریخ: ${escapeHtml(dates.jalali_human || toPersianDigits(dates.jalali))}
                </div>
              </div>
              <div style="text-align:left;font-size:12px;">
                <div style="display:inline-block;padding:4px 12px;border-radius:6px;border:2px solid ${invoice.is_paid ? '#059669' : '#d97706'};color:${invoice.is_paid ? '#059669' : '#d97706'};font-weight:800;margin-bottom:4px;">
                  ${invoice.is_paid ? 'پرداخت شده' : 'در انتظار پرداخت'}
                </div>
                <div>شماره اقتصادی: <span class="akap-tabular">${escapeHtml(toPersianDigits(sender.economic_code || '-'))}</span> · شناسه ملی: <span class="akap-tabular">${escapeHtml(toPersianDigits(sender.national_id || '-'))}</span></div>
              </div>
            </div>

            <div class="akap-equal-2col" style="gap:12px;margin-bottom:18px;font-size:12.5px;">
              <div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;">
                <div style="font-weight:800;margin-bottom:4px;">مشخصات فروشنده</div>
                <div>${escapeHtml(sender.store_name)} — ${escapeHtml(sender.province)}، ${escapeHtml(sender.city)}</div>
                <div>${escapeHtml(sender.address)}</div>
                <div class="akap-tabular">کد پستی: ${escapeHtml(toPersianDigits(sender.postal_code))} · تلفن: ${escapeHtml(toPersianDigits(sender.phone))}</div>
              </div>
              <div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;">
                <div style="font-weight:800;margin-bottom:4px;">مشخصات خریدار</div>
                <div>${escapeHtml(recipient.full_name)} · موبایل: <span class="akap-tabular">${escapeHtml(toPersianDigits(recipient.phone))}</span></div>
                <div>${escapeHtml(recipient.province)}، ${escapeHtml(recipient.city)}، ${escapeHtml(recipient.address)}</div>
                <div class="akap-tabular">کد پستی: ${escapeHtml(toPersianDigits(recipient.postal_code))}</div>
              </div>
            </div>

            <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;">
              <thead>
                <tr style="background:#f1f5f9;border-top:1px solid #94a3b8;border-bottom:1px solid #94a3b8;">
                  <th style="padding:8px;text-align:right;">ردیف</th>
                  <th style="padding:8px;text-align:right;">شرح کالا / خدمات</th>
                  <th style="padding:8px;text-align:center;">تعداد</th>
                  <th style="padding:8px;text-align:left;">مبلغ واحد</th>
                  <th style="padding:8px;text-align:left;">تخفیف</th>
                  <th style="padding:8px;text-align:left;">مالیات</th>
                  <th style="padding:8px;text-align:left;">جمع کل</th>
                </tr>
              </thead>
              <tbody class="akap-tabular">
                ${(invoice.items || [])
                  .map(
                    (item) => `
                  <tr style="border-bottom:1px solid #e2e8f0;">
                    <td style="padding:8px;">${toPersianDigits(item.row)}</td>
                    <td style="padding:8px;font-weight:600;">${escapeHtml(item.name)} <span style="font-size:11px;color:#64748b;">(${escapeHtml(item.sku)})</span></td>
                    <td style="padding:8px;text-align:center;">${toPersianDigits(item.quantity)}</td>
                    <td style="padding:8px;text-align:left;">${formatCurrency(item.unit_price, false)}</td>
                    <td style="padding:8px;text-align:left;">${formatCurrency(item.discount, false)}</td>
                    <td style="padding:8px;text-align:left;">${formatCurrency(item.tax, false)}</td>
                    <td style="padding:8px;text-align:left;font-weight:700;">${formatCurrency(item.line_total, false)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>

            <div class="akap-tabular" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px;font-size:12.5px;">
              <div>
                <div>روش پرداخت: <strong>${escapeHtml(invoice.payment_method)}</strong></div>
                ${invoice.customer_note ? `<div>یادداشت خریدار: ${escapeHtml(invoice.customer_note)}</div>` : ''}
              </div>
              <div style="text-align:left;min-width:240px;">
                <div>جمع اقلام: ${formatCurrency(invoice.subtotal)}</div>
                <div>تخفیف: ${formatCurrency(invoice.discount_total)}</div>
                <div>هزینه ارسال: ${formatCurrency(invoice.shipping_total)}</div>
                <div style="font-size:15px;font-weight:800;margin-top:6px;padding-top:6px;border-top:2px solid #0f172a;">
                  مبلغ قابل پرداخت: ${formatCurrency(invoice.grand_total)}
                </div>
              </div>
            </div>
          </div>

          <div class="akap-print-sheet akap-print-page-break" style="border:2px dashed #334155;border-radius:12px;padding:24px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px;">
              <div>
                <div style="font-size:16px;font-weight:800;">برچسب ارسال پستی مرسوله</div>
                <div style="font-size:12.5px;color:#475569;">سرویس: ${escapeHtml(shipping_label.carrier)} · تعداد اقلام: ${toPersianDigits(shipping_label.items_count)} · وزن: ${toPersianDigits(shipping_label.package_weight)} ${escapeHtml(shipping_label.weight_unit)}</div>
              </div>
              <div>
                ${renderBarcodeSvg(shipping_label.barcode_value, 54)}
              </div>
            </div>

            <div class="akap-equal-2col" style="gap:16px;font-size:13px;">
              <div style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;">
                <div style="font-size:11.5px;color:#64748b;margin-bottom:4px;">فرستنده:</div>
                <div style="font-weight:800;font-size:14px;">${escapeHtml(sender.store_name)}</div>
                <div style="margin-top:4px;">${escapeHtml(sender.province)}، ${escapeHtml(sender.city)}، ${escapeHtml(sender.address)}</div>
                <div class="akap-tabular" style="margin-top:6px;font-weight:700;">کد پستی: ${escapeHtml(toPersianDigits(sender.postal_code))} · تلفن: ${escapeHtml(toPersianDigits(sender.phone))}</div>
              </div>
              <div style="border:2px solid #0f172a;border-radius:8px;padding:12px;">
                <div style="font-size:11.5px;color:#64748b;margin-bottom:4px;">گیرنده:</div>
                <div style="font-weight:800;font-size:14px;">${escapeHtml(recipient.full_name)}</div>
                <div style="margin-top:4px;">${escapeHtml(recipient.province)}، ${escapeHtml(recipient.city)}، ${escapeHtml(recipient.address)}</div>
                <div class="akap-tabular" style="margin-top:6px;font-weight:800;">کد پستی: ${escapeHtml(toPersianDigits(recipient.postal_code))} · موبایل: ${escapeHtml(toPersianDigits(recipient.phone))}</div>
              </div>
            </div>

            ${
              Number(shipping_label.cod_amount) > 0
                ? `<div style="margin-top:12px;padding:10px;border:1px solid #dc2626;border-radius:8px;font-weight:800;color:#b91c1c;text-align:center;">
                    پرداخت در محل (COD): مبلغ ${formatCurrency(shipping_label.cod_amount)} هنگام تحویل دریافت شود
                  </div>`
                : ''
            }
          </div>
        </div>
      `;

      overlay.querySelector('#akap-trigger-print')?.addEventListener('click', () => window.print());
      overlay.querySelector('#akap-close-print')?.addEventListener('click', () => overlay.remove());
    } catch {
      overlay.remove();
      showToast('امکان دریافت اطلاعات چاپ سفارش وجود نداشت.', 'error');
    }
  };

  await loadOrders();
}
