import type {
  CreateEmployeeInput,
  GeoPoint,
  RegisterCompanyInput,
  ValidationResult,
} from './types';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s-]{8,15}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (!digits) return '';
  return digits.startsWith('+') ? digits : `+${digits}`;
}

export function normalizeEmployeeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '-');
}

export function validateEmail(email: string, required = true): string | null {
  const clean = normalizeEmail(email);
  if (!clean) return required ? 'Email address is required.' : null;
  if (!EMAIL_PATTERN.test(clean)) return 'Enter a valid email address.';
  return null;
}

export function validatePhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return 'Mobile number is required.';
  if (!PHONE_PATTERN.test(trimmed)) return 'Enter a valid mobile number (8-15 digits).';
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  return null;
}

export function validateOtp(code: string): string | null {
  if (!/^\d{6}$/.test(code.trim())) {
    return 'Enter the 6-digit verification code.';
  }
  return null;
}

export function validateHexColor(color: string): string | null {
  if (!HEX_COLOR_PATTERN.test(color.trim())) {
    return 'Enter a 6-digit hex color (e.g. #1d4ed8).';
  }
  return null;
}

export function validateCompanyRegistration(input: RegisterCompanyInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.companyName.trim().length < 2) {
    errors.companyName = 'Company name must be at least 2 characters.';
  }
  if (input.adminName.trim().length < 2) {
    errors.adminName = 'Administrator name must be at least 2 characters.';
  }
  const emailError = validateEmail(input.email);
  if (emailError) errors.email = emailError;
  const passError = validatePassword(input.password);
  if (passError) errors.password = passError;

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateEmployeeInput(input: CreateEmployeeInput): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }

  const emailError = validateEmail(input.email ?? '', false);
  if (emailError) errors.email = emailError;

  const phoneError = validatePhone(input.phoneNumber);
  if (phoneError) errors.phoneNumber = phoneError;

  if (input.password !== undefined && input.password.length > 0) {
    const passError = validatePassword(input.password);
    if (passError) errors.password = passError;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateGeoPoint(
  point: GeoPoint,
  maxAccuracyMeters?: number
): ValidationResult {
  const errors: Record<string, string> = {};

  if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90) {
    errors.latitude = 'Latitude must be between -90 and 90.';
  }

  if (!Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) {
    errors.longitude = 'Longitude must be between -180 and 180.';
  }

  if (!Number.isFinite(point.accuracyMeters) || point.accuracyMeters < 0) {
    errors.accuracyMeters = 'GPS accuracy must be a non-negative number.';
  } else if (
    maxAccuracyMeters !== undefined &&
    point.accuracyMeters > maxAccuracyMeters
  ) {
    errors.accuracyMeters = `GPS accuracy (±${Math.round(point.accuracyMeters)}m) exceeds limit (±${maxAccuracyMeters}m).`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/** Cleans an hourly pay rate typed by an admin: not negative, two decimals at most. */
export function normalizeHourlyRate(value: number | undefined | null): number {
  if (value === undefined || value === null || Number.isNaN(value)) return 0;
  if (!Number.isFinite(value) || value < 0 || value > 100000) {
    throw new Error('Salary per hour must be between 0 and 100000.');
  }
  return Math.round(value * 100) / 100;
}
