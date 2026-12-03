/**
 * Reads what an uploaded picture really is, from its own bytes (the file name and the browser's
 * type are not trusted): { type: 'png' | 'jpeg', width, height }, or null for anything else.
 */
export function imageInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => buf[i] === b)) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return width > 0 && height > 0 ? { type: "png", width, height } : null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i += 1; // fill byte
        continue;
      }
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isSof) {
        const height = buf.readUInt16BE(i + 5);
        const width = buf.readUInt16BE(i + 7);
        return width > 0 && height > 0 ? { type: "jpeg", width, height } : null;
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
