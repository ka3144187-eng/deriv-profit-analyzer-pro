/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Normalizes Deriv pip / pip_size values to integer decimal places (0-8).
 * Handles both integer decimal counts (e.g. 2, 3, 4) and fractional pip values (e.g. 0.01, 0.001).
 */
export function normalizePipSize(pipSize: number | undefined | null): number {
  if (pipSize === undefined || pipSize === null || !Number.isFinite(pipSize)) {
    return 2;
  }
  const normalized =
    pipSize > 0 && pipSize < 1 ? Math.round(-Math.log10(pipSize)) : pipSize;
  return Math.max(0, Math.min(8, Math.round(normalized)));
}

/**
 * Converts a finite number or numeric string into a plain non-scientific decimal string
 * without invoking binary IEEE-754 rounding (such as Number.prototype.toFixed).
 */
export function expandNumericToDecimalString(value: number | string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
      return trimmed.replace(/^\+/, '');
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return '0';
    value = parsed;
  }

  if (!Number.isFinite(value)) return '0';
  if (Object.is(value, -0) || value === 0) return '0';

  const raw = String(value);
  if (!/[eE]/.test(raw)) {
    return raw;
  }

  const sign = raw.startsWith('-') ? '-' : '';
  const unsigned = raw.replace(/^[+-]/, '');
  const [mantissa, expStr] = unsigned.toLowerCase().split('e');
  const exp = parseInt(expStr, 10);
  const [intPart, fracPart = ''] = mantissa.split('.');
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;

  if (decimalPos <= 0) {
    return `${sign}0.${'0'.repeat(-decimalPos)}${digits}`;
  }
  if (decimalPos >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalPos - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
}

/**
 * Formats a Deriv price quote strictly to the symbol's decimal precision (pip_size)
 * using exact decimal string padding instead of binary floating-point toFixed().
 */
export function formatQuoteExact(quote: number | string, pipSize: number): string {
  const safePip = normalizePipSize(pipSize);
  const decStr = expandNumericToDecimalString(quote);
  const isNegative = decStr.startsWith('-');
  const unsigned = isNegative ? decStr.slice(1) : decStr;
  const [rawInt = '0', rawFrac = ''] = unsigned.split('.');
  const sign = isNegative ? '-' : '';

  if (safePip === 0) {
    return `${sign}${rawInt || '0'}`;
  }

  const paddedFrac =
    rawFrac.length < safePip
      ? rawFrac.padEnd(safePip, '0')
      : rawFrac.slice(0, safePip);

  return `${sign}${rawInt || '0'}.${paddedFrac}`;
}

/**
 * Extracts the exact final displayed decimal digit (0-9) of a Deriv tick quote
 * according to the symbol's verified pip_size, avoiding floating-point rounding drift.
 */
export function extractLastDigit(quote: number | string, pipSize: number): number {
  const formatted = formatQuoteExact(quote, pipSize);
  const digitsOnly = formatted.replace(/[^0-9]/g, '');
  if (!digitsOnly) return 0;
  const digit = parseInt(digitsOnly.charAt(digitsOnly.length - 1), 10);
  return Number.isNaN(digit) ? 0 : digit;
}
