/**
 * AKA Modern WooPanel — Reusable SaaS UI Primitives
 *
 * Includes:
 * - Toast notification stack
 * - Skeleton loaders
 * - Modal dialog & Confirmation popup
 * - Slide-over Drawer
 * - SVG Code128-style Barcode generator for Iranian postal shipping labels
 * - Hybrid WordPress `wp.media` + Simulated Gallery Modal picker
 */

import { escapeHtml, toPersianDigits } from '../core/utils.js';

function getRootContainer() {
  return document.getElementById('aka-woopanel-app') || document.body;
}

/* ==========================================================================
   Toast Notifications
   ========================================================================== */

function ensureToastStack() {
  const root = getRootContainer();
  let stack = root.querySelector('#akap-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'akap-toast-stack';
    stack.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 20px;
      z-index: 99999;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 360px;
      width: calc(100vw - 40px);
      pointer-events: none;
    `;
    root.appendChild(stack);
  }
  return stack;
}

/**
 * Display a dismissible toast alert.
 *
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'} [type='info']
 * @param {number} [durationMs=4200]
 */
export function showToast(message, type = 'info', durationMs = 4200) {
  const stack = ensureToastStack();
  const palette = {
    success: { bg: '#065f46', border: '#059669', label: 'انجام شد' },
    error: { bg: '#991b1b', border: '#dc2626', label: 'خطا' },
    warning: { bg: '#92400e', border: '#d97706', label: 'هشدار' },
    info: { bg: '#1e293b', border: '#4f46e5', label: 'اطلاع' },
  }[type] || { bg: '#1e293b', border: '#4f46e5', label: 'اطلاع' };

  const toast = document.createElement('div');
  toast.style.cssText = `
    pointer-events: auto;
    background: ${palette.bg};
    color: #ffffff;
    border-right: 4px solid ${palette.border};
    border-radius: 10px;
    padding: 12px 14px;
    box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    font-size: 13px;
    line-height: 1.5;
    transform: translateY(8px);
    opacity: 0;
    transition: transform 0.18s ease, opacity 0.18s ease;
  `;

  toast.innerHTML = `
    <div>
      <strong style="display:block;font-size:11px;opacity:0.85;margin-bottom:2px;">${escapeHtml(palette.label)}</strong>
      <span>${escapeHtml(message)}</span>
    </div>
    <button type="button" aria-label="بستن" style="background:transparent;border:none;color:#fff;opacity:0.8;cursor:pointer;font-size:16px;line-height:1;padding:0 2px;">×</button>
  `;

  const close = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    setTimeout(() => toast.remove(), 180);
  };

  toast.querySelector('button').addEventListener('click', close);
  stack.appendChild(toast);

  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
  });

  if (durationMs > 0) {
    setTimeout(close, durationMs);
  }
}

/* ==========================================================================
   Skeleton Loaders
   ========================================================================== */

export function renderSkeletonRows(rows = 5, cols = 6) {
  let trs = '';
  for (let r = 0; r < rows; r++) {
    let tds = '';
    for (let c = 0; c < cols; c++) {
      tds += `<td style="padding:12px 14px;"><div class="akap-skeleton" style="height:14px;width:${c === 0 ? '85%' : '65%'};"></div></td>`;
    }
    trs += `<tr style="border-bottom:1px solid var(--akap-border);">${tds}</tr>`;
  }
  return trs;
}

export function renderDashboardSkeleton() {
  const card = () => `
    <div class="akap-card" style="padding:18px;">
      <div class="akap-skeleton" style="height:12px;width:45%;margin-bottom:12px;"></div>
      <div class="akap-skeleton" style="height:24px;width:70%;margin-bottom:8px;"></div>
      <div class="akap-skeleton" style="height:11px;width:35%;"></div>
    </div>
  `;
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px;margin-bottom:20px;">
      ${card()}${card()}${card()}${card()}${card()}${card()}
    </div>
    <div class="akap-card" style="padding:20px;margin-bottom:20px;">
      <div class="akap-skeleton" style="height:16px;width:220px;margin-bottom:18px;"></div>
      <div class="akap-skeleton" style="height:240px;width:100%;"></div>
    </div>
  `;
}

/* ==========================================================================
   Modal Dialog & Confirmation Popup
   ========================================================================== */

let activeModalBackdrop = null;

export function closeModal() {
  if (activeModalBackdrop) {
    activeModalBackdrop.remove();
    activeModalBackdrop = null;
  }
}

/**
 * Open a modal dialog.
 *
 * @param {Object} opts
 * @param {string} opts.title
 * @param {string} opts.bodyHtml
 * @param {string} [opts.footerHtml]
 * @param {string} [opts.maxWidth='560px']
 * @param {(modalEl: HTMLElement, close: () => void) => void} [opts.onMount]
 */
export function openModal(opts) {
  closeModal();
  const root = getRootContainer();

  const backdrop = document.createElement('div');
  backdrop.className = 'akap-backdrop akap-no-print';
  backdrop.innerHTML = `
    <div class="akap-card" role="dialog" aria-modal="true" style="width:100%;max-width:${opts.maxWidth || '560px'};max-height:90vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid var(--akap-border);">
        <h3 style="margin:0;font-size:15px;font-weight:700;">${escapeHtml(opts.title)}</h3>
        <button type="button" data-akap-modal-close style="background:transparent;border:none;color:var(--akap-text-subtle);font-size:20px;cursor:pointer;line-height:1;">×</button>
      </div>
      <div data-akap-modal-body style="padding:20px;overflow-y:auto;flex:1;">
        ${opts.bodyHtml || ''}
      </div>
      ${
        opts.footerHtml
          ? `<div data-akap-modal-footer style="padding:14px 20px;border-top:1px solid var(--akap-border);display:flex;align-items:center;justify-content:flex-end;gap:10px;background:var(--akap-surface-muted);">${opts.footerHtml}</div>`
          : ''
      }
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('[data-akap-modal-close]').addEventListener('click', closeModal);

  root.appendChild(backdrop);
  activeModalBackdrop = backdrop;

  if (typeof opts.onMount === 'function') {
    opts.onMount(backdrop, closeModal);
  }
  return backdrop;
}

/**
 * Promise-based confirmation popup.
 *
 * @param {Object} opts
 * @param {string} opts.title
 * @param {string} opts.message
 * @param {string} [opts.confirmLabel='تایید']
 * @param {boolean} [opts.danger=false]
 * @returns {Promise<boolean>}
 */
export function confirmAction({ title, message, confirmLabel = 'تایید و ادامه', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val, close) => {
      if (settled) return;
      settled = true;
      close();
      resolve(val);
    };

    const modal = openModal({
      title,
      maxWidth: '420px',
      bodyHtml: `<p style="margin:0;font-size:13.5px;color:var(--akap-text-muted);line-height:1.7;">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" data-confirm-no class="akap-btn akap-btn-ghost">انصراف</button>
        <button type="button" data-confirm-yes class="akap-btn ${danger ? 'akap-btn-danger' : 'akap-btn-primary'}">${escapeHtml(confirmLabel)}</button>
      `,
      onMount: (el, close) => {
        el.querySelector('[data-confirm-no]').addEventListener('click', () => finish(false, close));
        el.querySelector('[data-confirm-yes]').addEventListener('click', () => finish(true, close));
      },
    });

    const closeBtn = modal.querySelector('[data-akap-modal-close]');
    closeBtn.addEventListener('click', () => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    });
  });
}

/* ==========================================================================
   Slide-Over Drawer
   ========================================================================== */

let activeDrawerBackdrop = null;

export function closeDrawer() {
  if (activeDrawerBackdrop) {
    activeDrawerBackdrop.remove();
    activeDrawerBackdrop = null;
  }
}

export function openDrawer({ title, subtitle = '', bodyHtml = '', footerHtml = '', maxWidth = '640px', onMount }) {
  closeDrawer();
  const root = getRootContainer();

  const backdrop = document.createElement('div');
  backdrop.className = 'akap-drawer-backdrop akap-no-print';
  backdrop.innerHTML = `
    <aside class="akap-drawer-panel" style="max-width:${maxWidth};" role="dialog" aria-modal="true">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 22px;border-bottom:1px solid var(--akap-border);">
        <div>
          <h3 style="margin:0;font-size:16px;font-weight:700;">${escapeHtml(title)}</h3>
          ${subtitle ? `<p style="margin:4px 0 0;font-size:12px;color:var(--akap-text-subtle);">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" data-akap-drawer-close style="background:transparent;border:none;color:var(--akap-text-subtle);font-size:22px;cursor:pointer;line-height:1;">×</button>
      </div>
      <div data-akap-drawer-body style="flex:1;overflow-y:auto;padding:20px 22px;">
        ${bodyHtml}
      </div>
      ${
        footerHtml
          ? `<div data-akap-drawer-footer style="padding:14px 22px;border-top:1px solid var(--akap-border);display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--akap-surface-muted);">${footerHtml}</div>`
          : ''
      }
    </aside>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });
  backdrop.querySelector('[data-akap-drawer-close]').addEventListener('click', closeDrawer);

  root.appendChild(backdrop);
  activeDrawerBackdrop = backdrop;

  if (typeof onMount === 'function') {
    onMount(backdrop, closeDrawer);
  }
  return backdrop;
}

/* ==========================================================================
   Deterministic SVG Barcode Generator (Code128-style) for Postal Labels
   ========================================================================== */

export function renderBarcodeSvg(value, height = 52) {
  const text = String(value || 'AKA0000000000').trim();
  const bars = [];
  let x = 8;

  // Start guard pattern
  bars.push([x, 2], [x + 3, 1], [x + 6, 2]);
  x += 11;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    for (let bit = 0; bit < 5; bit++) {
      const w = ((code >> bit) & 1) ? 2.5 : 1.2;
      bars.push([x, w]);
      x += w + (((code + bit) % 2) ? 1.5 : 2.3);
    }
  }

  // Stop guard pattern
  bars.push([x, 2], [x + 4, 1], [x + 7, 2.5]);
  const totalWidth = Math.ceil(x + 16);

  const rects = bars
    .map(([bx, bw]) => `<rect x="${bx.toFixed(1)}" y="2" width="${bw}" height="${height - 16}" fill="#0f172a" />`)
    .join('');

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" width="100%" height="${height}" style="max-width:290px;display:block;" role="img" aria-label="بارکد پستی ${escapeHtml(text)}">
      <rect x="0" y="0" width="${totalWidth}" height="${height}" fill="#ffffff" />
      ${rects}
      <text x="${totalWidth / 2}" y="${height - 3}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#0f172a">${escapeHtml(text)}</text>
    </svg>
  `;
}

/* ==========================================================================
   Hybrid Media Picker (`wp.media` in WordPress, Simulated Gallery in Preview)
   ========================================================================== */

const SANDBOX_MEDIA_LIBRARY = [
  { id: 401, title: 'هدفون بی‌سیم سونی WH-1000XM5', label: 'XM5', bg: '#0f172a', fg: '#38bdf8' },
  { id: 402, title: 'نمای جانبی هدفون سونی', label: 'XM5-2', bg: '#1e293b', fg: '#e2e8f0' },
  { id: 410, title: 'کفش نایکی Pegasus 41 مشکی', label: 'PEG-41', bg: '#064e3b', fg: '#34d399' },
  { id: 411, title: 'کفش نایکی Pegasus 41 سرمه‌ای', label: 'NVY-43', bg: '#1e3a8a', fg: '#93c5fd' },
  { id: 420, title: 'اسپرسوساز دلونگی Dedica EC685', label: 'EC685', bg: '#3f2e26', fg: '#fbbf24' },
  { id: 430, title: 'آسیاب قهوه باراتزا Encore', label: 'ESP', bg: '#27272a', fg: '#f4f4f5' },
  { id: 440, title: 'پاوربانک انکر 737 ۱۴۰ وات', label: 'ANK-737', bg: '#312e81', fg: '#a5b4fc' },
  { id: 450, title: 'ساعت هوشمند گارمین ورزشی', label: 'GARMIN', bg: '#134e4a', fg: '#5eead4' },
];

export function makeMediaSvgDataUrl(id, label = '', bg = '#0f766e', fg = '#f8fafc') {
  const item = SANDBOX_MEDIA_LIBRARY.find((m) => m.id === Number(id));
  const useLabel = label || (item ? item.label : `#${id}`);
  const useBg = item ? item.bg : bg;
  const useFg = item ? item.fg : fg;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="14" fill="${useBg}"/><text x="80" y="84" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="22" font-weight="700" fill="${useFg}">${escapeHtml(useLabel)}</text><text x="80" y="132" text-anchor="middle" font-family="monospace" font-size="11" fill="${useFg}" opacity="0.7">ID: ${Number(id)}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Open media selection dialog. Uses native `wp.media` when running inside WordPress,
 * or falls back to a simulated Media Library picker in standalone preview mode.
 *
 * @param {Object} opts
 * @param {string} [opts.title='انتخاب تصویر']
 * @param {boolean} [opts.multiple=false]
 * @param {(items: Array<{ id: number, url: string, title?: string }>) => void} opts.onSelect
 */
export function openMediaPicker({ title = 'انتخاب تصویر از کتابخانه رسانه', multiple = false, onSelect }) {
  if (window.wp && typeof window.wp.media === 'function') {
    const frame = window.wp.media({
      title,
      button: { text: multiple ? 'افزودن به گالری' : 'انتخاب تصویر' },
      multiple,
      library: { type: 'image' },
    });

    frame.on('select', () => {
      const selection = frame.state().get('selection').toJSON();
      const mapped = selection.map((att) => ({
        id: Number(att.id),
        url: att.sizes?.thumbnail?.url || att.sizes?.medium?.url || att.url || '',
        title: att.title || att.filename || '',
      }));
      onSelect(mapped);
    });

    frame.open();
    return;
  }

  // Simulated Media Gallery Modal for browser preview outside WordPress
  const selectedIds = new Set();

  openModal({
    title: `${title} (شبیه‌ساز کتابخانه رسانه)`,
    maxWidth: '640px',
    bodyHtml: `
      <p style="margin:0 0 14px;font-size:12.5px;color:var(--akap-text-muted);">
        در محیط واقعی وردپرس، پنجره رسمی <code class="akap-ltr">wp.media</code> باز می‌شود. در این پیش‌نمایش می‌توانید یکی از تصاویر نمونه را انتخاب کنید یا شناسه تصویر دلخواه وارد نمایید:
      </p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-bottom:16px;">
        ${SANDBOX_MEDIA_LIBRARY.map(
          (m) => `
          <button type="button" data-media-id="${m.id}" style="padding:8px;border:2px solid var(--akap-border);border-radius:10px;background:var(--akap-surface);color:var(--akap-text);cursor:pointer;text-align:center;transition:border-color 0.15s;">
            <img src="${makeMediaSvgDataUrl(m.id)}" alt="${escapeHtml(m.title)}" style="width:100%;height:88px;object-fit:cover;border-radius:8px;margin-bottom:6px;" />
            <div style="font-size:11.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(m.title)}</div>
            <div style="font-size:10.5px;color:var(--akap-text-subtle);">شناسه: ${toPersianDigits(m.id)}</div>
          </button>
        `
        ).join('')}
      </div>
      <div style="display:flex;align-items:center;gap:8px;padding-top:12px;border-top:1px solid var(--akap-border);">
        <input type="number" id="akap-custom-media-id" class="akap-input" placeholder="یا شناسه دلخواه تصویر (مثلاً 499)" style="max-width:240px;" />
        <button type="button" id="akap-use-custom-media" class="akap-btn akap-btn-ghost">استفاده از شناسه دستی</button>
      </div>
    `,
    footerHtml: multiple
      ? `
        <button type="button" data-media-cancel class="akap-btn akap-btn-ghost">انصراف</button>
        <button type="button" data-media-confirm class="akap-btn akap-btn-primary">تایید انتخاب (<span id="akap-media-count">۰</span>)</button>
      `
      : `<button type="button" data-media-cancel class="akap-btn akap-btn-ghost">انصراف</button>`,
    onMount: (modalEl, close) => {
      const updateSelectionUi = () => {
        modalEl.querySelectorAll('[data-media-id]').forEach((btn) => {
          const mid = Number(btn.getAttribute('data-media-id'));
          btn.style.borderColor = selectedIds.has(mid) ? '#059669' : 'var(--akap-border)';
          btn.style.background = selectedIds.has(mid) ? 'rgba(5, 150, 105, 0.08)' : 'var(--akap-surface)';
        });
        const countEl = modalEl.querySelector('#akap-media-count');
        if (countEl) countEl.textContent = toPersianDigits(selectedIds.size);
      };

      modalEl.querySelectorAll('[data-media-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mid = Number(btn.getAttribute('data-media-id'));
          if (!multiple) {
            close();
            const item = SANDBOX_MEDIA_LIBRARY.find((m) => m.id === mid);
            onSelect([{ id: mid, url: makeMediaSvgDataUrl(mid), title: item?.title || '' }]);
            return;
          }
          if (selectedIds.has(mid)) selectedIds.delete(mid);
          else selectedIds.add(mid);
          updateSelectionUi();
        });
      });

      modalEl.querySelector('#akap-use-custom-media')?.addEventListener('click', () => {
        const val = Number(modalEl.querySelector('#akap-custom-media-id').value);
        if (!val || val <= 0) return;
        close();
        onSelect([{ id: val, url: makeMediaSvgDataUrl(val, `IMG-${val}`), title: `تصویر #${val}` }]);
      });

      modalEl.querySelector('[data-media-cancel]')?.addEventListener('click', close);
      modalEl.querySelector('[data-media-confirm]')?.addEventListener('click', () => {
        const items = Array.from(selectedIds).map((mid) => {
          const found = SANDBOX_MEDIA_LIBRARY.find((m) => m.id === mid);
          return { id: mid, url: makeMediaSvgDataUrl(mid), title: found?.title || '' };
        });
        close();
        if (items.length) onSelect(items);
      });
    },
  });
}
