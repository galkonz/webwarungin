/**
 * Aritmetika presisi tinggi berbasis BigInt untuk Warungin v1.0.
 *
 * - Uang: 1 Rupiah = 1.000.000 micro-Rupiah (6 digit desimal internal).
 * - Kuantitas: 1 satuan = 1.000 milli-unit (3 digit desimal internal, mis. 0,25 kg).
 *
 * Pembulatan tampilan Rupiah tidak pernah mengubah nilai internal.
 */

export const MONEY_SCALE = 1_000_000n;
export const MONEY_DECIMALS = 6;
export const QTY_SCALE = 1_000n;
export const QTY_DECIMALS = 3;

export function toBig(value) {
  if (typeof value === 'bigint') return value;
  if (value === null || value === undefined || value === '') return 0n;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Angka tidak valid.');
    return BigInt(Math.trunc(value));
  }
  if (typeof value === 'string') return BigInt(value);
  throw new Error('Tipe angka tidak didukung.');
}

/** Pembagian BigInt dengan pembulatan half-away-from-zero. */
export function roundDiv(numerator, denominator) {
  const num = toBig(numerator);
  const den = toBig(denominator);
  if (den === 0n) throw new Error('Pembagian dengan nol.');
  const sign = (num < 0n) !== (den < 0n) ? -1n : 1n;
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const q = absNum / absDen;
  const r = absNum % absDen;
  const rounded = r * 2n >= absDen ? q + 1n : q;
  return sign * rounded;
}

/** Parsing angka desimal (string/number) menjadi BigInt berskala `decimals`. */
function parseScaled(input, decimals, label = 'Nilai') {
  if (input === null || input === undefined || input === '') {
    throw new Error(`${label} wajib diisi.`);
  }
  let str = typeof input === 'number' ? String(input) : String(input).trim();
  if (!str) throw new Error(`${label} wajib diisi.`);
  if (str.includes('e') || str.includes('E')) {
    const num = Number(str);
    if (!Number.isFinite(num)) throw new Error(`${label} tidak valid.`);
    str = num.toFixed(decimals);
  }
  const match = str.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error(`${label} tidak valid.`);
  const neg = Boolean(match[1]);
  const intPart = match[2];
  const fracRaw = match[3] || '';
  if (fracRaw.length > decimals) {
    // Jika digit berlebih tidak nol, bulatkan half-up; namun untuk qty batasi 3 digit.
    const kept = fracRaw.slice(0, decimals);
    const nextDigit = Number(fracRaw[decimals]);
    let scaled = BigInt(intPart + kept.padEnd(decimals, '0'));
    if (nextDigit >= 5) scaled += 1n;
    return neg ? -scaled : scaled;
  }
  const fracPart = fracRaw.padEnd(decimals, '0');
  const scaled = BigInt(intPart + fracPart);
  return neg ? -scaled : scaled;
}

export function parseMoneyToMicro(input, label = 'Nominal') {
  return parseScaled(input, MONEY_DECIMALS, label);
}

export function parseQtyToMilli(input, label = 'Jumlah') {
  if (typeof input === 'string' && input.includes('.')) {
    const decPart = input.split('.')[1];
    if (decPart && decPart.length > QTY_DECIMALS) {
      throw new Error(`${label} maksimal ${QTY_DECIMALS} angka di belakang koma.`);
    }
  }
  return parseScaled(input, QTY_DECIMALS, label);
}

/** Hitung subtotal (micro-Rp) = qtyMilli * unitPriceMicro / QTY_SCALE. */
export function mulQtyMoney(qtyMilli, unitPriceMicro) {
  return roundDiv(toBig(qtyMilli) * toBig(unitPriceMicro), QTY_SCALE);
}

/** Hitung harga satuan (micro-Rp) = totalMicro * QTY_SCALE / qtyMilli. */
export function divMoneyByQty(totalMicro, qtyMilli) {
  const q = toBig(qtyMilli);
  if (q === 0n) return 0n;
  return roundDiv(toBig(totalMicro) * QTY_SCALE, q);
}

/** Konversi micro-Rp ke angka Rupiah bulat (Number) untuk API/tampilan. */
export function microToRupiahInt(micro) {
  return Number(roundDiv(toBig(micro), MONEY_SCALE));
}

/** Konversi micro-Rp ke Number dengan presisi hingga 2 desimal (atau lebih untuk harga modal). */
export function microToNumber(micro, decimals = 2) {
  const val = toBig(micro);
  const factor = 10n ** BigInt(decimals);
  const scaled = roundDiv(val * factor, MONEY_SCALE);
  return Number(scaled) / Number(factor);
}

/** Konversi micro-Rp ke string desimal akurat (hingga 6 digit, trim nol di belakang). */
export function microToExactString(micro) {
  const val = toBig(micro);
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const intPart = abs / MONEY_SCALE;
  const fracPart = String(abs % MONEY_SCALE).padStart(MONEY_DECIMALS, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${intPart}${fracPart ? '.' + fracPart : ''}`;
}

/** Konversi milli-unit ke Number (maksimal 3 desimal). */
export function milliToNumber(milli) {
  return Number(toBig(milli)) / 1000;
}

/** Format Rupiah standar Indonesia untuk PDF/Excel/pesan notifikasi (bulat). */
export function formatRupiah(microOrNumber, { fromMicro = true, showDecimals = false } = {}) {
  const valMicro = fromMicro ? toBig(microOrNumber) : parseMoneyToMicro(microOrNumber);
  const neg = valMicro < 0n;
  const abs = neg ? -valMicro : valMicro;
  if (!showDecimals) {
    const rounded = roundDiv(abs, MONEY_SCALE);
    const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${neg ? '-' : ''}Rp${formatted}`;
  }
  const cents = roundDiv(abs * 100n, MONEY_SCALE);
  const intPart = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fracPart = String(cents % 100n).padStart(2, '0');
  return `${neg ? '-' : ''}Rp${intPart}${fracPart === '00' ? '' : ',' + fracPart}`;
}

/** Format kuantitas milli-unit ke string Indonesia (tanpa nol berlebih). */
export function formatQty(milli) {
  const val = toBig(milli);
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const intPart = (abs / QTY_SCALE).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fracPart = String(abs % QTY_SCALE).padStart(QTY_DECIMALS, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${intPart}${fracPart ? ',' + fracPart : ''}`;
}

export function serializeMoney(micro) {
  return {
    micro: toBig(micro).toString(),
    rupiah: microToRupiahInt(micro),
    exact: microToExactString(micro),
  };
}
