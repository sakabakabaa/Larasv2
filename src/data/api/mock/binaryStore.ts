/**
 * Lightweight in-memory binary blob storage for Mock API mode so uploaded
 * course files and student submission attachments can be previewed in-session.
 */

export interface MockStoredBinary {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

const mockBinaryMap = new Map<string, MockStoredBinary>();

export function decodeBase64ToBytes(rawBase64: string): Uint8Array | null {
  try {
    const clean = rawBase64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!clean) return null;
    const binaryStr = atob(clean);
    const out = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      out[i] = binaryStr.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function storeMockBinary(key: string, entry: MockStoredBinary): void {
  mockBinaryMap.set(key, entry);
}

export function getMockBinary(key: string): MockStoredBinary | undefined {
  return mockBinaryMap.get(key);
}
