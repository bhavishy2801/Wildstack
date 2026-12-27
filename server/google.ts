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
