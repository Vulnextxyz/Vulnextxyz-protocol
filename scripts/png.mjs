import fs from 'node:fs';
import zlib from 'node:zlib';

export function decode(file) {
  const b = fs.readFileSync(file);
  let p = 8, w, h, depth, type, interlace; const idat = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; interlace = d[12]; }
    if (t === 'IDAT') idat.push(d);
    p += 12 + n;
  }
  if (depth !== 8 || type !== 6 || interlace) throw new Error('expected 8-bit non-interlaced RGBA: ' + file);
  const raw = zlib.inflateSync(Buffer.concat(idat)), s = w * 4, px = Buffer.alloc(s * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (s + 1)];
    for (let x = 0; x < s; x++) {
      let v = raw[y * (s + 1) + 1 + x];
      const a = x >= 4 ? px[y * s + x - 4] : 0, u = y ? px[(y - 1) * s + x] : 0, c = y && x >= 4 ? px[(y - 1) * s + x - 4] : 0;
      if (filter === 1) v += a; else if (filter === 2) v += u; else if (filter === 3) v += (a + u) >> 1;
      else if (filter === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      px[y * s + x] = v & 255;
    }
  }
  return { w, h, px };
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const byte of buf) c = CRC[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
export function encode({ w, h, px }) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export function bbox({ w, h, px }) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Premultiplied box filter: transparent pure-black pixels must not darken the white edge.
export function resize(img, box, W) {
  const H = Math.round((box.h * W) / box.w), px = Buffer.alloc(W * H * 4);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const ax = box.x + Math.floor((X * box.w) / W), bx = Math.max(box.x + Math.floor(((X + 1) * box.w) / W), ax + 1);
    const ay = box.y + Math.floor((Y * box.h) / H), by = Math.max(box.y + Math.floor(((Y + 1) * box.h) / H), ay + 1);
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) {
      const o = (y * img.w + x) * 4, al = img.px[o + 3];
      r += img.px[o] * al; g += img.px[o + 1] * al; b += img.px[o + 2] * al; a += al; n++;
    }
    const o = (Y * W + X) * 4;
    if (a) { px[o] = Math.round(r / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); px[o + 3] = Math.round(a / n); }
  }
  return { w: W, h: H, px };
}

// Outline of the alpha >= 128 region, walked along pixel edges, then simplified (Douglas-Peucker).
export function trace({ w, h, px }, tolerance) {
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && px[(y * w + x) * 4 + 3] >= 128;
  const edges = new Map();
  const add = (ax, ay, bx, by) => { const k = ax + ',' + ay; if (!edges.has(k)) edges.set(k, []); edges.get(k).push([bx, by]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) {
    if (!on(x, y - 1)) add(x, y, x + 1, y);
    if (!on(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!on(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!on(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops = [];
  while (edges.size) {
    let key = edges.keys().next().value; const loop = [];
    while (edges.has(key)) {
      const list = edges.get(key), next = list.pop();
      if (!list.length) edges.delete(key);
      loop.push(key.split(',').map(Number)); key = next.join(',');
    }
    if (loop.length > 16) loops.push(loop);
  }
  const simplify = (pts) => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts.at(-1); let far = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i], len = Math.hypot(bx - ax, by - ay);
      const d = len ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len : Math.hypot(x - ax, y - ay);
      if (d > far) { far = d; at = i; }
    }
    return far > tolerance ? [...simplify(pts.slice(0, at + 1)).slice(0, -1), ...simplify(pts.slice(at))] : [pts[0], pts.at(-1)];
  };
  return loops.map((l) => simplify([...l, l[0]]).slice(0, -1));
}
