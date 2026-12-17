/**
 * AKA Modern WooPanel — Taxonomies Manager, Audit Logs & Store Settings (with BNPL Gateways & Fees)
 */

import { api } from '../core/api.js';
import { attachJalaliPicker, jalaliToIso } from '../core/jalali.js';
import { getState, setState } from '../core/store.js';
import { escapeHtml, formatNumber, toEnglishDigits, toPersianDigits } from '../core/utils.js';
import {
  confirmAction,
  makeMediaSvgDataUrl,
  openMediaPicker,
  openModal,
  renderSkeletonRows,
  showToast,
} from '../components/ui.js';

/* ==========================================================================
   1. Taxonomies Manager (Categories, Tags, Global Attributes pa_*)
   ========================================================================== */

export async function renderTaxonomies(container) {
  let activeTab = 'categories';
  let categories = [];
  let tags = [];
  let attributes = [];
  let search = '';

  const loadAll = async () => {
    container.innerHTML = `<div class="akap-card" style="padding:24px;"><div class="akap-skeleton" style="height:220px;width:100%;"></div></div>`;
    try {
      const [cRes, tRes, aRes] = await Promise.all([
        api.get('taxonomies/categories', { search }),
        api.get('taxonomies/tags', { search }),
        api.get('taxonomies/attributes'),
      ]);
      categories = cRes.data?.items || [];
      tags = tRes.data?.items || [];
      attributes = aRes.data?.items || [];
      setState({ taxonomies: { categories, tags, attributes } });
      renderView();
    } catch {
      container.innerHTML = `<div class="akap-card" style="padding:24px;text-align:center;color:var(--akap-danger);">خطا در بارگذاری دسته‌بندی‌ها و ویژگی‌ها.</div>`;
    }
  };

  const renderView = () => {
    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
        <div>
          <h2 style="margin:0;font-size:17px;font-weight:800;">دسته‌بندی‌ها، برچسب‌ها و ویژگی‌های سراسری</h2>
          <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">مدیریت تاکسونومی‌های ووکامرس و مقادیر <span class="akap-ltr">pa_*</span></p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button type="button" data-tax-tab="categories" class="akap-btn ${activeTab === 'categories' ? 'akap-btn-indigo' : 'akap-btn-ghost'}">دسته‌بندی‌ها (${toPersianDigits(categories.length)})</button>
          <button type="button" data-tax-tab="tags" class="akap-btn ${activeTab === 'tags' ? 'akap-btn-indigo' : 'akap-btn-ghost'}">برچسب‌ها (${toPersianDigits(tags.length)})</button>
          <button type="button" data-tax-tab="attributes" class="akap-btn ${activeTab === 'attributes' ? 'akap-btn-indigo' : 'akap-btn-ghost'}">ویژگی‌های سراسری (${toPersianDigits(attributes.length)})</button>
        </div>
      </div>

      ${activeTab === 'categories' ? renderCategoriesTab() : ''}
      ${activeTab === 'tags' ? renderTagsTab() : ''}
      ${activeTab === 'attributes' ? renderAttributesTab() : ''}
    `;

    container.querySelectorAll('[data-tax-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-tax-tab');
        renderView();
      });
    });

    if (activeTab === 'categories') bindCategoryEvents();
    if (activeTab === 'tags') bindTagEvents();
    if (activeTab === 'attributes') bindAttributeEvents();
  };

  const renderCategoriesTab = () => `
    <div class="akap-split-2col">
      <div class="akap-card" style="padding:16px;display:grid;gap:10px;">
        <h3 style="margin:0;font-size:14px;font-weight:700;">افزودن دسته‌بندی جدید</h3>
        <input type="text" id="akap-cat-name" class="akap-input" placeholder="نام دسته‌بندی" />
        <input type="text" id="akap-cat-slug" class="akap-input akap-ltr" placeholder="slug (اختیاری)" />
        <select id="akap-cat-parent" class="akap-select">
          <option value="0">بدون والد (دسته اصلی)</option>
          ${categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
        <textarea id="akap-cat-desc" rows="2" class="akap-textarea" placeholder="توضیحات دسته‌بندی"></textarea>
        <div style="display:flex;align-items:center;gap:8px;">
          <input type="hidden" id="akap-cat-thumb-id" value="0" />
          <button type="button" id="akap-cat-pick-img" class="akap-btn akap-btn-ghost" style="font-size:12px;">انتخاب تصویر دسته</button>
          <span id="akap-cat-thumb-label" style="font-size:11.5px;color:var(--akap-text-subtle);">بدون تصویر</span>
        </div>
        <button type="button" id="akap-cat-create" class="akap-btn akap-btn-primary akap-touch-target">ایجاد دسته‌بندی</button>
      </div>

      <div class="akap-card" style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
          <thead>
            <tr style="background:var(--akap-surface-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
              <th style="padding:10px 14px;">نام</th>
              <th style="padding:10px;">اسلاگ</th>
              <th style="padding:10px;">تعداد کالا</th>
              <th style="padding:10px 14px;text-align:left;">عملیات</th>
            </tr>
          </thead>
          <tbody class="akap-tabular">
            ${categories
              .map(
                (c) => `
              <tr style="border-bottom:1px solid var(--akap-border);">
                <td style="padding:10px 14px;display:flex;align-items:center;gap:8px;">
                  <img src="${escapeHtml(c.image_url || (c.thumbnail_id ? makeMediaSvgDataUrl(c.thumbnail_id) : makeMediaSvgDataUrl(c.id, 'CAT')))}" alt="" style="width:32px;height:32px;border-radius:6px;object-fit:cover;" />
                  <strong>${escapeHtml(c.name)}</strong>
                </td>
                <td style="padding:10px;" class="akap-ltr">${escapeHtml(c.slug)}</td>
                <td style="padding:10px;">${toPersianDigits(c.count)}</td>
                <td style="padding:10px 14px;text-align:left;">
                  <button type="button" data-edit-cat="${c.id}" class="akap-btn akap-btn-ghost" style="padding:4px 9px;font-size:11.5px;">ویرایش</button>
                  <button type="button" data-del-cat="${c.id}" class="akap-btn akap-btn-danger" style="padding:4px 9px;font-size:11.5px;">حذف</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const bindCategoryEvents = () => {
    container.querySelector('#akap-cat-pick-img')?.addEventListener('click', () => {
      openMediaPicker({
        title: 'تصویر بندانگشتی دسته‌بندی',
        multiple: false,
        onSelect: (picked) => {
          if (picked[0]) {
            container.querySelector('#akap-cat-thumb-id').value = String(picked[0].id);
            container.querySelector('#akap-cat-thumb-label').textContent = `تصویر #${toPersianDigits(picked[0].id)}`;
          }
        },
      });
    });

    container.querySelector('#akap-cat-create')?.addEventListener('click', async () => {
      const name = container.querySelector('#akap-cat-name').value.trim();
      if (!name) {
        showToast('نام دسته‌بندی الزامی است.', 'warning');
        return;
      }
      await api.post('taxonomies/categories', {
        name,
        slug: container.querySelector('#akap-cat-slug').value.trim(),
        parent: Number(container.querySelector('#akap-cat-parent').value || 0),
        description: container.querySelector('#akap-cat-desc').value.trim(),
        thumbnail_id: Number(container.querySelector('#akap-cat-thumb-id').value || 0),
      });
      showToast('دسته‌بندی جدید ایجاد شد.', 'success');
      await loadAll();
    });

    container.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = Number(btn.getAttribute('data-edit-cat'));
        const cat = categories.find((c) => c.id === cid);
        if (!cat) return;
        openModal({
          title: `ویرایش دسته‌بندی «${cat.name}»`,
          bodyHtml: `
            <div style="display:grid;gap:10px;">
              <input type="text" id="akap-ec-name" class="akap-input" value="${escapeHtml(cat.name)}" />
              <input type="text" id="akap-ec-slug" class="akap-input akap-ltr" value="${escapeHtml(cat.slug)}" />
              <textarea id="akap-ec-desc" rows="2" class="akap-textarea">${escapeHtml(cat.description || '')}</textarea>
            </div>
          `,
          footerHtml: `
            <button type="button" data-ec-cancel class="akap-btn akap-btn-ghost">انصراف</button>
            <button type="button" data-ec-save class="akap-btn akap-btn-primary">ذخیره تغییرات</button>
          `,
          onMount: (m, close) => {
            m.querySelector('[data-ec-cancel]').addEventListener('click', close);
            m.querySelector('[data-ec-save]').addEventListener('click', async () => {
              await api.put(`taxonomies/categories/${cid}`, {
                name: m.querySelector('#akap-ec-name').value.trim(),
                slug: m.querySelector('#akap-ec-slug').value.trim(),
                description: m.querySelector('#akap-ec-desc').value.trim(),
              });
              showToast('دسته‌بندی ویرایش شد.', 'success');
              close();
              await loadAll();
            });
          },
        });
      });
    });

    container.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cid = Number(btn.getAttribute('data-del-cat'));
        const ok = await confirmAction({
          title: 'حذف دسته‌بندی',
          message: 'آیا از حذف این دسته‌بندی مطمئن هستید؟',
          danger: true,
        });
        if (!ok) return;
        await api.del(`taxonomies/categories/${cid}`);
        showToast('دسته‌بندی حذف شد.', 'success');
        await loadAll();
      });
    });
  };

  const renderTagsTab = () => `
    <div class="akap-split-2col">
      <div class="akap-card" style="padding:16px;display:grid;gap:10px;">
        <h3 style="margin:0;font-size:14px;font-weight:700;">افزودن برچسب جدید</h3>
        <input type="text" id="akap-tag-name" class="akap-input" placeholder="نام برچسب" />
        <input type="text" id="akap-tag-slug" class="akap-input akap-ltr" placeholder="slug (اختیاری)" />
        <textarea id="akap-tag-desc" rows="2" class="akap-textarea" placeholder="توضیحات"></textarea>
        <button type="button" id="akap-tag-create" class="akap-btn akap-btn-primary akap-touch-target">ایجاد برچسب</button>
      </div>

      <div class="akap-card" style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
          <thead>
            <tr style="background:var(--akap-surface-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
              <th style="padding:10px 14px;">نام برچسب</th>
              <th style="padding:10px;">اسلاگ</th>
              <th style="padding:10px;">تعداد کالا</th>
              <th style="padding:10px 14px;text-align:left;">عملیات</th>
            </tr>
          </thead>
          <tbody class="akap-tabular">
            ${tags
              .map(
                (t) => `
              <tr style="border-bottom:1px solid var(--akap-border);">
                <td style="padding:10px 14px;font-weight:700;">${escapeHtml(t.name)}</td>
                <td style="padding:10px;" class="akap-ltr">${escapeHtml(t.slug)}</td>
                <td style="padding:10px;">${toPersianDigits(t.count)}</td>
                <td style="padding:10px 14px;text-align:left;">
                  <button type="button" data-del-tag="${t.id}" class="akap-btn akap-btn-danger" style="padding:4px 9px;font-size:11.5px;">حذف</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const bindTagEvents = () => {
    container.querySelector('#akap-tag-create')?.addEventListener('click', async () => {
      const name = container.querySelector('#akap-tag-name').value.trim();
      if (!name) return showToast('نام برچسب الزامی است.', 'warning');
      await api.post('taxonomies/tags', {
        name,
        slug: container.querySelector('#akap-tag-slug').value.trim(),
        description: container.querySelector('#akap-tag-desc').value.trim(),
      });
      showToast('برچسب ایجاد شد.', 'success');
      await loadAll();
    });

    container.querySelectorAll('[data-del-tag]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api.del(`taxonomies/tags/${Number(btn.getAttribute('data-del-tag'))}`);
        showToast('برچسب حذف شد.', 'success');
        await loadAll();
      });
    });
  };

  const renderAttributesTab = () => `
    <div class="akap-split-2col">
      <div class="akap-card" style="padding:16px;display:grid;gap:10px;">
        <h3 style="margin:0;font-size:14px;font-weight:700;">افزودن ویژگی سراسری (pa_*)</h3>
        <input type="text" id="akap-attr-name" class="akap-input" placeholder="عنوان ویژگی (مثلاً گارانتی)" />
        <input type="text" id="akap-attr-slug" class="akap-input akap-ltr" placeholder="نامک انگلیسی (مثلاً warranty)" />
        <input type="text" id="akap-attr-terms" class="akap-input" placeholder="مقادیر اولیه با | (مثلاً: ۱۲ ماهه | ۱۸ ماهه)" />
        <button type="button" id="akap-attr-create" class="akap-btn akap-btn-primary akap-touch-target">ایجاد ویژگی سراسری</button>
      </div>

      <div style="display:grid;gap:12px;">
        ${attributes
          .map(
            (attr) => `
          <div class="akap-card" style="padding:14px 16px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <div>
                <strong style="font-size:14px;">${escapeHtml(attr.name)}</strong>
                <span class="akap-ltr" style="font-size:11.5px;color:var(--akap-text-subtle);margin-right:8px;">(${escapeHtml(attr.slug)})</span>
              </div>
              <button type="button" data-del-attr="${attr.id}" class="akap-btn akap-btn-danger" style="padding:4px 10px;font-size:11.5px;">حذف ویژگی</button>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
              ${(attr.terms || [])
                .map(
                  (term) => `
                <span style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid var(--akap-border);border-radius:6px;font-size:12px;background:var(--akap-surface-muted);">
                  <span>${escapeHtml(term.name)}</span>
                  <button type="button" data-del-term="${attr.id}:${term.id}" style="border:none;background:none;color:var(--akap-danger);cursor:pointer;font-weight:700;">×</button>
                </span>
              `
                )
                .join('')}
            </div>
            <div style="display:flex;gap:8px;">
              <input type="text" data-new-term-input="${attr.id}" class="akap-input" placeholder="مقدار جدید..." style="max-width:220px;" />
              <button type="button" data-add-term-btn="${attr.id}" class="akap-btn akap-btn-ghost" style="font-size:12px;">+ افزودن مقدار</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;

  const bindAttributeEvents = () => {
    container.querySelector('#akap-attr-create')?.addEventListener('click', async () => {
      const name = container.querySelector('#akap-attr-name').value.trim();
      if (!name) return showToast('عنوان ویژگی الزامی است.', 'warning');
      const termsRaw = container.querySelector('#akap-attr-terms').value;
      const terms = termsRaw ? termsRaw.split('|').map((s) => s.trim()).filter(Boolean) : [];
      await api.post('taxonomies/attributes', {
        name,
        slug: container.querySelector('#akap-attr-slug').value.trim(),
        terms,
      });
      showToast('ویژگی سراسری ایجاد شد.', 'success');
      await loadAll();
    });

    container.querySelectorAll('[data-del-attr]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api.del(`taxonomies/attributes/${Number(btn.getAttribute('data-del-attr'))}`);
        showToast('ویژگی حذف شد.', 'success');
        await loadAll();
      });
    });

    container.querySelectorAll('[data-add-term-btn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const aid = Number(btn.getAttribute('data-add-term-btn'));
        const name = container.querySelector(`[data-new-term-input="${aid}"]`)?.value.trim();
        if (!name) return;
        await api.post(`taxonomies/attributes/${aid}/terms`, { name });
        showToast('مقدار جدید اضافه شد.', 'success');
        await loadAll();
      });
    });

    container.querySelectorAll('[data-del-term]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [aid, tid] = btn.getAttribute('data-del-term').split(':').map(Number);
        await api.del(`taxonomies/attributes/${aid}/terms/${tid}`);
        showToast('مقدار ویژگی حذف شد.', 'success');
        await loadAll();
      });
    });
  };

  await loadAll();
}

/* ==========================================================================
   2. Price & Stock Audit Logs (`GET /logs` & `POST /logs/prune`)
   ========================================================================== */

export async function renderLogs(container) {
  const filters = {
    page: 1,
    per_page: 20,
    action_type: '',
    start_date: '',
    end_date: '',
  };

  let items = [];
  let total = 0;
  let totalPages = 1;

  const loadLogs = async () => {
    renderSkeleton();
    try {
      const res = await api.get('logs', filters);
      items = res.data?.items || [];
      total = res.meta.total ?? res.data?.total ?? items.length;
      totalPages = res.meta.totalPages ?? res.data?.total_pages ?? 1;
      renderView();
    } catch {
      container.innerHTML = `<div class="akap-card" style="padding:24px;text-align:center;color:var(--akap-danger);">خطا در دریافت تاریخچه تغییرات.</div>`;
    }
  };

  const renderFilters = () => `
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
      <div>
        <h2 style="margin:0;font-size:17px;font-weight:800;">تاریخچه تغییرات قیمت و موجودی</h2>
        <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">ثبت خودکار تغییرات حتی در صورت ویرایش از پیشخوان کلاسیک ووکامرس</p>
      </div>
      <button type="button" id="akap-prune-logs" class="akap-btn akap-btn-danger">پاک‌سازی لاگ‌های قدیمی</button>
    </div>

    <div class="akap-card" style="padding:14px 16px;margin-bottom:16px;display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
      <select id="akap-log-action" class="akap-select" style="max-width:200px;">
        <option value="">همه نوع تغییرات</option>
        <option value="regular_price" ${filters.action_type === 'regular_price' ? 'selected' : ''}>تغییر قیمت اصلی</option>
        <option value="sale_price" ${filters.action_type === 'sale_price' ? 'selected' : ''}>تغییر قیمت فروش ویژه</option>
        <option value="cost_price" ${filters.action_type === 'cost_price' ? 'selected' : ''}>تغییر قیمت خرید</option>
        <option value="stock_quantity" ${filters.action_type === 'stock_quantity' ? 'selected' : ''}>تغییر تعداد موجودی</option>
        <option value="stock_status" ${filters.action_type === 'stock_status' ? 'selected' : ''}>تغییر وضعیت انبار</option>
      </select>
      <input type="text" id="akap-log-jstart" class="akap-input akap-ltr" placeholder="از تاریخ شمسی (1405/09/01)" style="max-width:190px;" />
      <input type="text" id="akap-log-jend" class="akap-input akap-ltr" placeholder="تا تاریخ شمسی (1405/09/30)" style="max-width:190px;" />
      <button type="button" id="akap-log-filter-btn" class="akap-btn akap-btn-indigo">اعمال فیلتر</button>
    </div>
  `;

  const renderSkeleton = () => {
    container.innerHTML = `${renderFilters()}<div class="akap-card"><table style="width:100%;"><tbody>${renderSkeletonRows(5, 6)}</tbody></table></div>`;
    bindEvents();
  };

  const renderView = () => {
    container.innerHTML = `
      ${renderFilters()}
      <div class="akap-card" style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:820px;">
          <thead>
            <tr style="background:var(--akap-surface-muted);text-align:right;border-bottom:1px solid var(--akap-border);">
              <th style="padding:10px 14px;">محصول</th>
              <th style="padding:10px;">نوع تغییر</th>
              <th style="padding:10px;">مقدار قبلی</th>
              <th style="padding:10px;">مقدار جدید</th>
              <th style="padding:10px;">کاربر تغییر‌دهنده</th>
              <th style="padding:10px 14px;">تاریخ شمسی</th>
            </tr>
          </thead>
          <tbody class="akap-tabular">
            ${
              items.length === 0
                ? `<tr><td colspan="6" style="padding:32px;text-align:center;color:var(--akap-text-subtle);">رکوردی در لاگ تغییرات یافت نشد.</td></tr>`
                : items
                    .map(
                      (l) => `
                  <tr style="border-bottom:1px solid var(--akap-border);">
                    <td style="padding:10px 14px;">
                      <div style="font-weight:700;">${escapeHtml(l.product_name)}</div>
                      <div class="akap-ltr" style="font-size:11px;color:var(--akap-text-subtle);text-align:right;">${escapeHtml(l.product_sku || `#${l.product_id}`)}</div>
                    </td>
                    <td style="padding:10px;font-weight:600;">${escapeHtml(l.action_label || l.action_type)}</td>
                    <td style="padding:10px;color:var(--akap-text-subtle);" class="akap-ltr">${escapeHtml(toPersianDigits(l.old_value ?? '-'))}</td>
                    <td style="padding:10px;color:var(--akap-primary);font-weight:700;" class="akap-ltr">${escapeHtml(toPersianDigits(l.new_value ?? '-'))}</td>
                    <td style="padding:10px;">${escapeHtml(l.user_display_name)}</td>
                    <td style="padding:10px 14px;color:var(--akap-text-muted);">${escapeHtml(toPersianDigits(l.jalali_date))}</td>
                  </tr>
                `
                    )
                    .join('')
            }
          </tbody>
        </table>
        <div style="padding:12px 16px;border-top:1px solid var(--akap-border);display:flex;justify-content:space-between;font-size:12.5px;">
          <span class="akap-tabular" style="color:var(--akap-text-subtle);">صفحه ${toPersianDigits(filters.page)} از ${toPersianDigits(Math.max(1, totalPages))} (${formatNumber(total)} رکورد)</span>
          <div style="display:flex;gap:6px;">
            <button type="button" id="akap-log-prev" class="akap-btn akap-btn-ghost" ${filters.page <= 1 ? 'disabled' : ''}>قبلی</button>
            <button type="button" id="akap-log-next" class="akap-btn akap-btn-ghost" ${filters.page >= totalPages ? 'disabled' : ''}>بعدی</button>
          </div>
        </div>
      </div>
    `;
    bindEvents();
  };

  const bindEvents = () => {
    const jStart = container.querySelector('#akap-log-jstart');
    const jEnd = container.querySelector('#akap-log-jend');
    if (jStart) attachJalaliPicker(jStart);
    if (jEnd) attachJalaliPicker(jEnd);

    container.querySelector('#akap-log-action')?.addEventListener('change', (e) => {
      filters.action_type = e.target.value;
      filters.page = 1;
      loadLogs();
    });

    container.querySelector('#akap-log-filter-btn')?.addEventListener('click', () => {
      filters.start_date = jalaliToIso(jStart?.value || '');
      filters.end_date = jalaliToIso(jEnd?.value || '');
      filters.page = 1;
      loadLogs();
    });

    container.querySelector('#akap-prune-logs')?.addEventListener('click', async () => {
      const retentionDays = getState().settings?.audit_retention_days || 90;
      const ok = await confirmAction({
        title: 'پاک‌سازی لاگ‌های قدیمی',
        message: `آیا لاگ‌های قدیمی‌تر از ${toPersianDigits(retentionDays)} روز حذف شوند؟`,
        confirmLabel: 'اجرای پاک‌سازی',
        danger: true,
      });
      if (!ok) return;
      const res = await api.post('logs/prune', { retention_days: retentionDays });
      showToast(`پاک‌سازی انجام شد (${toPersianDigits(res.data?.pruned_rows || 0)} رکورد حذف شد).`, 'success');
      await loadLogs();
    });

    container.querySelector('#akap-log-prev')?.addEventListener('click', () => {
      if (filters.page > 1) {
        filters.page -= 1;
        loadLogs();
      }
    });
    container.querySelector('#akap-log-next')?.addEventListener('click', () => {
      if (filters.page < totalPages) {
        filters.page += 1;
        loadLogs();
      }
    });
  };

  await loadLogs();
}

/* ==========================================================================
   3. Essential Store Settings, BNPL Gateway Catalog & Cache
   ========================================================================== */

export async function renderSettings(container) {
  let settings = null;

  const loadSettings = async () => {
    container.innerHTML = `<div class="akap-card" style="padding:24px;"><div class="akap-skeleton" style="height:280px;width:100%;"></div></div>`;
    const res = await api.get('settings');
    settings = res.data;
    setState({ settings });
    renderView();
  };

  const renderGatewayRow = (gw) => {
    const installed = gw.installed !== false;
    return `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--akap-border);border-radius:10px;background:${installed ? 'var(--akap-surface)' : 'var(--akap-surface-muted)'};">
        <div style="display:flex;align-items:center;gap:10px;min-width:190px;flex:1;">
          ${
            installed
              ? `<input type="checkbox" data-gw-toggle="${escapeHtml(gw.id)}" ${gw.enabled ? 'checked' : ''} style="width:17px;height:17px;flex-shrink:0;" />`
              : `<span style="width:17px;height:17px;display:inline-flex;align-items:center;justify-content:center;color:var(--akap-text-subtle);flex-shrink:0;">—</span>`
          }
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;">${escapeHtml(gw.title)}</div>
            <div style="font-size:11px;color:${installed ? 'var(--akap-primary)' : 'var(--akap-text-subtle)'};">
              ${installed ? 'نصب و همگام با ووکامرس' : 'افزونه این درگاه در وردپرس نصب نیست'}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <label style="font-size:11px;color:var(--akap-text-subtle);">کارمزد (٪):</label>
          <input type="number" step="0.1" min="0" max="25" data-gw-fee="${escapeHtml(gw.id)}" value="${escapeHtml(gw.fee_percent ?? 0)}" class="akap-input akap-ltr akap-tabular" style="width:74px;padding:5px 8px;text-align:center;" />
        </div>
      </div>
    `;
  };

  const renderView = () => {
    if (!settings) return;
    const s = settings.sender || {};
    const sys = settings.system || {};
    const catalog = settings.bnpl_catalog || settings.payment_gateways || [];
    const bnplGateways = catalog.filter((g) => g.category === 'bnpl');
    const standardGateways = catalog.filter((g) => g.category !== 'bnpl');

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
        <div>
          <h2 style="margin:0;font-size:17px;font-weight:800;">تنظیمات ضروری فروشگاه، درگاه‌های اقساطی و کش</h2>
          <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">پیکربندی آستانه موجودی، کارمزد درگاه‌های BNPL و نقدی، برچسب پستی و کش Transient</p>
        </div>
        <button type="button" id="akap-set-save" class="akap-btn akap-btn-primary akap-touch-target">ذخیره تمام تنظیمات</button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(285px,1fr));gap:16px;align-items:start;">
        <!-- General & Thresholds -->
        <div class="akap-card" style="padding:18px;display:grid;gap:12px;">
          <h3 style="margin:0;font-size:14.5px;font-weight:700;">آستانه‌ها، تقویم و واحد پول</h3>
          <div class="akap-equal-2col" style="gap:10px;">
            <div>
              <label style="display:block;font-size:12px;margin-bottom:4px;">آستانه هشدار موجودی کم</label>
              <input type="number" id="akap-set-low" class="akap-input akap-ltr" value="${settings.low_stock_threshold ?? 5}" />
            </div>
            <div>
              <label style="display:block;font-size:12px;margin-bottom:4px;">روزهای کالای راکد</label>
              <input type="number" id="akap-set-dead" class="akap-input akap-ltr" value="${settings.dead_stock_days ?? 45}" />
            </div>
            <div>
              <label style="display:block;font-size:12px;margin-bottom:4px;">نگهداری لاگ تغییرات (روز)</label>
              <input type="number" id="akap-set-ret" class="akap-input akap-ltr" value="${settings.audit_retention_days ?? 90}" />
            </div>
            <div>
              <label style="display:block;font-size:12px;margin-bottom:4px;">مدت کش آمار (ثانیه)</label>
              <input type="number" id="akap-set-ttl" class="akap-input akap-ltr" value="${settings.analytics_cache_ttl ?? 900}" />
            </div>
          </div>

          <div>
            <label style="display:block;font-size:12px;margin-bottom:4px;">حالت نمایش واحد پول</label>
            <select id="akap-set-curr" class="akap-select">
              <option value="toman" ${settings.currency_display_mode === 'toman' ? 'selected' : ''}>تومان (toman)</option>
              <option value="rial" ${settings.currency_display_mode === 'rial' ? 'selected' : ''}>ریال (rial)</option>
              <option value="woocommerce" ${settings.currency_display_mode === 'woocommerce' ? 'selected' : ''}>پیش‌فرض ووکامرس (woocommerce)</option>
            </select>
          </div>

          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;">
            <input type="checkbox" id="akap-set-jalali" ${settings.jalali_calendar_enabled ? 'checked' : ''} /> فعال‌سازی تقویم شمسی در داشبورد و فاکتورها
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;">
            <input type="checkbox" id="akap-set-uninstall" ${settings.delete_data_on_uninstall ? 'checked' : ''} /> حذف جدول لاگ‌ها و تنظیمات هنگام پاک‌کردن کامل افزونه
          </label>
        </div>

        <!-- Sender Info -->
        <div class="akap-card" style="padding:18px;display:grid;gap:10px;">
          <h3 style="margin:0;font-size:14.5px;font-weight:700;">مشخصات فرستنده (فاکتور و برچسب پستی)</h3>
          <div class="akap-equal-2col" style="gap:10px;">
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">نام فروشگاه</label>
              <input type="text" id="akap-snd-name" class="akap-input" value="${escapeHtml(s.store_name || '')}" />
            </div>
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">تلفن تماس</label>
              <input type="text" id="akap-snd-phone" class="akap-input akap-ltr" value="${escapeHtml(s.phone || '')}" />
            </div>
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">استان</label>
              <input type="text" id="akap-snd-prov" class="akap-input" value="${escapeHtml(s.province || '')}" />
            </div>
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">شهر</label>
              <input type="text" id="akap-snd-city" class="akap-input" value="${escapeHtml(s.city || '')}" />
            </div>
          </div>
          <div>
            <label style="display:block;font-size:11.5px;margin-bottom:3px;">آدرس دقیق پستی</label>
            <input type="text" id="akap-snd-addr" class="akap-input" value="${escapeHtml(s.address || '')}" />
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;">
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">کد پستی</label>
              <input type="text" id="akap-snd-post" class="akap-input akap-ltr" value="${escapeHtml(s.postal_code || '')}" />
            </div>
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">کد اقتصادی</label>
              <input type="text" id="akap-snd-econ" class="akap-input akap-ltr" value="${escapeHtml(s.economic_code || '')}" />
            </div>
            <div>
              <label style="display:block;font-size:11.5px;margin-bottom:3px;">شناسه ملی</label>
              <input type="text" id="akap-snd-nat" class="akap-input akap-ltr" value="${escapeHtml(s.national_id || '')}" />
            </div>
          </div>
        </div>

        <!-- BNPL & Cash Gateways + Fees -->
        <div class="akap-card" style="padding:18px;display:grid;gap:14px;">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <h3 style="margin:0;font-size:14px;font-weight:700;">درگاه‌های اقساطی و اعتباری (BNPL)</h3>
              <span style="font-size:11px;color:#7c3aed;font-weight:700;">ترب‌پی، اسنپ‌پی، دیجی‌پی، تارا...</span>
            </div>
            <label style="display:flex;align-items:center;gap:8px;padding:9px 11px;margin-bottom:10px;border-radius:8px;background:var(--akap-surface-muted);font-size:12px;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="akap-set-deduct-fees" ${settings.deduct_gateway_fees !== false ? 'checked' : ''} />
              کسر خودکار کارمزد درگاه‌ها از سود خالص واقعی در داشبورد
            </label>
            <div style="display:grid;gap:8px;">
              ${bnplGateways.map(renderGatewayRow).join('')}
            </div>
          </div>

          <div style="padding-top:10px;border-top:1px solid var(--akap-border);">
            <h3 style="margin:0 0 8px;font-size:14px;font-weight:700;">درگاه‌های نقدی آنلاین و آفلاین</h3>
            <div style="display:grid;gap:8px;">
              ${standardGateways.map(renderGatewayRow).join('')}
            </div>
          </div>
        </div>

        <!-- Shipping & System Status -->
        <div class="akap-card" style="padding:18px;display:grid;gap:14px;">
          <div>
            <h3 style="margin:0 0 8px;font-size:14px;font-weight:700;">روش‌های ارسال</h3>
            <div style="display:grid;gap:8px;">
              ${(settings.shipping_methods || [])
                .map(
                  (sm) => `
                <label style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border:1px solid var(--akap-border);border-radius:8px;font-size:12.5px;cursor:pointer;">
                  <span>${escapeHtml(sm.title)} <small style="color:var(--akap-text-subtle);">(${escapeHtml(sm.zone_name)})</small></span>
                  <input type="checkbox" data-sm-toggle="${sm.instance_id}" ${sm.enabled ? 'checked' : ''} />
                </label>
              `
                )
                .join('')}
            </div>
          </div>

          <div style="padding-top:10px;border-top:1px solid var(--akap-border);display:grid;gap:10px;">
            <h3 style="margin:0;font-size:14.5px;font-weight:700;">وضعیت سیستم و مدیریت کش</h3>
            <div style="display:grid;gap:8px;font-size:12.5px;" class="akap-tabular">
              <div style="display:flex;justify-content:space-between;padding:8px 10px;background:var(--akap-surface-muted);border-radius:8px;">
                <span>ذخیره‌سازی پرسرعت سفارش‌ها (HPOS):</span>
                <strong style="color:${sys.hpos_enabled ? 'var(--akap-primary)' : 'var(--akap-warning)'};">${sys.hpos_enabled ? 'فعال و سازگار' : 'حالت کلاسیک'}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;padding:8px 10px;background:var(--akap-surface-muted);border-radius:8px;">
                <span>نسخه فعلی کش Transient:</span>
                <strong>v${toPersianDigits(sys.cache_version ?? 1)}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;padding:8px 10px;background:var(--akap-surface-muted);border-radius:8px;">
                <span>زمان‌بندی پاکسازی لاگ (WP-Cron):</span>
                <strong>${sys.next_log_prune_ts ? toPersianDigits(new Date(sys.next_log_prune_ts * 1000).toLocaleString('fa-IR')) : 'ثبت نشده'}</strong>
              </div>
            </div>
            <button type="button" id="akap-flush-cache-btn" class="akap-btn akap-btn-indigo akap-touch-target">پاک‌سازی کش گزارش‌ها (Flush Cache)</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#akap-set-save')?.addEventListener('click', async () => {
      const payment_gateways = Array.from(container.querySelectorAll('[data-gw-toggle]')).map((el) => ({
        id: el.getAttribute('data-gw-toggle'),
        enabled: el.checked,
      }));
      const gateway_fees = {};
      container.querySelectorAll('[data-gw-fee]').forEach((inp) => {
        const gid = inp.getAttribute('data-gw-fee');
        const val = Number(toEnglishDigits(inp.value || '0'));
        if (gid) gateway_fees[gid] = Number.isFinite(val) ? Math.max(0, Math.min(25, val)) : 0;
      });
      const shipping_methods = Array.from(container.querySelectorAll('[data-sm-toggle]')).map((el) => ({
        instance_id: Number(el.getAttribute('data-sm-toggle')),
        enabled: el.checked,
      }));

      const payload = {
        low_stock_threshold: Number(toEnglishDigits(container.querySelector('#akap-set-low').value)),
        dead_stock_days: Number(toEnglishDigits(container.querySelector('#akap-set-dead').value)),
        audit_retention_days: Number(toEnglishDigits(container.querySelector('#akap-set-ret').value)),
        analytics_cache_ttl: Number(toEnglishDigits(container.querySelector('#akap-set-ttl').value)),
        currency_display_mode: container.querySelector('#akap-set-curr').value,
        jalali_calendar_enabled: container.querySelector('#akap-set-jalali').checked,
        delete_data_on_uninstall: container.querySelector('#akap-set-uninstall').checked,
        deduct_gateway_fees: container.querySelector('#akap-set-deduct-fees').checked,
        gateway_fees,
        sender: {
          store_name: container.querySelector('#akap-snd-name').value.trim(),
          phone: toEnglishDigits(container.querySelector('#akap-snd-phone').value.trim()),
          province: container.querySelector('#akap-snd-prov').value.trim(),
          city: container.querySelector('#akap-snd-city').value.trim(),
          address: container.querySelector('#akap-snd-addr').value.trim(),
          postal_code: toEnglishDigits(container.querySelector('#akap-snd-post').value.trim()),
          economic_code: toEnglishDigits(container.querySelector('#akap-snd-econ').value.trim()),
          national_id: toEnglishDigits(container.querySelector('#akap-snd-nat').value.trim()),
        },
        payment_gateways,
        shipping_methods,
      };

      const res = await api.post('settings', payload);
      settings = res.data;
      setState({ settings });
      showToast('تمام تنظیمات فروشگاه با موفقیت ذخیره شد.', 'success');
      renderView();
    });

    container.querySelector('#akap-flush-cache-btn')?.addEventListener('click', async () => {
      const res = await api.post('settings/flush-cache', {});
      showToast(
        `کش گزارش‌ها پاکسازی شد (نسخه جدید: v${toPersianDigits(res.data?.cache_version || 1)}).`,
        'success'
      );
      await loadSettings();
    });
  };

  await loadSettings();
}
