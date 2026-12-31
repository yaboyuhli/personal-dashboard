import { app, safeStorage, shell } from 'electron';
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

const resource = 'https://api.openai.com/v1';
const plan = 'chatgpt.tokens.use.direct';
const dynamic = 'dynamic_agent_client';
const value = z.string().min(1);
const tokens = z.object({
  access_token: value, refresh_token: value.optional(), id_token: value.optional(),
  token_type: z.string().regex(/^Bearer$/i), expires_in: z.number().positive(), scope: z.string(),
  savedAt: z.number(),
});
const saved = z.object({
  host: value, client: value.optional(), subject: value.optional(), email: value.optional(),
  tokens: tokens.optional(),
});
const random = () => randomBytes(32).toString('base64url');

export function base(name: string, fallback: string) {
  const override = process.env[name];
  if (app.isPackaged || !override) return fallback;
  const url = new URL(override);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid loopback test origin');
  }
  return url.origin;
}

export class ChatError extends Error {}

export async function request(url: string, options: RequestInit = {}) {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(15_000), ...options, redirect: 'error' });
  } catch {
    options.signal?.throwIfAborted();
    throw new ChatError('ChatGPT is unreachable. Check your internet connection.');
  }
}

export function chatgptAuth(folder: string) {
  const issuer = base('DASHBOARD_CHATGPT_AUTH_ORIGIN', 'https://auth.openai.com');
  const file = join(folder, 'secrets.bin');
  let record: z.infer<typeof saved> = { host: 'urn:uuid:' + randomUUID() };
  let locked = false;
  let busy = false;
  let refresh: Promise<void> | undefined;
  const encrypted = async () => await safeStorage.isAsyncEncryptionAvailable() &&
    !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
  const loaded = (async () => {
    if (!await encrypted()) return;
    try {
      const bytes = await readFile(file);
      record = saved.parse(JSON.parse((await safeStorage.decryptStringAsync(bytes)).result));
    } catch (error) {
      locked = (error as NodeJS.ErrnoException).code !== 'ENOENT';
    }
  })();

  async function persist() {
    if (locked) throw new ChatError('Saved ChatGPT credentials could not be opened. Sign in again to reconnect.');
    if (!await encrypted()) return;
    const bytes = await safeStorage.encryptStringAsync(JSON.stringify(record));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = file + '.' + randomUUID();
    try {
      await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function exchange(fields: Record<string, string>) {
    const response = await request(issuer + '/api/accounts/oauth/token', {
      method: 'POST', body: new URLSearchParams({ ...fields, resource }),
    });
    const data = await response.json();
    if (response.status !== 200) return { error: typeof data.error === 'string' ? data.error : '' };
    return { credentials: tokens.parse({ ...data, savedAt: Date.now() }) };
  }

  async function identity(jwt: string, client: string, nonce: string) {
    const parts = jwt.split('.');
    if (parts.length !== 3 || parts.some(part => !/^[\w-]+$/.test(part))) throw new Error('Invalid JWT');
    const [header, payload, signature] = parts;
    const { kid } = z.object({ alg: z.literal('RS256'), kid: value }).parse(
      JSON.parse(Buffer.from(header, 'base64url').toString()));
    const response = await request(issuer + '/.well-known/jwks.json');
    if (!response.ok) throw new Error('JWKS unavailable');
    const { keys } = z.object({ keys: z.array(z.object({
      kid: value, kty: z.string(), alg: z.string().optional(), use: z.string().optional(),
    }).passthrough()) }).parse(await response.json());
    const matches = keys.filter(key => key.kid === kid && key.kty === 'RSA' &&
      (!key.alg || key.alg === 'RS256') && (!key.use || key.use === 'sig'));
    if (matches.length !== 1 || !verify('RSA-SHA256', Buffer.from(header + '.' + payload),
      createPublicKey({ key: matches[0], format: 'jwk' }), Buffer.from(signature, 'base64url'))) {
      throw new Error('Invalid signature');
    }
    const claims = z.object({
      iss: z.literal(issuer), aud: z.union([value, z.array(value)]), azp: value.optional(),
      exp: z.number().int(), iat: z.number().int(), nbf: z.number().int().optional(),
      nonce: z.literal(nonce), sub: value, email: z.email().optional(),
    }).parse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
    const audiences = [claims.aud].flat();
    const now = Date.now() / 1000;
    if (audiences.length !== 1 || audiences[0] !== client || (claims.azp && claims.azp !== client) ||
        claims.exp <= now || claims.iat > now + 60 || (claims.nbf ?? 0) > now) {
      throw new Error('Invalid ID token claims');
    }
    return claims;
  }

  async function authorize(client?: string, consent = false) {
    const state = random();
    const nonce = random();
    const verifier = random();
    const path = '/auth/callback';
    const signal = AbortSignal.timeout(300_000);
    let redirect = '';
    const callback = new Promise<URLSearchParams>((resolve, reject) => {
      let consumed = false;
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (req.method !== 'GET' || url.pathname !== path) { res.writeHead(404).end(); return; }
        if (consumed) { res.writeHead(410).end(); return; }
        consumed = true;
        server.close();
        const params = url.searchParams;
        const valid = params.getAll('state').length === 1 && params.get('state') === state;
        res.writeHead(valid && !params.has('error') ? 200 : 400, {
          'Content-Type': 'text/plain', 'Connection': 'close', 'Cache-Control': 'no-store',
        }).end(valid ? 'Return to Personal Dashboard.' : 'ChatGPT sign-in state did not match.');
        res.once('finish', () => server.closeAllConnections());
        if (!valid) reject(new ChatError('ChatGPT sign-in state did not match.'));
        else resolve(params);
      });
      const stop = (error: Error) => {
        server.close();
        server.closeAllConnections();
        reject(error);
      };
      server.once('error', () => stop(new ChatError('Could not start ChatGPT sign-in.')));
      signal.addEventListener('abort', () => stop(new ChatError('ChatGPT sign-in timed out.')), { once: true });
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') return stop(new Error('Missing callback address'));
        redirect = 'http://127.0.0.1:' + address.port + path;
        const url = new URL(issuer + '/api/accounts/authorize');
        url.search = new URLSearchParams({
          client_id: client ?? dynamic, ext_agent_host_id: record.host, response_type: 'code',
          redirect_uri: redirect, resource, state, nonce,
          scope: 'openid profile email offline_access resource.invoke ' + plan,
          code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        }).toString();
        if (!client) url.searchParams.set('agent_name_hint', 'Personal Dashboard prototype');
        if (client && record.tokens?.id_token) url.searchParams.set('id_token_hint', record.tokens.id_token);
        if (client && consent) url.searchParams.set('prompt', 'consent');
        void shell.openExternal(url.href).catch(() => stop(new ChatError('Could not open the system browser.')));
      });
    });
    const params = await callback;
    if (params.has('error')) throw new ChatError('ChatGPT sign-in or consent was declined.');
    const issued = params.get('client_id') ?? client;
    const code = params.get('code');
    if (!issued || issued === dynamic || (client && issued !== client) || !code ||
        params.getAll('code').length !== 1 || params.getAll('client_id').length > 1) {
      throw new ChatError('ChatGPT returned an invalid registration.');
    }
    return { issued, nonce, result: await exchange({
      grant_type: 'authorization_code', client_id: issued, code, code_verifier: verifier, redirect_uri: redirect,
    }) };
  }

  function hasPlan() { return record.tokens?.scope.split(/\s+/).includes(plan) ?? false; }

  async function exclusive<T>(action: () => Promise<T>) {
    if (busy) throw new ChatError('A ChatGPT account operation is already running.');
    busy = true;
    try {
      await loaded;
      await refresh?.catch(() => {});
      return await action();
    } finally { busy = false; }
  }

  return {
    async status() {
      await loaded;
      return { signedIn: Boolean(record.tokens), plan: hasPlan(), account: record.email,
        message: locked ? 'Saved ChatGPT credentials could not be opened. Sign in again to reconnect.' : undefined };
    },
    signIn: (consent: boolean) => exclusive(async () => {
      if (locked) { // Unreadable secrets must not block reconnecting: set the file aside.
        await rename(file, file + '.unreadable-' + Date.now());
        locked = false;
      }
      await persist();
      let attempt = await authorize(record.client, consent);
      if (attempt.result.error === 'invalid_grant') attempt = await authorize(attempt.issued, consent);
      const credentials = attempt.result.credentials;
      if (!credentials?.id_token) throw new ChatError('ChatGPT could not complete sign-in.');
      const claims = await identity(credentials.id_token, attempt.issued, attempt.nonce);
      if (record.subject && record.subject !== claims.sub) {
        throw new ChatError('This profile is registered to another ChatGPT account. Sign in with that account.');
      }
      record = { ...record, client: attempt.issued, subject: claims.sub, email: claims.email, tokens: credentials };
      await persist();
    }),
    signOut: () => exclusive(async () => {
      const token = record.tokens?.refresh_token;
      let confirmed = !token;
      if (token && record.client) {
        for (const pause of [0, 300, 900]) {
          await delay(pause);
          try {
            const config = await request(issuer + '/.well-known/openid-configuration');
            if (!config.ok) continue;
            const url = new URL(z.string().parse((await config.json()).revocation_endpoint));
            if (url.origin !== issuer || url.username || url.password) break;
            const response = await request(url.href, { method: 'POST', body: new URLSearchParams({
              token, token_type_hint: 'refresh_token', client_id: record.client,
            }) });
            confirmed = response.status === 200;
            if (response.status < 500) break;
          } catch { /* Retry transient failures before clearing local tokens. */ }
        }
      }
      record.tokens = undefined;
      await persist();
      if (!confirmed) throw new ChatError('Signed out locally. Remote revocation could not be confirmed. You can disconnect the app in ChatGPT Settings.');
    }),
    async accessToken() {
      await loaded;
      if (busy || !record.tokens) throw new ChatError('Sign in with ChatGPT first.');
      if (!hasPlan()) throw new ChatError('ChatGPT plan usage is not allowed. Enable ChatGPT plan usage to continue.');
      if (Date.now() >= record.tokens.savedAt + record.tokens.expires_in * 1000 - 60_000) {
        refresh ??= (async () => {
          const current = record.tokens!;
          if (!current.refresh_token) throw new ChatError('Sign in with ChatGPT again.');
          const result = await exchange({
            grant_type: 'refresh_token', client_id: record.client!, refresh_token: current.refresh_token,
          });
          if (!result.credentials?.refresh_token) {
            if (['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
              'refresh_token_invalidated', 'refresh_token_reused'].includes(result.error ?? '')) {
              record.tokens = undefined;
              await persist();
              throw new ChatError('ChatGPT session expired. Sign in again.');
            }
            throw new ChatError('Could not renew the ChatGPT session. Try again later.');
          }
          record.tokens = { ...result.credentials, id_token: current.id_token };
          await persist();
        })().finally(() => { refresh = undefined; });
        await refresh;
      }
      if (busy || !record.tokens) throw new ChatError('Sign in with ChatGPT first.');
      if (!hasPlan()) throw new ChatError('ChatGPT plan usage is not allowed.');
      return record.tokens.access_token;
    },
  };
}
