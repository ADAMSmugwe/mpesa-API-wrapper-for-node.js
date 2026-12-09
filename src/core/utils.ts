import * as crypto from 'crypto';
import {
  InvalidPhoneNumberError,
  InvalidAmountError,
  InvalidUrlError,
  ValidationError,
} from './errors';

export function formatPhoneNumber(phone: string): string {
  let cleaned = phone.replace(/\D/g, '');

  if (cleaned.startsWith('0')) {
    cleaned = '254' + cleaned.substring(1);
  } else if (cleaned.startsWith('7')) {
    cleaned = '254' + cleaned;
  } else if (cleaned.startsWith('1')) {
    cleaned = '254' + cleaned;
  }

  if (!/^254[17]\d{8}$/.test(cleaned)) {
    throw new InvalidPhoneNumberError(phone);
  }

  return cleaned;
}

export function validateAmount(amount: number): void {
  if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount)) {
    throw new InvalidAmountError(amount);
  }
}

export function validateUrl(url: string, fieldName: string): void {
  try {
    const parsedUrl = new URL(url);

    if (parsedUrl.protocol !== 'https:') {
      throw new InvalidUrlError(url, fieldName);
    }
  } catch {
    throw new InvalidUrlError(url, fieldName);
  }
}

export function generateTimestamp(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${lookup('year')}${lookup('month')}${lookup('day')}${lookup('hour')}${lookup('minute')}${lookup('second')}`;
}

export function generatePassword(shortcode: string, passkey: string, timestamp: string): string {
  const str = shortcode + passkey + timestamp;
  return Buffer.from(str).toString('base64');
}

export function generateSecurityCredential(
  initiatorPassword: string,
  publicKeyCert: string,
): string {
  if (!initiatorPassword || typeof initiatorPassword !== 'string') {
    throw new ValidationError('initiatorPassword is required');
  }
  if (!publicKeyCert || typeof publicKeyCert !== 'string') {
    throw new ValidationError('publicKeyCert PEM certificate is required');
  }

  try {
    const encrypted = crypto.publicEncrypt(
      {
        key: publicKeyCert,
        padding: crypto.constants.RSA_PKCS1_PADDING,
      },
      Buffer.from(initiatorPassword, 'utf8'),
    );
    return encrypted.toString('base64');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown encryption error';
    throw new ValidationError(`Failed to encrypt security credential: ${message}`);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function calculateBackoff(
  attempt: number,
  initialDelay: number,
  maxDelay: number,
  multiplier: number = 2,
): number {
  const delay = initialDelay * Math.pow(multiplier, attempt);
  return Math.min(delay, maxDelay);
}

const SENSITIVE_FIELDS = [
  'password',
  'passkey',
  'ckey',
  'csecret',
  'consumerkey',
  'consumersecret',
  'access_token',
  'token',
  'secret',
  'authorization',
  'securitycredential',
  'initiatorpassword',
  'privatekey',
];

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_FIELDS.some((field) => lower.includes(field));
}

function sanitizeValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeValue(item, seen));
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        sanitized[key] = '***REDACTED***';
      } else {
        sanitized[key] = sanitizeValue(entryValue, seen);
      }
    }
    return sanitized;
  } finally {
    seen.delete(value);
  }
}

export function sanitizeForLogging<T extends Record<string, unknown>>(data: T): T {
  if (data === null || typeof data !== 'object') {
    return data;
  }
  return sanitizeValue(data, new WeakSet<object>()) as T;
}

export function isValidShortcode(shortcode: string): boolean {
  return /^\d{5,7}$/.test(shortcode);
}

export function parseCallbackMetadata(
  items: Array<{ Name: string; Value: string | number }>,
): Record<string, string | number> {
  const metadata: Record<string, string | number> = {};

  for (const item of items) {
    metadata[item.Name] = item.Value;
  }

  return metadata;
}

export function validateKenyanPhoneNumber(phone: string): boolean {
  const cleaned = phone.replace(/\D/g, '');
  return /^254[17]\d{8}$/.test(cleaned);
}

export function validateRequiredFields(
  data: Record<string, unknown>,
  requiredFields: string[],
): void {
  const missingFields: string[] = [];

  for (const field of requiredFields) {
    if (data[field] === undefined || data[field] === null || data[field] === '') {
      missingFields.push(field);
    }
  }

  if (missingFields.length > 0) {
    throw new ValidationError(`Missing required fields: ${missingFields.join(', ')}`);
  }
}

export function validatePositiveAmount(amount: number, fieldName: string = 'amount'): void {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
    throw new InvalidAmountError(amount);
  }
  void fieldName;
}

export function validateShortcode(shortcode: string): void {
  if (!shortcode || typeof shortcode !== 'string') {
    throw new ValidationError('Shortcode is required and must be a string');
  }

  if (!/^\d{5,7}$/.test(shortcode)) {
    throw new ValidationError('Shortcode must be 5-7 digits');
  }
}
