import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { normalizeEmail, normalizePhone, parseIdentifier } from '../../src/contact.js';
import { AppError, errorBody, toAppError, validationError } from '../../src/errors.js';
import { paginated, parsePagination } from '../../src/pagination.js';
import { combineRights, hasAnyRight, hasRight, Rights } from '../../src/rights.js';
import { escapeHtml, hmac, safeEqual, scriptJson, sixDigitCode } from '../../src/security.js';
import { userFitsScope } from '../../src/auth/session.js';

describe('rights', () => {
  it('combines enabled roles only', () => {
    expect(combineRights([{ Rights: 2 }, { Rights: 24 }, { Rights: 4, Status: 'Disabled' }])).toBe(26);
  });
  it('gives Owner and root users every right', () => {
    expect(hasRight({ rights: Rights.Owner }, 16)).toBe(true);
    expect(hasRight({ isRoot: true, rights: 0 }, 2)).toBe(true);
  });
  it('requires every bit asked for', () => {
    const manager = { rights: 26 };
    expect(hasRight(manager, Rights.ManageUsers)).toBe(true);
    expect(hasRight(manager, 4)).toBe(false);
    expect(hasRight(manager, 0)).toBe(false);
    expect(hasAnyRight(manager, [4, 8])).toBe(true);
    expect(hasRight(null, 2)).toBe(false);
  });
});

describe('contact', () => {
  it('normalizes email addresses', () => {
    expect(normalizeEmail('  Phil@Example.COM ')).toBe('phil@example.com');
    expect(normalizeEmail('not-an-email')).toBeNull();
  });
  it('stores phone numbers in international format', () => {
    expect(normalizePhone('(512) 555-1234')).toBe('+15125551234');
    expect(normalizePhone('1-512-555-1234')).toBe('+15125551234');
    expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhone('555-1234')).toBeNull();
    expect(normalizePhone('512abc1234')).toBeNull();
  });
  it('tells email from phone', () => {
    expect(parseIdentifier('a@b.co')).toEqual({ kind: 'email', value: 'a@b.co', channel: 'Email' });
    expect(parseIdentifier('5125551234')).toEqual({ kind: 'phone', value: '+15125551234', channel: 'Sms' });
    expect(parseIdentifier('nope')).toBeNull();
  });
});

describe('pagination', () => {
  it('clamps page and page size', () => {
    expect(parsePagination({ page: '0', pageSize: '1000' })).toEqual({ page: 1, pageSize: 100, offset: 0 });
    expect(parsePagination({ page: '3', pageSize: '10' })).toEqual({ page: 3, pageSize: 10, offset: 20 });
  });
  it('reports whether there is a next page', () => {
    expect(paginated([], 30, { page: 1, pageSize: 25 }).pagination).toEqual({ Page: 1, PageSize: 25, TotalCount: 30, HasNext: true });
    expect(paginated([], 25, { page: 1, pageSize: 25 }).pagination.HasNext).toBe(false);
  });
});

describe('errors', () => {
  it('keeps known errors and hides unknown ones', () => {
    expect(toAppError(new AppError(409, 'Conflict', 'x')).status).toBe(409);
    const hidden = toAppError(new Error('database password is wrong'));
    expect(hidden.status).toBe(500);
    expect(hidden.message).not.toContain('password');
  });
  it('maps body parser and upload errors', () => {
    expect(toAppError({ type: 'entity.too.large' }).status).toBe(413);
    expect(toAppError({ type: 'entity.parse.failed' }).code).toBe('InvalidJson');
    expect(toAppError({ code: 'LIMIT_FILE_SIZE' }).status).toBe(413);
  });
  it('passes application 4xx errors through', () => {
    const appError = Object.assign(new Error('Not on the crew.'), { status: 400, code: 'NotOnCrew' });
    expect(toAppError(appError)).toMatchObject({ status: 400, code: 'NotOnCrew', message: 'Not on the crew.' });
  });
  it('lists the fields that failed validation', () => {
    const result = z.object({ name: z.string() }).safeParse({});
    const error = validationError(result.error);
    expect(errorBody(error, 'r1')).toEqual({ error: { code: 'ValidationFailed', message: 'Some fields are not valid.', requestId: 'r1', fields: [{ path: 'name', message: expect.any(String) }] } });
  });
});

describe('security', () => {
  it('makes six-digit codes', () => {
    for (let i = 0; i < 50; i++) expect(sixDigitCode()).toMatch(/^\d{6}$/);
  });
  it('compares in constant time and derives CSRF tokens', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(hmac('secret', 'token')).toBe(hmac('secret', 'token'));
    expect(hmac('secret', 'token')).not.toBe(hmac('other', 'token'));
  });
  it('escapes HTML and script JSON', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    expect(scriptJson({ v: '</script>' })).not.toContain('</script>');
  });
});

describe('userFitsScope', () => {
  const ctx = { scope: 'Tenant', application: { Id: 1 }, tenant: { Id: 5 } };
  it('accepts a user of this tenant and flags another tenant', () => {
    expect(userFitsScope({ Status: 'Active', Scope: 'ApplicationTenant', ApplicationId: 1, TenantId: 5 }, ctx)).toBe('yes');
    expect(userFitsScope({ Status: 'Active', Scope: 'ApplicationTenant', ApplicationId: 1, TenantId: 6 }, ctx)).toBe('mismatch');
  });
  it('keeps root users out of tenants and tenant users out of root', () => {
    expect(userFitsScope({ Status: 'Active', Scope: 'Root' }, ctx)).toBe('no');
    expect(userFitsScope({ Status: 'Active', Scope: 'ApplicationTenant', ApplicationId: 1, TenantId: 5 }, { scope: 'Root' })).toBe('no');
    expect(userFitsScope({ Status: 'Disabled', Scope: 'Root' }, { scope: 'Root' })).toBe('no');
  });
});
