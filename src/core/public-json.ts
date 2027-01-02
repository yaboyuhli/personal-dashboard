import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { IncomingMessage } from 'node:http';

const excluded = new BlockList();
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '3fff::/20',
]) {
  const [address, prefix] = range.split('/');
  excluded.addSubnet(address, Number(prefix), isIP(address) === 4 ? 'ipv4' : 'ipv6');
}
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');

export function isPublicIP(address: string): boolean {
  const local = new BlockList();
  for (const adapters of Object.values(networkInterfaces())) {
    for (const adapter of adapters ?? []) {
      local.addAddress(adapter.address.split('%')[0], adapter.family === 'IPv4' ? 'ipv4' : 'ipv6');
    }
  }
  return publicIP(address, local);
}

function publicIP(address: string, local: BlockList): boolean {
  if (isIP(address) === 4) return !excluded.check(address) && !local.check(address);
  if (isIP(address) !== 6 || address.includes('%')) return false;
  if (local.check(address, 'ipv6')) return false;
  const canonical = new URL('https://[' + address + ']').hostname.slice(1, -1);
  const [left, right] = canonical.split('::');
  const start = left ? left.split(':') : [];
  const end = right ? right.split(':') : [];
  const words = [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end]
    .map(word => Number.parseInt(word, 16));
  const embedded = canonical.startsWith('::ffff:') || canonical.startsWith('64:ff9b::') ? 6 :
    words[0] === 0x2002 ? 1 : undefined;
  if (embedded !== undefined) {
    const [a, b] = words.slice(embedded, embedded + 2);
    return publicIP([a >> 8, a & 255, b >> 8, b & 255].join('.'), local);
  }
  return globalIPv6.check(address, 'ipv6') && !excluded.check(address, 'ipv6');
}

export function publicAddress(address: string) {
  const authority = /^https:\/\/([^/?#]+)/i.exec(address)?.[1];
  // URL normalizes away an explicitly supplied default port.
  if (!authority || !/^(?:\[[\da-f:.]+\]|[^:\[\]@]+)$/i.test(authority) ||
      /[\s\\#\u0000-\u001f\u007f]/u.test(address)) {
    throw new Error('Enter an HTTPS address without a login, port or fragment.');
  }
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Enter an HTTPS address.');
  return url;
}

export async function publicJSON(address: string, profile: AbortSignal, {
  resolve = (host: string) => lookup(host, { all: true }),
  connect = request,
  timeout = 10_000,
} = {}): Promise<{ status: number; data: unknown }> {
  const signal = AbortSignal.any([profile, AbortSignal.timeout(timeout)]);
  let url = publicAddress(address);
  const host = url.hostname;
  for (let hop = 0; ; hop++) {
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && !isPublicIP(literal)) throw new Error('The address is outside the public internet.');
    signal.throwIfAborted();
    const response = await new Promise<IncomingMessage>((done, fail) => {
      const options: import('node:https').RequestOptions & { autoSelectFamily: false } = {
        method: 'GET', agent: false, signal, rejectUnauthorized: true, autoSelectFamily: false,
        headers: { 'User-Agent': 'Personal-Dashboard', Accept: 'application/json', 'Accept-Encoding': 'identity' },
        lookup(name, _options, callback) {
          void resolve(name).then(addresses => {
            const picked = addresses[0];
            if (signal.aborted || !picked || addresses.some(item => isIP(item.address) !== item.family || !isPublicIP(item.address))) {
              callback(new Error('The address does not resolve exclusively to the public internet.'), '', 0);
              return;
            }
            callback(null, picked.address, picked.family);
          }, () => callback(new Error('The address could not be resolved.'), '', 0));
        },
      };
      const outgoing = connect(url, options, done);
      outgoing.once('error', fail);
      outgoing.end();
    });
    const status = response.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status)) {
      response.destroy();
      const location = response.headers.location;
      if (hop === 2 || !location || /[#\\\s]/u.test(location)) throw new Error('The redirect could not be followed.');
      const next = location.startsWith('//') ? publicAddress('https:' + location) :
        /^[\w+.-]+:/.test(location) ? publicAddress(location) : publicAddress(new URL(location, url).href);
      if (next.hostname !== host) throw new Error('The service redirected to a different host.');
      url = next;
      continue;
    }
    const encoding = response.headers['content-encoding'];
    const content = response.headers['content-type'];
    if ((encoding && encoding.toLowerCase() !== 'identity') ||
        !content || !/^application\/(?:json|[\w.+-]+\+json)(?:\s*;|$)/i.test(content)) {
      response.destroy();
      throw new Error(status >= 400 ? 'The service returned HTTP ' + status + '.' : 'Expected uncompressed JSON.');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > 512 * 1024) throw new Error('The answer exceeds 512 KB.');
      chunks.push(chunk);
    }
    try {
      const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
      return { status, data };
    } catch {
      throw new Error('The answer is not valid JSON.');
    }
  }
}
