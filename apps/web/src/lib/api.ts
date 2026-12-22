import { env } from "@/lib/env";
import { getStoredAccessToken } from "@/providers/AuthProvider";
import type {
  AdminOverviewResponse,
  AssistantCitation,
  CategorySummary,
  InventoryRow,
  Order,
  Product,
  ProductCategory,
  Promotion,
  ReturnRequest,
  ReturnStatus,
  Settlement,
  SettlementStatus,
  ShippingAddress,
  Vendor,
} from "@/lib/types";
import type { SellerListingFormValues } from "@/lib/schemas";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const payload = (await response.json()) as {
      error?: {
        code?: string;
        message?: string;
        fieldErrors?: Record<string, string>;
      };
    };
    return new ApiClientError(
      response.status,
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.message ?? "Unable to complete request. Please try again.",
      payload.error?.fieldErrors,
    );
  } catch {
    return new ApiClientError(
      response.status,
      "REQUEST_FAILED",
      "Unable to reach the service right now. Please try again shortly.",
    );
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const token = getStoredAccessToken();
  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Cannot reach the MarketSphere API. Verify the API server is running.",
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.json() as Promise<T>;
}

// ── Health ────────────────────────────────────────────────────────────────────
export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  uptimeSeconds?: number;
}

export interface ReadinessResponse {
  status: string;
  service: string;
  checks: Record<string, string>;
  timestamp: string;
}

export function fetchApiHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function fetchApiReadiness(): Promise<ReadinessResponse> {
  return requestJson<ReadinessResponse>("/ready");
}

// ── Catalog (Customer) ────────────────────────────────────────────────────────
export interface CatalogFilterParams {
  q?: string;
  category?: ProductCategory | "all";
  minPrice?: string;
  maxPrice?: string;
  sort?: "featured" | "price_asc" | "price_desc" | "rating_desc";
}

export function fetchCategories(): Promise<{ categories: CategorySummary[] }> {
  return requestJson("/api/v1/catalog/categories");
}

export function fetchCatalogProducts(
  params: CatalogFilterParams,
): Promise<{ items: Product[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.category && params.category !== "all") {
    qs.set("category", params.category);
  }
  if (params.minPrice?.trim()) qs.set("minPrice", params.minPrice.trim());
  if (params.maxPrice?.trim()) qs.set("maxPrice", params.maxPrice.trim());
  if (params.sort && params.sort !== "featured") qs.set("sort", params.sort);

  const query = qs.toString();
  return requestJson(`/api/v1/catalog/products${query ? `?${query}` : ""}`);
}

export function fetchProductById(id: string): Promise<{ item: Product }> {
  return requestJson(`/api/v1/catalog/products/${encodeURIComponent(id)}`);
}

// ── Orders (Customer) ─────────────────────────────────────────────────────────
export function fetchOrders(q?: string): Promise<{ items: Order[]; total: number }> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return requestJson(`/api/v1/orders${qs}`);
}

export function fetchOrderById(id: string): Promise<{ item: Order }> {
  return requestJson(`/api/v1/orders/${encodeURIComponent(id)}`);
}

export function createOrder(payload: {
  shippingAddress: ShippingAddress;
  paymentMethod: "card_placeholder" | "invoice";
  items: Array<{ skuId: string; quantity: number }>;
}): Promise<{ item: Order }> {
  return requestJson("/api/v1/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── Vendors & Seller Catalog ──────────────────────────────────────────────────
export function fetchVendors(): Promise<{ items: Vendor[] }> {
  return requestJson("/api/v1/vendors");
}

export function fetchSellerProducts(
  vendorId?: string,
): Promise<{ items: Product[]; total: number; defaultVendorId: string }> {
  const qs = vendorId ? `?vendorId=${encodeURIComponent(vendorId)}` : "";
  return requestJson(`/api/v1/seller/products${qs}`);
}

export function createSellerListing(
  payload: SellerListingFormValues & { vendorId?: string },
): Promise<{ item: Product }> {
  return requestJson("/api/v1/seller/products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateSellerListing(
  id: string,
  payload: SellerListingFormValues,
): Promise<{ item: Product }> {
  return requestJson(`/api/v1/seller/products/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ── Inventory (Seller) ────────────────────────────────────────────────────────
export function fetchSellerInventory(params?: {
  vendorId?: string;
  lowStockOnly?: boolean;
}): Promise<{
  items: InventoryRow[];
  total: number;
  summary: { totalSkus: number; lowStock: number; outOfStock: number };
}> {
  const qs = new URLSearchParams();
  if (params?.vendorId) qs.set("vendorId", params.vendorId);
  if (params?.lowStockOnly) qs.set("lowStockOnly", "true");
  const query = qs.toString();
  return requestJson(`/api/v1/seller/inventory${query ? `?${query}` : ""}`);
}

export function updateSkuInventory(
  skuId: string,
  payload: { stock: number; lowStockThreshold?: number },
): Promise<{ item: { skuId: string; stock: number; lowStockThreshold: number } }> {
  return requestJson(`/api/v1/seller/inventory/${encodeURIComponent(skuId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ── Admin ─────────────────────────────────────────────────────────────────────
export function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return requestJson("/api/v1/admin/overview");
}

// ── AI Assistant ──────────────────────────────────────────────────────────────
export interface AssistantStreamEvent {
  type: "meta" | "delta" | "citations" | "done";
  messageId?: string;
  content?: string;
  citations?: AssistantCitation[];
}

export function fetchAssistantStatus(): Promise<{
  enabled: boolean;
  mode: string;
}> {
  return requestJson("/api/v1/assistant/status");
}

export async function streamAssistantReply(
  payload: {
    message: string;
    context: "customer" | "seller" | "admin";
    history?: Array<{ role: "user" | "assistant"; content: string }>;
  },
  options: {
    signal: AbortSignal;
    onEvent: (event: AssistantStreamEvent) => void;
  },
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}/api/v1/assistant/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/x-ndjson",
      },
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      0,
      "AI_UNAVAILABLE",
      "The assistant is currently unavailable. Core marketplace workflows remain usable.",
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (!response.body) {
    throw new ApiClientError(
      502,
      "STREAM_ERROR",
      "Assistant stream could not be opened.",
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          options.onEvent(JSON.parse(trimmed) as AssistantStreamEvent);
        } catch {
          // Skip malformed stream chunk safely.
        }
      }
    }
    if (buffer.trim()) {
      try {
        options.onEvent(JSON.parse(buffer.trim()) as AssistantStreamEvent);
      } catch {
        // Ignore trailing partial line.
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function submitAssistantFeedback(payload: {
  messageId: string;
  rating: "helpful" | "not_helpful";
  correction?: string;
}): Promise<{ item: { id: string } }> {
  return requestJson("/api/v1/assistant/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── Returns & Refunds ─────────────────────────────────────────────────────────
export function fetchReturns(params?: {
  status?: ReturnStatus;
  orderId?: string;
}): Promise<{ items: ReturnRequest[]; total: number }> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.orderId?.trim()) qs.set("orderId", params.orderId.trim());
  const query = qs.toString();
  return requestJson(`/api/v1/returns${query ? `?${query}` : ""}`);
}

export function createReturnRequest(payload: {
  orderId: string;
  customerEmail: string;
  items: Array<{ skuId: string; quantity: number; reason?: string }>;
  restockOnRefund?: boolean;
  note?: string;
}): Promise<{ item: ReturnRequest }> {
  return requestJson("/api/v1/returns", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateReturnStatus(
  id: string,
  payload: { status: ReturnStatus; note?: string },
): Promise<{ item: ReturnRequest }> {
  return requestJson(`/api/v1/returns/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ── Promotions ────────────────────────────────────────────────────────────────
export function fetchPromotions(activeOnly?: boolean): Promise<{
  items: Promotion[];
  total: number;
}> {
  const qs = activeOnly ? "?active=true" : "";
  return requestJson(`/api/v1/promotions${qs}`);
}

export function validatePromotion(payload: {
  code: string;
  subtotalCents: number;
}): Promise<{
  valid: boolean;
  code: string;
  type: "percentage" | "fixed_cents";
  discountCents: number;
  finalSubtotalCents: number;
}> {
  return requestJson("/api/v1/promotions/validate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── Settlements ───────────────────────────────────────────────────────────────
export function fetchSettlements(params?: {
  vendorId?: string;
  status?: SettlementStatus;
}): Promise<{ items: Settlement[]; total: number }> {
  const qs = new URLSearchParams();
  if (params?.vendorId) qs.set("vendorId", params.vendorId);
  if (params?.status) qs.set("status", params.status);
  const query = qs.toString();
  return requestJson(`/api/v1/settlements${query ? `?${query}` : ""}`);
}

export function updateSettlementStatus(
  id: string,
  payload: { status: SettlementStatus },
): Promise<{ item: Settlement }> {
  return requestJson(`/api/v1/settlements/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
