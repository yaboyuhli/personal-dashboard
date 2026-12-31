import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export async function simulate(
  action: (client: Client) => Promise<void>,
  session: Record<string, string>,
) {
  const client = new Client({ name: 'simulated-ai', version: '0.1.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(import.meta.dirname, 'tool-helper.mjs')],
    env: session,
  });
  try {
    await client.connect(transport);
    await action(client);
  } finally {
    await client.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = { title: 'Prototype bookmark', url: 'https://example.com/' };
  const session = {
    DASHBOARD_PIPE: process.env.DASHBOARD_PIPE ?? '',
    DASHBOARD_SESSION_KEY: process.env.DASHBOARD_SESSION_KEY ?? '',
  };
  try {
    await simulate(async client => {
      const result = process.argv.includes('--list')
        ? await client.listTools()
        : await client.callTool({ name: 'bookmarks.add', arguments: args });
      console.log(JSON.stringify(result));
    }, session);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

