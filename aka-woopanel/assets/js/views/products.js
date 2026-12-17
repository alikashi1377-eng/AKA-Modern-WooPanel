/**
 * AKA Modern WooPanel — Smart Products List, Mobile Cards, Inline Quick Edit & Bulk Category Adjuster
 */

import { api } from '../core/api.js';
import { consumeRoutePreset, getState, navigate, setState } from '../core/store.js';
import {
  calcProfitAndMargin,
  debounce,
  escapeHtml,
  exportToCsv,
  formatCurrency,
  formatNumber,
  formatPercent,
  toEnglishDigits,
  toPersianDigits,
} from '../core/utils.js';
import {
  confirmAction,
  makeMediaSvgDataUrl,
  openModal,
  renderSkeletonRows,
  showToast,
} from '../components/ui.js';

export async function renderProducts(container) {
  const preset = consumeRoutePreset() || {};

  const filters = {
    page: 1,
    per_page: 20,
    search: preset.search || '',
    category: '',
    stock_status: '',
    type: '',
    status: '',
    missing_cost: preset.missing_cost ? String(preset.missing_cost) : '',
    orderby: 'date',
    order: 'DESC',
  };

  let items = [];
  let total = 0;
  let totalPages = 1;
  let categories = getState().taxonomies.categories || [];
  const selectedIds = new Set();

  const ensureCategories = async () => {
    if (categories.length > 0) return;
    try {
      const res = await api.get('taxonomies/categories');
      categories = res.data?.items || [];
      setState({ taxonomies: { ...getState().taxonomies, categories } });
    } catch {
      // Handled by api.js toast
    }
  };

  const loadProducts = async () => {
    renderTableSkeleton();
    try {
      const res = await api.get('products', filters);
      items = res.data?.items || [];
      total = res.meta.total ?? res.data?.total ?? items.length;
      totalPages = res.meta.totalPages ?? res.data?.total_pages ?? 1;
      renderView();
    } catch {
      renderTableError();
    }
  };

  const renderToolbar = () => `
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
      <div>
        <h2 style="margin:0;font-size:17px;font-weight:800;">مدیریت هوشمند محصولات</h2>
        <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);" class="akap-tabular">
          مجموع ${formatNumber(total)} محصول · ویرایش خطی قیمت، قیمت خرید، موجودی و هشدار فروش زیان‌ده
        </p>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        <button type="button" id="akap-prod-export-csv" class="akap-btn akap-btn-ghost">خروجی اکسل (CSV)</button>
        <button type="button" id="akap-open-bulk-category" class="akap-btn akap-btn-ghost">تغییر گروهی قیمت</button>
        <button type="button" id="akap-new-product" class="akap-btn akap-btn-primary">+ افزودن محصول</button>
      </div>
    </div>

    <!-- Filters Bar -->
    <div class="akap-card" style="padding:14px 16px;margin-bottom:16px;display:grid;gap:10px;">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;">
        <input type="text" id="akap-prod-search" class="akap-input" value="${escapeHtml(filters.search)}" placeholder="جستجو نام یا SKU..." />
        <select id="akap-prod-cat" class="akap-select">
          <option value="">همه دسته‌بندی‌ها</option>
          ${categories
            .map(
              (c) => `<option value="${c.id}" ${String(filters.category) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            )
            .join('')}
        </select>
        <select id="akap-prod-stock" class="akap-select">
          <option value="">همه وضعیت‌های موجودی</option>
          <option value="instock" ${filters.stock_status === 'instock' ? 'selected' : ''}>موجود</option>
          <option value="outofstock" ${filters.stock_status === 'outofstock' ? 'selected' : ''}>ناموجود</option>
          <option value="onbackorder" ${filters.stock_status === 'onbackorder' ? 'selected' : ''}>پیش‌خرید</option>
        </select>
        <select id="akap-prod-type" class="akap-select">
          <option value="">همه انواع محصول</option>
          <option value="simple" ${filters.type === 'simple' ? 'selected' : ''}>ساده (Simple)</option>
          <option value="variable" ${filters.type === 'variable' ? 'selected' : ''}>متغیر (Variable)</option>
          <option value="grouped" ${filters.type === 'grouped' ? 'selected' : ''}>گروهی (Grouped)</option>
          <option value="external" ${filters.type === 'external' ? 'selected' : ''}>خارجی / همکاری</option>
        </select>
        <select id="akap-prod-status" class="akap-select">
          <option value="">همه وضعیت‌های انتشار</option>
          <option value="publish" ${filters.status === 'publish' ? 'selected' : ''}>منتشرشده</option>
          <option value="draft" ${filters.status === 'draft' ? 'selected' : ''}>پیش‌نویس</option>
          <option value="pending" ${filters.status === 'pending' ? 'selected' : ''}>در انتظار بازبینی</option>
          <option value="private" ${filters.status === 'private' ? 'selected' : ''}>خصوصی</option>
        </select>
        <select id="akap-prod-sort" class="akap-select">
          <option value="date:DESC" ${filters.orderby === 'date' && filters.order === 'DESC' ? 'selected' : ''}>جدیدترین</option>
          <option value="modified:DESC" ${filters.orderby === 'modified' && filters.order === 'DESC' ? 'selected' : ''}>آخرین ویرایش</option>
          <option value="title:ASC" ${filters.orderby === 'title' && filters.order === 'ASC' ? 'selected' : ''}>حروف الفبا</option>
          <option value="price:DESC" ${filters.orderby === 'price' && filters.order === 'DESC' ? 'selected' : ''}>بیشترین قیمت</option>
          <option value="price:ASC" ${filters.orderby === 'price' && filters.order === 'ASC' ? 'selected' : ''}>کمترین قیمت</option>
        </select>
      </div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid var(--akap-border);">
        <button type="button" id="akap-prod-missing-cost" class="akap-btn ${filters.missing_cost === '1' ? 'akap-btn-indigo' : 'akap-btn-ghost'}" style="padding:5px 11px;font-size:11.5px;">
          ${filters.missing_cost === '1' ? '✓ نمایش فقط کالاهای بدون قیمت خرید' : 'فیلتر کالاهای بدون قیمت خرید (_aka_cost_price)'}
        </button>
        ${
          filters.missing_cost === '1' || filters.search || filters.category || filters.stock_status || filters.type || filters.status
            ? `<button type="button" id="akap-prod-reset-filters" class="akap-btn akap-btn-ghost" style="padding:5px 10px;font-size:11.5px;color:var(--akap-danger);">پاک‌کردن فیلترها</button>`
            : ''
        }
      </div>
    </div>
  `;

  const renderBulkSelectionBar = () => {
    if (selectedIds.size === 0) return '';
    return `
      <div class="akap-card" style="padding:12px 16px;margin-bottom:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;border-color:var(--akap-accent);">
        <div style="font-size:13px;font-weight:700;" class="akap-tabular">
          ${toPersianDigits(selectedIds.size)} محصول انتخاب شده است
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <input type="number" id="akap-bulk-reg" class="akap-input" placeholder="قیمت اصلی جدید" style="width:130px;" />
          <input type="number" id="akap-bulk-cost" class="akap-input" placeholder="قیمت خرید جدید" style="width:130px;" />
          <input type="number" id="akap-bulk-stock" class="akap-input" placeholder="موجودی" style="width:90px;" />
          <select id="akap-bulk-status" class="akap-select" style="width:120px;">
            <option value="">تغییر وضعیت...</option>
            <option value="publish">منتشرشده</option>
            <option value="draft">پیش‌نویس</option>
          </select>
          <button type="button" id="akap-bulk-apply" class="akap-btn akap-btn-indigo">اعمال روی انتخاب‌شده‌ها</button>
          <button type="button" id="akap-bulk-clear" class="akap-btn akap-btn-ghost">لغو انتخاب</button>
        </div>
      </div>
    `;
  };

  const renderTableSkeleton = () => {
    container.innerHTML = `
      ${renderToolbar()}
      <div class="akap-card" style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;">
          <tbody>${renderSkeletonRows(6, 8)}</tbody>
        </table>
      </div>
    `;
    bindToolbarEvents();
  };

  const renderTableError = () => {
    container.innerHTML = `
      ${renderToolbar()}
      <div class="akap-card" style="padding:28px;text-align:center;">
        <p style="margin:0 0 12px;color:var(--akap-danger);font-size:13.5px;">خطا در بارگذاری لیست محصولات.</p>
        <button type="button" id="akap-prod-retry" class="akap-btn akap-btn-primary">تلاش مجدد</button>
      </div>
    `;
    bindToolbarEvents();
    container.querySelector('#akap-prod-retry')?.addEventListener('click', loadProducts);
  };

  const renderMobileProductCards = () => {
    if (items.length === 0) {
      return `<div class="akap-card" style="padding:28px;text-align:center;color:var(--akap-text-subtle);">محصولی با فیلترهای انتخابی پیدا نشد.</div>`;
    }
    return items
      .map((p) => {
        const calc = calcProfitAndMargin(p.regular_price, p.sale_price, p._aka_cost_price);
        const isLoss = calc.isLoss || (p.profit_amount !== null && Number(p.profit_amount) < 0);
        const thumbUrl = p.image_url || makeMediaSvgDataUrl(p.id, p.type.toUpperCase());

        return `
          <div class="akap-card ${isLoss ? 'akap-loss-row' : ''}" data-mobile-card="${p.id}" style="padding:14px;display:grid;gap:12px;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
              <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                <input type="checkbox" data-row-check="${p.id}" ${selectedIds.has(p.id) ? 'checked' : ''} style="width:18px;height:18px;flex-shrink:0;" />
                <img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(p.name)}" style="width:48px;height:48px;border-radius:8px;object-fit:cover;border:1px solid var(--akap-border);flex-shrink:0;" />
                <div style="min-width:0;">
                  <button type="button" data-edit-product="${p.id}" style="background:none;border:none;padding:0;color:var(--akap-text);font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;text-align:right;display:block;">
                    ${escapeHtml(p.name)}
                  </button>
                  <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;">
                    <span class="akap-ltr">${escapeHtml(p.sku || `#${p.id}`)}</span> · ${escapeHtml(p.type)}
                    ${isLoss ? `<span style="color:var(--akap-danger);font-weight:700;"> · فروش زیان‌ده!</span>` : ''}
                  </div>
                </div>
              </div>
              <button type="button" data-toggle-status="${p.id}" data-curr-status="${escapeHtml(p.status)}" class="akap-btn ${p.status === 'publish' ? 'akap-btn-primary' : 'akap-btn-ghost'}" style="padding:6px 10px;font-size:11px;flex-shrink:0;">
                ${p.status === 'publish' ? 'منتشرشده' : 'پیش‌نویس'}
              </button>
            </div>

            <div class="akap-tabular" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label style="display:block;font-size:11px;color:var(--akap-text-subtle);margin-bottom:3px;">قیمت اصلی</label>
                <input type="text" data-m-field="regular_price" data-mpid="${p.id}" value="${escapeHtml(p.regular_price)}" class="akap-input akap-ltr" style="padding:8px 10px;" />
              </div>
              <div>
                <label style="display:block;font-size:11px;color:var(--akap-text-subtle);margin-bottom:3px;">فروش ویژه</label>
                <input type="text" data-m-field="sale_price" data-mpid="${p.id}" value="${escapeHtml(p.sale_price)}" placeholder="-" class="akap-input akap-ltr" style="padding:8px 10px;" />
              </div>
              <div>
                <label style="display:block;font-size:11px;color:var(--akap-text-subtle);margin-bottom:3px;">قیمت خرید</label>
                <input type="text" data-m-field="_aka_cost_price" data-mpid="${p.id}" value="${escapeHtml(p._aka_cost_price)}" placeholder="قیمت خرید" class="akap-input akap-ltr" style="padding:8px 10px;" />
              </div>
              <div>
                <label style="display:block;font-size:11px;color:var(--akap-text-subtle);margin-bottom:3px;">موجودی</label>
                <input type="number" data-m-field="stock_quantity" data-mpid="${p.id}" value="${p.stock_quantity !== null ? escapeHtml(p.stock_quantity) : ''}" placeholder="نامحدود" class="akap-input akap-ltr" style="padding:8px 10px;" />
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:8px;background:var(--akap-surface-muted);font-size:12px;" data-mobile-profit="${p.id}">
              ${renderProfitCell(calc)}
            </div>

            <div style="display:grid;grid-template-columns:1.2fr 1fr 0.8fr 0.8fr;gap:6px;">
              <button type="button" data-m-save="${p.id}" class="akap-btn akap-btn-indigo akap-touch-target" style="font-size:12px;">ذخیره</button>
              <button type="button" data-edit-product="${p.id}" class="akap-btn akap-btn-ghost akap-touch-target" style="font-size:12px;">ویرایش</button>
              <button type="button" data-dup-product="${p.id}" class="akap-btn akap-btn-ghost akap-touch-target" style="font-size:12px;">کپی</button>
              <button type="button" data-del-product="${p.id}" data-del-name="${escapeHtml(p.name)}" class="akap-btn akap-btn-danger akap-touch-target" style="font-size:12px;">حذف</button>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const renderView = () => {
    container.innerHTML = `
      ${renderToolbar()}
      <div id="akap-bulk-bar-slot">${renderBulkSelectionBar()}</div>

      <div class="akap-card akap-desktop-only" style="overflow:hidden;">
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:1020px;">
            <thead>
              <tr style="background:var(--akap-surface-muted);color:var(--akap-text-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
                <th style="padding:11px 12px;width:36px;">
                  <input type="checkbox" id="akap-select-all" ${items.length > 0 && items.every((p) => selectedIds.has(p.id)) ? 'checked' : ''} />
                </th>
                <th style="padding:11px 10px;">محصول / SKU</th>
                <th style="padding:11px 8px;">قیمت اصلی</th>
                <th style="padding:11px 8px;">قیمت فروش ویژه</th>
                <th style="padding:11px 8px;">قیمت خرید</th>
                <th style="padding:11px 10px;">سود و حاشیه</th>
                <th style="padding:11px 8px;">موجودی</th>
                <th style="padding:11px 8px;">وضعیت</th>
                <th style="padding:11px 12px;text-align:left;">عملیات</th>
              </tr>
            </thead>
            <tbody class="akap-tabular">
              ${
                items.length === 0
                  ? `<tr><td colspan="9" style="padding:36px;text-align:center;color:var(--akap-text-subtle);">محصولی با فیلترهای انتخابی پیدا نشد.</td></tr>`
                  : items
                      .map((p) => {
                        const calc = calcProfitAndMargin(p.regular_price, p.sale_price, p._aka_cost_price);
                        const isLoss = calc.isLoss || (p.profit_amount !== null && Number(p.profit_amount) < 0);
                        const thumbUrl = p.image_url || makeMediaSvgDataUrl(p.id, p.type.toUpperCase());

                        return `
                          <tr data-product-row="${p.id}" class="${isLoss ? 'akap-loss-row' : ''}" style="border-bottom:1px solid var(--akap-border);">
                            <td style="padding:10px 12px;">
                              <input type="checkbox" data-row-check="${p.id}" ${selectedIds.has(p.id) ? 'checked' : ''} />
                            </td>
                            <td style="padding:10px;">
                              <div style="display:flex;align-items:center;gap:10px;">
                                <img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(p.name)}" style="width:42px;height:42px;border-radius:8px;object-fit:cover;border:1px solid var(--akap-border);flex-shrink:0;" />
                                <div style="min-width:0;">
                                  <button type="button" data-edit-product="${p.id}" style="background:none;border:none;padding:0;color:var(--akap-text);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;text-align:right;display:block;">
                                    ${escapeHtml(p.name)}
                                  </button>
                                  <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;">
                                    <span class="akap-ltr">${escapeHtml(p.sku || `#${p.id}`)}</span> · ${escapeHtml(p.type)}
                                    ${isLoss ? `<span style="color:var(--akap-danger);font-weight:700;"> · هشدار فروش زیر قیمت خرید!</span>` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td style="padding:8px;">
                              <input type="text" data-inline-field="regular_price" data-pid="${p.id}" value="${escapeHtml(p.regular_price)}" class="akap-input akap-ltr" style="width:110px;padding:6px 8px;" />
                            </td>
                            <td style="padding:8px;">
                              <input type="text" data-inline-field="sale_price" data-pid="${p.id}" value="${escapeHtml(p.sale_price)}" placeholder="-" class="akap-input akap-ltr" style="width:110px;padding:6px 8px;" />
                            </td>
                            <td style="padding:8px;">
                              <input type="text" data-inline-field="_aka_cost_price" data-pid="${p.id}" value="${escapeHtml(p._aka_cost_price)}" placeholder="قیمت خرید" class="akap-input akap-ltr" style="width:110px;padding:6px 8px;" />
                            </td>
                            <td style="padding:10px;" data-profit-cell="${p.id}">
                              ${renderProfitCell(calc)}
                            </td>
                            <td style="padding:8px;">
                              <input type="number" data-inline-field="stock_quantity" data-pid="${p.id}" value="${p.stock_quantity !== null ? escapeHtml(p.stock_quantity) : ''}" placeholder="نامحدود" class="akap-input akap-ltr" style="width:76px;padding:6px 8px;text-align:center;" />
                            </td>
                            <td style="padding:8px;">
                              <button type="button" data-toggle-status="${p.id}" data-curr-status="${escapeHtml(p.status)}" class="akap-btn ${p.status === 'publish' ? 'akap-btn-primary' : 'akap-btn-ghost'}" style="padding:5px 10px;font-size:11.5px;">
                                ${p.status === 'publish' ? 'منتشرشده' : 'پیش‌نویس'}
                              </button>
                            </td>
                            <td style="padding:10px 12px;text-align:left;">
                              <div style="display:inline-flex;align-items:center;gap:6px;">
                                <button type="button" data-save-row="${p.id}" class="akap-btn akap-btn-indigo" style="padding:5px 10px;font-size:11.5px;">ذخیره</button>
                                <button type="button" data-edit-product="${p.id}" class="akap-btn akap-btn-ghost" style="padding:5px 9px;font-size:11.5px;">ویرایش</button>
                                <button type="button" data-dup-product="${p.id}" class="akap-btn akap-btn-ghost" style="padding:5px 9px;font-size:11.5px;">کپی</button>
                                <button type="button" data-del-product="${p.id}" data-del-name="${escapeHtml(p.name)}" class="akap-btn akap-btn-danger" style="padding:5px 9px;font-size:11.5px;">حذف</button>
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
        ${renderMobileProductCards()}
      </div>

      <!-- Shared Pagination -->
      <div class="akap-card" style="padding:12px 16px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;">
        <span class="akap-tabular" style="color:var(--akap-text-subtle);">
          صفحه ${toPersianDigits(filters.page)} از ${toPersianDigits(Math.max(1, totalPages))} (${formatNumber(total)} کالا)
        </span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" id="akap-prev-page" class="akap-btn akap-btn-ghost" style="padding:6px 12px;font-size:12px;" ${filters.page <= 1 ? 'disabled' : ''}>قبلی</button>
          <button type="button" id="akap-next-page" class="akap-btn akap-btn-ghost" style="padding:6px 12px;font-size:12px;" ${filters.page >= totalPages ? 'disabled' : ''}>بعدی</button>
        </div>
      </div>
    `;

    bindToolbarEvents();
    bindTableEvents();
  };

  function renderProfitCell(calc) {
    if (calc.profitAmount === null) {
      return `<span style="font-size:11.5px;color:var(--akap-text-subtle);">قیمت خرید ثبت نشده</span>`;
    }
    const color = calc.isLoss ? 'var(--akap-danger)' : 'var(--akap-primary)';
    return `
      <div style="font-weight:700;color:${color};">${formatCurrency(calc.profitAmount)}</div>
      <div style="font-size:11px;color:${color};">${formatPercent(calc.marginPercent)}</div>
    `;
  }

  const debouncedSearch = debounce((val) => {
    filters.search = val;
    filters.page = 1;
    loadProducts();
  }, 320);

  const bindToolbarEvents = () => {
    container.querySelector('#akap-new-product')?.addEventListener('click', () => navigate('product-editor', { id: null }));
    container.querySelector('#akap-open-bulk-category')?.addEventListener('click', openBulkCategoryModal);

    container.querySelector('#akap-prod-export-csv')?.addEventListener('click', () => {
      if (!items.length) return showToast('محصولی برای خروجی اکسل وجود ندارد.', 'warning');
      exportToCsv(
        'aka-products-export.csv',
        ['شناسه', 'نام محصول', 'SKU', 'نوع', 'وضعیت', 'قیمت اصلی', 'قیمت ویژه', 'قیمت خرید', 'سود واحد', 'موجودی'],
        items.map((p) => {
          const calc = calcProfitAndMargin(p.regular_price, p.sale_price, p._aka_cost_price);
          return [
            p.id,
            p.name,
            p.sku,
            p.type,
            p.status,
            p.regular_price,
            p.sale_price || '',
            p._aka_cost_price || '',
            calc.profitAmount ?? '',
            p.stock_quantity ?? 'نامحدود',
          ];
        })
      );
    });

    const searchInput = container.querySelector('#akap-prod-search');
    searchInput?.addEventListener('input', (e) => debouncedSearch(e.target.value));

    container.querySelector('#akap-prod-cat')?.addEventListener('change', (e) => {
      filters.category = e.target.value;
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-stock')?.addEventListener('change', (e) => {
      filters.stock_status = e.target.value;
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-type')?.addEventListener('change', (e) => {
      filters.type = e.target.value;
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-status')?.addEventListener('change', (e) => {
      filters.status = e.target.value;
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-sort')?.addEventListener('change', (e) => {
      const [orderby, order] = e.target.value.split(':');
      filters.orderby = orderby;
      filters.order = order;
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-missing-cost')?.addEventListener('click', () => {
      filters.missing_cost = filters.missing_cost === '1' ? '' : '1';
      filters.page = 1;
      loadProducts();
    });
    container.querySelector('#akap-prod-reset-filters')?.addEventListener('click', () => {
      filters.search = '';
      filters.category = '';
      filters.stock_status = '';
      filters.type = '';
      filters.status = '';
      filters.missing_cost = '';
      filters.page = 1;
      loadProducts();
    });
  };

  const bindBulkBarEvents = () => {
    container.querySelector('#akap-bulk-clear')?.addEventListener('click', () => {
      selectedIds.clear();
      renderView();
    });

    container.querySelector('#akap-bulk-apply')?.addEventListener('click', async () => {
      const reg = container.querySelector('#akap-bulk-reg').value.trim();
      const cost = container.querySelector('#akap-bulk-cost').value.trim();
      const stock = container.querySelector('#akap-bulk-stock').value.trim();
      const status = container.querySelector('#akap-bulk-status').value;

      const payload = { product_ids: Array.from(selectedIds) };
      if (reg !== '') payload.regular_price = toEnglishDigits(reg);
      if (cost !== '') payload._aka_cost_price = toEnglishDigits(cost);
      if (stock !== '') payload.stock_quantity = Number(toEnglishDigits(stock));
      if (status !== '') payload.status = status;

      if (Object.keys(payload).length <= 1) {
        showToast('حداقل یک فیلد برای ویرایش گروهی وارد کنید.', 'warning');
        return;
      }

      await api.patch('products/quick-update', payload);
      showToast('ویرایش گروهی محصولات با موفقیت اعمال شد.', 'success');
      selectedIds.clear();
      await loadProducts();
    });
  };

  const submitQuickRow = async (pid, rootRow, fieldAttr, btn) => {
    if (!rootRow) return;
    const reg = toEnglishDigits(rootRow.querySelector(`[${fieldAttr}="regular_price"]`).value);
    const sale = toEnglishDigits(rootRow.querySelector(`[${fieldAttr}="sale_price"]`).value);
    const cost = toEnglishDigits(rootRow.querySelector(`[${fieldAttr}="_aka_cost_price"]`).value);
    const stockRaw = toEnglishDigits(rootRow.querySelector(`[${fieldAttr}="stock_quantity"]`).value.trim());

    const itemPayload = {
      id: pid,
      regular_price: reg,
      sale_price: sale,
      _aka_cost_price: cost,
    };
    if (stockRaw !== '') {
      itemPayload.stock_quantity = Number(stockRaw);
    }

    btn.disabled = true;
    try {
      await api.patch('products/quick-update', { items: [itemPayload] });
      showToast(`تغییرات محصول #${toPersianDigits(pid)} ذخیره شد.`, 'success');
      await loadProducts();
    } finally {
      btn.disabled = false;
    }
  };

  const bindTableEvents = () => {
    bindBulkBarEvents();

    container.querySelector('#akap-select-all')?.addEventListener('change', (e) => {
      if (e.target.checked) items.forEach((p) => selectedIds.add(p.id));
      else items.forEach((p) => selectedIds.delete(p.id));
      renderView();
    });

    container.querySelectorAll('[data-row-check]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const pid = Number(cb.getAttribute('data-row-check'));
        if (cb.checked) selectedIds.add(pid);
        else selectedIds.delete(pid);
        container.querySelectorAll(`[data-row-check="${pid}"]`).forEach((other) => {
          other.checked = cb.checked;
        });
        const slot = container.querySelector('#akap-bulk-bar-slot');
        if (slot) {
          slot.innerHTML = renderBulkSelectionBar();
          bindBulkBarEvents();
        }
      });
    });

    // Live profit update (Desktop table)
    container.querySelectorAll('[data-inline-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const pid = Number(inp.getAttribute('data-pid'));
        const row = container.querySelector(`[data-product-row="${pid}"]`);
        if (!row) return;
        const reg = row.querySelector('[data-inline-field="regular_price"]').value;
        const sale = row.querySelector('[data-inline-field="sale_price"]').value;
        const cost = row.querySelector('[data-inline-field="_aka_cost_price"]').value;
        const calc = calcProfitAndMargin(reg, sale, cost);
        row.classList.toggle('akap-loss-row', Boolean(calc.isLoss));
        const cell = row.querySelector(`[data-profit-cell="${pid}"]`);
        if (cell) cell.innerHTML = renderProfitCell(calc);
      });
    });

    // Live profit update (Mobile cards)
    container.querySelectorAll('[data-m-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const pid = Number(inp.getAttribute('data-mpid'));
        const card = container.querySelector(`[data-mobile-card="${pid}"]`);
        if (!card) return;
        const reg = card.querySelector('[data-m-field="regular_price"]').value;
        const sale = card.querySelector('[data-m-field="sale_price"]').value;
        const cost = card.querySelector('[data-m-field="_aka_cost_price"]').value;
        const calc = calcProfitAndMargin(reg, sale, cost);
        card.classList.toggle('akap-loss-row', Boolean(calc.isLoss));
        const cell = card.querySelector(`[data-mobile-profit="${pid}"]`);
        if (cell) cell.innerHTML = renderProfitCell(calc);
      });
    });

    // Save inline row (Desktop)
    container.querySelectorAll('[data-save-row]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-save-row'));
        const row = container.querySelector(`[data-product-row="${pid}"]`);
        submitQuickRow(pid, row, 'data-inline-field', btn);
      });
    });

    // Save inline card (Mobile)
    container.querySelectorAll('[data-m-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-m-save'));
        const card = container.querySelector(`[data-mobile-card="${pid}"]`);
        submitQuickRow(pid, card, 'data-m-field', btn);
      });
    });

    // Instant status toggle
    container.querySelectorAll('[data-toggle-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = Number(btn.getAttribute('data-toggle-status'));
        const curr = btn.getAttribute('data-curr-status');
        const next = curr === 'publish' ? 'draft' : 'publish';
        btn.disabled = true;
        try {
          await api.patch('products/quick-update', {
            items: [{ id: pid, status: next }],
          });
          showToast('وضعیت انتشار محصول تغییر کرد.', 'success');
          await loadProducts();
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Edit full page
    container.querySelectorAll('[data-edit-product]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate('product-editor', { id: Number(btn.getAttribute('data-edit-product')) });
      });
    });

    // Deep Clone
    container.querySelectorAll('[data-dup-product]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = Number(btn.getAttribute('data-dup-product'));
        btn.disabled = true;
        try {
          const res = await api.post(`products/${pid}/duplicate`, {});
          showToast(`محصول با موفقیت کپی شد (پیش‌نویس #${toPersianDigits(res.data.id)}).`, 'success');
          await loadProducts();
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Delete / Trash
    container.querySelectorAll('[data-del-product]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = Number(btn.getAttribute('data-del-product'));
        const name = btn.getAttribute('data-del-name');
        const ok = await confirmAction({
          title: 'حذف / انتقال به زباله‌دان',
          message: `آیا از انتقال محصول «${name}» به زباله‌دان اطمینان دارید؟`,
          confirmLabel: 'انتقال به زباله‌دان',
          danger: true,
        });
        if (!ok) return;
        await api.del(`products/${pid}`, { force: false });
        showToast('محصول به زباله‌دان منتقل شد.', 'success');
        await loadProducts();
      });
    });

    container.querySelector('#akap-prev-page')?.addEventListener('click', () => {
      if (filters.page > 1) {
        filters.page -= 1;
        loadProducts();
      }
    });
    container.querySelector('#akap-next-page')?.addEventListener('click', () => {
      if (filters.page < totalPages) {
        filters.page += 1;
        loadProducts();
      }
    });
  };

  const openBulkCategoryModal = () => {
    if (categories.length === 0) {
      showToast('دسته‌بندی‌ای یافت نشد.', 'warning');
      return;
    }

    openModal({
      title: 'تغییر گروهی قیمت بر اساس دسته‌بندی',
      maxWidth: '520px',
      bodyHtml: `
        <div style="display:grid;gap:12px;">
          <div>
            <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px;">انتخاب دسته‌بندی</label>
            <select id="akap-bca-cat" class="akap-select">
              ${categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${toPersianDigits(c.count)})</option>`).join('')}
            </select>
          </div>
          <div class="akap-equal-2col" style="gap:10px;">
            <div>
              <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px;">نوع عملیات</label>
              <select id="akap-bca-op" class="akap-select">
                <option value="increase_percent">افزایش درصدی (٪)</option>
                <option value="decrease_percent">کاهش درصدی (٪)</option>
                <option value="increase_fixed">افزایش مبلغ ثابت</option>
                <option value="decrease_fixed">کاهش مبلغ ثابت</option>
              </select>
            </div>
            <div>
              <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px;">فیلد هدف</label>
              <select id="akap-bca-field" class="akap-select">
                <option value="regular_price">قیمت اصلی (regular_price)</option>
                <option value="sale_price">قیمت فروش ویژه (sale_price)</option>
                <option value="_aka_cost_price">قیمت خرید (_aka_cost_price)</option>
              </select>
            </div>
          </div>
          <div class="akap-equal-2col" style="gap:10px;">
            <div>
              <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px;">مقدار (درصد یا مبلغ)</label>
              <input type="number" id="akap-bca-amount" class="akap-input" value="10" min="1" />
            </div>
            <div>
              <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px;">رند کردن قیمت به (تومان)</label>
              <select id="akap-bca-round" class="akap-select">
                <option value="0">بدون رند کردن</option>
                <option value="1000">۱,۰۰۰ تومان</option>
                <option value="10000">۱۰,۰۰۰ تومان</option>
                <option value="50000" selected>۵۰,۰۰۰ تومان</option>
                <option value="100000">۱۰۰,۰۰۰ تومان</option>
              </select>
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" data-bca-cancel class="akap-btn akap-btn-ghost">انصراف</button>
        <button type="button" data-bca-submit class="akap-btn akap-btn-primary">اعمال تغییر قیمت گروهی</button>
      `,
      onMount: (modalEl, close) => {
        modalEl.querySelector('[data-bca-cancel]').addEventListener('click', close);
        const submitBtn = modalEl.querySelector('[data-bca-submit]');
        submitBtn.addEventListener('click', async () => {
          const category_id = Number(modalEl.querySelector('#akap-bca-cat').value);
          const operation = modalEl.querySelector('#akap-bca-op').value;
          const target_field = modalEl.querySelector('#akap-bca-field').value;
          const amount = Number(toEnglishDigits(modalEl.querySelector('#akap-bca-amount').value));
          const round_to = Number(modalEl.querySelector('#akap-bca-round').value);

          if (!amount || amount <= 0) {
            showToast('مقدار تغییر قیمت باید بزرگتر از صفر باشد.', 'warning');
            return;
          }

          submitBtn.disabled = true;
          try {
            const res = await api.patch('products/quick-update', {
              bulk_category_adjustment: {
                category_id,
                operation,
                target_field,
                amount,
                round_to,
              },
            });
            const count = res.data?.bulk_adjustment?.affected_count ?? res.data?.updated_count ?? 0;
            showToast(`قیمت ${toPersianDigits(count)} محصول با موفقیت به‌روزرسانی شد.`, 'success');
            close();
            await loadProducts();
          } finally {
            submitBtn.disabled = false;
          }
        });
      },
    });
  };

  await ensureCategories();
  await loadProducts();
}
