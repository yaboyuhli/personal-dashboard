export type FakeResponseContext = {
  instructions: string;
  input: Array<{ type?: string; content?: string; call_id?: string; output?: string }>;
  tools?: Array<{ name?: string; tools?: Array<{ name: string; description?: string }> }>;
  delta: (text: string) => void;
  complete: (output?: unknown[]) => void;
  event: (value: unknown) => void;
  res: unknown;
};

export type FakeChatGPTOptions = {
  onResponse?: (context: FakeResponseContext) => void;
};

export type FakeChatGPT = {
  origin: string;
  secrets: Set<string>;
  errors: unknown[];
  fault: (value: string | undefined) => void;
  expire: () => void;
  exchanges: () => number;
  renewals: () => number;
  holdReply: () => Promise<void>;
  finishHeld: () => void;
  close: () => void;
};

export function fakeChatGPT(options?: FakeChatGPTOptions): Promise<FakeChatGPT>;
