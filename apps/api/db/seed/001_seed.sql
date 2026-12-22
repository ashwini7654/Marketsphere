-- Deterministic non-PII seed data for MarketSphere commerce database (Assessment 03).
-- Safe to run repeatedly (ON CONFLICT DO NOTHING).

INSERT INTO sellers (id, slug, name, contact_email, business_type, tax_id_last4, status, rating, fulfillment_rate)
VALUES
  ('vnd-northstar', 'northstar-goods', 'Northstar Goods', 'ops@northstar.example', 'company', '1042', 'verified', 4.8, 99.10),
  ('vnd-atelier', 'atelier-works', 'Atelier Works', 'ops@atelier.example', 'company', '2087', 'verified', 4.6, 97.40),
  ('vnd-fieldline', 'fieldline-supply', 'Fieldline Supply', 'ops@fieldline.example', 'company', '3190', 'pending_review', 4.5, 96.20)
ON CONFLICT (id) DO NOTHING;

INSERT INTO warehouses (id, seller_id, code, name, region)
VALUES
  ('wh-ns-west', 'vnd-northstar', 'US-WEST-1', 'Northstar Oakland Hub', 'us-west'),
  ('wh-aw-pnw', 'vnd-atelier', 'US-PNW-1', 'Atelier Portland Hub', 'us-west'),
  ('wh-fl-east', 'vnd-fieldline', 'US-EAST-1', 'Fieldline Boston Hub', 'us-east')
ON CONFLICT (id) DO NOTHING;

INSERT INTO products (id, seller_id, slug, name, category, description, status, rating, review_count)
VALUES
  ('prd-arc-headphones', 'vnd-northstar', 'arc-wireless-headphones', 'Arc Wireless Headphones', 'electronics', 'Closed-back Bluetooth headphones with adaptive ANC and 36-hour battery.', 'active', 4.7, 142),
  ('prd-lumen-lamp', 'vnd-atelier', 'lumen-task-lamp', 'Lumen Desk Task Lamp', 'home', 'Powder-coated aluminum task lamp with warm-to-neutral dimming.', 'active', 4.8, 89),
  ('prd-merino-crew', 'vnd-fieldline', 'merino-everyday-crewneck', 'Merino Everyday Crewneck', 'apparel', 'Mid-weight merino wool sweater knitted for breathable daily layering.', 'active', 4.6, 64)
ON CONFLICT (id) DO NOTHING;

INSERT INTO product_variants (id, product_id, seller_id, sku_code, label, attributes, price_cents, stock_on_hand, stock_reserved, low_stock_threshold)
VALUES
  ('sku-arc-blk', 'prd-arc-headphones', 'vnd-northstar', 'NS-ARC-BLK', 'Matte Black', '{"color":"Matte Black"}'::jsonb, 18900, 28, 0, 8),
  ('sku-arc-slv', 'prd-arc-headphones', 'vnd-northstar', 'NS-ARC-SLV', 'Brushed Silver', '{"color":"Brushed Silver"}'::jsonb, 19900, 6, 0, 8),
  ('sku-lumen-chk', 'prd-lumen-lamp', 'vnd-atelier', 'AW-LUM-CHK', 'Chalk White', '{"finish":"Chalk White"}'::jsonb, 9400, 19, 0, 5),
  ('sku-mer-m-olv', 'prd-merino-crew', 'vnd-fieldline', 'FL-MER-M-OLV', 'Olive / Medium', '{"color":"Olive","size":"M"}'::jsonb, 11800, 14, 0, 5)
ON CONFLICT (id) DO NOTHING;

INSERT INTO stock_ledger (variant_id, warehouse_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
VALUES
  ('sku-arc-blk', 'wh-ns-west', 'opening', 28, 'seed', 'seed-001', 'seed-ledger-arc-blk', 'Initial opening balance'),
  ('sku-arc-slv', 'wh-ns-west', 'opening', 6, 'seed', 'seed-001', 'seed-ledger-arc-slv', 'Initial opening balance'),
  ('sku-lumen-chk', 'wh-aw-pnw', 'opening', 19, 'seed', 'seed-001', 'seed-ledger-lumen-chk', 'Initial opening balance'),
  ('sku-mer-m-olv', 'wh-fl-east', 'opening', 14, 'seed', 'seed-001', 'seed-ledger-mer-m-olv', 'Initial opening balance')
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO discounts (id, code, discount_type, value, description, min_order_cents, max_discount_cents, usage_limit, used_count, active, valid_from, valid_until)
VALUES
  ('prm-welcome10', 'WELCOME10', 'percentage', 10, '10% off orders over $50', 5000, 5000, 500, 0, TRUE, '2026-01-01T00:00:00Z', '2028-12-31T23:59:59Z'),
  ('prm-save25', 'SAVE25', 'fixed_amount', 2500, '$25 off orders over $200', 20000, NULL, 100, 0, TRUE, '2026-01-01T00:00:00Z', '2028-12-31T23:59:59Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO orders (id, customer_ref, customer_email_hash, status, discount_code, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, shipping_region, idempotency_key)
VALUES
  ('ORD-SEED-101', 'cust-demo-01', 'sha256:demo-cust-01', 'delivered', NULL, 18900, 0, 0, 1512, 20412, 'us-west', 'seed-order-101')
ON CONFLICT (id) DO NOTHING;

INSERT INTO order_line_items (id, order_id, product_id, variant_id, seller_id, sku_code, unit_price_cents, quantity, line_total_cents)
VALUES
  ('oli-seed-101', 'ORD-SEED-101', 'prd-arc-headphones', 'sku-arc-blk', 'vnd-northstar', 'NS-ARC-BLK', 18900, 1, 18900)
ON CONFLICT (id) DO NOTHING;

INSERT INTO payments (id, order_id, method, amount_cents, currency, status, provider_ref, idempotency_key)
VALUES
  ('pay-seed-101', 'ORD-SEED-101', 'card_placeholder', 20412, 'USD', 'captured', 'sim_pay_101', 'seed-pay-101')
ON CONFLICT (id) DO NOTHING;

INSERT INTO settlements (id, seller_id, period_start, period_end, gross_cents, commission_rate_bps, commission_cents, refund_adjustment_cents, net_payout_cents, status)
VALUES
  ('SET-SEED-101', 'vnd-northstar', '2026-12-01T00:00:00Z', '2026-12-15T23:59:59Z', 18900, 1000, 1890, 0, 17010, 'approved')
ON CONFLICT (id) DO NOTHING;
