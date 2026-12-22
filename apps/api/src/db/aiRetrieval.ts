import { createHash, randomUUID } from "node:crypto";
import type { DbClient } from "./types";

export const DEFAULT_EMBEDDING_VERSION = "det-hash-v1-16d";
export const DEFAULT_EMBEDDING_DIMENSIONS = 16;

export type RoleScope = "public" | "customer" | "seller" | "admin";
export type AccessScope =
  | "public"
  | "tenant"
  | "seller_only"
  | "admin_only"
  | "internal";

export interface EmbeddingProvider {
  readonly version: string;
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}

/**
 * Deterministic hashed bag-of-words embedding provider for tests and local dev.
 * Produces L2-normalized vectors so cosine similarity is meaningful on matching terms.
 */
export class DeterministicEmbeddingProvider implements EmbeddingProvider {
  readonly version: string;
  readonly dimensions: number;

  constructor(
    dimensions = DEFAULT_EMBEDDING_DIMENSIONS,
    version = DEFAULT_EMBEDDING_VERSION,
  ) {
    this.dimensions = dimensions;
    this.version = version;
  }

  async embed(text: string): Promise<number[]> {
    const vec = new Array<number>(this.dimensions).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);

    if (tokens.length === 0) {
      vec[0] = 1;
      return vec;
    }

    for (const token of tokens) {
      const digest = createHash("sha256").update(token).digest();
      const bucket = digest[0] % this.dimensions;
      const sign = digest[1] % 2 === 0 ? 1 : -1;
      vec[bucket] += sign;
    }

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    if (norm === 0) {
      vec[0] = 1;
      return vec;
    }
    return vec.map((v) => Number((v / norm).toFixed(6)));
  }
}

export function chunkText(
  text: string,
  maxChunkChars = 280,
  overlapChars = 40,
): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(start + maxChunkChars, normalized.length);
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlapChars);
  }
  return chunks;
}

export function computeContentHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface IngestDocumentInput {
  tenantId: string;
  sellerId?: string | null;
  sourceRef: string;
  title: string;
  content: string;
  roleScope: RoleScope;
  accessScope: AccessScope;
  retentionUntil?: string | null;
  chunkMaxChars?: number;
}

export interface IngestDocumentResult {
  documentId: string;
  reindexed: boolean;
  chunkCount: number;
  contentHash: string;
  embeddingVersion: string;
}

/**
 * Ingests or re-indexes a source document atomically.
 * Skips re-embedding when content_hash and embedding_version are unchanged.
 */
export async function ingestDocument(
  db: DbClient,
  input: IngestDocumentInput,
  embedder: EmbeddingProvider = new DeterministicEmbeddingProvider(),
): Promise<IngestDocumentResult> {
  const contentHash = computeContentHash(`${input.title}\n${input.content}`);
  const chunks = chunkText(input.content, input.chunkMaxChars ?? 280);

  return db.withTransaction(async (tx) => {
    const existing = await tx.query<{
      id: string;
      content_hash: string;
      embedding_version: string;
      deleted_at: string | null;
    }>(
      `SELECT id, content_hash, embedding_version, deleted_at
       FROM ai_documents
       WHERE tenant_id = $1 AND source_ref = $2
       FOR UPDATE`,
      [input.tenantId, input.sourceRef],
    );

    if (
      existing.rows.length > 0 &&
      existing.rows[0].content_hash === contentHash &&
      existing.rows[0].embedding_version === embedder.version &&
      existing.rows[0].deleted_at === null
    ) {
      const countRes = await tx.query<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt FROM ai_document_chunks WHERE document_id = $1 AND deleted_at IS NULL`,
        [existing.rows[0].id],
      );
      return {
        documentId: existing.rows[0].id,
        reindexed: false,
        chunkCount: Number(countRes.rows[0]?.cnt ?? 0),
        contentHash,
        embeddingVersion: embedder.version,
      };
    }

    const documentId =
      existing.rows.length > 0 ? existing.rows[0].id : `doc-${randomUUID().slice(0, 8)}`;

    if (existing.rows.length > 0) {
      await tx.query(
        `UPDATE ai_documents
         SET seller_id = $1,
             title = $2,
             content_hash = $3,
             role_scope = $4,
             access_scope = $5,
             embedding_version = $6,
             retention_until = $7,
             deleted_at = NULL,
             revoked_at = NULL,
             updated_at = NOW()
         WHERE id = $8`,
        [
          input.sellerId ?? null,
          input.title,
          contentHash,
          input.roleScope,
          input.accessScope,
          embedder.version,
          input.retentionUntil ?? null,
          documentId,
        ],
      );
      await tx.query(`DELETE FROM ai_document_chunks WHERE document_id = $1`, [
        documentId,
      ]);
    } else {
      await tx.query(
        `INSERT INTO ai_documents
           (id, tenant_id, seller_id, source_ref, title, content_hash,
            role_scope, access_scope, embedding_version, retention_until)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          documentId,
          input.tenantId,
          input.sellerId ?? null,
          input.sourceRef,
          input.title,
          contentHash,
          input.roleScope,
          input.accessScope,
          embedder.version,
          input.retentionUntil ?? null,
        ],
      );
    }

    for (let i = 0; i < chunks.length; i += 1) {
      const vector = await embedder.embed(chunks[i]);
      await tx.query(
        `INSERT INTO ai_document_chunks
           (id, document_id, chunk_index, content, embedding_vector, embedding_dimensions,
            embedding_version, tenant_id, seller_id, role_scope, access_scope, source_ref, retention_until)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          `chk-${randomUUID().slice(0, 8)}`,
          documentId,
          i,
          chunks[i],
          vector,
          embedder.dimensions,
          embedder.version,
          input.tenantId,
          input.sellerId ?? null,
          input.roleScope,
          input.accessScope,
          input.sourceRef,
          input.retentionUntil ?? null,
        ],
      );
    }

    return {
      documentId,
      reindexed: existing.rows.length > 0,
      chunkCount: chunks.length,
      contentHash,
      embeddingVersion: embedder.version,
    };
  });
}

export async function softDeleteDocument(
  db: DbClient,
  tenantId: string,
  sourceRef: string,
): Promise<void> {
  await db.withTransaction(async (tx) => {
    await tx.query(
      `UPDATE ai_documents SET deleted_at = NOW(), updated_at = NOW()
       WHERE tenant_id = $1 AND source_ref = $2`,
      [tenantId, sourceRef],
    );
    await tx.query(
      `UPDATE ai_document_chunks SET deleted_at = NOW()
       WHERE tenant_id = $1 AND source_ref = $2`,
      [tenantId, sourceRef],
    );
  });
}

export async function revokeDocument(
  db: DbClient,
  tenantId: string,
  sourceRef: string,
): Promise<void> {
  await db.withTransaction(async (tx) => {
    await tx.query(
      `UPDATE ai_documents SET revoked_at = NOW(), updated_at = NOW()
       WHERE tenant_id = $1 AND source_ref = $2`,
      [tenantId, sourceRef],
    );
    await tx.query(
      `UPDATE ai_document_chunks SET revoked_at = NOW()
       WHERE tenant_id = $1 AND source_ref = $2`,
      [tenantId, sourceRef],
    );
  });
}

export interface RetrievalContext {
  tenantId: string;
  role: Exclude<RoleScope, "public">;
  sellerId?: string;
  limit?: number;
  sourceRefPrefix?: string;
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  sourceRef: string;
  content: string;
  score: number;
  tenantId: string;
  sellerId: string | null;
  roleScope: RoleScope;
  accessScope: AccessScope;
  embeddingVersion: string;
}

const ALLOWED_ROLE_SCOPES: Record<Exclude<RoleScope, "public">, RoleScope[]> = {
  customer: ["public", "customer"],
  seller: ["public", "customer", "seller"],
  admin: ["public", "customer", "seller", "admin"],
};

/**
 * Strictly isolated similarity search.
 * Isolation predicates (tenant, seller ownership, role_scope, access_scope,
 * retention_until, deleted_at, revoked_at) are enforced inside SQL BEFORE ranking.
 */
export async function retrieveIsolatedChunks(
  db: DbClient,
  queryText: string,
  ctx: RetrievalContext,
  embedder: EmbeddingProvider = new DeterministicEmbeddingProvider(),
): Promise<RetrievedChunk[]> {
  const queryVector = await embedder.embed(queryText);
  const allowedRoles = ALLOWED_ROLE_SCOPES[ctx.role];

  const params: unknown[] = [ctx.tenantId, embedder.version, allowedRoles];
  let sellerClause = "";
  let accessClause = "";

  if (ctx.role === "customer") {
    accessClause = `AND c.access_scope IN ('public', 'tenant')`;
  } else if (ctx.role === "seller") {
    if (!ctx.sellerId) {
      return [];
    }
    params.push(ctx.sellerId);
    const sellerParamIdx = params.length;
    sellerClause = `AND (c.seller_id IS NULL OR c.seller_id = $${sellerParamIdx})`;
    accessClause = `AND c.access_scope IN ('public', 'tenant', 'seller_only')`;
  } else {
    // admin may read all access_scopes within the same tenant
    if (ctx.sellerId) {
      params.push(ctx.sellerId);
      sellerClause = `AND c.seller_id = $${params.length}`;
    }
  }

  let sourcePrefixClause = "";
  if (ctx.sourceRefPrefix) {
    params.push(`${ctx.sourceRefPrefix}%`);
    sourcePrefixClause = `AND c.source_ref LIKE $${params.length}`;
  }

  const sql = `
    SELECT
      c.id AS chunk_id,
      c.document_id,
      c.source_ref,
      c.content,
      c.embedding_vector,
      c.tenant_id,
      c.seller_id,
      c.role_scope,
      c.access_scope,
      c.embedding_version
    FROM ai_document_chunks c
    INNER JOIN ai_documents d ON d.id = c.document_id
    WHERE c.tenant_id = $1
      AND d.tenant_id = $1
      AND c.embedding_version = $2
      AND c.role_scope = ANY($3::text[])
      AND c.deleted_at IS NULL
      AND c.revoked_at IS NULL
      AND d.deleted_at IS NULL
      AND d.revoked_at IS NULL
      AND (c.retention_until IS NULL OR c.retention_until > NOW())
      AND (d.retention_until IS NULL OR d.retention_until > NOW())
      ${sellerClause}
      ${accessClause}
      ${sourcePrefixClause}
  `;

  const res = await db.query<{
    chunk_id: string;
    document_id: string;
    source_ref: string;
    content: string;
    embedding_vector: number[];
    tenant_id: string;
    seller_id: string | null;
    role_scope: RoleScope;
    access_scope: AccessScope;
    embedding_version: string;
  }>(sql, params);

  const ranked = res.rows
    .map((row) => ({
      chunkId: row.chunk_id,
      documentId: row.document_id,
      sourceRef: row.source_ref,
      content: row.content,
      score: Number(cosineSimilarity(queryVector, row.embedding_vector).toFixed(4)),
      tenantId: row.tenant_id,
      sellerId: row.seller_id,
      roleScope: row.role_scope,
      accessScope: row.access_scope,
      embeddingVersion: row.embedding_version,
    }))
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, ctx.limit ?? 5);
}
