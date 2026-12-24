/**
 * Checks that an upload really is a JPEG or PNG and removes metadata (GPS position, camera, comments) before storage.
 * Works on the container format only; pixels are not decoded. Returns null for anything malformed.
 */
export function cleanImage(b: Buffer): { mime: 'image/jpeg' | 'image/png'; data: Buffer } | null {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const keep = [b.subarray(0, 8)]; let i = 8;
    while (i + 12 <= b.length) {
      const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), end = i + 12 + len;
      if (end > b.length) return null;
      if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'sRGB', 'cHRM'].includes(type)) keep.push(b.subarray(i, end));
      if (type === 'IEND') return { mime: 'image/png', data: Buffer.concat(keep) };       // anything after the end marker is dropped
      i = end;
    }
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    const keep = [b.subarray(0, 2)]; let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]; if (m === 0xff) { i++; continue; }
      const len = b.readUInt16BE(i + 2); const end = i + 2 + len; if (len < 2 || end > b.length) return null;
      if (m === 0xda) {                                                                      // image data runs to the last end marker
        const eoi = b.lastIndexOf(Buffer.from([0xff, 0xd9])); if (eoi < end) return null;
        keep.push(b.subarray(i, eoi + 2)); return { mime: 'image/jpeg', data: Buffer.concat(keep) };
      }
      if (!((m >= 0xe1 && m <= 0xef && m !== 0xee) || m === 0xfe)) keep.push(b.subarray(i, end));   // drop APP1..APP15 (Exif, XMP) and comments; APP14 carries colour information
      i = end;
    }
  }
  return null;
}
