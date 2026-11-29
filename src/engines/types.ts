// context: the prompt size of the turn's last API call (the real session size); absent when the engine does not report it
export type EngineEvent = { type: 'text'; delta: string } | { type: 'tool'; name: string }
  | { type: 'usage'; input: number; written: number; cached: number; output: number; context?: number } | { type: 'session'; id: string } | { type: 'error'; message: string };

// mcp and builtinTools replace the tutor's MCP server and the empty built-in tool list (the course builder uses them)
export type TurnOptions = { enrollmentId: string; cwd: string; systemPrompt: string; message: string;
  model: string; sessionId: string | null; signal: AbortSignal; onEvent: (e: EngineEvent) => void;
  threadId?: string;     // the step thread this turn belongs to
  tools?: string[];      // the tutor MCP tools this turn may use (default all; empty: no MCP server at all)
  mcp?: { name: string; script: string; env: Record<string, string>; tools: string[] }; builtinTools?: string[];
  readDirs?: string[] };     // absolute folders the CLI's Read tool may read (the tool is added only when there are some)

export type EngineRunner = (o: TurnOptions) => Promise<{ ok: boolean; sessionId: string | null }>;
