// Shrinks a screenshot: an 8-bit RGB PNG (what Chromium writes) becomes an indexed one with at most `colors` colours,
// by median cut, with no dithering. A dashboard is flat fills and anti-aliased text, a few thousand colours that a
// palette of 256 carries without a visible loss, in a quarter of the bytes. Pure integer arithmetic and stable
// sorts, so the same pixels always give the same bytes.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** The width, height and RGB bytes of an 8-bit, non-interlaced RGB PNG; throws on any other. */
export function decodeRgb(png) {
  let header;
  const data = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    else if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  if (header === undefined || header[8] !== 8 || header[9] !== 2 || header[12] !== 0) throw new Error('not an 8-bit RGB PNG without interlacing');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 3;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= 3 ? pixels[at - 3] : 0;
      const up = y > 0 ? pixels[at - stride] : 0;
      const upLeft = y > 0 && x >= 3 ? pixels[at - stride - 3] : 0;
      const predicted = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : paeth(left, up, upLeft);
      pixels[at] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255;
    }
  }
  return { width, height, pixels };
}

/** At most `colors` representative colours of `histogram` (a Map from 0xRRGGBB to a pixel count), by median cut. */
function medianCut(histogram, colors) {
  let boxes = [[...histogram.entries()].sort((a, b) => a[0] - b[0])];
  const range = (box, shift) => {
    let low = 255;
    let high = 0;
    for (const [rgb] of box) {
      const v = (rgb >> shift) & 255;
      if (v < low) low = v;
      if (v > high) high = v;
    }
    return high - low;
  };
  while (boxes.length < colors) {
    // The box with the widest channel range, among those that can still be split; ties go to the first.
    let pick = -1;
    let pickRange = 0;
    let pickShift = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (const shift of [16, 8, 0]) {
        const r = range(box, shift);
        if (r > pickRange) {
          pick = i;
          pickRange = r;
          pickShift = shift;
        }
      }
    });
    if (pick < 0) break;
    const box = boxes[pick].slice().sort((a, b) => ((a[0] >> pickShift) & 255) - ((b[0] >> pickShift) & 255) || a[0] - b[0]);
    const total = box.reduce((sum, [, n]) => sum + n, 0);
    let seen = 0;
    let cut = 0;
    while (cut < box.length - 1 && seen + box[cut][1] <= total / 2) seen += box[cut++][1];
    cut = Math.max(1, cut);
    boxes = [...boxes.slice(0, pick), box.slice(0, cut), box.slice(cut), ...boxes.slice(pick + 1)];
  }
  return boxes.map((box) => {
    let weight = 0;
    const sum = [0, 0, 0];
    for (const [rgb, n] of box) {
      weight += n;
      sum[0] += ((rgb >> 16) & 255) * n;
      sum[1] += ((rgb >> 8) & 255) * n;
      sum[2] += (rgb & 255) * n;
    }
    return sum.map((v) => Math.round(v / weight));
  });
}

/** `png` (8-bit RGB) as an indexed PNG of at most `colors` colours, or `png` itself when that is not smaller. */
export function quantize(png, colors = 256) {
  const { width, height, pixels } = decodeRgb(png);
  const histogram = new Map();
  for (let i = 0; i < pixels.length; i += 3) {
    const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    histogram.set(rgb, (histogram.get(rgb) ?? 0) + 1);
  }
  let palette;
  const exact = histogram.size <= colors;
  if (exact) palette = [...histogram.keys()].sort((a, b) => a - b).map((rgb) => [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255]);
  else palette = medianCut(histogram, colors);
  const nearest = new Map();
  const index = (rgb) => {
    let found = nearest.get(rgb);
    if (found !== undefined) return found;
    const r = (rgb >> 16) & 255;
    const g = (rgb >> 8) & 255;
    const b = rgb & 255;
    let best = Infinity;
    found = 0;
    palette.forEach(([pr, pg, pb], i) => {
      const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (d < best) {
        best = d;
        found = i;
      }
    });
    nearest.set(rgb, found);
    return found;
  };
  const rows = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      rows[y * (width + 1) + 1 + x] = index((pixels[at] << 16) | (pixels[at + 1] << 8) | pixels[at + 2]);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 3, 0, 0, 0], 8);
  const out = Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('PLTE', Buffer.from(palette.flat())),
    chunk('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return out.length < png.length ? out : png;
}
