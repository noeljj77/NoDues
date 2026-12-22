/**
 * Just enough of the .zip format for backups. Files go in uncompressed (photos already are), and
 * one file is read at a time, so a large backup never has to fit in memory at once.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** The date every entry carries: 1 January 2026. The real date is in the file name. */
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const MAX_COMMENT = 0xffff;

export class ZipError extends Error {}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Collects files, then hands back the finished .zip. */
export class ZipWriter {
  private parts: Blob[] = [];
  private central: Uint8Array<ArrayBuffer>[] = [];
  private offset = 0;

  add(name: string, bytes: Uint8Array<ArrayBuffer>): void {
    const nameBytes = new TextEncoder().encode(name);
    const crc = crc32(bytes);
    // The fields both headers share, from "version needed" to "extra length".
    const common = (view: DataView, at: number) => {
      view.setUint16(at, 20, true);
      view.setUint16(at + 2, 0x0800, true); // names are UTF-8
      view.setUint16(at + 8, DOS_DATE, true);
      view.setUint32(at + 10, crc, true);
      view.setUint32(at + 14, bytes.length, true);
      view.setUint32(at + 18, bytes.length, true);
      view.setUint16(at + 22, nameBytes.length, true);
    };

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, LOCAL, true);
    common(localView, 4);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, CENTRAL, true);
    centralView.setUint16(4, 20, true);
    common(centralView, 6);
    centralView.setUint32(42, this.offset, true);
    central.set(nameBytes, 46);

    this.parts.push(new Blob([local, bytes]));
    this.central.push(central);
    this.offset += local.length + bytes.length;
    if (this.offset > 0xffffffff || this.central.length > 0xffff) {
      throw new ZipError('Too much for one .zip file.');
    }
  }

  finish(): Blob {
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, END, true);
    view.setUint16(8, this.central.length, true);
    view.setUint16(10, this.central.length, true);
    view.setUint32(
      12,
      this.central.reduce((sum, c) => sum + c.length, 0),
      true,
    );
    view.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...this.central, end], { type: 'application/zip' });
  }
}

interface Entry {
  method: number;
  crc: number;
  size: number;
  offset: number;
}

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

async function inflate(blob: Blob): Promise<ArrayBuffer> {
  return new Response(
    blob.stream().pipeThrough(new DecompressionStream('deflate-raw')),
  ).arrayBuffer();
}

/** Reads files out of a .zip, including one that was unpacked and compressed again. */
export class ZipReader {
  private constructor(
    private readonly blob: Blob,
    private readonly entries: Map<string, Entry>,
  ) {}

  static async open(blob: Blob): Promise<ZipReader> {
    try {
      const tailStart = Math.max(0, blob.size - 22 - MAX_COMMENT);
      const tail = await viewOf(blob.slice(tailStart));
      let end = tail.byteLength - 22;
      while (end >= 0 && tail.getUint32(end, true) !== END) end--;
      if (end < 0) throw new ZipError('Not a .zip file.');
      const count = tail.getUint16(end + 10, true);
      const size = tail.getUint32(end + 12, true);
      const start = tail.getUint32(end + 16, true);
      const directory = await viewOf(blob.slice(start, start + size));

      const entries = new Map<string, Entry>();
      let at = 0;
      for (let i = 0; i < count; i++) {
        if (directory.getUint32(at, true) !== CENTRAL) throw new ZipError('Damaged .zip file.');
        const nameLength = directory.getUint16(at + 28, true);
        const name = new TextDecoder().decode(
          new Uint8Array(directory.buffer, at + 46, nameLength),
        );
        entries.set(name, {
          method: directory.getUint16(at + 10, true),
          crc: directory.getUint32(at + 16, true),
          size: directory.getUint32(at + 20, true),
          offset: directory.getUint32(at + 42, true),
        });
        at +=
          46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
      }
      return new ZipReader(blob, entries);
    } catch (error) {
      // Reading past the end of a cut-off file is a RangeError.
      if (error instanceof RangeError) throw new ZipError('Damaged .zip file.');
      throw error;
    }
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  /** One file's bytes, or null if it isn't there or doesn't match its checksum. */
  async read(name: string): Promise<ArrayBuffer | null> {
    const entry = this.entries.get(name);
    if (!entry || (entry.method !== 0 && entry.method !== 8)) return null;
    try {
      const header = await viewOf(this.blob.slice(entry.offset, entry.offset + 30));
      if (header.getUint32(0, true) !== LOCAL) return null;
      const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      const packed = this.blob.slice(start, start + entry.size);
      const bytes = entry.method === 8 ? await inflate(packed) : await packed.arrayBuffer();
      return crc32(new Uint8Array(bytes)) === entry.crc ? bytes : null;
    } catch {
      return null;
    }
  }
}
