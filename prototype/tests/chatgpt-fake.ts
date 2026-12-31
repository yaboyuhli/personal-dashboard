import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { expect } from '@playwright/test';

export async function fakeChatGPT() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const access = 'fake-private-access-token';
  const refresh = 'fake-private-refresh-token';
  let idToken = '';
  let origin = '';
  let attempts = 0;
  let exchanges = 0;
  let authorization: URL;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, origin);
      const json = (body: unknown) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString();
      switch (url.pathname) {
        case '/api/accounts/authorize': {
          authorization = url;
          expect(url.searchParams.get('client_id')).toBe('dynamic_agent_client');
          expect(url.searchParams.get('agent_name_hint')).toBe('Personal Dashboard prototype');
          expect(url.searchParams.get('ext_agent_host_id')).toMatch(/^urn:uuid:/);
          expect(url.searchParams.get('code_challenge_method')).toBe('S256');
          const callback = new URL(url.searchParams.get('redirect_uri')!);
          expect(callback.hostname).toBe('127.0.0.1');
          callback.search = new URLSearchParams({
            code: 'fake-code', client_id: 'oaiapp_fake',
            state: ++attempts === 1 ? 'wrong-state' : url.searchParams.get('state')!,
          }).toString();
          const result = await fetch(callback);
          expect(result.status).toBe(attempts === 1 ? 400 : 200);
          res.end('Browser callback sent');
          return;
        }
        case '/api/accounts/oauth/token': {
          exchanges++;
          const form = new URLSearchParams(body);
          expect(form.get('client_id')).toBe('oaiapp_fake');
          expect(form.get('code')).toBe('fake-code');
          expect(form.get('redirect_uri')).toBe(authorization.searchParams.get('redirect_uri'));
          expect(createHash('sha256').update(form.get('code_verifier')!).digest('base64url'))
            .toBe(authorization.searchParams.get('code_challenge'));
          const now = Math.floor(Date.now() / 1000);
          const payload = [{ alg: 'RS256', kid: 'test' }, {
            iss: origin, aud: 'oaiapp_fake', sub: 'fake-user', email: 'tester@example.com',
            nonce: authorization.searchParams.get('nonce'), iat: now, exp: now + 3600,
          }].map(entry => Buffer.from(JSON.stringify(entry)).toString('base64url')).join('.');
          idToken = payload + '.' + sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('base64url');
          json({ access_token: access, refresh_token: refresh, id_token: idToken,
            token_type: 'Bearer', expires_in: 3600, scope: authorization.searchParams.get('scope') });
          return;
        }
        case '/.well-known/jwks.json':
          json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] });
          return;
        case '/v1/models':
          expect(req.headers.authorization).toBe('Bearer ' + access);
          json({ models: [{ visibility: 'list', slug: 'fake-model' }] });
          return;
        case '/v1/responses': {
          expect(req.headers.authorization).toBe('Bearer ' + access);
          const input = JSON.parse(body);
          expect(input).toMatchObject({ store: false, stream: true, model: 'fake-model' });
          expect(input.input[0]).toEqual({ role: 'user', content: 'Add a ChatGPT bookmark' });
          expect(input.tools).toMatchObject([{ type: 'namespace', name: 'dashboard',
            tools: [{ name: 'tool_0' }, { name: 'tool_1' }] }]);
          res.setHeader('Content-Type', 'text/event-stream');
          const event = (value: unknown) => res.write('data: ' + JSON.stringify(value) + '\n\n');
          const continuation = input.input.find((entry: { type: string }) => entry.type === 'function_call_output');
          if (continuation) {
            expect(JSON.parse(continuation.output)).toMatchObject({ title: 'ChatGPT bookmark' });
            event({ type: 'response.output_text.delta', delta: 'Bookmark added.' });
            event({ type: 'response.completed', response: { output: [] } });
          } else {
            event({ type: 'response.output_text.delta', delta: 'Waiting for approval. ' });
            event({ type: 'response.completed', response: { output: [{
              type: 'function_call', namespace: 'dashboard', name: 'tool_0', call_id: 'call_fake',
              arguments: JSON.stringify({ title: 'ChatGPT bookmark', url: 'https://example.org/' }),
            }] } });
          }
          res.end();
          return;
        }
        default: res.writeHead(404).end();
      }
    } catch { res.writeHead(500).end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fake server failed to listen');
  origin = 'http://127.0.0.1:' + address.port;
  return { origin, exchanges: () => exchanges, secrets: () => [access, refresh, idToken],
    close: () => { server.close(); server.closeAllConnections(); } };
}
