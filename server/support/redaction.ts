const KEYWORD = '(?:password|passwd|pass|pwd|pw|kata[\\s.-]+sandi|katasandi|sandi|pin|token|otp|kode)(?:nya)?';
export function redactSecrets(body: string): string {
  let value = body.normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
  value = value.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${KEYWORD}(?:\\s+(?:saya|aku))?\\s*(?::|=|-|\\s+adalah\\b|\\s+is\\b)[^\\n]{0,200}`, 'giu'), '[dihapus]');
  value = value.replace(new RegExp(`(?<![\\p{L}\\p{N}_])(${KEYWORD})(?![\\p{L}\\p{N}_])\\s+(?:(saya|aku)\\s+)?([^\\s]+)`, 'giu'), (_m, word: string, pronoun: string | undefined, secret: string) => {
    const credential = /^(?:password|passwd|pass|pwd|pw)/iu.test(word) && Boolean(pronoun);
    return credential || /^token(?:nya)?$/iu.test(word) || /\d/.test(secret) || secret.length >= 20 ? '[dihapus]' : `${word} ${secret}`;
  });
  value = value.replace(/(?<![\p{L}\p{N}_])(?!(?:19|20)\d{2}(?!\d))(?!(?:[01]?\d|2[0-3]):[0-5]\d\b)\d{4,8}\b/gu, '[dihapus]');
  value = [...value].slice(0, 1000).join('');
  return value;
}
