/**
 * AKA Modern WooPanel — Single-Page Responsive Product Editor
 *
 * Supports Simple / Advanced editing modes (defaulting to Simple for rapid
 * daily merchant entry), Simple/Variable/Grouped/External types, Cartesian
 * variation generator, mobile variation cards, and live profit preview.
 */

import { api } from '../core/api.js';
import { attachJalaliPicker, isoToJalali, jalaliToIso } from '../core/jalali.js';
import { getConfig, getState, navigate, setState } from '../core/store.js';
import {
  calcProfitAndMargin,
  escapeHtml,
  formatCurrency,
  formatPercent,
  toEnglishDigits,
  toPersianDigits,
} from '../core/utils.js';
import { makeMediaSvgDataUrl, openMediaPicker, showToast } from '../components/ui.js';

function createEmptyProduct() {
  return {
    id: null,
    name: '',
    slug: '',
    status: 'publish',
    type: 'simple',
    description: '',
    short_description: '',
    regular_price: '',
    sale_price: '',
    sale_dates: { from: '', to: '' },
    _aka_cost_price: '',
    sku: '',
    manage_stock: true,
    stock_quantity: 10,
    stock_status: 'instock',
    backorders: 'no',
    weight: '',
    dimensions: { length: '', width: '', height: '' },
    shipping_class_id: 0,
    categories: [],
    tags: [],
    image_id: 0,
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
    purchase_note: '',
  };
}

export async function renderProductEditor(container, productId = null) {
  let form = createEmptyProduct();
  let categories = getState().taxonomies.categories || [];
  let tags = getState().taxonomies.tags || [];
  let globalAttributes = getState().taxonomies.attributes || [];
  let saving = false;
  let editorMode = 'simple'; // 'simple' | 'advanced'

  const loadTaxonomies = async () => {
    const [catRes, tagRes, attrRes] = await Promise.all([
      api.get('taxonomies/categories'),
      api.get('taxonomies/tags'),
      api.get('taxonomies/attributes'),
    ]);
    categories = catRes.data?.items || [];
    tags = tagRes.data?.items || [];
    globalAttributes = attrRes.data?.items || [];
    setState({
      taxonomies: { categories, tags, attributes: globalAttributes },
    });
  };

  const loadInitialData = async () => {
    container.innerHTML = `
      <div class="akap-card" style="padding:28px;">
        <div class="akap-skeleton" style="height:22px;width:280px;margin-bottom:16px;"></div>
        <div class="akap-skeleton" style="height:320px;width:100%;"></div>
      </div>
    `;

    try {
      await loadTaxonomies();
      if (productId) {
        const res = await api.get(`products/${productId}`);
        const d = res.data;
        form = {
          ...createEmptyProduct(),
          ...d,
          sale_dates: {
            from: d.sale_dates?.from || '',
            to: d.sale_dates?.to || '',
          },
          dimensions: {
            length: d.dimensions?.length || '',
            width: d.dimensions?.width || '',
            height: d.dimensions?.height || '',
          },
          categories: (d.categories || []).map((c) => Number(c.id)),
          tags: (d.tags || []).map((t) => Number(t.id)),
          gallery_ids: (d.gallery_ids || []).map(Number),
          attributes: (d.attributes || []).map((a) => ({
            name: a.name,
            label: a.label || a.name,
            visible: a.visible !== false,
            variation: Boolean(a.variation),
            options: (a.options || []).map((o) => (typeof o === 'object' ? (o.slug || o.name) : String(o))),
          })),
          variations: d.variations || [],
          downloads: d.downloads || [],
          grouped_products: d.grouped_products || [],
          upsell_ids: d.upsell_ids || [],
          cross_sell_ids: d.cross_sell_ids || [],
        };
      }
      renderForm();
    } catch {
      container.innerHTML = `
        <div class="akap-card" style="padding:28px;text-align:center;">
          <p style="margin:0 0 12px;color:var(--akap-danger);">امکان بارگذاری اطلاعات محصول وجود نداشت.</p>
          <button type="button" id="akap-pe-back" class="akap-btn akap-btn-ghost">بازگشت به لیست محصولات</button>
        </div>
      `;
      container.querySelector('#akap-pe-back')?.addEventListener('click', () => navigate('products'));
    }
  };

  const renderProfitReadout = () => {
    const calc = calcProfitAndMargin(form.regular_price, form.sale_price, form._aka_cost_price);
    if (calc.profitAmount === null) {
      return `<div style="font-size:12px;color:var(--akap-text-subtle);">برای محاسبه آنی سود، قیمت فروش و قیمت خرید را وارد کنید.</div>`;
    }
    const color = calc.isLoss ? 'var(--akap-danger)' : 'var(--akap-primary)';
    return `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:10px;background:${
        calc.isLoss ? 'rgba(220,38,38,0.08)' : 'rgba(5,150,105,0.08)'
      };border:1px solid ${calc.isLoss ? 'rgba(220,38,38,0.25)' : 'rgba(5,150,105,0.25)'};">
        <div>
          <div style="font-size:11.5px;color:var(--akap-text-muted);">${calc.isLoss ? 'هشدار فروش زیر قیمت خرید (زیان):' : 'سود خالص هر واحد:'}</div>
          <div class="akap-tabular" style="font-size:17px;font-weight:800;color:${color};">${formatCurrency(calc.profitAmount)}</div>
        </div>
        <div style="text-align:left;">
          <div style="font-size:11.5px;color:var(--akap-text-muted);">حاشیه سود</div>
          <div class="akap-tabular" style="font-size:17px;font-weight:800;color:${color};">${formatPercent(calc.marginPercent)}</div>
        </div>
      </div>
    `;
  };

  const renderLivePreviewCard = () => {
    const cfg = getConfig();
    const domain = (cfg.wpAdminUrl || 'https://store.ir/').replace(/^https?:\/\//, '').split('/')[0] || 'store.ir';
    const imgUrl = form.image_url || (form.image_id ? makeMediaSvgDataUrl(form.image_id) : makeMediaSvgDataUrl(101, 'PRODUCT'));
    const activePrice = Number(toEnglishDigits(form.sale_price)) > 0 ? form.sale_price : form.regular_price;
    const regNum = Number(toEnglishDigits(form.regular_price)) || 0;
    const saleNum = Number(toEnglishDigits(form.sale_price)) || 0;

    return `
      <div class="akap-card" style="padding:16px;">
        <h3 style="margin:0 0 12px;font-size:13.5px;font-weight:700;">پیش‌نمایش زنده موبایل و سئو گوگل</h3>

        <div style="border:1px solid var(--akap-border);border-radius:10px;padding:10px;display:flex;align-items:center;gap:10px;background:var(--akap-surface-muted);margin-bottom:14px;">
          <img src="${escapeHtml(imgUrl)}" alt="" style="width:62px;height:62px;border-radius:8px;object-fit:cover;flex-shrink:0;" />
          <div style="min-width:0;flex:1;">
            <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${escapeHtml(form.name || 'عنوان محصول شما در فروشگاه')}
            </div>
            <div style="font-size:11px;color:var(--akap-text-subtle);margin-top:2px;">
              ${form.stock_status === 'outofstock' ? 'ناموجود' : 'موجود و آماده ارسال'}
            </div>
            <div class="akap-tabular" style="margin-top:4px;display:flex;align-items:center;gap:8px;">
              <strong style="font-size:13px;color:var(--akap-primary);">${activePrice ? formatCurrency(activePrice) : '۰ تومان'}</strong>
              ${
                saleNum > 0 && regNum > saleNum
                  ? `<span style="font-size:11px;color:var(--akap-text-subtle);text-decoration:line-through;">${formatCurrency(regNum, false)}</span>`
                  : ''
              }
            </div>
          </div>
        </div>

        <div class="akap-ltr" style="text-align:left;padding:10px 12px;border:1px solid var(--akap-border);border-radius:8px;background:var(--akap-surface);">
          <div style="font-size:11px;color:var(--akap-text-subtle);margin-bottom:2px;">${escapeHtml(domain)} › product › ${escapeHtml(form.slug || 'product-slug')}</div>
          <div style="font-size:13px;font-weight:700;color:#2563eb;margin-bottom:2px;direction:rtl;text-align:right;">
            ${escapeHtml(form.name || 'عنوان محصول در نتایج گوگل')} | ${escapeHtml(cfg.siteName || 'فروشگاه')}
          </div>
          <div style="font-size:11.5px;color:var(--akap-text-muted);direction:rtl;text-align:right;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
            ${escapeHtml((form.short_description || form.description || 'توضیح کوتاه محصول برای نمایش در موتور جستجو...').replace(/<[^>]+>/g, ''))}
          </div>
        </div>
      </div>
    `;
  };

  const renderVariableSection = () => {
    if (form.type !== 'variable') return '';

    return `
      <div class="akap-card" style="padding:18px 20px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:14.5px;font-weight:700;">ویژگی‌ها و ماتریس متغیرها</h3>
            <p style="margin:2px 0 0;font-size:12px;color:var(--akap-text-subtle);">ویژگی‌های سراسری یا سفارشی را انتخاب کرده و تمام ترکیبات را خودکار بسازید.</p>
          </div>
          <button type="button" id="akap-add-custom-attr" class="akap-btn akap-btn-ghost" style="font-size:12px;padding:6px 12px;">+ افزودن ویژگی سفارشی</button>
        </div>

        ${
          globalAttributes.length > 0
            ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:14px;padding:10px;border-radius:8px;background:var(--akap-surface-muted);">
                <span style="font-size:12px;font-weight:600;">ویژگی‌های سراسری:</span>
                ${globalAttributes
                  .map(
                    (ga) => `
                  <button type="button" data-attach-global-attr="${ga.slug}" class="akap-btn akap-btn-ghost" style="padding:5px 10px;font-size:11.5px;">
                    + ${escapeHtml(ga.name)}
                  </button>
                `
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div id="akap-attr-rows" style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;">
          ${
            form.attributes.length === 0
              ? `<div style="font-size:12.5px;color:var(--akap-text-subtle);padding:10px 0;">هنوز ویژگی‌ای به این محصول اضافه نشده است.</div>`
              : form.attributes
                  .map(
                    (attr, idx) => `
                <div style="padding:12px;border:1px solid var(--akap-border);border-radius:10px;display:grid;gap:8px;">
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
                    <input type="text" data-attr-name="${idx}" value="${escapeHtml(attr.name)}" placeholder="نام ویژگی (مثلاً pa_color یا جنس)" class="akap-input" style="max-width:240px;font-weight:600;" />
                    <div style="display:flex;align-items:center;gap:12px;font-size:12px;">
                      <label style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" data-attr-var="${idx}" ${attr.variation ? 'checked' : ''} /> استفاده در متغیرها</label>
                      <button type="button" data-remove-attr="${idx}" class="akap-btn akap-btn-danger" style="padding:4px 9px;font-size:11.5px;">حذف</button>
                    </div>
                  </div>
                  <input type="text" data-attr-options="${idx}" value="${escapeHtml((attr.options || []).join(' | '))}" placeholder="مقادیر را با | جدا کنید (مثلاً: مشکی | سرمه‌ای | سفید)" class="akap-input" />
                </div>
              `
                  )
                  .join('')
          }
        </div>

        <div style="padding:12px;border:1px dashed var(--akap-border);border-radius:10px;margin-bottom:16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;align-items:end;">
          <div>
            <label style="display:block;font-size:11.5px;margin-bottom:4px;">قیمت پیش‌فرض متغیرها</label>
            <input type="text" id="akap-gen-reg" class="akap-input akap-ltr" value="${escapeHtml(form.regular_price)}" placeholder="مثلاً 8200000" />
          </div>
          <div>
            <label style="display:block;font-size:11.5px;margin-bottom:4px;">قیمت خرید پیش‌فرض</label>
            <input type="text" id="akap-gen-cost" class="akap-input akap-ltr" value="${escapeHtml(form._aka_cost_price)}" placeholder="مثلاً 5600000" />
          </div>
          <div>
            <label style="display:block;font-size:11.5px;margin-bottom:4px;">موجودی پیش‌فرض</label>
            <input type="number" id="akap-gen-stock" class="akap-input akap-ltr" value="7" />
          </div>
          <button type="button" id="akap-generate-vars-btn" class="akap-btn akap-btn-indigo akap-touch-target">
            ساخت خودکار متغیرها
          </button>
        </div>

        ${
          form.variations.length > 0
            ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px;padding:10px;background:var(--akap-surface-muted);border-radius:8px;font-size:12px;">
                <span style="font-weight:700;">اعمال به همه متغیرها:</span>
                <input type="text" id="akap-apply-all-reg" class="akap-input akap-ltr" placeholder="قیمت اصلی" style="width:110px;padding:6px 8px;" />
                <input type="text" id="akap-apply-all-cost" class="akap-input akap-ltr" placeholder="قیمت خرید" style="width:110px;padding:6px 8px;" />
                <input type="number" id="akap-apply-all-stock" class="akap-input akap-ltr" placeholder="موجودی" style="width:80px;padding:6px 8px;" />
                <button type="button" id="akap-apply-all-btn" class="akap-btn akap-btn-primary" style="padding:6px 12px;font-size:11.5px;">اعمال به همه</button>
              </div>
              <div class="akap-desktop-only" style="overflow-x:auto;">
                <table style="width:100%;border-collapse:collapse;font-size:12px;min-width:740px;">
                  <thead>
                    <tr style="background:var(--akap-surface-muted);text-align:right;">
                      <th style="padding:8px 10px;">ترکیب ویژگی</th>
                      <th style="padding:8px;">SKU</th>
                      <th style="padding:8px;">قیمت اصلی</th>
                      <th style="padding:8px;">فروش ویژه</th>
                      <th style="padding:8px;">قیمت خرید</th>
                      <th style="padding:8px;">موجودی</th>
                      <th style="padding:8px;">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody class="akap-tabular">
                    ${form.variations
                      .map(
                        (v, vIdx) => `
                      <tr style="border-top:1px solid var(--akap-border);">
                        <td style="padding:8px 10px;font-weight:600;">
                          ${escapeHtml(
                            Object.entries(v.attributes || {})
                              .map(([k, val]) => `${k}: ${val}`)
                              .join(' · ')
                          )}
                        </td>
                        <td style="padding:6px;"><input type="text" data-var-field="sku" data-vidx="${vIdx}" value="${escapeHtml(v.sku || '')}" class="akap-input akap-ltr" style="width:120px;padding:5px 7px;" /></td>
                        <td style="padding:6px;"><input type="text" data-var-field="regular_price" data-vidx="${vIdx}" value="${escapeHtml(v.regular_price || '')}" class="akap-input akap-ltr" style="width:100px;padding:5px 7px;" /></td>
                        <td style="padding:6px;"><input type="text" data-var-field="sale_price" data-vidx="${vIdx}" value="${escapeHtml(v.sale_price || '')}" class="akap-input akap-ltr" style="width:100px;padding:5px 7px;" /></td>
                        <td style="padding:6px;"><input type="text" data-var-field="_aka_cost_price" data-vidx="${vIdx}" value="${escapeHtml(v._aka_cost_price || '')}" class="akap-input akap-ltr" style="width:100px;padding:5px 7px;" /></td>
                        <td style="padding:6px;"><input type="number" data-var-field="stock_quantity" data-vidx="${vIdx}" value="${v.stock_quantity ?? ''}" class="akap-input akap-ltr" style="width:72px;padding:5px 7px;text-align:center;" /></td>
                        <td style="padding:6px;">
                          <select data-var-field="status" data-vidx="${vIdx}" class="akap-select" style="width:100px;padding:5px 7px;">
                            <option value="publish" ${v.status === 'publish' ? 'selected' : ''}>فعال</option>
                            <option value="private" ${v.status === 'private' ? 'selected' : ''}>غیرفعال</option>
                          </select>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="akap-mobile-cards">
                ${form.variations
                  .map(
                    (v, vIdx) => `
                  <div style="padding:12px;border:1px solid var(--akap-border);border-radius:10px;display:grid;gap:8px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <strong style="font-size:12.5px;">${escapeHtml(
                        Object.entries(v.attributes || {})
                          .map(([k, val]) => `${k}: ${val}`)
                          .join(' · ')
                      )}</strong>
                      <select data-var-field="status" data-vidx="${vIdx}" class="akap-select" style="width:96px;padding:5px 7px;font-size:11.5px;">
                        <option value="publish" ${v.status === 'publish' ? 'selected' : ''}>فعال</option>
                        <option value="private" ${v.status === 'private' ? 'selected' : ''}>غیرفعال</option>
                      </select>
                    </div>
                    <div class="akap-tabular" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                      <div>
                        <label style="display:block;font-size:11px;color:var(--akap-text-subtle);">قیمت اصلی</label>
                        <input type="text" data-var-field="regular_price" data-vidx="${vIdx}" value="${escapeHtml(v.regular_price || '')}" class="akap-input akap-ltr" />
                      </div>
                      <div>
                        <label style="display:block;font-size:11px;color:var(--akap-text-subtle);">فروش ویژه</label>
                        <input type="text" data-var-field="sale_price" data-vidx="${vIdx}" value="${escapeHtml(v.sale_price || '')}" class="akap-input akap-ltr" />
                      </div>
                      <div>
                        <label style="display:block;font-size:11px;color:var(--akap-text-subtle);">قیمت خرید</label>
                        <input type="text" data-var-field="_aka_cost_price" data-vidx="${vIdx}" value="${escapeHtml(v._aka_cost_price || '')}" class="akap-input akap-ltr" />
                      </div>
                      <div>
                        <label style="display:block;font-size:11px;color:var(--akap-text-subtle);">موجودی</label>
                        <input type="number" data-var-field="stock_quantity" data-vidx="${vIdx}" value="${v.stock_quantity ?? ''}" class="akap-input akap-ltr" />
                      </div>
                    </div>
                    <input type="text" data-var-field="sku" data-vidx="${vIdx}" value="${escapeHtml(v.sku || '')}" placeholder="SKU" class="akap-input akap-ltr" />
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div style="font-size:12px;color:var(--akap-text-subtle);">پس از ذخیره محصول و افزودن ویژگی‌ها، روی «ساخت خودکار متغیرها» کلیک کنید.</div>`
        }
      </div>
    `;
  };

  const renderConditionalTypeFields = () => {
    const isAdv = editorMode === 'advanced';
    const hasEssentialTypeFields = form.type === 'external' || form.type === 'grouped';
    if (!isAdv && !hasEssentialTypeFields) {
      return `
        <div class="akap-card" style="padding:14px 18px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
          <span style="font-size:12.5px;color:var(--akap-text-muted);">فیلدهای تخصصی (اسلاگ، زمان‌بندی حراج، ابعاد پستی، فایل دانلودی، محصولات مرتبط) در حالت ساده مخفی هستند.</span>
          <button type="button" id="akap-pe-expand-adv" class="akap-btn akap-btn-ghost" style="font-size:12px;">نمایش فیلدهای پیشرفته</button>
        </div>
      `;
    }

    return `
      <div class="akap-card" style="padding:18px 20px;display:grid;gap:14px;">
        <h3 style="margin:0;font-size:14.5px;font-weight:700;">
          ${isAdv ? 'فیلدهای تخصصی، فایل‌های دانلودی و محصولات مرتبط' : 'تنظیمات نوع محصول'}
        </h3>

        ${
          form.type === 'external'
            ? `<div class="akap-equal-2col" style="gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">لینک محصول خارجی (external_url)</label>
                  <input type="url" id="akap-pe-exturl" class="akap-input akap-ltr" value="${escapeHtml(form.external_url)}" placeholder="https://partner.ir/product" />
                </div>
                <div>
                  <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">متن دکمه خرید (button_text)</label>
                  <input type="text" id="akap-pe-btntext" class="akap-input" value="${escapeHtml(form.button_text)}" placeholder="خرید از سایت مرجع" />
                </div>
              </div>`
            : ''
        }

        ${
          form.type === 'grouped'
            ? `<div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">شناسه‌های محصولات زیرمجموعه (با کاما جدا کنید)</label>
                <input type="text" id="akap-pe-grouped" class="akap-input akap-ltr" value="${escapeHtml(form.grouped_products.join(', '))}" placeholder="101, 103, 104" />
              </div>`
            : ''
        }

        ${
          isAdv
            ? `<div style="display:flex;flex-wrap:wrap;gap:16px;font-size:12.5px;">
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="akap-pe-virtual" ${form.virtual ? 'checked' : ''} /> محصول مجازی (بدون نیاز به ارسال فیزیکی)
                </label>
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="akap-pe-downloadable" ${form.downloadable ? 'checked' : ''} /> محصول دانلودی
                </label>
              </div>

              ${
                form.downloadable
                  ? `<div style="padding:12px;border:1px solid var(--akap-border);border-radius:10px;display:grid;gap:8px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;">
                        <strong style="font-size:12.5px;">فایل‌های دانلودی</strong>
                        <button type="button" id="akap-add-download" class="akap-btn akap-btn-ghost" style="padding:5px 10px;font-size:11.5px;">+ افزودن فایل</button>
                      </div>
                      ${form.downloads
                        .map(
                          (dl, i) => `
                        <div style="display:grid;grid-template-columns:1fr 1.5fr auto;gap:8px;">
                          <input type="text" data-dl-name="${i}" value="${escapeHtml(dl.name)}" placeholder="نام فایل" class="akap-input" />
                          <input type="url" data-dl-file="${i}" value="${escapeHtml(dl.file)}" placeholder="https://..." class="akap-input akap-ltr" />
                          <button type="button" data-dl-del="${i}" class="akap-btn akap-btn-danger" style="padding:5px 10px;">×</button>
                        </div>
                      `
                        )
                        .join('')}
                    </div>`
                  : ''
              }

              <div class="akap-equal-2col" style="gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">محصولات تشویقی / Upsell IDs</label>
                  <input type="text" id="akap-pe-upsells" class="akap-input akap-ltr" value="${escapeHtml(form.upsell_ids.join(', '))}" placeholder="101, 102" />
                </div>
                <div>
                  <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">محصولات مکمل / Cross-Sell IDs</label>
                  <input type="text" id="akap-pe-crosssells" class="akap-input akap-ltr" value="${escapeHtml(form.cross_sell_ids.join(', '))}" placeholder="104, 105" />
                </div>
              </div>

              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">یادداشت پس از خرید (Purchase Note)</label>
                <textarea id="akap-pe-pnote" rows="2" class="akap-textarea" placeholder="پیام نمایش داده‌شده به خریدار پس از تکمیل سفارش...">${escapeHtml(form.purchase_note)}</textarea>
              </div>`
            : ''
        }
      </div>
    `;
  };

  const renderForm = () => {
    const featuredThumb = form.image_url || (form.image_id ? makeMediaSvgDataUrl(form.image_id) : '');
    const isAdv = editorMode === 'advanced';

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" id="akap-pe-back-btn" class="akap-btn akap-btn-ghost" style="padding:6px 12px;">← بازگشت</button>
          <h2 style="margin:0;font-size:17px;font-weight:800;">
            ${form.id ? `ویرایش محصول #${toPersianDigits(form.id)}` : 'افزودن محصول جدید'}
          </h2>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <div style="display:inline-flex;border:1px solid var(--akap-border);border-radius:8px;padding:2px;background:var(--akap-surface);">
            <button type="button" data-pe-mode="simple" class="akap-btn ${!isAdv ? 'akap-btn-primary' : 'akap-btn-ghost'}" style="padding:5px 11px;font-size:12px;border:none;">حالت سریع (ساده)</button>
            <button type="button" data-pe-mode="advanced" class="akap-btn ${isAdv ? 'akap-btn-indigo' : 'akap-btn-ghost'}" style="padding:5px 11px;font-size:12px;border:none;">حالت پیشرفته</button>
          </div>
          <span class="akap-hide-xs" style="font-size:12px;color:var(--akap-text-subtle);">کلید میانبر: <kbd class="akap-ltr">Ctrl + S</kbd></span>
        </div>
      </div>

      <div class="akap-editor-layout">
        <!-- Main Column -->
        <div style="display:flex;flex-direction:column;gap:16px;min-width:0;">
          <!-- Title & Descriptions -->
          <div class="akap-card" style="padding:18px 20px;display:grid;gap:14px;">
            <div>
              <label style="display:block;font-size:12.5px;font-weight:700;margin-bottom:6px;">نام محصول *</label>
              <input type="text" id="akap-pe-name" class="akap-input" value="${escapeHtml(form.name)}" placeholder="مثلاً هدفون بی‌سیم سونی WH-1000XM5" style="font-size:14.5px;font-weight:600;" />
            </div>
            ${
              isAdv
                ? `<div>
                    <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">نامک (Slug)</label>
                    <input type="text" id="akap-pe-slug" class="akap-input akap-ltr" value="${escapeHtml(form.slug)}" placeholder="sony-wh-1000xm5" />
                  </div>`
                : ''
            }
            <div>
              <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">توضیح کوتاه</label>
              <textarea id="akap-pe-short" rows="2" class="akap-textarea" placeholder="خلاصه ویژگی‌های کلیدی محصول...">${escapeHtml(form.short_description)}</textarea>
            </div>
            <div>
              <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">توضیحات کامل</label>
              <textarea id="akap-pe-desc" rows="${isAdv ? 5 : 3}" class="akap-textarea" placeholder="نقد و بررسی و مشخصات فنی محصول...">${escapeHtml(form.description)}</textarea>
            </div>
          </div>

          <!-- Media Gallery -->
          <div class="akap-card" style="padding:18px 20px;">
            <h3 style="margin:0 0 12px;font-size:14.5px;font-weight:700;">تصویر شاخص و گالری محصول</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:16px;align-items:start;">
              <div>
                <div style="border:1px dashed var(--akap-border);border-radius:10px;padding:10px;text-align:center;background:var(--akap-surface-muted);">
                  ${
                    featuredThumb
                      ? `<img src="${escapeHtml(featuredThumb)}" alt="" style="width:100%;height:128px;object-fit:cover;border-radius:8px;margin-bottom:8px;" />`
                      : `<div style="height:128px;display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--akap-text-subtle);">بدون تصویر شاخص</div>`
                  }
                  <div style="display:flex;gap:6px;justify-content:center;">
                    <button type="button" id="akap-pick-main-img" class="akap-btn akap-btn-ghost" style="padding:6px 10px;font-size:11.5px;">انتخاب تصویر</button>
                    ${
                      form.image_id
                        ? `<button type="button" id="akap-clear-main-img" class="akap-btn akap-btn-danger" style="padding:6px 9px;font-size:11.5px;">حذف</button>`
                        : ''
                    }
                  </div>
                </div>
              </div>

              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
                  <span style="font-size:12.5px;font-weight:600;">تصاویر گالری (${toPersianDigits(form.gallery_ids.length)})</span>
                  <button type="button" id="akap-pick-gallery" class="akap-btn akap-btn-ghost" style="padding:6px 10px;font-size:11.5px;">+ افزودن به گالری</button>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  ${
                    form.gallery_ids.length === 0
                      ? `<span style="font-size:12px;color:var(--akap-text-subtle);">تصویری در گالری انتخاب نشده است.</span>`
                      : form.gallery_ids
                          .map(
                            (gid) => `
                        <div style="position:relative;width:68px;height:68px;">
                          <img src="${makeMediaSvgDataUrl(gid)}" alt="" style="width:68px;height:68px;border-radius:8px;object-fit:cover;border:1px solid var(--akap-border);" />
                          <button type="button" data-remove-gal="${gid}" style="position:absolute;top:-6px;left:-6px;width:22px;height:22px;border-radius:50%;border:none;background:#dc2626;color:#fff;font-size:12px;cursor:pointer;">×</button>
                        </div>
                      `
                          )
                          .join('')
                  }
                </div>
              </div>
            </div>
          </div>

          <!-- Pricing & Live Profit Box -->
          <div class="akap-card" style="padding:18px 20px;display:grid;gap:14px;">
            <h3 style="margin:0;font-size:14.5px;font-weight:700;">قیمت‌گذاری و محاسبه آنی سود خالص</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;">
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">قیمت اصلی (تومان/ریال)</label>
                <input type="text" id="akap-pe-reg" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(form.regular_price)}" placeholder="16800000" />
              </div>
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">قیمت فروش ویژه</label>
                <input type="text" id="akap-pe-sale" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(form.sale_price)}" placeholder="15900000" />
              </div>
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">قیمت خرید (_aka_cost_price)</label>
                <input type="text" id="akap-pe-cost" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(form._aka_cost_price)}" placeholder="12400000" />
              </div>
            </div>

            ${
              isAdv
                ? `<div class="akap-equal-2col" style="gap:12px;">
                    <div>
                      <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">شروع فروش ویژه (شمسی)</label>
                      <input type="text" id="akap-pe-salefrom" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(isoToJalali(form.sale_dates.from))}" placeholder="1405/09/10" />
                    </div>
                    <div>
                      <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">پایان فروش ویژه (شمسی)</label>
                      <input type="text" id="akap-pe-saleto" class="akap-input akap-ltr akap-tabular" value="${escapeHtml(isoToJalali(form.sale_dates.to))}" placeholder="1405/10/09" />
                    </div>
                  </div>`
                : ''
            }

            <div id="akap-pe-profit-box">${renderProfitReadout()}</div>
          </div>

          ${renderVariableSection()}
          ${renderConditionalTypeFields()}
        </div>

        <!-- Sidebar Column -->
        <div style="display:flex;flex-direction:column;gap:16px;">
          <!-- Action Card -->
          <div class="akap-card" style="padding:16px;display:grid;gap:12px;">
            <div class="akap-equal-2col" style="gap:8px;">
              <div>
                <label style="display:block;font-size:11.5px;font-weight:600;margin-bottom:4px;">وضعیت انتشار</label>
                <select id="akap-pe-status" class="akap-select">
                  <option value="publish" ${form.status === 'publish' ? 'selected' : ''}>منتشرشده</option>
                  <option value="draft" ${form.status === 'draft' ? 'selected' : ''}>پیش‌نویس</option>
                  <option value="pending" ${form.status === 'pending' ? 'selected' : ''}>در انتظار بازبینی</option>
                  <option value="private" ${form.status === 'private' ? 'selected' : ''}>خصوصی</option>
                </select>
              </div>
              <div>
                <label style="display:block;font-size:11.5px;font-weight:600;margin-bottom:4px;">نوع محصول</label>
                <select id="akap-pe-type" class="akap-select">
                  <option value="simple" ${form.type === 'simple' ? 'selected' : ''}>ساده (Simple)</option>
                  <option value="variable" ${form.type === 'variable' ? 'selected' : ''}>متغیر (Variable)</option>
                  <option value="grouped" ${form.type === 'grouped' ? 'selected' : ''}>گروهی (Grouped)</option>
                  <option value="external" ${form.type === 'external' ? 'selected' : ''}>خارجی (External)</option>
                </select>
              </div>
            </div>

            <button type="button" id="akap-pe-save" class="akap-btn akap-btn-primary akap-touch-target" style="width:100%;">
              ${saving ? 'در حال ذخیره‌سازی...' : 'ذخیره محصول'}
            </button>
            <button type="button" id="akap-pe-save-next" class="akap-btn akap-btn-ghost akap-touch-target" style="width:100%;">
              ذخیره و ثبت محصول بعدی
            </button>
          </div>

          <!-- Categories + Inline Quick Creator -->
          <div class="akap-card" style="padding:16px;">
            <h3 style="margin:0 0 10px;font-size:13.5px;font-weight:700;">دسته‌بندی‌ها</h3>
            <div style="max-height:170px;overflow-y:auto;display:grid;gap:6px;margin-bottom:10px;">
              ${categories
                .map(
                  (cat) => `
                <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                  <input type="checkbox" data-cat-check="${cat.id}" ${form.categories.includes(cat.id) ? 'checked' : ''} />
                  <span>${escapeHtml(cat.name)}</span>
                </label>
              `
                )
                .join('')}
            </div>
            <div style="display:flex;gap:6px;padding-top:8px;border-top:1px solid var(--akap-border);">
              <input type="text" id="akap-quick-cat-name" class="akap-input" placeholder="نام دسته جدید..." style="font-size:12px;" />
              <button type="button" id="akap-quick-cat-add" class="akap-btn akap-btn-ghost" style="padding:6px 10px;font-size:12px;">افزودن</button>
            </div>
          </div>

          <!-- Tags -->
          <div class="akap-card" style="padding:16px;">
            <h3 style="margin:0 0 10px;font-size:13.5px;font-weight:700;">برچسب‌ها (Tags)</h3>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${tags
                .map((t) => {
                  const active = form.tags.includes(t.id);
                  return `
                    <button type="button" data-tag-toggle="${t.id}" class="akap-btn ${active ? 'akap-btn-indigo' : 'akap-btn-ghost'}" style="padding:5px 10px;font-size:11.5px;">
                      ${escapeHtml(t.name)}
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>

          <!-- Inventory & Shipping -->
          <div class="akap-card" style="padding:16px;display:grid;gap:10px;">
            <h3 style="margin:0;font-size:13.5px;font-weight:700;">انبارداری و کد کالا</h3>
            <div>
              <label style="display:block;font-size:11.5px;font-weight:600;margin-bottom:4px;">شناسه کالا (SKU)</label>
              <input type="text" id="akap-pe-sku" class="akap-input akap-ltr" value="${escapeHtml(form.sku)}" />
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
              <input type="checkbox" id="akap-pe-manage-stock" ${form.manage_stock ? 'checked' : ''} /> مدیریت موجودی انبار
            </label>
            <div class="akap-equal-2col" style="gap:8px;">
              <div>
                <label style="display:block;font-size:11.5px;margin-bottom:4px;">تعداد موجودی</label>
                <input type="number" id="akap-pe-stock" class="akap-input akap-ltr" value="${form.stock_quantity ?? ''}" />
              </div>
              <div>
                <label style="display:block;font-size:11.5px;margin-bottom:4px;">وضعیت انبار</label>
                <select id="akap-pe-stock-status" class="akap-select">
                  <option value="instock" ${form.stock_status === 'instock' ? 'selected' : ''}>موجود</option>
                  <option value="outofstock" ${form.stock_status === 'outofstock' ? 'selected' : ''}>ناموجود</option>
                  <option value="onbackorder" ${form.stock_status === 'onbackorder' ? 'selected' : ''}>پیش‌خرید</option>
                </select>
              </div>
            </div>
            ${
              isAdv
                ? `<div>
                    <label style="display:block;font-size:11.5px;margin-bottom:4px;">پیش‌فروش (Backorders)</label>
                    <select id="akap-pe-backorders" class="akap-select">
                      <option value="no" ${form.backorders === 'no' ? 'selected' : ''}>مجاز نیست</option>
                      <option value="notify" ${form.backorders === 'notify' ? 'selected' : ''}>مجاز با اطلاع مشتری</option>
                      <option value="yes" ${form.backorders === 'yes' ? 'selected' : ''}>مجاز</option>
                    </select>
                  </div>
                  <div class="akap-equal-2col" style="gap:8px;">
                    <div>
                      <label style="display:block;font-size:11.5px;margin-bottom:4px;">وزن (kg)</label>
                      <input type="text" id="akap-pe-weight" class="akap-input akap-ltr" value="${escapeHtml(form.weight)}" />
                    </div>
                    <div>
                      <label style="display:block;font-size:11.5px;margin-bottom:4px;">کلاس حمل (ID)</label>
                      <input type="number" id="akap-pe-shipclass" class="akap-input akap-ltr" value="${form.shipping_class_id || 0}" />
                    </div>
                  </div>
                  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
                    <input type="text" id="akap-pe-len" class="akap-input akap-ltr" value="${escapeHtml(form.dimensions.length)}" placeholder="طول" />
                    <input type="text" id="akap-pe-wid" class="akap-input akap-ltr" value="${escapeHtml(form.dimensions.width)}" placeholder="عرض" />
                    <input type="text" id="akap-pe-hei" class="akap-input akap-ltr" value="${escapeHtml(form.dimensions.height)}" placeholder="ارتفاع" />
                  </div>`
                : ''
            }
          </div>

          <div id="akap-pe-preview-slot">${renderLivePreviewCard()}</div>
        </div>
      </div>
    `;

    bindFormEvents();
  };

  const syncDomToForm = () => {
    const nameEl = container.querySelector('#akap-pe-name');
    if (nameEl) form.name = nameEl.value;
    const slugEl = container.querySelector('#akap-pe-slug');
    if (slugEl) form.slug = slugEl.value;
    const shortEl = container.querySelector('#akap-pe-short');
    if (shortEl) form.short_description = shortEl.value;
    const descEl = container.querySelector('#akap-pe-desc');
    if (descEl) form.description = descEl.value;
    const regEl = container.querySelector('#akap-pe-reg');
    if (regEl) form.regular_price = toEnglishDigits(regEl.value);
    const saleEl = container.querySelector('#akap-pe-sale');
    if (saleEl) form.sale_price = toEnglishDigits(saleEl.value);
    const costEl = container.querySelector('#akap-pe-cost');
    if (costEl) form._aka_cost_price = toEnglishDigits(costEl.value);

    const jFromEl = container.querySelector('#akap-pe-salefrom');
    const jToEl = container.querySelector('#akap-pe-saleto');
    if (jFromEl || jToEl) {
      form.sale_dates = {
        from: jFromEl ? jalaliToIso(jFromEl.value) : form.sale_dates.from,
        to: jToEl ? jalaliToIso(jToEl.value) : form.sale_dates.to,
      };
    }

    const statusEl = container.querySelector('#akap-pe-status');
    if (statusEl) form.status = statusEl.value;
    const typeEl = container.querySelector('#akap-pe-type');
    if (typeEl) form.type = typeEl.value;
    const skuEl = container.querySelector('#akap-pe-sku');
    if (skuEl) form.sku = skuEl.value;
    const manageStockEl = container.querySelector('#akap-pe-manage-stock');
    if (manageStockEl) form.manage_stock = Boolean(manageStockEl.checked);
    const stockEl = container.querySelector('#akap-pe-stock');
    if (stockEl) {
      form.stock_quantity = stockEl.value === '' ? null : Number(toEnglishDigits(stockEl.value));
    }
    const stockStatusEl = container.querySelector('#akap-pe-stock-status');
    if (stockStatusEl) form.stock_status = stockStatusEl.value;

    const backordersEl = container.querySelector('#akap-pe-backorders');
    if (backordersEl) form.backorders = backordersEl.value;
    const weightEl = container.querySelector('#akap-pe-weight');
    if (weightEl) form.weight = toEnglishDigits(weightEl.value);
    const shipClassEl = container.querySelector('#akap-pe-shipclass');
    if (shipClassEl) form.shipping_class_id = Number(shipClassEl.value || 0);

    const lenEl = container.querySelector('#akap-pe-len');
    const widEl = container.querySelector('#akap-pe-wid');
    const heiEl = container.querySelector('#akap-pe-hei');
    if (lenEl || widEl || heiEl) {
      form.dimensions = {
        length: lenEl ? toEnglishDigits(lenEl.value) : form.dimensions.length,
        width: widEl ? toEnglishDigits(widEl.value) : form.dimensions.width,
        height: heiEl ? toEnglishDigits(heiEl.value) : form.dimensions.height,
      };
    }

    const virtualEl = container.querySelector('#akap-pe-virtual');
    if (virtualEl) form.virtual = Boolean(virtualEl.checked);
    const dlEl = container.querySelector('#akap-pe-downloadable');
    if (dlEl) form.downloadable = Boolean(dlEl.checked);
    const pnoteEl = container.querySelector('#akap-pe-pnote');
    if (pnoteEl) form.purchase_note = pnoteEl.value;

    const extUrlEl = container.querySelector('#akap-pe-exturl');
    if (extUrlEl) form.external_url = extUrlEl.value;
    const btnTextEl = container.querySelector('#akap-pe-btntext');
    if (btnTextEl) form.button_text = btnTextEl.value;
    const groupedEl = container.querySelector('#akap-pe-grouped');
    if (groupedEl) {
      form.grouped_products = groupedEl.value
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n > 0);
    }

    const upsellsEl = container.querySelector('#akap-pe-upsells');
    if (upsellsEl) {
      form.upsell_ids = upsellsEl.value.split(',').map((s) => Number(s.trim())).filter((n) => n > 0);
    }
    const crossEl = container.querySelector('#akap-pe-crosssells');
    if (crossEl) {
      form.cross_sell_ids = crossEl.value.split(',').map((s) => Number(s.trim())).filter((n) => n > 0);
    }
  };

  const refreshLiveBoxes = () => {
    syncDomToForm();
    const profitSlot = container.querySelector('#akap-pe-profit-box');
    if (profitSlot) profitSlot.innerHTML = renderProfitReadout();
    const previewSlot = container.querySelector('#akap-pe-preview-slot');
    if (previewSlot) previewSlot.innerHTML = renderLivePreviewCard();
  };

  const saveProduct = async (resetAfter = false) => {
    syncDomToForm();
    if (!form.name.trim()) {
      showToast('وارد کردن نام محصول الزامی است.', 'warning');
      return;
    }

    saving = true;
    const saveBtn = container.querySelector('#akap-pe-save');
    if (saveBtn) saveBtn.disabled = true;

    const payload = {
      name: form.name,
      slug: form.slug,
      status: form.status,
      type: form.type,
      description: form.description,
      short_description: form.short_description,
      regular_price: form.regular_price,
      sale_price: form.sale_price,
      sale_dates: form.sale_dates,
      _aka_cost_price: form._aka_cost_price,
      sku: form.sku,
      manage_stock: form.manage_stock,
      stock_quantity: form.stock_quantity,
      stock_status: form.stock_status,
      backorders: form.backorders,
      weight: form.weight,
      dimensions: form.dimensions,
      shipping_class_id: form.shipping_class_id,
      categories: form.categories,
      tags: form.tags,
      image_id: form.image_id,
      gallery_ids: form.gallery_ids,
      upsell_ids: form.upsell_ids,
      cross_sell_ids: form.cross_sell_ids,
      virtual: form.virtual,
      downloadable: form.downloadable,
      downloads: form.downloads,
      purchase_note: form.purchase_note,
      grouped_products: form.grouped_products,
      external_url: form.external_url,
      button_text: form.button_text,
      attributes: form.attributes,
      variations: form.variations,
    };

    try {
      const res = form.id
        ? await api.put(`products/${form.id}`, payload)
        : await api.post('products', payload);

      showToast(
        form.id ? 'تغییرات محصول با موفقیت ذخیره شد.' : 'محصول جدید با موفقیت ثبت شد.',
        'success'
      );

      if (resetAfter) {
        form = createEmptyProduct();
        navigate('product-editor', { id: null });
      } else {
        form.id = res.data.id;
        setState({ editingProductId: res.data.id });
        renderForm();
      }
    } finally {
      saving = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  };

  const bindFormEvents = () => {
    container.querySelector('#akap-pe-back-btn')?.addEventListener('click', () => navigate('products'));

    container.querySelectorAll('[data-pe-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-pe-mode');
        if (nextMode === editorMode) return;
        syncDomToForm();
        editorMode = nextMode;
        renderForm();
      });
    });

    container.querySelector('#akap-pe-expand-adv')?.addEventListener('click', () => {
      syncDomToForm();
      editorMode = 'advanced';
      renderForm();
    });

    ['#akap-pe-name', '#akap-pe-slug', '#akap-pe-short', '#akap-pe-reg', '#akap-pe-sale', '#akap-pe-cost', '#akap-pe-stock-status'].forEach(
      (sel) => {
        container.querySelector(sel)?.addEventListener('input', refreshLiveBoxes);
      }
    );

    const jFromEl = container.querySelector('#akap-pe-salefrom');
    const jToEl = container.querySelector('#akap-pe-saleto');
    if (jFromEl) attachJalaliPicker(jFromEl);
    if (jToEl) attachJalaliPicker(jToEl);

    container.querySelector('#akap-pe-type')?.addEventListener('change', () => {
      syncDomToForm();
      renderForm();
    });

    container.querySelector('#akap-pe-downloadable')?.addEventListener('change', () => {
      syncDomToForm();
      renderForm();
    });

    // Media Pickers
    container.querySelector('#akap-pick-main-img')?.addEventListener('click', () => {
      openMediaPicker({
        title: 'انتخاب تصویر شاخص محصول',
        multiple: false,
        onSelect: (picked) => {
          if (picked[0]) {
            syncDomToForm();
            form.image_id = picked[0].id;
            form.image_url = picked[0].url;
            renderForm();
          }
        },
      });
    });

    container.querySelector('#akap-clear-main-img')?.addEventListener('click', () => {
      syncDomToForm();
      form.image_id = 0;
      form.image_url = '';
      renderForm();
    });

    container.querySelector('#akap-pick-gallery')?.addEventListener('click', () => {
      openMediaPicker({
        title: 'افزودن تصاویر به گالری محصول',
        multiple: true,
        onSelect: (picked) => {
          syncDomToForm();
          const merged = new Set([...form.gallery_ids, ...picked.map((x) => x.id)]);
          form.gallery_ids = Array.from(merged);
          renderForm();
        },
      });
    });

    container.querySelectorAll('[data-remove-gal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDomToForm();
        const gid = Number(btn.getAttribute('data-remove-gal'));
        form.gallery_ids = form.gallery_ids.filter((id) => id !== gid);
        renderForm();
      });
    });

    // Categories & Tags
    container.querySelectorAll('[data-cat-check]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const cid = Number(cb.getAttribute('data-cat-check'));
        if (cb.checked && !form.categories.includes(cid)) form.categories.push(cid);
        if (!cb.checked) form.categories = form.categories.filter((x) => x !== cid);
      });
    });

    container.querySelector('#akap-quick-cat-add')?.addEventListener('click', async () => {
      const nameInput = container.querySelector('#akap-quick-cat-name');
      const name = (nameInput?.value || '').trim();
      if (!name) return;
      const res = await api.post('taxonomies/categories', { name });
      categories.push(res.data);
      form.categories.push(res.data.id);
      setState({ taxonomies: { ...getState().taxonomies, categories } });
      showToast(`دسته‌بندی «${name}» ایجاد و انتخاب شد.`, 'success');
      syncDomToForm();
      renderForm();
    });

    container.querySelectorAll('[data-tag-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDomToForm();
        const tid = Number(btn.getAttribute('data-tag-toggle'));
        if (form.tags.includes(tid)) form.tags = form.tags.filter((x) => x !== tid);
        else form.tags.push(tid);
        renderForm();
      });
    });

    // Variable Attributes & Generator
    container.querySelectorAll('[data-attach-global-attr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDomToForm();
        const slug = btn.getAttribute('data-attach-global-attr');
        const found = globalAttributes.find((a) => a.slug === slug);
        if (!found) return;
        if (!form.attributes.some((a) => a.name === slug)) {
          form.attributes.push({
            name: found.slug,
            label: found.name,
            visible: true,
            variation: true,
            options: (found.terms || []).map((t) => t.slug || t.name),
          });
        }
        renderForm();
      });
    });

    container.querySelector('#akap-add-custom-attr')?.addEventListener('click', () => {
      syncDomToForm();
      form.attributes.push({
        name: 'رنگ‌بندی',
        visible: true,
        variation: true,
        options: ['مشکی', 'سفید'],
      });
      renderForm();
    });

    container.querySelectorAll('[data-attr-name]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-attr-name'));
        if (form.attributes[idx]) form.attributes[idx].name = inp.value;
      });
    });
    container.querySelectorAll('[data-attr-options]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-attr-options'));
        if (form.attributes[idx]) {
          form.attributes[idx].options = inp.value.split('|').map((s) => s.trim()).filter(Boolean);
        }
      });
    });
    container.querySelectorAll('[data-attr-var]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const idx = Number(cb.getAttribute('data-attr-var'));
        if (form.attributes[idx]) form.attributes[idx].variation = cb.checked;
      });
    });
    container.querySelectorAll('[data-remove-attr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDomToForm();
        const idx = Number(btn.getAttribute('data-remove-attr'));
        form.attributes.splice(idx, 1);
        renderForm();
      });
    });

    container.querySelector('#akap-generate-vars-btn')?.addEventListener('click', async () => {
      syncDomToForm();
      if (!form.id) {
        if (!form.name.trim()) {
          showToast('ابتدا نام محصول متغیر را وارد کنید.', 'warning');
          return;
        }
        const created = await api.post('products', {
          name: form.name,
          type: 'variable',
          status: form.status,
          attributes: form.attributes,
        });
        form.id = created.data.id;
      }

      const default_regular_price = toEnglishDigits(container.querySelector('#akap-gen-reg')?.value || '');
      const default_cost_price = toEnglishDigits(container.querySelector('#akap-gen-cost')?.value || '');
      const default_stock_quantity = Number(toEnglishDigits(container.querySelector('#akap-gen-stock')?.value || '5'));

      const res = await api.post(`products/${form.id}/generate-variations`, {
        attributes: form.attributes,
        default_regular_price,
        default_cost_price,
        default_stock_quantity,
      });

      form.variations = res.data?.variations || [];
      showToast(`${toPersianDigits(res.data?.created_count || 0)} متغیر جدید ساخته شد.`, 'success');
      renderForm();
    });

    container.querySelector('#akap-apply-all-btn')?.addEventListener('click', () => {
      const reg = toEnglishDigits(container.querySelector('#akap-apply-all-reg')?.value.trim() || '');
      const cost = toEnglishDigits(container.querySelector('#akap-apply-all-cost')?.value.trim() || '');
      const stock = toEnglishDigits(container.querySelector('#akap-apply-all-stock')?.value.trim() || '');

      form.variations = form.variations.map((v) => ({
        ...v,
        regular_price: reg !== '' ? reg : v.regular_price,
        _aka_cost_price: cost !== '' ? cost : v._aka_cost_price,
        stock_quantity: stock !== '' ? Number(stock) : v.stock_quantity,
      }));
      showToast('مقادیر روی تمام متغیرها اعمال شد. برای ثبت نهایی، محصول را ذخیره کنید.', 'info');
      renderForm();
    });

    container.querySelectorAll('[data-var-field]').forEach((el) => {
      const handler = () => {
        const idx = Number(el.getAttribute('data-vidx'));
        const field = el.getAttribute('data-var-field');
        if (!form.variations[idx]) return;
        form.variations[idx][field] =
          field === 'stock_quantity' ? (el.value === '' ? null : Number(toEnglishDigits(el.value))) : el.value;
        container.querySelectorAll(`[data-var-field="${field}"][data-vidx="${idx}"]`).forEach((peer) => {
          if (peer !== el) peer.value = el.value;
        });
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    });

    // Downloadable files repeater
    container.querySelector('#akap-add-download')?.addEventListener('click', () => {
      syncDomToForm();
      form.downloads.push({ id: `dl-${Date.now()}`, name: '', file: '' });
      renderForm();
    });
    container.querySelectorAll('[data-dl-name]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-dl-name'));
        if (form.downloads[idx]) form.downloads[idx].name = inp.value;
      });
    });
    container.querySelectorAll('[data-dl-file]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-dl-file'));
        if (form.downloads[idx]) form.downloads[idx].file = inp.value;
      });
    });
    container.querySelectorAll('[data-dl-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDomToForm();
        form.downloads.splice(Number(btn.getAttribute('data-dl-del')), 1);
        renderForm();
      });
    });

    // Save actions
    container.querySelector('#akap-pe-save')?.addEventListener('click', () => saveProduct(false));
    container.querySelector('#akap-pe-save-next')?.addEventListener('click', () => saveProduct(true));
  };

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      if (getState().route === 'product-editor') {
        e.preventDefault();
        saveProduct(false);
      } else {
        window.removeEventListener('keydown', onKeyDown);
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  await loadInitialData();
}
