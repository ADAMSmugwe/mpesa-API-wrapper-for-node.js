/**
 * Tests for utility functions
 */

import * as crypto from 'crypto';
import {
  formatPhoneNumber,
  validateAmount,
  validateUrl,
  generateTimestamp,
  generatePassword,
  generateSecurityCredential,
  calculateBackoff,
  sanitizeForLogging,
  isValidShortcode,
  parseCallbackMetadata,
  validateKenyanPhoneNumber,
  validateRequiredFields,
  validatePositiveAmount,
  validateShortcode,
} from '../src/core/utils';
import {
  InvalidPhoneNumberError,
  InvalidAmountError,
  InvalidUrlError,
  ValidationError,
} from '../src/core/errors';

describe('Utils - formatPhoneNumber', () => {
  it('should format phone number starting with 0', () => {
    expect(formatPhoneNumber('0712345678')).toBe('254712345678');
  });

  it('should format phone number starting with 7', () => {
    expect(formatPhoneNumber('712345678')).toBe('254712345678');
  });

  it('should format phone number starting with 1', () => {
    expect(formatPhoneNumber('112345678')).toBe('254112345678');
  });

  it('should format phone number starting with +254', () => {
    expect(formatPhoneNumber('+254712345678')).toBe('254712345678');
    expect(formatPhoneNumber('+254112345678')).toBe('254112345678');
  });

  it('should accept phone number already in correct format', () => {
    expect(formatPhoneNumber('254712345678')).toBe('254712345678');
  });

  it('should handle phone numbers with spaces and dashes', () => {
    expect(formatPhoneNumber('0712-345-678')).toBe('254712345678');
    expect(formatPhoneNumber('0712 345 678')).toBe('254712345678');
  });

  it('should throw error for invalid phone number', () => {
    expect(() => formatPhoneNumber('123')).toThrow(InvalidPhoneNumberError);
    expect(() => formatPhoneNumber('0612345678')).toThrow(InvalidPhoneNumberError);
    expect(() => formatPhoneNumber('254612345678')).toThrow(InvalidPhoneNumberError);
  });

  it('should accept both 7 and 1 prefixes', () => {
    expect(formatPhoneNumber('0712345678')).toBe('254712345678');
    expect(formatPhoneNumber('0112345678')).toBe('254112345678');
  });
});

describe('Utils - validateAmount', () => {
  it('should accept valid integer amounts >= 1', () => {
    expect(() => validateAmount(100)).not.toThrow();
    expect(() => validateAmount(1)).not.toThrow();
  });

  it('should throw InvalidAmountError for invalid or decimal amounts', () => {
    expect(() => validateAmount(0)).toThrow(InvalidAmountError);
    expect(() => validateAmount(-10)).toThrow(InvalidAmountError);
    expect(() => validateAmount(0.01)).toThrow(InvalidAmountError);
    expect(() => validateAmount(10.5)).toThrow(InvalidAmountError);
    expect(() => validateAmount(NaN)).toThrow(InvalidAmountError);
    expect(() => validateAmount(Infinity)).toThrow(InvalidAmountError);
  });
});

describe('Utils - validateUrl', () => {
  it('should accept valid HTTPS URLs', () => {
    expect(() => validateUrl('https://example.com', 'testUrl')).not.toThrow();
    expect(() => validateUrl('https://example.com/path/to/callback', 'testUrl')).not.toThrow();
  });

  it('should throw error for HTTP URLs', () => {
    expect(() => validateUrl('http://example.com', 'testUrl')).toThrow(InvalidUrlError);
  });

  it('should throw error for invalid URLs', () => {
    expect(() => validateUrl('not-a-url', 'testUrl')).toThrow(InvalidUrlError);
    expect(() => validateUrl('ftp://example.com', 'testUrl')).toThrow(InvalidUrlError);
  });
});

describe('Utils - generateTimestamp', () => {
  it('should generate timestamp in Africa/Nairobi (UTC+3) regardless of local timezone', () => {
    const timestamp = generateTimestamp(new Date('2024-01-15T07:30:45Z'));
    expect(timestamp).toBe('20240115103045');
  });

  it('should roll over day boundary in EAT (UTC+3)', () => {
    const timestamp = generateTimestamp(new Date('2024-01-15T22:30:45Z'));
    expect(timestamp).toBe('20240116013045');
  });

  it('should use current time when no date provided', () => {
    const timestamp = generateTimestamp();
    expect(timestamp).toMatch(/^\d{14}$/);
  });

  it('should pad single digits correctly in EAT', () => {
    const timestamp = generateTimestamp(new Date('2024-01-05T05:05:09Z'));
    expect(timestamp).toBe('20240105080509');
  });
});

describe('Utils - generatePassword', () => {
  it('should generate correct password', () => {
    const shortcode = '174379';
    const passkey = 'testpasskey';
    const timestamp = '20240115103045';

    const password = generatePassword(shortcode, passkey, timestamp);
    const expected = Buffer.from(shortcode + passkey + timestamp).toString('base64');

    expect(password).toBe(expected);
  });
});

describe('Utils - generateSecurityCredential', () => {
  const { publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  it('should encrypt initiator password with RSA public key certificate', () => {
    const password = 'SafaricomInitiatorPassword!';
    const encrypted1 = generateSecurityCredential(password, publicKey);
    const encrypted2 = generateSecurityCredential(password, publicKey);

    expect(typeof encrypted1).toBe('string');
    expect(encrypted1).not.toBe(Buffer.from(password).toString('base64'));
    expect(Buffer.from(encrypted1, 'base64').length).toBe(256);
    expect(encrypted1).not.toBe(encrypted2);
  });

  it('should throw ValidationError for missing inputs or invalid PEM', () => {
    expect(() => generateSecurityCredential('', publicKey)).toThrow(ValidationError);
    expect(() => generateSecurityCredential('secret', '')).toThrow(ValidationError);
    expect(() => generateSecurityCredential('secret', 'not-a-valid-pem')).toThrow(ValidationError);
  });
});

describe('Utils - calculateBackoff', () => {
  it('should calculate exponential backoff correctly', () => {
    expect(calculateBackoff(0, 1000, 10000)).toBe(1000);
    expect(calculateBackoff(1, 1000, 10000)).toBe(2000);
    expect(calculateBackoff(2, 1000, 10000)).toBe(4000);
    expect(calculateBackoff(3, 1000, 10000)).toBe(8000);
  });

  it('should respect maximum delay', () => {
    expect(calculateBackoff(10, 1000, 5000)).toBe(5000);
    expect(calculateBackoff(20, 1000, 10000)).toBe(10000);
  });

  it('should use custom multiplier', () => {
    expect(calculateBackoff(1, 1000, 50000, 3)).toBe(3000);
    expect(calculateBackoff(2, 1000, 50000, 3)).toBe(9000);
  });
});

describe('Utils - sanitizeForLogging', () => {
  it('should redact all sensitive fields', () => {
    const data = {
      username: 'testuser',
      password: 'secret123',
      passkey: 'pk',
      cKey: 'key123',
      cSecret: 'sec123',
      consumerKey: 'ck',
      consumerSecret: 'cs',
      access_token: 'tok',
      token: 'bearer',
      secret: 's',
      authorization: 'Bearer xyz',
      securityCredential: 'cred',
      initiatorPassword: 'init',
      privateKey: 'priv',
      amount: 100,
    };

    const sanitized = sanitizeForLogging(data);

    expect(sanitized.username).toBe('testuser');
    expect(sanitized.amount).toBe(100);
    expect(sanitized.password).toBe('***REDACTED***');
    expect(sanitized.passkey).toBe('***REDACTED***');
    expect(sanitized.cKey).toBe('***REDACTED***');
    expect(sanitized.cSecret).toBe('***REDACTED***');
    expect(sanitized.consumerKey).toBe('***REDACTED***');
    expect(sanitized.consumerSecret).toBe('***REDACTED***');
    expect(sanitized.access_token).toBe('***REDACTED***');
    expect(sanitized.token).toBe('***REDACTED***');
    expect(sanitized.secret).toBe('***REDACTED***');
    expect(sanitized.authorization).toBe('***REDACTED***');
    expect(sanitized.securityCredential).toBe('***REDACTED***');
    expect(sanitized.initiatorPassword).toBe('***REDACTED***');
    expect(sanitized.privateKey).toBe('***REDACTED***');
  });

  it('should handle nested objects and arrays of objects', () => {
    const data = {
      user: {
        name: 'John',
        password: 'secret',
      },
      items: [{ authorization: 'Bearer abc', id: 1 }],
      apiKey: 'key123',
    };

    const sanitized = sanitizeForLogging(data);

    expect(sanitized.user.name).toBe('John');
    expect(sanitized.user.password).toBe('***REDACTED***');
    expect(sanitized.items[0].authorization).toBe('***REDACTED***');
    expect(sanitized.items[0].id).toBe(1);
  });

  it('should safely handle circular references', () => {
    const circular: Record<string, unknown> = {
      name: 'node',
      token: 'secret-token',
    };
    circular.self = circular;

    const sanitized = sanitizeForLogging(circular);

    expect(sanitized.name).toBe('node');
    expect(sanitized.token).toBe('***REDACTED***');
    expect(sanitized.self).toBe('[Circular]');
  });
});

describe('Utils - validators & helpers', () => {
  it('should accept valid shortcodes', () => {
    expect(isValidShortcode('174379')).toBe(true);
    expect(isValidShortcode('12345')).toBe(true);
    expect(isValidShortcode('1234567')).toBe(true);
  });

  it('should reject invalid shortcodes', () => {
    expect(isValidShortcode('1234')).toBe(false);
    expect(isValidShortcode('12345678')).toBe(false);
    expect(isValidShortcode('abc123')).toBe(false);
  });

  it('should validate Kenyan phone numbers', () => {
    expect(validateKenyanPhoneNumber('254712345678')).toBe(true);
    expect(validateKenyanPhoneNumber('254112345678')).toBe(true);
    expect(validateKenyanPhoneNumber('0712345678')).toBe(false);
  });

  it('should throw ValidationError for missing required fields', () => {
    expect(() => validateRequiredFields({ a: 'ok', b: '' }, ['a', 'b'])).toThrow(ValidationError);
    expect(() => validateRequiredFields({ a: 'ok', b: 'yes' }, ['a', 'b'])).not.toThrow();
  });

  it('should validate positive integer amounts', () => {
    expect(() => validatePositiveAmount(100)).not.toThrow();
    expect(() => validatePositiveAmount(0)).toThrow(InvalidAmountError);
    expect(() => validatePositiveAmount(10.5)).toThrow(InvalidAmountError);
  });

  it('should validate shortcode with ValidationError', () => {
    expect(() => validateShortcode('174379')).not.toThrow();
    expect(() => validateShortcode('')).toThrow(ValidationError);
    expect(() => validateShortcode('123')).toThrow(ValidationError);
  });
});

describe('Utils - parseCallbackMetadata', () => {
  it('should parse metadata items correctly', () => {
    const items = [
      { Name: 'Amount', Value: 100 },
      { Name: 'PhoneNumber', Value: '254712345678' },
    ];

    const parsed = parseCallbackMetadata(items);

    expect(parsed.Amount).toBe(100);
    expect(parsed.PhoneNumber).toBe('254712345678');
  });

  it('should handle empty array', () => {
    const parsed = parseCallbackMetadata([]);
    expect(parsed).toEqual({});
  });
});
