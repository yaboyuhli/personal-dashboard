import { z } from 'zod';
import { GatewayError } from '../gateway.ts';
import { base, chatgptAuth, request, type ChatGPTOptions, type TemporaryCredentials } from './chatgpt-auth.ts';
import { ChatError, type ChatTools, type Provider } from './provider.ts';

const historyLimit = 1_000_000;
const roundMs = 300_000; // writing a large widget recipe takes minutes
const roundLimit = 12; // enough to read the guide, save a draft and correct it a few times

const item = z.object({ type: z.string() }).passthrough();
const call = z.object({ name: z.string(), call_id: z.string(), arguments: z.string() });

function failure(status: number, body: unknown) {
  const info = z.object({ code: z.string().nullish() }).safeParse(body);
  const code = info.data?.code;
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) {
    return new ChatError('CHAT_USAGE_LIMIT');
  }
  if (status === 403 || /^(subscription_sharing_user_not_eligible|chatpass_v2_)/.test(code ?? '')) {
    return new ChatError('CHAT_PLAN_REQUIRED');
  }
  if (status === 401) return new ChatError('CHAT_SIGN_IN_REQUIRED');
  if (status === 400) return new ChatError('CHAT_REQUEST_REFUSED');
  return new ChatError('CHAT_FAILED');
}

async function check(response: Response) {
  if (response.ok) return;
  const body = await response.json().catch(() => null);
  throw failure(response.status, body?.error);
}

async function stream(response: Response, delta: (value: string) => void) {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new ChatError('CHAT_FAILED');
  let buffer = '';
  let outputSize = 0;
  const finished: z.infer<typeof item>[] = [];
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      if (buffer.length > historyLimit) throw new ChatError('CHAT_HISTORY_LIMIT');
      let boundary = /\r?\n\r?\n/.exec(buffer);
      while (boundary) {
        const data = buffer.slice(0, boundary.index).split(/\r?\n/)
          .filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        buffer = buffer.slice(boundary.index + boundary[0].length);
        if (data && data !== '[DONE]') {
          const event = JSON.parse(data);
          switch (event.type) {
            case 'response.output_text.delta':
              delta(z.string().parse(event.delta));
              break;
            case 'response.output_item.done':
              outputSize += data.length;
              if (outputSize > historyLimit) throw new ChatError('CHAT_HISTORY_LIMIT');
              finished.push(item.parse(event.item));
              break;
            case 'response.completed': {
              // Use the items sent along the way if the final event leaves them out.
              const output = z.array(item).parse(event.response.output ?? []);
              return output.length ? output : finished;
            }
            case 'response.failed':
            case 'response.incomplete':
            case 'error':
              throw failure(0, event.response?.error ?? event.error ?? event);
          }
        }
        boundary = /\r?\n\r?\n/.exec(buffer);
      }
    }
  } finally { void reader.cancel().catch(() => {}); }
  throw new ChatError('CHAT_FAILED');
}

function roundBudget(parent: AbortSignal) {
  const timeout = new AbortController();
  const signal = AbortSignal.any([parent, timeout.signal]);
  let remaining = roundMs;
  let started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(expire, remaining);

  function expire() { timeout.abort(new ChatError('CHAT_TIMEOUT')); }

  return {
    signal,
    wait(waiting: boolean) {
      if (waiting && timer) {
        clearTimeout(timer);
        timer = undefined;
        remaining -= performance.now() - started;
        if (remaining <= 0) expire();
      } else if (!waiting && !timer && !signal.aborted) {
        started = performance.now();
        timer = setTimeout(expire, remaining);
      }
    },
    finish() { clearTimeout(timer); },
  };
}

function untilAborted<T>(signal: AbortSignal, work: () => Promise<T>) {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void Promise.resolve().then(() => {
      signal.throwIfAborted();
      return work();
    }).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function checkHistory(input: unknown[]) {
  if (JSON.stringify(input).length > historyLimit) throw new ChatError('CHAT_HISTORY_LIMIT');
}

// Drop schema-only keywords that some chat services reject; the gateway validates every input itself.
export function toolParameters(value: unknown, insideProperties = false): unknown {
  if (Array.isArray(value)) return value.map(item => toolParameters(item));
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!insideProperties && (key === '$schema' || key === 'propertyNames')) continue;
    result[key] = toolParameters(entry, !insideProperties && key === 'properties');
  }
  return result;
}

export function chatgptProvider(options: ChatGPTOptions) {
  const temporary: TemporaryCredentials = new Map();
  return (folder: string, lifetime: AbortSignal, gate: ChatTools) => chatgpt(folder, options, lifetime, gate, temporary);
}

function chatgpt(folder: string, options: ChatGPTOptions, lifetime: AbortSignal, gate: ChatTools,
  temporary: TemporaryCredentials): Provider {
  let configuration: { api: string; auth: ReturnType<typeof chatgptAuth> } | undefined;
  function configured() {
    try {
      return configuration ??= {
        api: base(options.packaged, 'DASHBOARD_CHATGPT_API_ORIGIN', 'https://api.openai.com') + '/v1',
        auth: chatgptAuth(folder, options, lifetime, temporary),
      };
    } catch {
      throw new ChatError('CHAT_UNAVAILABLE');
    }
  }
  let history: unknown[] = [];
  let active: AbortController | undefined;
  let usagePaused = false;
  let accountBusy = false;
  let signingIn: AbortController | undefined;

  function reset() {
    active?.abort();
    history = [];
    usagePaused = false;
  }

  lifetime.addEventListener('abort', reset, { once: true });

  async function account(action: () => Promise<void>, fallback: ChatError) {
    if (accountBusy || active) throw new ChatError('CHAT_BUSY');
    accountBusy = true;
    try {
      lifetime.throwIfAborted();
      await action();
    } catch (error) {
      if (lifetime.aborted) throw new ChatError('CHAT_CANCELLED');
      throw error instanceof ChatError ? error : fallback;
    } finally {
      reset();
      accountBusy = false;
    }
  }

  return {
    status: () => configured().auth.status(),
    signIn: consent => account(async () => {
      const controller = new AbortController();
      signingIn = controller;
      const signal = AbortSignal.any([lifetime, controller.signal]);
      try {
        await configured().auth.signIn(consent, signal);
      } catch (error) {
        if (signal.aborted) throw new ChatError('CHAT_CANCELLED');
        throw error;
      } finally {
        signingIn = undefined;
      }
    }, new ChatError('CHAT_SIGN_IN_FAILED')),
    signOut: () => account(() => configured().auth.signOut(), new ChatError('CHAT_FAILED')),
    cancel() {
      active?.abort();
      signingIn?.abort();
    },
    reset,
    async send(message, delta) {
      if (active || accountBusy) throw new ChatError('CHAT_BUSY');
      if (message.length > 20_000 || !message.trim()) throw new ChatError('CHAT_MESSAGE_INVALID');
      if (usagePaused) throw new ChatError('CHAT_USAGE_LIMIT');
      if (lifetime.aborted) throw new ChatError('CHAT_CANCELLED');
      const { api, auth } = configured();
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([controller.signal, lifetime]);
      const input = [...history, { role: 'user', content: message }];
      let budget = roundBudget(signal);
      try {
        checkHistory(input);
        const instructions = gate.instructions();
        const tools = gate.tools().map(({ name, description, inputSchema }, index) => ({
          gatewayName: name,
          definition: { type: 'function', name: 'tool_' + index, description: name + ': ' + description,
            parameters: toolParameters(inputSchema), strict: false },
        }));
        const token = await untilAborted(budget.signal, auth.accessToken);
        budget.signal.throwIfAborted();
        const headers = { Authorization: 'Bearer ' + token };
        const catalog = await request(api + '/models', { headers, signal: budget.signal });
        await check(catalog);
        const { models } = z.object({ models: z.array(z.object({
          slug: z.string(), visibility: z.string(),
        })) }).parse(await catalog.json());
        const model = models.find(entry => entry.visibility === 'list')?.slug;
        if (!model) throw new ChatError('CHAT_NO_MODEL');

        for (let rounds = 0; ; rounds++) {
          const roundSignal = budget.signal;
          roundSignal.throwIfAborted();
          const response = await request(api + '/responses', {
            method: 'POST', signal: roundSignal, headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model, input, store: false, stream: true, include: ['reasoning.encrypted_content'],
              instructions,
              tools: tools.length ? [{ type: 'namespace', name: 'dashboard', description: 'Dashboard tools',
                tools: tools.map(tool => tool.definition) }] : [],
            }),
          });
          await check(response);
          const output = await stream(response, text => {
            roundSignal.throwIfAborted();
            delta(text);
          });
          roundSignal.throwIfAborted();
          for (const entry of output) input.push(entry);
          checkHistory(input);
          const calls = output.filter(entry => entry.type === 'function_call').map(entry => call.parse(entry));
          if (!calls.length) {
            history = input;
            return;
          }
          if (rounds === roundLimit) throw new ChatError('CHAT_TOOL_LIMIT');
          const unwatch = gate.watchApproval(budget.wait);
          try {
            for (const invocation of calls) {
              roundSignal.throwIfAborted();
              const tool = tools.find(candidate => candidate.definition.name === invocation.name);
              let result: string;
              try {
                if (!tool) throw new GatewayError('UNKNOWN_TOOL');
                let args: unknown;
                try { args = JSON.parse(invocation.arguments); }
                catch { throw new GatewayError('INVALID_INPUT'); }
                result = JSON.stringify(await untilAborted(roundSignal, () => gate.call(tool.gatewayName, args, roundSignal)) ?? null);
              } catch (error) {
                result = JSON.stringify({ error: error instanceof GatewayError ? error.code : 'FAILED' });
              }
              roundSignal.throwIfAborted();
              input.push({ type: 'function_call_output', call_id: invocation.call_id, output: result });
              checkHistory(input);
            }
          } finally {
            unwatch();
          }
          budget.finish();
          budget = roundBudget(signal);
        }
      } catch (error) {
        if (signal.aborted) throw new ChatError('CHAT_CANCELLED');
        if (budget.signal.aborted) throw new ChatError('CHAT_TIMEOUT');
        if (error instanceof ChatError && error.code === 'CHAT_USAGE_LIMIT') usagePaused = true;
        throw error instanceof ChatError ? error : new ChatError('CHAT_FAILED');
      } finally {
        budget.finish();
        active = undefined;
      }
    },
  };
}
