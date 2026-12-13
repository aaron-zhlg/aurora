/**
 * A minimal GRIB2 reader: one message on a regular lat/lon grid (template 3.0),
 * packed simply (5.0) or with complex packing and spatial differencing (5.3),
 * which is what NOAA's GFS uses. Enough to read a single field such as total
 * cloud cover; not a general GRIB2 library.
 */

export interface Grib2Field {
  ni: number;
  nj: number;
  /** First grid point, degrees. */
  lat1: number;
  lon1: number;
  /** Increments, degrees (positive). */
  di: number;
  dj: number;
  /** GRIB2 scanning mode flags (0: west→east, north→south, rows consecutive). */
  scanMode: number;
  values: Float32Array;
}

export class Grib2Error extends Error {}

/** GRIB2 signed integers are sign-and-magnitude, not two's complement. */
function signed(view: DataView, at: number, bytes: number): number {
  let v = 0;
  for (let i = 0; i < bytes; i++) v = v * 256 + view.getUint8(at + i);
  const sign = 2 ** (bytes * 8 - 1);
  return v >= sign ? -(v - sign) : v;
}

function signed16(view: DataView, at: number): number {
  const v = view.getUint16(at);
  return v & 0x8000 ? -(v & 0x7fff) : v;
}

class Bits {
  private bit = 0;
  constructor(
    private readonly bytes: Uint8Array,
    private pos: number,
  ) {}
  read(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.bytes[this.pos + (this.bit >> 3)];
      if (byte === undefined) throw new Grib2Error("Packed data ends early");
      v = v * 2 + ((byte >> (7 - (this.bit & 7))) & 1);
      this.bit++;
    }
    return v;
  }
  /** Skip to the next whole octet. */
  align(): void {
    this.bit = (this.bit + 7) & ~7;
  }
}

export function decodeGrib2(buf: Uint8Array): Grib2Field {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (String.fromCharCode(...buf.subarray(0, 4)) !== "GRIB" || buf[7] !== 2) throw new Grib2Error("Not a GRIB2 message");

  let grid: Omit<Grib2Field, "values"> | null = null;
  let rep: { template: number; npts: number; at: number } | null = null;
  let data: { at: number; length: number } | null = null;

  let at = 16;
  while (at + 4 <= buf.length) {
    if (String.fromCharCode(...buf.subarray(at, at + 4)) === "7777") break;
    const length = view.getUint32(at);
    const num = buf[at + 4];
    if (length < 5 || at + length > buf.length) throw new Grib2Error("Bad section length");
    if (num === 3) {
      const template = view.getUint16(at + 12);
      if (template !== 0) throw new Grib2Error(`Unsupported grid template 3.${template}`);
      const basic = view.getUint32(at + 38);
      const sub = view.getUint32(at + 42);
      const unit = basic === 0 || basic === 0xffffffff ? 1e-6 : basic / sub;
      grid = {
        ni: view.getUint32(at + 30),
        nj: view.getUint32(at + 34),
        lat1: signed(view, at + 46, 4) * unit,
        lon1: signed(view, at + 50, 4) * unit,
        di: view.getUint32(at + 63) * unit,
        dj: view.getUint32(at + 67) * unit,
        scanMode: buf[at + 71]!,
      };
    } else if (num === 5) {
      rep = { template: view.getUint16(at + 9), npts: view.getUint32(at + 5), at };
    } else if (num === 6) {
      if (buf[at + 5] !== 255) throw new Grib2Error("Bitmaps are not supported");
    } else if (num === 7) {
      data = { at: at + 5, length: length - 5 };
    }
    at += length;
  }
  if (!grid || !rep || !data) throw new Grib2Error("Missing grid, representation or data section");
  if (grid.ni * grid.nj !== rep.npts) throw new Grib2Error("Grid size doesn't match the number of values");

  const s = rep.at;
  const R = view.getFloat32(s + 11);
  const E = signed16(view, s + 15);
  const D = signed16(view, s + 17);
  const nbits = buf[s + 19]!;
  const scale = (x: number) => (R + x * 2 ** E) / 10 ** D;
  const out = new Float32Array(rep.npts);

  if (rep.template === 0) {
    const bits = new Bits(buf, data.at);
    for (let i = 0; i < out.length; i++) out[i] = scale(nbits ? bits.read(nbits) : 0);
    return { ...grid, values: out };
  }
  if (rep.template !== 3) throw new Grib2Error(`Unsupported packing 5.${rep.template}`);

  if (buf[s + 22] !== 0) throw new Grib2Error("Missing-value management is not supported");
  const ng = view.getUint32(s + 31);
  const widthRef = buf[s + 35]!;
  const widthBits = buf[s + 36]!;
  const lengthRef = view.getUint32(s + 37);
  const lengthInc = buf[s + 41]!;
  const lastLength = view.getUint32(s + 42);
  const lengthBits = buf[s + 46]!;
  const order = buf[s + 47]!;
  const extraOctets = buf[s + 48]!;
  if (order !== 1 && order !== 2) throw new Grib2Error(`Unsupported spatial differencing order ${order}`);

  let p = data.at;
  const first: number[] = [];
  for (let i = 0; i < order; i++, p += extraOctets) first.push(signed(view, p, extraOctets));
  const minsd = signed(view, p, extraOctets);
  p += extraOctets;

  const bits = new Bits(buf, p);
  const refs = new Array<number>(ng);
  for (let g = 0; g < ng; g++) refs[g] = nbits ? bits.read(nbits) : 0;
  bits.align();
  const widths = new Array<number>(ng);
  for (let g = 0; g < ng; g++) widths[g] = widthRef + (widthBits ? bits.read(widthBits) : 0);
  bits.align();
  const lengths = new Array<number>(ng);
  for (let g = 0; g < ng; g++) lengths[g] = lengthRef + (lengthBits ? bits.read(lengthBits) : 0) * lengthInc;
  lengths[ng - 1] = lastLength;
  bits.align();

  const x = new Float64Array(rep.npts);
  let n = 0;
  for (let g = 0; g < ng; g++) {
    const w = widths[g]!;
    for (let k = 0; k < lengths[g]!; k++) {
      if (n >= x.length) throw new Grib2Error("More packed values than grid points");
      x[n++] = refs[g]! + (w ? bits.read(w) : 0);
    }
  }
  if (n !== x.length) throw new Grib2Error(`Unpacked ${n} values for ${x.length} grid points`);

  // Undo the spatial differencing.
  for (let i = order; i < x.length; i++) x[i] = x[i]! + minsd;
  x[0] = first[0]!;
  if (order === 1) {
    for (let i = 1; i < x.length; i++) x[i] = x[i]! + x[i - 1]!;
  } else {
    x[1] = first[1]!;
    for (let i = 2; i < x.length; i++) x[i] = x[i]! + 2 * x[i - 1]! - x[i - 2]!;
  }
  for (let i = 0; i < out.length; i++) out[i] = scale(x[i]!);
  return { ...grid, values: out };
}
