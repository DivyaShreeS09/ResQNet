/**
 * Checks that an upload really is a JPEG or PNG and removes metadata (GPS position, camera, comments) before storage.
 * Works on the container format only; pixels are not decoded. Returns null for anything malformed or absurdly large.
 */
const MAX_PIXELS = 100_000_000; // a tiny file can claim a picture that fills the memory of the computer that opens it
const JPEG_END = 0xd9;
export function cleanImage(b: Buffer): { mime: 'image/jpeg' | 'image/png'; data: Buffer } | null {
  if (
    b.length > 24 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    const keep = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const len = b.readUInt32BE(i),
        type = b.toString('latin1', i + 4, i + 8),
        end = i + 12 + len;
      if (end > b.length) return null;
      if (type === 'IHDR' && (len < 8 || b.readUInt32BE(i + 8) * b.readUInt32BE(i + 12) > MAX_PIXELS))
        return null;
      if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'sRGB', 'cHRM'].includes(type))
        keep.push(b.subarray(i, end));
      if (type === 'IEND') return { mime: 'image/png', data: Buffer.concat(keep) }; // anything after the end marker is dropped
      i = end;
    }
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    const keep = [b.subarray(0, 2)];
    let i = 2,
      scanned = false;
    while (i + 2 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m === JPEG_END) {
        if (!scanned) return null;
        keep.push(b.subarray(i, i + 2));
        return { mime: 'image/jpeg', data: Buffer.concat(keep) };
      } // the first real end: phones append a second picture with its own GPS position after it
      if (i + 4 > b.length) return null;
      const len = b.readUInt16BE(i + 2);
      const end = i + 2 + len;
      if (len < 2 || end > b.length) return null;
      if (m >= 0xc0 && m <= 0xc3 && (len < 8 || b.readUInt16BE(i + 5) * b.readUInt16BE(i + 7) > MAX_PIXELS))
        return null;
      if (m === 0xda) {
        // image data runs to the next marker; FF00 is a data byte and FFD0..FFD7 only separate blocks
        let j = end;
        while (
          j + 1 < b.length &&
          !(b[j] === 0xff && b[j + 1] !== 0 && b[j + 1] !== 0xff && !(b[j + 1] >= 0xd0 && b[j + 1] <= 0xd7))
        )
          j++;
        if (j + 1 >= b.length) return null;
        keep.push(b.subarray(i, j));
        scanned = true;
        i = j;
        continue;
      }
      const thumbnail = m === 0xe0 && b.toString('latin1', i + 4, i + 8) === 'JFXX';
      if (!(thumbnail || (m >= 0xe1 && m <= 0xef && m !== 0xee) || m === 0xfe)) keep.push(b.subarray(i, end)); // drop APP1..APP15 (Exif, XMP) and comments; APP14 carries colour information
      i = end;
    }
  }
  return null;
}
