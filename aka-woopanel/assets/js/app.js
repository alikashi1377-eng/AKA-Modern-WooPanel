/**
 * AKA Modern WooPanel — Zero-Build ES6 SPA Entry Point & Router
 *
 * Mounts inside `<div id="aka-woopanel-app">`, manages isolated light/dark theme (`akap-dark`),
 * responsive RTL navigation shell, hash routing, WordPress Admin fallback links,
 * and delegates rendering to modular feature views.
 */

import { closeDrawer, closeModal, openModal } from './components/ui.js';
import { api } from './core/api.js';
import { getConfig, getState, navigate, parseHashRoute, setConfig, setState, subscribe, toggleTheme } from './core/store.js';
import { debounce, escapeHtml, formatCurrency, toPersianDigits } from './core/utils.js';
import { renderDashboard } from './views/dashboard.js';
import { renderOrders } from './views/orders.js';
import { renderProductEditor } from './views/product-editor.js';
import { renderProducts } from './views/products.js';
import { renderLogs, renderSettings, renderTaxonomies } from './views/settings-logs.js';

const NAV_ITEMS = [
  {
    id: 'dashboard',
    label: 'داشبورد و گزارش سود',
    title: 'داشبورد فروش و سود خالص',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`,
  },
  {
    id: 'products',
    label: 'مدیریت محصولات',
    title: 'لیست هوشمند و ویرایش سریع محصولات',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
  },
  {
    id: 'product-editor',
    label: 'افزودن / ویرایش محصول',
    title: 'ویرایشگر یکپارچه محصول',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>`,
  },
  {
    id: 'orders',
    label: 'سفارش‌ها و فاکتور',
    title: 'مدیریت سفارش‌ها، CRM و چاپ فاکتور',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  },
  {
    id: 'taxonomies',
    label: 'دسته‌بندی و ویژگی‌ها',
    title: 'دسته‌بندی‌ها، برچسب‌ها و ویژگی‌های سراسری',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/></svg>`,
  },
  {
    id: 'logs',
    label: 'تاریخچه تغییرات',
    title: 'ممیزی تغییرات قیمت و موجودی',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>`,
  },
  {
    id: 'settings',
    label: 'تنظیمات فروشگاه',
    title: 'تنظیمات ضروری، ارسال، درگاه و کش',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
  },
];

let activeCleanup = null;

function renderThemeIcon(theme) {
  if (theme === 'dark') {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
}

/**
 * Mount the AKA Modern WooPanel SPA onto a host container element.
 * Safe to invoke repeatedly across React previews or WordPress admin loads.
 *
 * @param {HTMLElement} [targetElement]
 * @param {Record<string, any>} [customConfig]
 * @returns {() => void} Teardown callback
 */
export function mountWooPanel(targetElement, customConfig) {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }

  const root = targetElement || document.getElementById('aka-woopanel-app');
  if (!root) {
    return () => {};
  }

  if (customConfig) {
    window.akaWooPanelConfig = customConfig;
    setConfig(customConfig);
  } else if (window.akaWooPanelConfig) {
    setConfig(window.akaWooPanelConfig);
  }

  const cfg = getConfig();
  const initial = parseHashRoute();
  setState({
    route: initial.route,
    editingProductId: initial.id,
    mobileMenuOpen: false,
  });

  const wpAdminUrl = cfg.wpAdminUrl || '/wp-admin/';
  const wcProductsUrl = cfg.wcProductsUrl || '/wp-admin/edit.php?post_type=product';
  const wcOrdersUrl = cfg.wcOrdersUrl || '/wp-admin/admin.php?page=wc-orders';
  const siteName = cfg.siteName || 'فروشگاه ووکامرس';
  const todayJalali = cfg.jalali?.todayJalali || '';

  root.classList.toggle('akap-dark', getState().theme === 'dark');

  root.innerHTML = `
    <div class="akap-shell">
      <!-- Mobile Drawer Backdrop -->
      <div id="akap-mobile-overlay" class="akap-no-print" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.5);z-index:25;"></div>

      <!-- Persistent RTL Sidebar -->
      <aside id="akap-sidebar" class="akap-sidebar akap-no-print">
        <div style="padding:18px 16px;overflow-y:auto;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:18px;padding-bottom:14px;border-bottom:1px solid var(--akap-border);">
            <div style="min-width:0;">
              <div style="font-size:15px;font-weight:800;color:var(--akap-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml(siteName)}
              </div>
              <div class="akap-ltr" style="font-size:11px;color:var(--akap-primary);font-weight:700;text-align:right;">
                AKA Modern WooPanel v${escapeHtml(cfg.version || '1.0.0')}
              </div>
            </div>
            <button type="button" id="akap-sidebar-close" style="display:none;border:none;background:transparent;color:var(--akap-text-subtle);font-size:20px;cursor:pointer;">×</button>
          </div>

          <nav id="akap-nav-list" style="display:grid;gap:4px;">
            ${NAV_ITEMS.map(
              (item) => `
              <button type="button" class="akap-nav-btn" data-nav-route="${item.id}" style="justify-content:space-between;">
                <span style="display:inline-flex;align-items:center;gap:10px;">
                  <span style="display:inline-flex;align-items:center;flex-shrink:0;">${item.icon}</span>
                  <span>${escapeHtml(item.label)}</span>
                </span>
                ${item.id === 'orders' ? `<span class="akap-badge-count" data-orders-badge style="display:none;">۰</span>` : ''}
              </button>
            `
            ).join('')}
          </nav>
        </div>

        <div style="padding:14px 16px;border-top:1px solid var(--akap-border);display:grid;gap:8px;background:var(--akap-surface-muted);">
          <a href="${escapeHtml(wpAdminUrl)}" data-wp-fallback="admin" class="akap-btn akap-btn-ghost" style="width:100%;text-decoration:none;justify-content:center;font-size:12.5px;">
            ← بازگشت به پیشخوان وردپرس
          </a>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <a href="${escapeHtml(wcProductsUrl)}" data-wp-fallback="products" style="text-align:center;font-size:11px;color:var(--akap-text-subtle);text-decoration:none;padding:4px 6px;border:1px solid var(--akap-border);border-radius:6px;background:var(--akap-surface);">محصولات کلاسیک</a>
            <a href="${escapeHtml(wcOrdersUrl)}" data-wp-fallback="orders" style="text-align:center;font-size:11px;color:var(--akap-text-subtle);text-decoration:none;padding:4px 6px;border:1px solid var(--akap-border);border-radius:6px;background:var(--akap-surface);">سفارش کلاسیک</a>
          </div>
        </div>
      </aside>

      <!-- Main Workspace -->
      <div class="akap-main">
        <header class="akap-topbar akap-no-print">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <button type="button" id="akap-mobile-menu-btn" class="akap-btn akap-btn-ghost" style="padding:6px 10px;display:none;" aria-label="باز کردن منو">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
            </button>
            <div style="min-width:0;">
              <h1 id="akap-page-title" style="margin:0;font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">داشبورد فروش و سود خالص</h1>
            </div>
            ${
              todayJalali
                ? `<span class="akap-tabular akap-hide-xs" style="font-size:11.5px;color:var(--akap-text-subtle);padding:3px 8px;border:1px solid var(--akap-border);border-radius:6px;background:var(--akap-surface-muted);white-space:nowrap;">امروز: ${escapeHtml(toPersianDigits(todayJalali))}</span>`
                : ''
            }
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
            <button type="button" id="akap-global-search-btn" class="akap-btn akap-btn-ghost" style="padding:7px 10px;font-size:12px;" title="جستجوی سریع سفارش و محصول (Ctrl+K)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              <span class="akap-hide-xs">جستجوی سریع</span>
              <kbd class="akap-hide-xs akap-ltr" style="font-size:10px;padding:1px 5px;border:1px solid var(--akap-border);border-radius:4px;background:var(--akap-surface-muted);color:var(--akap-text-subtle);">Ctrl+K</kbd>
            </button>
            <button type="button" id="akap-quick-new-product" class="akap-btn akap-btn-primary" style="padding:7px 11px;font-size:12px;">
              + <span class="akap-hide-xs">محصول جدید</span><span class="akap-mobile-only" style="display:none">محصول</span>
            </button>
            <button type="button" id="akap-theme-toggle" class="akap-btn akap-btn-ghost" style="padding:7px 10px;font-size:12px;" title="تغییر حالت روشن و تیره">
              <span id="akap-theme-icon" style="display:inline-flex;align-items:center;">${renderThemeIcon(getState().theme)}</span>
              <span id="akap-theme-label" class="akap-hide-xs">${getState().theme === 'dark' ? 'حالت روشن' : 'حالت تیره'}</span>
            </button>
          </div>
        </header>

        <main id="akap-view-host" class="akap-content"></main>

        <!-- Thumb-Friendly Mobile Bottom Bar (< 1024px) -->
        <nav id="akap-bottom-nav" class="akap-bottom-nav akap-no-print" aria-label="ناوبری سریع موبایل">
          <button type="button" class="akap-bottom-nav-btn" data-nav-route="dashboard">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
            <span>داشبورد</span>
          </button>
          <button type="button" class="akap-bottom-nav-btn" data-nav-route="orders">
            <span style="position:relative;display:inline-flex;">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/></svg>
              <span class="akap-badge-count" data-orders-badge style="display:none;position:absolute;top:-6px;left:-10px;min-width:16px;height:16px;font-size:9.5px;padding:0 4px;">۰</span>
            </span>
            <span>سفارش‌ها</span>
          </button>
          <button type="button" class="akap-bottom-nav-btn" data-nav-route="product-editor" style="color:var(--akap-primary);font-weight:800;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>
            <span>+ محصول</span>
          </button>
          <button type="button" class="akap-bottom-nav-btn" data-nav-route="products">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="M12 22V12"/></svg>
            <span>محصولات</span>
          </button>
          <button type="button" id="akap-bottom-more-btn" class="akap-bottom-nav-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>
            <span>بیشتر</span>
          </button>
        </nav>
      </div>
    </div>
  `;

  const sidebarEl = root.querySelector('#akap-sidebar');
  const mobileOverlayEl = root.querySelector('#akap-mobile-overlay');
  const mobileMenuBtn = root.querySelector('#akap-mobile-menu-btn');
  const sidebarCloseBtn = root.querySelector('#akap-sidebar-close');
  const viewHost = root.querySelector('#akap-view-host');
  const titleEl = root.querySelector('#akap-page-title');
  const themeBtn = root.querySelector('#akap-theme-toggle');
  const themeIconEl = root.querySelector('#akap-theme-icon');
  const themeLabelEl = root.querySelector('#akap-theme-label');

  const syncResponsiveControls = () => {
    const isMobile = window.innerWidth < 1024;
    if (mobileMenuBtn) mobileMenuBtn.style.display = isMobile ? 'inline-flex' : 'none';
    if (sidebarCloseBtn) sidebarCloseBtn.style.display = isMobile ? 'inline-block' : 'none';
    if (!isMobile && getState().mobileMenuOpen) {
      setState({ mobileMenuOpen: false });
    }
  };

  let lastRouteKey = '';
  let renderSeq = 0;

  const renderActiveRoute = async (route, editingProductId, routeNonce = 0) => {
    const key = `${route}:${editingProductId ?? ''}:${routeNonce}`;
    if (key === lastRouteKey) return;
    lastRouteKey = key;
    const seq = ++renderSeq;

    closeModal();
    closeDrawer();

    const navMeta = NAV_ITEMS.find((n) => n.id === route);
    if (titleEl) {
      if (route === 'product-editor') {
        titleEl.textContent = editingProductId
          ? `ویرایش محصول #${toPersianDigits(editingProductId)}`
          : 'افزودن محصول جدید';
      } else {
        titleEl.textContent = navMeta ? navMeta.title : 'مدیریت فروشگاه';
      }
    }

    root.querySelectorAll('[data-nav-route]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav-route') === route);
    });

    // Clear host and mount target view
    if (!viewHost) return;
    viewHost.innerHTML = '';

    // Guard check helper if user switches route mid-fetch
    const safeHost = {
      get innerHTML() {
        return viewHost.innerHTML;
      },
      set innerHTML(val) {
        if (seq === renderSeq) viewHost.innerHTML = val;
      },
      querySelector: (...args) => viewHost.querySelector(...args),
      querySelectorAll: (...args) => viewHost.querySelectorAll(...args),
      appendChild: (node) => {
        if (seq === renderSeq) viewHost.appendChild(node);
        return node;
      },
    };

    try {
      switch (route) {
        case 'dashboard':
          await renderDashboard(safeHost);
          break;
        case 'products':
          await renderProducts(safeHost);
          break;
        case 'product-editor':
          await renderProductEditor(safeHost, editingProductId);
          break;
        case 'orders':
          await renderOrders(safeHost);
          break;
        case 'taxonomies':
          await renderTaxonomies(safeHost);
          break;
        case 'logs':
          await renderLogs(safeHost);
          break;
        case 'settings':
          await renderSettings(safeHost);
          break;
        default:
          await renderDashboard(safeHost);
      }
    } catch (err) {
      console.error('View render failed:', err);
      if (seq === renderSeq) {
        viewHost.innerHTML = `
          <div class="akap-card" style="padding:28px;text-align:center;color:var(--akap-danger);">
            خطا در بارگذاری بخش انتخاب‌شده. لطفاً مجدداً تلاش کنید.
          </div>
        `;
      }
    }
  };

  const openQuickSearchModal = () => {
    openModal({
      title: 'جستجوی سریع و پرش بین بخش‌ها',
      maxWidth: '580px',
      bodyHtml: `
        <div style="display:grid;gap:12px;">
          <input type="text" id="akap-quick-search-input" class="akap-input" placeholder="شماره سفارش، نام مشتری، نام محصول یا SKU را بنویسید..." style="padding:11px 14px;font-size:14px;" />
          <div id="akap-quick-search-results" style="display:grid;gap:8px;max-height:55vh;overflow-y:auto;"></div>
        </div>
      `,
      onMount: (modalEl) => {
        const inputEl = modalEl.querySelector('#akap-quick-search-input');
        const resultsEl = modalEl.querySelector('#akap-quick-search-results');

        const renderDefaultShortcuts = () => {
          resultsEl.innerHTML = `
            <div style="font-size:11.5px;font-weight:700;color:var(--akap-text-subtle);">دسترسی سریع بخش‌ها</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;">
              ${NAV_ITEMS.map(
                (n) => `
                <button type="button" class="akap-btn akap-btn-ghost akap-touch-target" data-qs-route="${n.id}" style="justify-content:flex-start;font-size:12px;">
                  ${n.icon}
                  <span>${escapeHtml(n.label)}</span>
                </button>
              `
              ).join('')}
            </div>
          `;
          resultsEl.querySelectorAll('[data-qs-route]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const target = btn.getAttribute('data-qs-route');
              closeModal();
              navigate(target, target === 'product-editor' ? { id: null } : {});
            });
          });
        };

        const runQuickSearch = debounce(async (query) => {
          const q = String(query || '').trim();
          if (!q) {
            renderDefaultShortcuts();
            return;
          }
          resultsEl.innerHTML = `<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">در حال جستجو...</div>`;
          try {
            const [ordersRes, productsRes] = await Promise.all([
              api.get('orders', { search: q, per_page: 4 }, { silentError: true }),
              api.get('products', { search: q, per_page: 5 }, { silentError: true }),
            ]);
            const orders = ordersRes?.data?.items || [];
            const products = productsRes?.data?.items || [];

            if (!orders.length && !products.length) {
              resultsEl.innerHTML = `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--akap-text-subtle);">نتیجه‌ای برای «${escapeHtml(q)}» یافت نشد.</div>`;
              return;
            }

            let html = '';
            if (orders.length) {
              html += `<div style="font-size:11.5px;font-weight:700;color:var(--akap-text-subtle);">سفارش‌ها</div>`;
              html += orders
                .map(
                  (o) => `
                  <button type="button" class="akap-btn akap-btn-ghost akap-touch-target" data-qs-order="${o.id}" style="width:100%;justify-content:space-between;text-align:right;padding:10px 12px;">
                    <div>
                      <div style="font-weight:800;font-size:13px;" class="akap-tabular">#${escapeHtml(toPersianDigits(o.order_number))} · ${escapeHtml(o.customer?.full_name || 'مشتری')}</div>
                      <div style="font-size:11px;color:var(--akap-text-subtle);">${escapeHtml(o.status_label)} · ${escapeHtml(o.payment_method_title || '')}</div>
                    </div>
                    <span class="akap-tabular" style="font-weight:700;font-size:12.5px;color:var(--akap-primary);">${escapeHtml(formatCurrency(o.total))}</span>
                  </button>
                `
                )
                .join('');
            }
            if (products.length) {
              html += `<div style="font-size:11.5px;font-weight:700;color:var(--akap-text-subtle);margin-top:4px;">محصولات</div>`;
              html += products
                .map(
                  (p) => `
                  <button type="button" class="akap-btn akap-btn-ghost akap-touch-target" data-qs-product="${p.id}" style="width:100%;justify-content:space-between;text-align:right;padding:10px 12px;">
                    <div>
                      <div style="font-weight:700;font-size:13px;">${escapeHtml(p.name)}</div>
                      <div style="font-size:11px;color:var(--akap-text-subtle);" class="akap-ltr">SKU: ${escapeHtml(p.sku || '-')}</div>
                    </div>
                    <span class="akap-tabular" style="font-weight:700;font-size:12.5px;">${escapeHtml(formatCurrency(p.price || p.regular_price))}</span>
                  </button>
                `
                )
                .join('');
            }
            resultsEl.innerHTML = html;

            resultsEl.querySelectorAll('[data-qs-order]').forEach((btn) => {
              btn.addEventListener('click', () => {
                const oid = btn.getAttribute('data-qs-order');
                closeModal();
                navigate('orders', { preset: { search: oid, openOrderId: Number(oid) } });
              });
            });
            resultsEl.querySelectorAll('[data-qs-product]').forEach((btn) => {
              btn.addEventListener('click', () => {
                const pid = Number(btn.getAttribute('data-qs-product'));
                closeModal();
                navigate('product-editor', { id: pid });
              });
            });
          } catch {
            resultsEl.innerHTML = `<div style="padding:14px;text-align:center;color:var(--akap-danger);font-size:12px;">خطا در جستجو.</div>`;
          }
        }, 240);

        renderDefaultShortcuts();
        inputEl?.addEventListener('input', (e) => runQuickSearch(e.target.value));
        setTimeout(() => inputEl?.focus(), 60);
      },
    });
  };

  const syncShellState = (state) => {
    root.classList.toggle('akap-dark', state.theme === 'dark');
    if (themeIconEl) themeIconEl.innerHTML = renderThemeIcon(state.theme);
    if (themeLabelEl) themeLabelEl.textContent = state.theme === 'dark' ? 'حالت روشن' : 'حالت تیره';

    if (sidebarEl) {
      sidebarEl.classList.toggle('is-open', Boolean(state.mobileMenuOpen));
    }
    if (mobileOverlayEl) {
      mobileOverlayEl.style.display = state.mobileMenuOpen ? 'block' : 'none';
    }

    const openCount = Number(state.openOrdersCount || 0);
    root.querySelectorAll('[data-orders-badge]').forEach((el) => {
      if (openCount > 0) {
        el.style.display = 'inline-flex';
        el.textContent = toPersianDigits(openCount);
      } else {
        el.style.display = 'none';
      }
    });

    renderActiveRoute(state.route, state.editingProductId, state.routeNonce);
  };

  // Event bindings
  root.querySelectorAll('[data-nav-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav-route');
      navigate(target, target === 'product-editor' ? { id: null } : {});
    });
  });

  root.querySelector('#akap-bottom-more-btn')?.addEventListener('click', () => {
    setState({ mobileMenuOpen: !getState().mobileMenuOpen });
  });

  root.querySelector('#akap-global-search-btn')?.addEventListener('click', openQuickSearchModal);

  root.querySelector('#akap-quick-new-product')?.addEventListener('click', () => {
    navigate('product-editor', { id: null });
  });

  themeBtn?.addEventListener('click', () => {
    toggleTheme();
  });

  mobileMenuBtn?.addEventListener('click', () => {
    setState({ mobileMenuOpen: !getState().mobileMenuOpen });
  });

  const closeMobileMenu = () => setState({ mobileMenuOpen: false });
  mobileOverlayEl?.addEventListener('click', closeMobileMenu);
  sidebarCloseBtn?.addEventListener('click', closeMobileMenu);

  // Allow standalone preview container to intercept WP Admin fallback links cleanly
  root.querySelectorAll('[data-wp-fallback]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const latestCfg = getConfig();
      if (typeof latestCfg.onFallbackNavigate === 'function') {
        e.preventDefault();
        latestCfg.onFallbackNavigate(link.getAttribute('data-wp-fallback'));
      }
    });
  });

  const onHashChange = () => {
    const parsed = parseHashRoute();
    const curr = getState();
    if (parsed.route !== curr.route || parsed.id !== curr.editingProductId) {
      setState({ route: parsed.route, editingProductId: parsed.id, mobileMenuOpen: false });
    }
  };

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      openQuickSearchModal();
    }
  };

  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('resize', syncResponsiveControls);
  window.addEventListener('keydown', onKeyDown);

  const unsubscribe = subscribe(syncShellState);
  syncResponsiveControls();
  syncShellState(getState());

  // Silently fetch open-orders count for the live badge on initial boot
  api.get('orders', { per_page: 1 }, { silentError: true }).then((res) => {
    const sc = res?.data?.status_counts;
    if (sc) {
      setState({ openOrdersCount: Number(sc.processing || 0) + Number(sc['on-hold'] || 0) });
    }
  }).catch(() => {});

  const teardown = () => {
    unsubscribe();
    window.removeEventListener('hashchange', onHashChange);
    window.removeEventListener('resize', syncResponsiveControls);
    window.removeEventListener('keydown', onKeyDown);
    closeModal();
    closeDrawer();
    lastRouteKey = '';
  };

  activeCleanup = teardown;
  return teardown;
}

// Race-condition-free WordPress / Browser auto-bootstrap
function autoBoot() {
  const el = document.getElementById('aka-woopanel-app');
  if (el && window.akaWooPanelConfig) {
    mountWooPanel(el, window.akaWooPanelConfig);
  }
}

if (typeof window !== 'undefined') {
  window.akaWooPanelReady = true;
  window.addEventListener('akaWooPanelReady', autoBoot);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoBoot);
  } else {
    autoBoot();
  }
}
