import { describe, expect, it } from 'vitest';
import { emptyForm, FIELDS, PROVIDERS, providerBody, readGenerated } from './providers.ts';

describe('provider forms', () => {
  it('leave out what is empty so the server defaults stand', () => {
    expect(providerBody('oidc', emptyForm('oidc')).body).toEqual({ enforceClientAuthentication: false, opaqueAccessToken: false, issueExpiredToken: false, wrongIssuer: false, tamperedSignature: false });
    expect(providerBody('scim', emptyForm('scim')).body).toEqual({ enforceFilter: true, enforcePatch: true, requireBearerToken: false });
  });
  it('read each kind of field', () => {
    const form = { ...emptyForm('oidc'), issuer: ' http://x ', scopes: 'openid, email,', tokenExpirySeconds: '60', additionalClaims: '{"a":1}', signingAlgorithm: 'ES256', wrongIssuer: true };
    expect(providerBody('oidc', form).body).toMatchObject({ issuer: 'http://x', scopes: ['openid', 'email'], tokenExpirySeconds: 60, additionalClaims: { a: 1 }, signingAlgorithm: 'ES256', wrongIssuer: true });
    expect(providerBody('saml', { ...emptyForm('saml'), attributes: 'email=a@b.c\nrole = admin\n' }).body).toMatchObject({ attributes: { email: 'a@b.c', role: 'admin' } });
    expect(providerBody('scim', { ...emptyForm('scim'), initialUsers: '[{"userName":"a"}]' }).body).toMatchObject({ initialUsers: [{ userName: 'a' }] });
  });
  it('name the field that cannot be read', () => {
    expect(providerBody('oidc', { ...emptyForm('oidc'), tokenExpirySeconds: '1.5' }).problem).toEqual({ field: 'tokenExpirySeconds', reason: 'number' });
    expect(providerBody('oidc', { ...emptyForm('oidc'), additionalClaims: '[1]' }).problem).toEqual({ field: 'additionalClaims', reason: 'json-object' });
    expect(providerBody('scim', { ...emptyForm('scim'), initialGroups: '{}' }).problem).toEqual({ field: 'initialGroups', reason: 'json-array' });
    expect(providerBody('saml', { ...emptyForm('saml'), attributes: 'nope' }).problem).toEqual({ field: 'attributes', reason: 'map' });
  });
  it('has every field once per provider', () => {
    for (const kind of PROVIDERS) expect(new Set(FIELDS[kind].map((f) => f.name)).size).toBe(FIELDS[kind].length);
  });
  it('reads the expectations an answer lists', () => {
    expect(readGenerated('[{"id":"oidc.token","httpRequest":{"method":"POST","path":"/token"}},{"httpRequest":{"path":{"value":"/x"}}}]')).toEqual([
      { id: 'oidc.token', method: 'POST', path: '/token' },
      { id: '', method: '', path: '/x' },
    ]);
    expect(readGenerated('nope')).toEqual([]);
  });
});
