export const env = {
  apiUrl: (
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"
  ).replace(/\/+$/, ""),
  aiAssistantEnabled:
    (process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED ?? "true") !== "false",
} as const;
