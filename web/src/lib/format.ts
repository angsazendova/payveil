import { formatUnits, parseUnits } from 'viem';

export const USDT_DECIMALS = 6;

export function formatUsdt(value: bigint) {
  const n = Number(formatUnits(value, USDT_DECIMALS));
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function parseUsdt(input: string): bigint {
  const trimmed = input.trim();
  if (trimmed.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(trimmed)) {
    throw new Error('Use "." for decimals and "," only to group thousands');
  }
  const clean = trimmed.replace(/,/g, '');
  if (!/^\d+(\.\d{0,6})?$/.test(clean)) throw new Error('Enter a positive amount with up to 6 decimals');
  const v = parseUnits(clean, USDT_DECIMALS);
  if (v <= 0n) throw new Error('Amount must be greater than zero');
  if (v >= 2n ** 64n) throw new Error('Amount is too large for a 64-bit encrypted value');
  return v;
}

export function short(address?: string, size = 4) {
  if (!address) return '';
  return `${address.slice(0, 2 + size)}…${address.slice(-size)}`;
}

export const ZERO_HANDLE = `0x${'0'.repeat(64)}`;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function isZeroHandle(h?: string) {
  return !h || /^0x0*$/.test(h);
}

export function formatTime(seconds: bigint) {
  if (seconds === 0n) return 'never';
  return new Date(Number(seconds) * 1000).toLocaleString();
}
