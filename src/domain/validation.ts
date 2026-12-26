import type { CreateEmployeeInput, GeoPoint, ValidationResult } from './types';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s-]{8,15}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    return digits;
  }
  return `+${digits}`;
}

export function validateEmail(email: string): string | null {
  const clean = normalizeEmail(email);
  if (!clean) return 'Email address is required.';
  if (!EMAIL_PATTERN.test(clean)) return 'Enter a valid email address.';
  return null;
}

export function validatePhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return 'Phone number is required.';
  if (!PHONE_PATTERN.test(trimmed)) return 'Enter a valid phone number (8-15 digits).';
  return null;
}

export function validateOtp(code: string): string | null {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) {
    return 'Enter the 6-digit verification code.';
  }
  return null;
}

export function validateEmployeeInput(input: CreateEmployeeInput): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }

  const emailError = validateEmail(input.email);
  if (emailError) {
    errors.email = emailError;
  }

  const phoneError = validatePhone(input.phoneNumber);
  if (phoneError) {
    errors.phoneNumber = phoneError;
  }

  if (!input.department.trim()) {
    errors.department = 'Department is required.';
  }

  if (!input.designation.trim()) {
    errors.designation = 'Designation is required.';
  }

  if (!input.assignedZone.trim()) {
    errors.assignedZone = 'Assigned zone is required.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateGeoPoint(point: GeoPoint): ValidationResult {
  const errors: Record<string, string> = {};

  if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90) {
    errors.latitude = 'Latitude must be between -90 and 90.';
  }

  if (!Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) {
    errors.longitude = 'Longitude must be between -180 and 180.';
  }

  if (!Number.isFinite(point.accuracyMeters) || point.accuracyMeters < 0) {
    errors.accuracyMeters = 'GPS accuracy must be a non-negative number.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
