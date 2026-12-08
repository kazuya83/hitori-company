// アプリアイコンの元画像（1024x1024 PNG）を作る。`npx tauri icon app-icon.png` の入力になる。
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const S = 1024;
const px = Buffer.alloc(S * S * 4);
const set = (x, y, [r, g, b, a = 255]) => {
  const i = (y * S + x) * 4;
  px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
};
const inRound = (x, y, x0, y0, x1, y1, rad) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + rad), x1 - rad);
  const cy = Math.min(Math.max(y, y0 + rad), y1 - rad);
  return (x - cx) ** 2 + (y - cy) ** 2 <= rad ** 2;
};
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (!inRound(x, y, 64, 64, 960, 960, 200)) { set(x, y, [0, 0, 0, 0]); continue; }
    // 背景: 上から下へ青のグラデーション
    const t = y / S;
    let c = [Math.round(56 + 20 * t), Math.round(98 - 30 * t), Math.round(220 - 40 * t)];
    // ビル
    if (inRound(x, y, 300, 250, 724, 860, 36)) c = [245, 247, 252];
    // 窓（3 列 x 4 段）。1 つだけ光らせて「働いている社員」に
    for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
      const wx = 360 + k * 112, wy = 310 + r * 120;
      if (inRound(x, y, wx, wy, wx + 80, wy + 80, 14)) c = r === 1 && k === 1 ? [255, 196, 64] : [120, 150, 210];
    }
    // ドア
    if (inRound(x, y, 470, 780, 554, 860, 10)) c = [70, 90, 140];
    set(x, y, c);
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(process.argv[2] ?? "app-icon.png", Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
]));
