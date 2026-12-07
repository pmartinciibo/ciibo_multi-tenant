const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase();
  return EMAIL_PATTERN.test(value) && value.length <= 255 ? value : null;
}

// Stores every phone number in international format, such as +15125551234.
// Numbers without a country code are treated as US numbers.
export function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 && digits[0] !== '0' ? `+${digits}` : null;
  }
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1') && /^[2-9]/.test(digits[1])) return `+${digits}`;
  return null;
}

// Login accepts an email address or a phone number in the same field.
export function parseIdentifier(input) {
  if (typeof input !== 'string') return null;
  if (input.includes('@')) {
    const email = normalizeEmail(input);
    return email ? { kind: 'email', value: email, channel: 'Email' } : null;
  }
  const phone = normalizePhone(input);
  return phone ? { kind: 'phone', value: phone, channel: 'Sms' } : null;
}
