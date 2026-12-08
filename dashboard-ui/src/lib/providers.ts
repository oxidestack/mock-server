// The mock identity providers (`PUT /mockserver/oidc`, `/saml`, `/scim`): each one's form as a table of fields, the
// request body a filled form makes (a field left empty is left out, so the server's default stands), and the
// expectations the server answers with.
import { isRecord } from './storage.ts';

export type ProviderKind = 'oidc' | 'saml' | 'scim';
export const PROVIDERS: readonly ProviderKind[] = ['oidc', 'saml', 'scim'];

/**
 * - `text`: a string, left out when empty
 * - `number`: an integer, left out when empty
 * - `bool`: always sent
 * - `select`: one of `options`, left out when empty
 * - `list`: comma-separated strings, an array
 * - `map`: `name=value` lines, an object of strings
 * - `json`: a JSON value of the given shape (an object or an array)
 */
export type FieldKind = 'text' | 'number' | 'bool' | 'select' | 'list' | 'map' | 'json-object' | 'json-array';

export interface Field {
  name: string;
  kind: FieldKind;
  /** shown in the "more" part of the form */
  more?: boolean;
  /** a placeholder: the server's default */
  hint?: string;
  options?: readonly string[];
  /** a bool's starting value (the server's default) */
  on?: boolean;
  /** a field that breaks the provider on purpose, to test a client's handling */
  fault?: boolean;
}

const ALGORITHMS = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512'] as const;

export const FIELDS: Readonly<Record<ProviderKind, readonly Field[]>> = {
  oidc: [
    { name: 'issuer', kind: 'text', hint: 'http://localhost:1080' },
    { name: 'subject', kind: 'text', hint: 'mock-user' },
    { name: 'clientId', kind: 'text', hint: 'mock-client' },
    { name: 'clientSecret', kind: 'text', hint: 'mock-client-secret' },
    { name: 'audience', kind: 'text', hint: 'mock-audience' },
    { name: 'scopes', kind: 'list', hint: 'openid, profile, email' },
    { name: 'tokenExpirySeconds', kind: 'number', hint: '3600' },
    { name: 'signingAlgorithm', kind: 'select', options: ALGORITHMS },
    { name: 'additionalClaims', kind: 'json-object', hint: '{"role": "admin"}' },
    { name: 'enforceClientAuthentication', kind: 'bool' },
    { name: 'opaqueAccessToken', kind: 'bool' },
    { name: 'deviceCodePendingPolls', kind: 'number', more: true, hint: '0' },
    { name: 'jwksPath', kind: 'text', more: true, hint: '/.well-known/jwks.json' },
    { name: 'tokenPath', kind: 'text', more: true, hint: '/token' },
    { name: 'authorizePath', kind: 'text', more: true, hint: '/authorize' },
    { name: 'userinfoPath', kind: 'text', more: true, hint: '/userinfo' },
    { name: 'introspectPath', kind: 'text', more: true, hint: '/introspect' },
    { name: 'revokePath', kind: 'text', more: true, hint: '/revoke' },
    { name: 'deviceAuthorizationPath', kind: 'text', more: true, hint: '/device_authorization' },
    { name: 'keyId', kind: 'text', more: true },
    { name: 'issueExpiredToken', kind: 'bool', fault: true },
    { name: 'wrongIssuer', kind: 'bool', fault: true },
    { name: 'tamperedSignature', kind: 'bool', fault: true },
  ],
  saml: [
    { name: 'idpEntityId', kind: 'text', hint: 'http://localhost:1080/saml/idp' },
    { name: 'spEntityId', kind: 'text', hint: 'http://localhost:8080/saml/sp' },
    { name: 'assertionConsumerServiceUrl', kind: 'text', hint: 'http://localhost:8080/saml/acs' },
    { name: 'subjectNameId', kind: 'text', hint: 'mock-user@example.com' },
    { name: 'nameIdFormat', kind: 'text', more: true, hint: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress' },
    { name: 'attributes', kind: 'map', hint: 'email=mock-user@example.com' },
    { name: 'sessionDurationSeconds', kind: 'number', hint: '3600' },
    { name: 'signingAlgorithm', kind: 'select', options: ALGORITHMS },
    { name: 'ssoServiceUrl', kind: 'text', more: true, hint: '/saml/sso' },
    { name: 'metadataUrl', kind: 'text', more: true, hint: '/saml/metadata' },
    { name: 'sloServiceUrl', kind: 'text', more: true, hint: '/saml/logout' },
    { name: 'spSingleLogoutServiceUrl', kind: 'text', more: true, hint: 'http://localhost:8080/saml/slo' },
    { name: 'expiredAssertion', kind: 'bool', fault: true },
    { name: 'wrongAudience', kind: 'bool', fault: true },
    { name: 'tamperedSignature', kind: 'bool', fault: true },
  ],
  scim: [
    { name: 'basePath', kind: 'text', hint: '/scim/v2' },
    { name: 'idStrategy', kind: 'select', options: ['AUTO_INCREMENT', 'UUID'] },
    { name: 'initialUsers', kind: 'json-array', hint: '[{"id": "1", "userName": "alice"}]' },
    { name: 'initialGroups', kind: 'json-array', hint: '[{"id": "1", "displayName": "admins"}]' },
    { name: 'enforceFilter', kind: 'bool', on: true },
    { name: 'enforcePatch', kind: 'bool', on: true },
    { name: 'requireBearerToken', kind: 'bool' },
    { name: 'expectedBearerToken', kind: 'text' },
  ],
};

/** What a form holds: text for every field but a bool. */
export type Form = Record<string, string | boolean>;

export function emptyForm(kind: ProviderKind): Form {
  return Object.fromEntries(FIELDS[kind].map((f) => [f.name, f.kind === 'bool' ? (f.on ?? false) : '']));
}

export type Built = { body: Record<string, unknown>; problem?: undefined } | { body?: undefined; problem: { field: string; reason: 'number' | 'json-object' | 'json-array' | 'map' } };

/** The request body a form makes, or the first field that cannot be read. */
export function providerBody(kind: ProviderKind, form: Form): Built {
  const body: Record<string, unknown> = {};
  for (const field of FIELDS[kind]) {
    const value = form[field.name];
    if (field.kind === 'bool') {
      body[field.name] = value === true;
      continue;
    }
    const text = typeof value === 'string' ? value.trim() : '';
    if (text === '') continue;
    switch (field.kind) {
      case 'text':
      case 'select':
        body[field.name] = text;
        break;
      case 'number': {
        if (!/^-?\d+$/.test(text)) return { problem: { field: field.name, reason: 'number' } };
        body[field.name] = Number(text);
        break;
      }
      case 'list':
        body[field.name] = text.split(',').map((s) => s.trim()).filter((s) => s !== '');
        break;
      case 'map': {
        const map: Record<string, string> = {};
        for (const line of text.split('\n')) {
          if (line.trim() === '') continue;
          const at = line.indexOf('=');
          if (at <= 0) return { problem: { field: field.name, reason: 'map' } };
          map[line.slice(0, at).trim()] = line.slice(at + 1).trim();
        }
        body[field.name] = map;
        break;
      }
      case 'json-object':
      case 'json-array': {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return { problem: { field: field.name, reason: field.kind } };
        }
        if (field.kind === 'json-array' ? !Array.isArray(parsed) : !isRecord(parsed)) return { problem: { field: field.name, reason: field.kind } };
        body[field.name] = parsed;
        break;
      }
    }
  }
  return { body };
}

export interface Generated {
  id: string;
  method: string;
  path: string;
}

/** The expectations a provider's answer lists. */
export function readGenerated(text: string): Generated[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((e) => {
    const request = isRecord(e.httpRequest) ? e.httpRequest : {};
    const plain = (v: unknown) => (typeof v === 'string' ? v : isRecord(v) && typeof v.value === 'string' ? v.value : '');
    return { id: typeof e.id === 'string' ? e.id : '', method: plain(request.method), path: plain(request.path) };
  });
}
