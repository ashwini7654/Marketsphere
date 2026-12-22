import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AssistantPanel } from "@/components/AppHeader";
import { jsonResponse, renderWithProviders } from "./testUtils";

function createNdjsonStream(events: unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const evt of events) {
        controller.enqueue(encoder.encode(`${JSON.stringify(evt)}\n`));
      }
      controller.close();
    },
  });
}

describe("AssistantPanel", () => {
  it("streams grounded response with citations and submits helpful feedback", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          createNdjsonStream([
            { type: "meta", messageId: "msg-abc123" },
            { type: "delta", content: "Order ORD-1042 is " },
            { type: "delta", content: "currently shipped." },
            {
              type: "citations",
              citations: [
                {
                  type: "order",
                  id: "ORD-1042",
                  title: "Order ORD-1042",
                  href: "/orders/ORD-1042",
                  detail: "shipped · $305.64",
                },
              ],
            },
            { type: "done", messageId: "msg-abc123" },
          ]),
          {
            status: 200,
            headers: { "Content-Type": "application/x-ndjson" },
          },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ item: { id: "fb-1" } }, 201));

    const user = userEvent.setup();
    renderWithProviders(
      <AssistantPanel context="customer" onClose={() => undefined} />,
    );

    await user.type(screen.getByLabelText("Assistant prompt"), "Track ORD-1042");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText("Order ORD-1042 is currently shipped."),
    ).toBeInTheDocument();
    expect(screen.getByText("Order ORD-1042")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark helpful" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("shows safe fallback message when AI provider is unavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "AI_UNAVAILABLE",
            message:
              "The assistant is currently unavailable. Core shopping and seller workflows remain fully usable.",
          },
        },
        503,
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(
      <AssistantPanel context="customer" onClose={() => undefined} />,
    );

    await user.type(screen.getByLabelText("Assistant prompt"), "Find lamps");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText(/assistant is currently unavailable/i),
    ).toBeInTheDocument();
  });

  it("supports cancelling an in-flight streaming response via AbortController", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_input, init) => {
      capturedSignal = init?.signal as AbortSignal | undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              `${JSON.stringify({ type: "delta", content: "Checking " })}\n`,
            ),
          );
          capturedSignal?.addEventListener("abort", () => {
            controller.error(new DOMException("Aborted", "AbortError"));
          });
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    });

    const user = userEvent.setup();
    renderWithProviders(
      <AssistantPanel context="customer" onClose={() => undefined} />,
    );

    await user.type(screen.getByLabelText("Assistant prompt"), "Slow query");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    const stopBtn = await screen.findByRole("button", { name: "Stop response" });
    await user.click(stopBtn);

    expect(capturedSignal?.aborted).toBe(true);
    expect(await screen.findByText(/\(stopped\)/i)).toBeInTheDocument();
  });
});
