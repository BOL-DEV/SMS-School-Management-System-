/**
 * Integer-safe minor-unit money parser and formatter (never uses floating-point arithmetic for amounts).
 */
export function parseDecimalToMinor(raw: string): number {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Enter a valid non-negative monetary amount (up to 2 decimal places)");
  }
  const [whole, frac = ""] = cleaned.split(".");
  const paddedFrac = `${frac}00`.slice(0, 2);
  return Number.parseInt(whole, 10) * 100 + Number.parseInt(paddedFrac, 10);
}

export function formatMinorCurrency(minor: number, currencyCode = "NGN"): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const kobo = String(abs % 100).padStart(2, "0");
  const symbol = currencyCode === "NGN" ? "₦" : `${currencyCode} `;
  return `${sign}${symbol}${whole.toLocaleString("en-US")}.${kobo}`;
}
