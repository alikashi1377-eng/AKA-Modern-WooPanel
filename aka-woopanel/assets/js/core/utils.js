/**
 * AKA Modern WooPanel — Shared Formatting & Calculation Utilities
 */

import { getConfig, getState } from './store.js';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/**
 * Convert ASCII digits in a string/number to Persian digits.
 */
export function toPersianDigits(input) {
  if (input === null || input === undefined) return '';
  return String(input).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

/**
 * Normalize Persian/Arabic digits to ASCII digits.
 */
export function toEnglishDigits(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

/**
 * Safely escape HTML special characters before template interpolation.
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Format numeric values with Persian thousands separators.
 */
export function formatNumber(val, persian = true) {
  const num = Number(toEnglishDigits(val));
  if (!Number.isFinite(num)) return persian ? '۰' : '0';
  const formatted = Math.round(num).toLocaleString('en-US');
  return persian ? toPersianDigits(formatted) : formatted;
}

/**
 * Format decimal percentages in Persian numerals.
 */
export function formatPercent(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '۰٪';
  const rounded = (Math.round(num * 100) / 100).toString();
  return `${toPersianDigits(rounded)}٪`;
}

/**
 * Determine active currency label and multiplier according to `currency_display_mode`.
 * Modes: `toman` | `rial` | `woocommerce`.
 */
export function getCurrencyMeta() {
  const cfg = getConfig();
  const savedSettings = getState().settings;
  const mode = savedSettings?.currency_display_mode || cfg.settings?.currencyDisplayMode || 'toman';
  const wcCode = String(cfg.currencyCode || 'IRT').toUpperCase();
  const wcSymbol = cfg.currencySymbol || 'تومان';

  if (mode === 'rial') {
    const multiplier = wcCode === 'IRT' ? 10 : 1;
    return { mode, symbol: 'ریال', multiplier };
  }

  if (mode === 'toman') {
    const multiplier = wcCode === 'IRR' ? 0.1 : 1;
    return { mode, symbol: 'تومان', multiplier };
  }

  return { mode: 'woocommerce', symbol: wcSymbol, multiplier: 1 };
}

/**
 * Format a monetary value respecting store currency display mode and Persian digits.
 */
export function formatCurrency(amount, includeSymbol = true) {
  const raw = Number(toEnglishDigits(amount));
  if (!Number.isFinite(raw)) return includeSymbol ? '۰ تومان' : '۰';

  const { symbol, multiplier } = getCurrencyMeta();
  const converted = Math.round(raw * multiplier);
  const sign = converted < 0 ? '-' : '';
  const formatted = toPersianDigits(Math.abs(converted).toLocaleString('en-US'));
  return includeSymbol ? `${sign}${formatted} ${symbol}` : `${sign}${formatted}`;
}

/**
 * Calculate live profit amount and margin percentage from regular, sale, and cost prices.
 */
export function calcProfitAndMargin(regularPrice, salePrice, costPrice) {
  const reg = Number(toEnglishDigits(regularPrice)) || 0;
  const sale = Number(toEnglishDigits(salePrice)) || 0;
  const cost = Number(toEnglishDigits(costPrice)) || 0;
  const effectivePrice = sale > 0 ? sale : reg;

  if (effectivePrice <= 0 || cost <= 0) {
    return {
      effectivePrice,
      cost,
      profitAmount: null,
      marginPercent: null,
      isLoss: effectivePrice > 0 && cost > effectivePrice,
    };
  }

  const profitAmount = Math.round(effectivePrice - cost);
  const marginPercent = Math.round(((effectivePrice - cost) / effectivePrice) * 10000) / 100;

  return {
    effectivePrice,
    cost,
    profitAmount,
    marginPercent,
    isLoss: profitAmount < 0,
  };
}

/**
 * Classic debounce helper.
 */
export function debounce(fn, waitMs = 320) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

/**
 * Download tabular data as UTF-8 BOM CSV so Persian Excel opens without mojibake.
 */
export function exportToCsv(filename, headers, rows) {
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Semantic text + accent color styling for Cash vs BNPL vs Offline gateways.
 */
export function getPaymentCategoryMeta(category) {
  if (category === 'bnpl') {
    return { label: 'اقساطی (BNPL)', color: '#7c3aed' };
  }
  if (category === 'offline') {
    return { label: 'کارت‌به‌کارت / محل', color: '#b45309' };
  }
  return { label: 'نقدی آنلاین', color: '#059669' };
}
