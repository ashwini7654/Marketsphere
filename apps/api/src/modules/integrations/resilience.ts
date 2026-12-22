import { createHmac, timingSafeEqual } from "node:crypto";

export class TransientIntegrationError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
  ) {
    super(message);
    this.name = "TransientIntegrationError";
  }
}

export function signWebhookPayload(rawPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(rawPayload, "utf8").digest("hex");
}

export function verifyWebhookSignature(
  rawPayload: string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const cleaned = signatureHeader.trim().replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(cleaned)) return false;

  const expectedHex = signWebhookPayload(rawPayload, secret);
  const actualBuf = Buffer.from(cleaned.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetryAndTimeout<T>(
  operation: () => Promise<T>,
  options: {
    timeoutMs: number;
    maxRetries: number;
    baseBackoffMs: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<{ result: T; attempts: number }> {
  const sleeper = options.sleepFn ?? sleep;
  const maxAttempts = options.maxRetries + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new TransientIntegrationError("timeout", "External adapter timed out."));
        }, options.timeoutMs);

        operation().then(
          (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          },
        );
      });
      return { result, attempts: attempt };
    } catch (err) {
      lastError = err;
      const isTransient = err instanceof TransientIntegrationError;
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = Math.min(options.baseBackoffMs * 2 ** (attempt - 1), 500);
      await sleeper(delayMs);
    }
  }

  throw lastError;
}

export interface WebhookEventRecord {
  provider: "payment" | "shipping";
  providerEventId: string;
  eventType: string;
  summary: string;
  processedAt: string;
}

export class WebhookEventStore {
  private readonly events = new Map<string, WebhookEventRecord>();

  reset(): void {
    this.events.clear();
  }

  private key(provider: string, providerEventId: string): string {
    return `${provider}:${providerEventId}`;
  }

  get(provider: string, providerEventId: string): WebhookEventRecord | undefined {
    return this.events.get(this.key(provider, providerEventId));
  }

  save(record: WebhookEventRecord): void {
    this.events.set(this.key(record.provider, record.providerEventId), record);
  }

  list(): WebhookEventRecord[] {
    return Array.from(this.events.values());
  }
}

export const webhookEventStore = new WebhookEventStore();
