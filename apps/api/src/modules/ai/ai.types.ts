export interface LLMGenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  maxTokens: number;
  templateId: string;
  templateVersion: string;
  structuredInput: Record<string, unknown>;
}

export interface LLMGenerateResponse {
  content: string;
  provider: string;
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

export interface LLMProvider {
  readonly name: string;
  generate(
    request: LLMGenerateRequest,
    signal: AbortSignal,
  ): Promise<LLMGenerateResponse>;
}

export class ProviderError extends Error {
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly statusCode: number;

  constructor(
    code: string,
    message: string,
    options: { retryable: boolean; statusCode?: number },
  ) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.retryable = options.retryable;
    this.statusCode = options.statusCode ?? 502;
  }
}
