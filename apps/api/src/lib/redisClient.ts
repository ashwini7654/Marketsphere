import net from "node:net";
import { config } from "../config/env";

function encodeRespCommand(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const buf = Buffer.from(arg, "utf8");
    out += `$${buf.length}\r\n${arg}\r\n`;
  }
  return out;
}

function sendRedisCommand(
  args: string[],
  timeoutMs = 1000,
): Promise<string | null> {
  if (!config.redisUrl) {
    return Promise.resolve(null);
  }
  let parsed: URL;
  try {
    parsed = new URL(config.redisUrl);
  } catch {
    return Promise.resolve(null);
  }

  const host = parsed.hostname;
  const port = Number(parsed.port || 6379);

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    let raw = "";

    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };

    socket.setTimeout(timeoutMs, () => finish(null));
    socket.on("error", () => finish(null));
    socket.on("connect", () => {
      socket.write(encodeRespCommand(args));
    });
    socket.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.includes("\r\n")) {
        finish(raw);
      }
    });
  });
}

export function isRedisConfigured(): boolean {
  return Boolean(config.redisUrl);
}

export async function redisPing(): Promise<boolean> {
  const res = await sendRedisCommand(["PING"]);
  return Boolean(res && res.startsWith("+PONG"));
}

export async function redisSet(
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<boolean> {
  const res = await sendRedisCommand([
    "SET",
    key,
    value,
    "EX",
    String(Math.max(1, Math.floor(ttlSeconds))),
  ]);
  return Boolean(res && res.startsWith("+OK"));
}

export async function redisGet(key: string): Promise<string | null> {
  const res = await sendRedisCommand(["GET", key]);
  if (!res || res.startsWith("$-1")) {
    return null;
  }
  const lines = res.split("\r\n");
  return lines.length >= 2 && res.startsWith("$") ? lines[1] : null;
}

export async function redisDel(key: string): Promise<boolean> {
  const res = await sendRedisCommand(["DEL", key]);
  return Boolean(res && res.startsWith(":"));
}
