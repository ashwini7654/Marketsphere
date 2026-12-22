-- Optional Migration: optional/0003_pgvector_extension.sql
-- Purpose: Upgrade ai_document_chunks with a native pgvector column and HNSW cosine index
--          on PostgreSQL deployments that have the pgvector extension installed.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE ai_document_chunks
  ADD COLUMN IF NOT EXISTS embedding vector(16);

UPDATE ai_document_chunks
SET embedding = embedding_vector::vector(16)
WHERE embedding IS NULL AND embedding_dimensions = 16;

CREATE INDEX IF NOT EXISTS idx_ai_chunks_embedding_hnsw
  ON ai_document_chunks
  USING hnsw (embedding vector_cosine_ops)
  WHERE deleted_at IS NULL AND revoked_at IS NULL;
