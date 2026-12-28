import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export type GoogleConfig = {
  clientId: string;
  clientSecret: string;
  /** Overridable so tests can run the whole flow against a local identity provider. */
  authUrl?: string;
  tokenUrl?: string;
  jwksUrl?: string;
  issuers?: string[];
};
export type Identity = { sub: string; name: string; avatar: string | null };
type Pending = { verifier: string; nonce: string; expires: number };

const TTL = 10 * 60_000;
const token = (): string => randomBytes(32).toString('base64url');

/** Where the phone app is opened again after signing in in the browser. */
export const APP_LINK = 'wildstack://signin';

/**
 * Hands a finished sign-in from the phone's browser to the app. The app sends the hash of a secret when it starts, and gets a
 * one-time code back through its link. Only the app that knows the secret can use the code, so another app that sees the link cannot.
 */
export class AppSignIn {
  private started = new Map<string, { challenge: string; expires: number }>();
  private ready = new Map<string, { who: Identity; challenge: string; expires: number }>();

  static valid(challenge: string): boolean { return /^[\w-]{43}$/.test(challenge); }
  private sweep(m: Map<string, { expires: number }>): void {
    const now = Date.now();
    for (const [k, v] of m) if (v.expires < now || m.size > 5000) m.delete(k);
  }
  begin(state: string, challenge: string): void {
    this.sweep(this.started);
    this.started.set(state, { challenge, expires: Date.now() + TTL });
  }
  /** The challenge of the app that began this sign-in, or null when a web page did. */
  claim(state: string): string | null {
    const s = this.started.get(state);
    this.started.delete(state);
    return s && s.expires > Date.now() ? s.challenge : null;
  }
  grant(who: Identity, challenge: string): string {
    this.sweep(this.ready);
    const code = token();
    this.ready.set(code, { who, challenge, expires: Date.now() + 3 * 60_000 });
    return code;
  }
  redeem(code: unknown, verifier: unknown): Identity | null {
    if (typeof code !== 'string' || typeof verifier !== 'string') return null;
    const r = this.ready.get(code);
    this.ready.delete(code); // single use, even with a wrong secret
    if (!r || r.expires < Date.now()) return null;
    return createHash('sha256').update(verifier).digest('base64url') === r.challenge ? r.who : null;
  }
}

/** Google sign-in: OpenID Connect authorization code flow with PKCE, state and nonce. */
export class GoogleAuth {
  private pending = new Map<string, Pending>();
  private jwks: ReturnType<typeof createRemoteJWKSet>;
  private cfg: Required<GoogleConfig>;
  private redirectUri: string;

  constructor(cfg: GoogleConfig, redirectUri: string) {
    this.redirectUri = redirectUri;
    this.cfg = {
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
      issuers: ['https://accounts.google.com', 'accounts.google.com'],
      ...cfg,
    };
    this.jwks = createRemoteJWKSet(new URL(this.cfg.jwksUrl));
  }

  begin(): { url: string; state: string } {
    const now = Date.now();
    for (const [k, p] of this.pending) if (p.expires < now || this.pending.size > 5000) this.pending.delete(k);
    const state = token();
    const p: Pending = { verifier: token(), nonce: token(), expires: now + TTL };
    this.pending.set(state, p);
    const url = new URL(this.cfg.authUrl);
    url.search = new URLSearchParams({
      client_id: this.cfg.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid profile',
      state,
      nonce: p.nonce,
      code_challenge: createHash('sha256').update(p.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { url: url.href, state };
  }

  async finish(state: string, code: string): Promise<Identity> {
    const p = this.pending.get(state);
    this.pending.delete(state); // single use, even when the exchange fails
    if (!p || p.expires < Date.now()) throw new Error('sign-in expired');
    const res = await fetch(this.cfg.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: this.redirectUri,
        client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, code_verifier: p.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`token endpoint returned ${res.status}`);
    const body = (await res.json()) as { id_token?: unknown };
    if (typeof body.id_token !== 'string') throw new Error('no id_token');
    const { payload } = await jwtVerify(body.id_token, this.jwks, {
      issuer: this.cfg.issuers, audience: this.cfg.clientId, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat'],
    });
    if (payload['nonce'] !== p.nonce) throw new Error('nonce mismatch');
    const str = (k: string): string | null => (typeof payload[k] === 'string' ? (payload[k] as string) : null);
    const pic = str('picture');
    return {
      sub: payload.sub!,
      name: str('given_name') ?? str('name') ?? 'Player',
      avatar: pic && pic.startsWith('https://') && pic.length < 500 ? pic : null,
    };
  }
}
