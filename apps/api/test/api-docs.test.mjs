import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const openapiPath = path.join(repoRoot, "docs/api/openapi.json");
const postmanPath = path.join(repoRoot, "docs/api/marketsphere.postman_collection.json");
const schemasRoot = path.join(repoRoot, "docs/api/schemas");

function readJson(filePath) {
  assert.ok(fs.existsSync(filePath), `Expected file to exist: ${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

test("OpenAPI 3.1 specification parses and covers core and AI modules", () => {
  const spec = readJson(openapiPath);

  assert.equal(spec.openapi, "3.1.0");
  assert.ok(spec.info?.title, "info.title is required");
  assert.ok(spec.info?.version, "info.version is required");
  assert.ok(spec.components?.securitySchemes?.bearerAuth, "bearerAuth scheme is required");
  assert.ok(spec.components?.securitySchemes?.webhookSignature, "webhookSignature scheme is required");
  assert.ok(spec.components?.schemas?.ErrorEnvelope, "ErrorEnvelope schema is required");

  for (const code of ["400", "401", "403", "404", "409", "429"]) {
    assert.ok(
      spec.components?.responses?.[code] ||
        Object.values(spec.paths ?? {}).some((item) =>
          Object.values(item ?? {}).some((op) => op?.responses?.[code])
        ),
      `Expected reusable or inline response contract for HTTP ${code}`
    );
  }

  for (const header of ["X-Request-Id", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset", "Retry-After"]) {
    assert.ok(spec.components?.headers?.[header], `Expected header component ${header}`);
  }

  assert.ok(spec.components?.parameters?.Page, "Page parameter is required");
  assert.ok(spec.components?.parameters?.Limit, "Limit parameter is required");
  assert.ok(spec.components?.parameters?.IdempotencyKey, "IdempotencyKey parameter is required");

  const pathKeys = Object.keys(spec.paths ?? {});
  assert.ok(pathKeys.length >= 20, `Expected comprehensive path coverage, got ${pathKeys.length}`);

  const requiredPrefixes = [
    "/api/v1/auth",
    "/api/v1/sellers",
    "/api/v1/catalog",
    "/api/v1/cart",
    "/api/v1/checkout",
    "/api/v1/orders",
    "/api/v1/promotions",
    "/api/v1/returns",
    "/api/v1/reviews",
    "/api/v1/settlements",
    "/api/v1/reservations",
    "/api/v1/uploads",
    "/api/v1/admin",
    "/api/v1/integrations",
    "/api/v1/assistant",
    "/api/v1/ai",
    "/api/v1/workflows",
    "/api/v1/mcp"
  ];

  for (const prefix of requiredPrefixes) {
    assert.ok(
      pathKeys.some((p) => p.startsWith(prefix)),
      `Expected OpenAPI spec to document paths under ${prefix}`
    );
  }
});

test("Postman collection parses with required variables and module folders", () => {
  const collection = readJson(postmanPath);

  assert.ok(collection.info?.name, "collection info.name is required");
  assert.equal(
    collection.info?.schema,
    "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  );

  const varKeys = new Set((collection.variable ?? []).map((v) => v.key));
  for (const requiredVar of ["baseUrl", "accessToken", "sellerId", "idempotencyKey"]) {
    assert.ok(varKeys.has(requiredVar), `Expected Postman variable ${requiredVar}`);
  }

  assert.ok(Array.isArray(collection.item) && collection.item.length >= 6, "Expected module folders");
  for (const folder of collection.item) {
    assert.ok(folder.name, "Folder must have a name");
    assert.ok(Array.isArray(folder.item) && folder.item.length > 0, `Folder ${folder.name} must not be empty`);
  }
});

test("MCP tool JSON Schemas separate read-only and write tools with required metadata", () => {
  const expectedFiles = [
    { dir: "read-only", file: "get_order_status.schema.json", accessMode: "read" },
    { dir: "read-only", file: "get_shipment_tracking.schema.json", accessMode: "read" },
    { dir: "write", file: "create_return_request.schema.json", accessMode: "write" },
    { dir: "write", file: "trigger_refund_draft.schema.json", accessMode: "write" }
  ];

  for (const { dir, file, accessMode } of expectedFiles) {
    const schema = readJson(path.join(schemasRoot, dir, file));

    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.ok(schema.$id, `${file}: $id is required`);
    assert.ok(schema.title, `${file}: title is required`);
    assert.equal(schema["x-marketsphere-access-mode"], accessMode, `${file}: access mode mismatch`);
    assert.ok(Array.isArray(schema["x-marketsphere-allowed-roles"]) && schema["x-marketsphere-allowed-roles"].length > 0);
    assert.ok(schema.properties?.input, `${file}: properties.input is required`);
    assert.ok(schema.properties?.output, `${file}: properties.output is required`);

    if (accessMode === "write") {
      assert.equal(
        schema["x-marketsphere-requires-explicit-approval"],
        true,
        `${file}: write tool must require explicit approval`
      );
      assert.equal(
        schema["x-marketsphere-requires-idempotency-key"],
        true,
        `${file}: write tool must require an idempotency key`
      );
    }
  }
});
