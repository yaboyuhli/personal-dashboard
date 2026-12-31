import { createConnection } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';

const { DASHBOARD_PIPE: endpoint, DASHBOARD_SESSION_KEY: key } = process.env;
if (!endpoint || !key) throw new Error('Dashboard session environment is required');

function forward<T>(request: object): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint!);
    let body = '';
    socket.setEncoding('utf8');
    socket.setTimeout(35_000, () => socket.destroy(new Error('Dashboard request timed out')));
    socket.once('error', reject);
    socket.once('connect', () => socket.write(JSON.stringify({ ...request, key }) + '\n'));
    socket.on('data', chunk => { body += chunk; });
    socket.once('end', () => {
      try {
        const response = JSON.parse(body) as { result: T; error?: string };
        if (response.error) reject(new Error(response.error));
        else resolve(response.result);
      } catch (error) { reject(error); }
    });
    socket.once('close', () => reject(new Error('Dashboard connection closed')));
  });
}

const server = new Server({ name: 'tool-helper', version: '0.1.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: await forward<Tool[]>({ kind: 'list' }),
}));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const result = await forward<unknown>({ kind: 'call', name: params.name, args: params.arguments ?? {} });
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Call failed' }] };
  }
});
await server.connect(new StdioServerTransport());
