-- Migration: 0002_ai_document_store.sql
-- Purpose: AI-ready document metadata and chunk/embedding storage with strict tenant,
--          seller, role, retention, deletion, and revocation isolation fields.
-- Note: Uses DOUBLE PRECISION[] for portable PostgreSQL compatibility (including PGlite).
--       For production pgvector deployments, also apply optional/0003_pgvector_extension.sql.

CREATE TABLE IF NOT EXISTS ai_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  seller_id TEXT REFERENCES sellers (id) ON DELETE SET NULL,
  source_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  role_scope TEXT NOT NULL
    CHECK (role_scope IN ('public', 'customer', 'seller', 'admin')),
  access_scope TEXT NOT NULL DEFAULT 'internal'
    CHECK (access_scope IN ('public', 'tenant', 'seller_only', 'admin_only', 'internal')),
  embedding_version TEXT NOT NULL,
  retention_until TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, source_ref)
);

CREATE INDEX IF NOT EXISTS idx_ai_documents_isolation
  ON ai_documents (tenant_id, seller_id, role_scope, access_scope)
  WHERE deleted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS ai_document_chunks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES ai_documents (id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  content TEXT NOT NULL CHECK (char_length(content) > 0),
  embedding_vector DOUBLE PRECISION[] NOT NULL,
  embedding_dimensions INTEGER NOT NULL CHECK (embedding_dimensions > 0),
  embedding_version TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  seller_id TEXT REFERENCES sellers (id) ON DELETE SET NULL,
  role_scope TEXT NOT NULL
    CHECK (role_scope IN ('public', 'customer', 'seller', 'admin')),
  access_scope TEXT NOT NULL DEFAULT 'internal'
    CHECK (access_scope IN ('public', 'tenant', 'seller_only', 'admin_only', 'internal')),
  source_ref TEXT NOT NULL,
  retention_until TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (array_length(embedding_vector, 1) = embedding_dimensions),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_ai_chunks_active_isolation
  ON ai_document_chunks (tenant_id, role_scope, access_scope, seller_id, embedding_version)
  WHERE deleted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_chunks_retention
  ON ai_document_chunks (retention_until)
  WHERE deleted_at IS NULL AND retention_until IS NOT NULL;
