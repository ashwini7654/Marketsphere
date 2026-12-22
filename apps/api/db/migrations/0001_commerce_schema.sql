-- Migration: 0001_commerce_schema.sql
-- Purpose: Core MarketSphere multi-vendor commerce schema (PostgreSQL system of record).

CREATE TABLE IF NOT EXISTS sellers (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(name) >= 2),
  contact_email TEXT,
  business_type TEXT NOT NULL DEFAULT 'company'
    CHECK (business_type IN ('individual', 'company')),
  tax_id_last4 TEXT CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{4}$'),
  payout_method TEXT NOT NULL DEFAULT 'bank_placeholder'
    CHECK (payout_method IN ('bank_placeholder', 'stripe_connect_placeholder')),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'under_review', 'pending', 'verified', 'rejected', 'suspended')),
  rating NUMERIC(2,1) NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
  fulfillment_rate NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (fulfillment_rate >= 0 AND fulfillment_rate <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sellers_status ON sellers (status);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES sellers (id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (seller_id, code)
);

CREATE INDEX IF NOT EXISTS idx_warehouses_seller ON warehouses (seller_id) WHERE active = TRUE;

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES sellers (id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(name) >= 3),
  category TEXT NOT NULL CHECK (category IN ('electronics', 'home', 'apparel', 'office')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'draft', 'archived')),
  rating NUMERIC(2,1) NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
  review_count INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_catalog_filter
  ON products (status, category, seller_id);
CREATE INDEX IF NOT EXISTS idx_products_updated_at
  ON products (updated_at DESC);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES sellers (id) ON DELETE RESTRICT,
  sku_code TEXT NOT NULL UNIQUE CHECK (sku_code ~ '^[A-Z0-9-]+$'),
  label TEXT NOT NULL,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  stock_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (stock_on_hand >= 0),
  stock_reserved INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  CHECK (stock_reserved <= stock_on_hand),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_variants_product_price
  ON product_variants (product_id, price_cents);
CREATE INDEX IF NOT EXISTS idx_variants_seller_low_stock
  ON product_variants (seller_id, stock_on_hand)
  WHERE stock_on_hand <= low_stock_threshold;

CREATE TABLE IF NOT EXISTS stock_ledger (
  id BIGSERIAL PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
  warehouse_id TEXT REFERENCES warehouses (id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('opening', 'restock', 'reservation', 'release', 'sale', 'return_restock', 'adjustment')
  ),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_variant_created
  ON stock_ledger (variant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_reservations (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
  order_id TEXT,
  cart_id TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'committed', 'released', 'expired')),
  idempotency_key TEXT UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_reservations_active_expiry
  ON stock_reservations (expires_at)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_stock_reservations_variant
  ON stock_reservations (variant_id, status);

CREATE TABLE IF NOT EXISTS discounts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code = UPPER(code)),
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed_amount')),
  value INTEGER NOT NULL CHECK (value > 0),
  description TEXT NOT NULL,
  min_order_cents INTEGER NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
  max_discount_cents INTEGER CHECK (max_discount_cents IS NULL OR max_discount_cents > 0),
  usage_limit INTEGER NOT NULL DEFAULT 100 CHECK (usage_limit >= 1),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND used_count <= usage_limit),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  CHECK (valid_until > valid_from),
  CHECK (discount_type <> 'percentage' OR value <= 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_discounts_active_window
  ON discounts (code, active, valid_from, valid_until);

CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  customer_ref TEXT,
  discount_code TEXT REFERENCES discounts (code) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'converted', 'abandoned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cart_items (
  cart_id TEXT NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (cart_id, variant_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_ref TEXT NOT NULL,
  customer_email_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
  discount_code TEXT REFERENCES discounts (code) ON DELETE SET NULL,
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  shipping_cents INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  shipping_region TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created
  ON orders (customer_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_created
  ON orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS order_line_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  variant_id TEXT NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
  seller_id TEXT NOT NULL REFERENCES sellers (id) ON DELETE RESTRICT,
  sku_code TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents = unit_price_cents * quantity),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_line_items_order ON order_line_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_line_items_seller ON order_line_items (seller_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  method TEXT NOT NULL CHECK (method IN ('card_placeholder', 'invoice')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'authorized'
    CHECK (status IN ('authorized', 'captured', 'failed', 'refunded')),
  provider_ref TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON payments (order_id);

CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  order_line_item_id TEXT NOT NULL REFERENCES order_line_items (id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'received', 'rejected', 'refunded')),
  refund_amount_cents INTEGER NOT NULL CHECK (refund_amount_cents >= 0),
  restock_on_refund BOOLEAN NOT NULL DEFAULT TRUE,
  idempotency_key TEXT UNIQUE,
  refunded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_returns_order_status ON returns (order_id, status);

CREATE TABLE IF NOT EXISTS settlements (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES sellers (id) ON DELETE RESTRICT,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  gross_cents INTEGER NOT NULL CHECK (gross_cents >= 0),
  commission_rate_bps INTEGER NOT NULL CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 5000),
  commission_cents INTEGER NOT NULL CHECK (commission_cents >= 0),
  refund_adjustment_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_adjustment_cents >= 0),
  net_payout_cents INTEGER NOT NULL CHECK (net_payout_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'on_hold', 'approved', 'paid')),
  paid_at TIMESTAMPTZ,
  CHECK (period_end > period_start),
  UNIQUE (seller_id, period_start, period_end),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_settlements_seller_status ON settlements (seller_id, status);
