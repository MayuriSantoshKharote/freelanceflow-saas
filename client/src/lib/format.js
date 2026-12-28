export function formatMoney(minor, currency = 'USD') {
  const safeMinor = Number.isFinite(minor) ? minor : 0;
  const amount = safeMinor / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency || 'USD'} ${amount.toFixed(2)}`;
  }
}

export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatHours(totalSeconds) {
  const s = Math.max(0, Number(totalSeconds) || 0);
  return `${(s / 3600).toFixed(2)}h`;
}

export function formatDateShort(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toISOString().slice(0, 10);
}

// Half-up rounding matching server core.cjs
export function computeLiveAmountMinor(seconds, rateMinor) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const r = Math.max(0, Math.floor(Number(rateMinor) || 0));
  return Number((BigInt(s) * BigInt(r) + 1800n) / 3600n);
}
