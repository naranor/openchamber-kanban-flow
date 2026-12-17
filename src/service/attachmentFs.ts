import path from 'node:path';

const STRICT_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function decodeContentBase64(contentBase64: string): Uint8Array {
  if (
    contentBase64.trim() !== contentBase64 ||
    (contentBase64 !== '' && !STRICT_BASE64.test(contentBase64))
  ) {
    throw new Error('Invalid contentBase64');
  }
  if (contentBase64 === '') {
    return new Uint8Array(0);
  }
  const binary = atob(contentBase64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeContentBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function attachmentAbsolutePath(dataDir: string, relativePath: string): string {
  const root = path.resolve(dataDir);
  const absolutePath = path.resolve(dataDir, relativePath);
  const rel = path.relative(root, absolutePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Attachment path escapes data directory');
  }
  return absolutePath;
}

export function attachmentFilePath(dataDir: string, attachmentId: string): string {
  if (attachmentId.includes('/') || attachmentId.includes('\\') || attachmentId.includes('..')) {
    throw new Error('Attachment path escapes data directory');
  }
  return attachmentAbsolutePath(dataDir, `attachments/${attachmentId}`);
}

export function isSafeAttachmentBasename(name: string): boolean {
  return name !== '' && !name.includes('/') && !name.includes('\\') && !name.includes('..');
}
