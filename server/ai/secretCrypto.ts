import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const deriveKey = async (secret: string) => await scrypt(secret, 'laras-ai-provider-key-v1', 32) as Buffer;
const encryptionSecret = (override?: string) => override ?? process.env.AI_KEY_ENCRYPTION_SECRET ?? '';

export async function encryptSecret(plainText: string, secret = encryptionSecret()): Promise<string> {
  if (!secret) throw new Error('AI_KEY_ENCRYPTION_SECRET is required to encrypt provider keys.');
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', await deriveKey(secret), nonce);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return `v1:${nonce.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${encrypted.toString('base64')}`;
}

export async function decryptSecret(value: string, secret = encryptionSecret()): Promise<string> {
  if (!secret) throw new Error('AI_KEY_ENCRYPTION_SECRET is required to decrypt provider keys.');
  if (!value.startsWith('v1:')) return value;
  const [, nonce, tag, encrypted] = value.split(':');
  if (!nonce || !tag || encrypted === undefined) throw new Error('Invalid encrypted provider key.');
  const nonceBytes = Buffer.from(nonce, 'base64');
  const tagBytes = Buffer.from(tag, 'base64');
  if (nonceBytes.length !== 12 || tagBytes.length !== 16) throw new Error('Invalid encrypted provider key.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', await deriveKey(secret), nonceBytes, { authTagLength: 16 });
  decipher.setAuthTag(tagBytes);
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]).toString('utf8');
}

export function maskSecret(value: string): string {
  return value.length <= 2 ? '••••' : `••••••••${value.slice(-2)}`;
}
