/**
 * AKA Modern WooPanel — Self-Contained Jalali (Shamsi) Calendar Engine & Date Picker
 *
 * Converts Gregorian <-> Jalali accurately in pure ES6 JavaScript and leverages
 * `window.akaWooPanelConfig.jalali` for month/weekday localization.
 */

import { getConfig } from './store.js';
import { toEnglishDigits, toPersianDigits } from './utils.js';

const DEFAULT_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

export function getJalaliMonths() {
  const cfg = getConfig();
  return Array.isArray(cfg.jalali?.months) && cfg.jalali.months.length === 12
    ? cfg.jalali.months
    : DEFAULT_MONTHS;
}

/**
 * Convert Gregorian (gy, gm, gd) to Jalali [jy, jm, jd].
 */
export function gregorianToJalali(gy, gm, gd) {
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
  let jm;
  let jd;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

/**
 * Convert Jalali (jy, jm, jd) to Gregorian [gy, gm, gd].
 */
export function jalaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days =
    -355668 +
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const salA = [
    0,
    31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
  ];
  let gm = 1;
  for (; gm <= 12 && gd > salA[gm]; gm++) {
    gd -= salA[gm];
  }
  return [gy, gm, gd];
}

/**
 * Check whether a Jalali year is leap (Kabiseh).
 */
export function isJalaliLeap(jy) {
  const mod = jy % 33;
  return [1, 5, 9, 13, 17, 22, 26, 30].includes(mod);
}

export function getJalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeap(jy) ? 30 : 29;
}

/**
 * Convert ISO `YYYY-MM-DD` to `YYYY/MM/DD` Jalali.
 */
export function isoToJalali(isoStr) {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}/.test(isoStr)) return '';
  const [y, m, d] = isoStr.slice(0, 10).split('-').map(Number);
  const [jy, jm, jd] = gregorianToJalali(y, m, d);
  return `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
}

/**
 * Convert Jalali `YYYY/MM/DD` (or `YYYY-MM-DD`, Persian or Latin digits) to ISO `YYYY-MM-DD`.
 */
export function jalaliToIso(jalaliStr) {
  if (!jalaliStr) return '';
  const clean = toEnglishDigits(String(jalaliStr)).trim().replace(/-/g, '/');
  const match = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return '';

  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12) return '';
  const maxDays = getJalaliMonthLength(jy, jm);
  if (jd < 1 || jd > maxDays) return '';

  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

export function getTodayIso() {
  const cfg = getConfig();
  if (cfg.jalali?.todayIso) return cfg.jalali.todayIso;
  return new Date().toISOString().slice(0, 10);
}

export function shiftIsoDays(isoStr, deltaDays) {
  const d = new Date(`${isoStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function getPresetRange(period) {
  const today = getTodayIso();
  switch (period) {
    case 'today':
      return { start_date: today, end_date: today };
    case '7d':
      return { start_date: shiftIsoDays(today, -6), end_date: today };
    case '90d':
      return { start_date: shiftIsoDays(today, -89), end_date: today };
    case '30d':
    default:
      return { start_date: shiftIsoDays(today, -29), end_date: today };
  }
}

/**
 * Attach an interactive lightweight Jalali calendar popover to a text input.
 * Input holds Jalali `YYYY/MM/DD` and exposes ISO `YYYY-MM-DD` via `onSelect(jalaliStr, isoStr)`.
 *
 * @param {HTMLInputElement} inputEl
 * @param {(jalaliStr: string, isoStr: string) => void} [onSelect]
 */
export function attachJalaliPicker(inputEl, onSelect) {
  if (!inputEl || inputEl.dataset.akaJalaliBound === '1') return;
  inputEl.dataset.akaJalaliBound = '1';

  let popover = null;
  let viewYear = Number(getConfig().jalali?.currentYear || 1405);
  let viewMonth = Number(getConfig().jalali?.currentMonth || 9);

  const syncViewFromInput = () => {
    const val = toEnglishDigits(inputEl.value).replace(/-/g, '/');
    const m = val.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (m) {
      viewYear = Number(m[1]);
      viewMonth = Math.min(12, Math.max(1, Number(m[2])));
    }
  };

  const close = () => {
    if (popover) {
      popover.remove();
      popover = null;
    }
    document.removeEventListener('mousedown', handleOutside);
  };

  const handleOutside = (e) => {
    if (popover && !popover.contains(e.target) && e.target !== inputEl) {
      close();
    }
  };

  const renderGrid = () => {
    if (!popover) return;
    const months = getJalaliMonths();
    const daysCount = getJalaliMonthLength(viewYear, viewMonth);
    const [gy, gm, gd] = jalaliToGregorian(viewYear, viewMonth, 1);
    // JS getDay(): 0=Sun..6=Sat. Saturday = 0 offset in Iranian week.
    const jsDay = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay();
    const startOffset = (jsDay + 1) % 7;

    const currentJalali = toEnglishDigits(inputEl.value).replace(/-/g, '/');

    let cellsHtml = '';
    for (let i = 0; i < startOffset; i++) {
      cellsHtml += '<span></span>';
    }
    for (let day = 1; day <= daysCount; day++) {
      const jStr = `${String(viewYear).padStart(4, '0')}/${String(viewMonth).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
      const isSelected = currentJalali === jStr;
      cellsHtml += `
        <button type="button" data-jdate="${jStr}"
          style="padding:5px 0;border-radius:6px;font-size:12px;border:none;cursor:pointer;${
            isSelected
              ? 'background:#059669;color:#fff;font-weight:700;'
              : 'background:transparent;color:inherit;'
          }">
          ${toPersianDigits(day)}
        </button>`;
    }

    popover.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <button type="button" data-nav="prev" style="padding:4px 8px;border-radius:6px;border:1px solid var(--akap-border);background:var(--akap-surface-muted);color:inherit;cursor:pointer;font-size:12px;">قبلی</button>
        <strong style="font-size:13px;">${months[viewMonth - 1]} ${toPersianDigits(viewYear)}</strong>
        <button type="button" data-nav="next" style="padding:4px 8px;border-radius:6px;border:1px solid var(--akap-border);background:var(--akap-surface-muted);color:inherit;cursor:pointer;font-size:12px;">بعدی</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:11px;color:var(--akap-text-subtle);margin-bottom:4px;">
        <span>ش</span><span>ی</span><span>د</span><span>س</span><span>چ</span><span>پ</span><span>ج</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;">
        ${cellsHtml}
      </div>
    `;

    popover.querySelector('[data-nav="prev"]').addEventListener('click', (e) => {
      e.stopPropagation();
      viewMonth -= 1;
      if (viewMonth < 1) {
        viewMonth = 12;
        viewYear -= 1;
      }
      renderGrid();
    });

    popover.querySelector('[data-nav="next"]').addEventListener('click', (e) => {
      e.stopPropagation();
      viewMonth += 1;
      if (viewMonth > 12) {
        viewMonth = 1;
        viewYear += 1;
      }
      renderGrid();
    });

    popover.querySelectorAll('[data-jdate]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const jVal = btn.getAttribute('data-jdate');
        const isoVal = jalaliToIso(jVal);
        inputEl.value = jVal;
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        if (onSelect) onSelect(jVal, isoVal);
        close();
      });
    });
  };

  inputEl.addEventListener('focus', () => {
    if (popover) return;
    syncViewFromInput();
    const rect = inputEl.getBoundingClientRect();
    popover = document.createElement('div');
    popover.style.cssText = `
      position: fixed;
      top: ${Math.min(window.innerHeight - 280, rect.bottom + 6)}px;
      left: ${Math.max(12, Math.min(window.innerWidth - 264, rect.left))}px;
      width: 252px;
      background: var(--akap-surface);
      color: var(--akap-text);
      border: 1px solid var(--akap-border);
      border-radius: 10px;
      padding: 10px;
      box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
      z-index: 99999;
      direction: rtl;
      font-family: Vazirmatn, Tahoma, sans-serif;
    `;
    const mount = document.getElementById('aka-woopanel-app') || document.body;
    mount.appendChild(popover);
    renderGrid();
    setTimeout(() => document.addEventListener('mousedown', handleOutside), 0);
  });
}
