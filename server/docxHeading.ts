/** Reads the first lines of a Word file to see which chapter it names. Broken or odd files simply give null. */
import zlib from 'node:zlib';
import { headingInText, type SheetHeading } from '../src/shared/fileTidy.ts';

const MAX_XML_BYTES = 5 * 1024 * 1024;

function documentXml(zip: Buffer): string | null {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) return null;
  const entries = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < entries; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === 'word/document.xml') {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + packed);
      if (method === 0) return data.toString('utf8');
      return method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX_XML_BYTES }).toString('utf8') : null;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

export function readDocxHeading(file: Buffer): SheetHeading | null {
  try {
    const xml = documentXml(file);
    return xml ? headingInText(xml.replace(/<\/w:p>/g, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()) : null;
  } catch {
    return null;
  }
}
