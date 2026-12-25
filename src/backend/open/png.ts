import { crc32, deflateSync } from 'node:zlib';
/** Smallest useful PNG writer: 8-bit RGBA, no filter. */
export function png(rgba: Uint8Array, w: number, h: number): Buffer {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1);
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), data]),
      out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(data.length, 0);
    b.copy(out, 4);
    out.writeUInt32BE(crc32(b) >>> 0, b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
