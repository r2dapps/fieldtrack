import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const firestoreRules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
const storageRules = readFileSync(resolve(process.cwd(), 'storage.rules'), 'utf8');

describe('static security rules verification', () => {
  it('enforces strict multi-tenant isolation in firestore.rules', () => {
    expect(firestoreRules).toContain('request.auth.token.tenantId == tenantId');
    expect(firestoreRules).toContain('match /attendance_sessions/{sessionId}');
    expect(firestoreRules).toMatch(/match \/attendance_sessions\/\{sessionId\}[\s\S]*allow write: if false;/);
    expect(firestoreRules).toMatch(/match \/login_identifiers\/\{identifierKey\}[\s\S]*allow read, write: if false;/);
    expect(firestoreRules).toMatch(/match \/company_codes\/\{code\}[\s\S]*allow read, write: if false;/);
    expect(firestoreRules).toMatch(/match \/rate_limits\/\{bucket\}[\s\S]*allow read, write: if false;/);
  });

  it('enforces 2 MB image limit, JPEG/WebP MIME, no overwrite, and tenant scoping in storage.rules', () => {
    expect(storageRules).toContain('2 * 1024 * 1024');
    expect(storageRules).toContain("image/jpeg");
    expect(storageRules).toContain("image/webp");
    expect(storageRules).toContain('resource == null');
    expect(storageRules).toContain('allow update: if false;');
    expect(storageRules).toContain('request.auth.uid == employeeUid');
    expect(storageRules).toContain('request.auth.token.tenantId == tenantId');
  });
});
