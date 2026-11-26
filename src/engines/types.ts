export type EngineEvent = { type: 'text'; delta: string } | { type: 'tool'; name: string }
  | { type: 'usage'; input: number; cached: number; output: number } | { type: 'session'; id: string } | { type: 'error'; message: string };

export type TurnOptions = { enrollmentId: string; cwd: string; systemPrompt: string; message: string;
  model: string; sessionId: string | null; signal: AbortSignal; onEvent: (e: EngineEvent) => void };

export type EngineRunner = (o: TurnOptions) => Promise<{ ok: boolean; sessionId: string | null }>;
