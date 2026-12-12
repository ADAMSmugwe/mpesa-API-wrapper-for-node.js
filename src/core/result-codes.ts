export const DARAJA_RESULT_CODES: Readonly<Record<string, string>> = {
  '0': 'Success',
  '1': 'Insufficient Balance',
  '17': 'Internal Failure',
  '1001': 'Unable to Lock Subscriber',
  '1019': 'Transaction Expired',
  '1025': 'Error Sending Push Request',
  '1032': 'Request Cancelled by User',
  '1037': 'DS Timeout / User Unreachable',
  '2001': 'Invalid Initiator Information / Wrong PIN',
  '9999': 'Request Error',
};

const RETRYABLE_RESULT_CODES = new Set<string>(['17', '1001', '1025', '1037', '9999']);

function normalizeCode(code: number | string): string {
  return String(code).trim();
}

export function describeResultCode(code: number | string): string {
  const normalized = normalizeCode(code);
  return DARAJA_RESULT_CODES[normalized] ?? `Unknown Daraja ResultCode (${normalized})`;
}

export function isSuccessResult(code: number | string): boolean {
  return normalizeCode(code) === '0';
}

export function isUserCancelledResult(code: number | string): boolean {
  return normalizeCode(code) === '1032';
}

export function isRetryableResult(code: number | string): boolean {
  return RETRYABLE_RESULT_CODES.has(normalizeCode(code));
}
