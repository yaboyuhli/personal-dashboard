import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { lstatSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { env } from 'node:process'; // The build replaces the global process.env with an empty object.
import { z } from 'zod';

import { ChatError } from './provider.ts';

export type ChatGPTOptions = {
  packaged: boolean;
  openBrowser(url: string): Promise<void>;
  encryption: {
    available(): Promise<boolean>;
    encrypt(value: string): Promise<Buffer>;
    decrypt(bytes: Buffer): Promise<string>;
  };
};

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

export function base(packaged: boolean, name: string, fallback: string) {
  const override = env[name];
  if (packaged || !override) return fallback;
  const url = new URL(override);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid loopback test origin');
  }
  return url.origin;
}

export async function request(url: string, options: RequestInit = {}) {
  try {
    return await fetch(url, { ...options, signal: options.signal ?? AbortSignal.timeout(15_000), redirect: 'error' });
  } catch {
    options.signal?.throwIfAborted();
    throw new ChatError('CHAT_UNREACHABLE');
  }
}

type Credentials = z.infer<typeof saved>;

export type TemporaryCredentials = Map<string, Credentials>;

export function chatgptAuth(folder: string, options: ChatGPTOptions, lifetime: AbortSignal,
  temporary?: TemporaryCredentials) {
  const issuer = base(options.packaged, 'DASHBOARD_CHATGPT_AUTH_ORIGIN', 'https://auth.openai.com');
  const file = join(folder, 'secrets.bin');
  let record: Credentials = { host: 'urn:uuid:' + randomUUID() };
  let locked = false;
  let persistent = false;
  let encryptionAvailable = false;
  let busy = false;
  let refresh: Promise<void> | undefined;
  const loaded = (async () => {
    persistent = encryptionAvailable = await options.encryption.available().catch(() => false);
    if (lifetime.aborted) return;
    const unsaved = temporary?.get(folder);
    if (unsaved || !encryptionAvailable) {
      persistent = false;
      record = unsaved ?? record;
      return;
    }
    try {
      const entry = lstatSync(file, { throwIfNoEntry: false });
      if (!entry) return;
      if (!entry.isFile()) throw new ChatError('CHAT_STORAGE_FAILED');
      const bytes = await readFile(file, { signal: lifetime });
      const decoded = saved.parse(JSON.parse(await options.encryption.decrypt(bytes)));
      if (!lifetime.aborted) record = decoded;
    } catch {
      locked = !lifetime.aborted;
    }
  })();

  async function persist(next: typeof record, signal: AbortSignal) {
    signal.throwIfAborted();
    record = next;
    temporary?.set(folder, next);
    persistent = false;
    if (encryptionAvailable) {
      try {
        const bytes = await options.encryption.encrypt(JSON.stringify(next));
        signal.throwIfAborted();
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
          writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx', flush: true });
          renameSync(temporary, file);
        } finally {
          rmSync(temporary, { force: true });
        }
      } catch {
        signal.throwIfAborted();
        throw new ChatError('CHAT_STORAGE_FAILED');
      }
      persistent = true;
      temporary?.delete(folder);
    }
  }

  const networkSignal = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(15_000)]);

  async function exchange(fields: Record<string, string>, signal: AbortSignal) {
    const response = await request(issuer + '/api/accounts/oauth/token', {
      method: 'POST', body: new URLSearchParams({ ...fields, resource }), signal: networkSignal(signal),
    });
    const data = await response.json();
    if (response.status !== 200) return { error: typeof data.error === 'string' ? data.error : '' };
    return { credentials: tokens.parse({ ...data, savedAt: Date.now() }) };
  }

  async function identity(jwt: string, client: string, nonce: string, signal: AbortSignal) {
    const parts = jwt.split('.');
    if (parts.length !== 3 || parts.some(part => !/^[\w-]+$/.test(part))) throw new Error('Invalid JWT');
    const [header, payload, signature] = parts;
    const { kid } = z.object({ alg: z.literal('RS256'), kid: value }).parse(
      JSON.parse(Buffer.from(header, 'base64url').toString()));
    const response = await request(issuer + '/.well-known/jwks.json', { signal: networkSignal(signal) });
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

  async function authorize(signal: AbortSignal, client?: string, consent = false) {
    const state = random();
    const nonce = random();
    const verifier = random();
    const path = '/auth/callback';
    const callbackSignal = AbortSignal.any([signal, AbortSignal.timeout(300_000)]);
    let redirect = '';
    const params = await new Promise<URLSearchParams>((resolve, reject) => {
      let consumed = false;
      const server = createServer((req, res) => {
        let url: URL;
        try {
          url = new URL(req.url ?? '/', 'http://127.0.0.1');
        } catch {
          res.writeHead(400).end();
          return;
        }
        if (req.method !== 'GET' || url.pathname !== path) {
          res.writeHead(404).end();
          return;
        }
        if (consumed) {
          res.writeHead(410).end();
          return;
        }
        consumed = true;
        const params = url.searchParams;
        const valid = params.getAll('state').length === 1 && params.get('state') === state;
        server.close();
        callbackSignal.removeEventListener('abort', abort);
        res.once('close', () => server.closeAllConnections());
        res.writeHead(valid && !params.has('error') ? 200 : 400, {
          'Content-Type': 'text/plain', 'Connection': 'close', 'Cache-Control': 'no-store',
        }).end(valid ? 'Return to Personal Dashboard.' : 'ChatGPT sign-in state did not match.');
        if (!valid) reject(new ChatError('CHAT_SIGN_IN_FAILED'));
        else resolve(params);
      });
      function stop(code: 'CHAT_CANCELLED' | 'CHAT_TIMEOUT' | 'CHAT_SIGN_IN_FAILED') {
        callbackSignal.removeEventListener('abort', abort);
        server.close();
        server.closeAllConnections();
        reject(new ChatError(code));
      }
      function abort() { stop(signal.aborted ? 'CHAT_CANCELLED' : 'CHAT_TIMEOUT'); }
      server.on('error', () => stop('CHAT_SIGN_IN_FAILED'));
      callbackSignal.throwIfAborted();
      callbackSignal.addEventListener('abort', abort, { once: true });
      server.listen({ port: 0, host: '127.0.0.1', signal: callbackSignal }, () => {
        if (callbackSignal.aborted) return;
        const address = server.address();
        if (!address || typeof address === 'string') return stop('CHAT_SIGN_IN_FAILED');
        redirect = 'http://127.0.0.1:' + address.port + path;
        const url = new URL(issuer + '/api/accounts/authorize');
        url.search = new URLSearchParams({
          client_id: client ?? dynamic, ext_agent_host_id: record.host, response_type: 'code',
          redirect_uri: redirect, resource, state, nonce,
          scope: 'openid profile email offline_access resource.invoke ' + plan,
          code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        }).toString();
        if (!client) url.searchParams.set('agent_name_hint', 'Personal Dashboard');
        if (client && record.tokens?.id_token) url.searchParams.set('id_token_hint', record.tokens.id_token);
        if (client && consent) url.searchParams.set('prompt', 'consent');
        void Promise.resolve().then(() => {
          callbackSignal.throwIfAborted();
          return options.openBrowser(url.href);
        }).catch(() => stop('CHAT_SIGN_IN_FAILED'));
      });
    });
    if (params.has('error')) throw new ChatError('CHAT_SIGN_IN_DECLINED');
    const issued = params.get('client_id') ?? client;
    const code = params.get('code');
    if (!issued || issued === dynamic || (client && issued !== client) || !code ||
        params.getAll('code').length !== 1 || params.getAll('client_id').length > 1) {
      throw new ChatError('CHAT_SIGN_IN_FAILED');
    }
    return { issued, nonce, result: await exchange({
      grant_type: 'authorization_code', client_id: issued, code, code_verifier: verifier, redirect_uri: redirect,
    }, signal) };
  }

  function hasPlan() { return record.tokens?.scope.split(/\s+/).includes(plan) ?? false; }

  async function exclusive(action: () => Promise<void>) {
    if (busy) throw new ChatError('CHAT_BUSY');
    busy = true;
    try {
      await loaded;
      await refresh?.catch(() => {});
      lifetime.throwIfAborted();
      await action();
    } finally {
      busy = false;
    }
  }

  return {
    async status() {
      await loaded;
      lifetime.throwIfAborted();
      return { signedIn: Boolean(record.tokens), allowed: hasPlan(), persistent, reconnect: locked };
    },
    signIn: (consent: boolean, signal = lifetime) => exclusive(async () => {
      signal.throwIfAborted();
      if (locked) {
        try {
          renameSync(file, file + '.unreadable-' + randomUUID());
          locked = false;
        } catch {
          throw new ChatError('CHAT_STORAGE_FAILED');
        }
      }
      await persist(record, signal).catch(error => {
        if (!(error instanceof ChatError) || error.code !== 'CHAT_STORAGE_FAILED') throw error;
      });
      let attempt = await authorize(signal, record.client, consent);
      if (attempt.result.error === 'invalid_grant') attempt = await authorize(signal, attempt.issued, consent);
      const credentials = attempt.result.credentials;
      if (!credentials?.id_token) throw new ChatError('CHAT_SIGN_IN_FAILED');
      const claims = await identity(credentials.id_token, attempt.issued, attempt.nonce, signal);
      if (record.subject && record.subject !== claims.sub) throw new ChatError('CHAT_WRONG_ACCOUNT');
      signal.throwIfAborted();
      // Once verified, always finish saving: a late cancel must not leave half a sign-in.
      await persist({ ...record, client: attempt.issued, subject: claims.sub, tokens: credentials }, lifetime);
    }),
    signOut: () => exclusive(async () => {
      if (locked) return;
      const token = record.tokens?.refresh_token;
      let confirmed = !token;
      if (token && record.client) {
        for (const pause of [0, 300, 900]) {
          await delay(pause, undefined, { signal: lifetime });
          try {
            const config = await request(issuer + '/.well-known/openid-configuration', { signal: networkSignal(lifetime) });
            if (!config.ok) continue;
            const url = new URL(z.string().parse((await config.json()).revocation_endpoint));
            if (url.origin !== issuer || url.username || url.password) break;
            const response = await request(url.href, { method: 'POST', signal: networkSignal(lifetime),
              body: new URLSearchParams({ token, token_type_hint: 'refresh_token', client_id: record.client }) });
            confirmed = response.status === 200;
            if (response.status < 500) break;
          } catch {
            lifetime.throwIfAborted();
          }
        }
      }
      await persist({ ...record, tokens: undefined, email: undefined }, lifetime);
      if (!confirmed) throw new ChatError('CHAT_REVOCATION_UNCONFIRMED');
    }),
    async accessToken() {
      await loaded;
      lifetime.throwIfAborted();
      if (busy || !record.tokens) throw new ChatError('CHAT_SIGN_IN_REQUIRED');
      if (!hasPlan()) throw new ChatError('CHAT_PLAN_REQUIRED');
      if (Date.now() >= record.tokens.savedAt + record.tokens.expires_in * 1000 - 60_000) {
        refresh ??= (async () => {
          const current = record.tokens;
          if (!current?.refresh_token || !record.client) throw new ChatError('CHAT_SIGN_IN_REQUIRED');
          const result = await exchange({
            grant_type: 'refresh_token', client_id: record.client, refresh_token: current.refresh_token,
          }, lifetime);
          if (!result.credentials?.refresh_token) {
            if (['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
              'refresh_token_invalidated', 'refresh_token_reused'].includes(result.error ?? '')) {
              await persist({ ...record, tokens: undefined }, lifetime);
              throw new ChatError('CHAT_SIGN_IN_REQUIRED');
            }
            throw new ChatError('CHAT_REFRESH_FAILED');
          }
          await persist({ ...record, tokens: { ...result.credentials, id_token: current.id_token } }, lifetime);
        })().finally(() => { refresh = undefined; });
        await refresh;
      }
      lifetime.throwIfAborted();
      if (busy || !record.tokens) throw new ChatError('CHAT_SIGN_IN_REQUIRED');
      if (!hasPlan()) throw new ChatError('CHAT_PLAN_REQUIRED');
      return record.tokens.access_token;
    },
  };
}
