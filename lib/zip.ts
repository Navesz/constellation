const encoder = new TextEncoder();

let table: Uint32Array | null = null;

function crc32(bytes: Uint8Array) {
  table ??= Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    return value;
  });
  let sum = 0xffffffff;
  for (const byte of bytes) sum = table[(sum ^ byte) & 0xff] ^ (sum >>> 8);
  return (sum ^ 0xffffffff) >>> 0;
}

/** Fields of a ZIP record, as [value, size in bytes], least significant byte first. */
function record(...fields: [value: number, size: 2 | 4][]) {
  const bytes = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [value, size] of fields) {
    if (size === 4) view.setUint32(at, value, true);
    else view.setUint16(at, value, true);
    at += size;
  }
  return bytes;
}

/**
 * One file with several text files inside, by path, stored without compression.
 * A browser asks before it saves many files at once; one archive is one download.
 */
export function zipFiles(files: ReadonlyMap<string, string>, date: Date) {
  const day = ((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const index: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const [path, text] of files) {
    const [name, contents] = [encoder.encode(path), encoder.encode(text)];
    // Version 2.0, names in UTF-8, stored as they are.
    const about: Parameters<typeof record> = [
      [20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2],
      [crc32(contents), 4], [contents.length, 4], [contents.length, 4], [name.length, 2], [0, 2],
    ];
    const local = [record([0x04034b50, 4], ...about), name, contents];
    index.push(record([0x02014b50, 4], [20, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name);
    parts.push(...local);
    offset += local.reduce((sum, { length }) => sum + length, 0);
  }

  const indexSize = index.reduce((sum, { length }) => sum + length, 0);
  const end = record([0x06054b50, 4], [0, 2], [0, 2], [files.size, 2], [files.size, 2], [indexSize, 4], [offset, 4], [0, 2]);
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}
