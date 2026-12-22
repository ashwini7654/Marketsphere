import type { Product, ProductCategory } from "./types";

const CATEGORY_FALLBACK_IMAGES: Record<ProductCategory, string> = {
  electronics: "/images/fallback-electronics.svg",
  home: "/images/fallback-home.svg",
  apparel: "/images/fallback-apparel.svg",
  office: "/images/fallback-office.svg",
};

const SLUG_IMAGE_MAP: Record<string, string> = {
  "arc-wireless-headphones":
    "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=960&q=80",
  "lumen-task-lamp": "/images/lumen-task-lamp.jpg",
  "merino-everyday-crewneck":
    "https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?auto=format&fit=crop&w=960&q=80",
  "grid-usb-c-dock":
    "https://images.unsplash.com/photo-1760376789487-994070337c76?auto=format&fit=crop&w=960&q=80",
  "stovetop-pour-kettle":
    "https://images.unsplash.com/photo-1585515320310-259814833e62?auto=format&fit=crop&w=960&q=80",
  "walnut-monitor-shelf": "/images/walnut-monitor-shelf.jpg",
  "tactile-75-keyboard":
    "https://images.unsplash.com/photo-1639506060552-4f4f14946dde?auto=format&fit=crop&w=960&q=80",
  "waxed-commuter-tote":
    "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=960&q=80",
};

const KEYWORD_IMAGE_RULES: Array<{ pattern: RegExp; url: string }> = [
  { pattern: /headphone|earbud|audio/i, url: SLUG_IMAGE_MAP["arc-wireless-headphones"] },
  { pattern: /lamp|light/i, url: SLUG_IMAGE_MAP["lumen-task-lamp"] },
  { pattern: /sweater|crewneck|knit|hoodie|shirt/i, url: SLUG_IMAGE_MAP["merino-everyday-crewneck"] },
  { pattern: /dock|hub|usb|adapter/i, url: SLUG_IMAGE_MAP["grid-usb-c-dock"] },
  { pattern: /kettle|coffee|pour|mug/i, url: SLUG_IMAGE_MAP["stovetop-pour-kettle"] },
  { pattern: /shelf|stand|riser|desk|monitor/i, url: SLUG_IMAGE_MAP["walnut-monitor-shelf"] },
  { pattern: /keyboard|mech|keycap/i, url: SLUG_IMAGE_MAP["tactile-75-keyboard"] },
  { pattern: /tote|bag|pack|carry/i, url: SLUG_IMAGE_MAP["waxed-commuter-tote"] },
];

export function getCategoryFallbackImage(category: ProductCategory): string {
  return CATEGORY_FALLBACK_IMAGES[category] ?? "/images/fallback-electronics.svg";
}

export function resolveProductImage(
  product: Pick<Product, "imageUrl" | "slug" | "name" | "category">,
): string {
  if (product.imageUrl && product.imageUrl.trim().length > 0) {
    return product.imageUrl.trim();
  }

  const slugMatch = SLUG_IMAGE_MAP[product.slug.toLowerCase()];
  if (slugMatch) {
    return slugMatch;
  }

  const haystack = `${product.slug} ${product.name}`;
  for (const rule of KEYWORD_IMAGE_RULES) {
    if (rule.pattern.test(haystack)) {
      return rule.url;
    }
  }

  return getCategoryFallbackImage(product.category);
}

export function resolveCartItemImage(
  item: { imageUrl?: string; productName: string },
  category: ProductCategory = "electronics",
): string {
  if (item.imageUrl && item.imageUrl.trim().length > 0) {
    return item.imageUrl.trim();
  }
  for (const rule of KEYWORD_IMAGE_RULES) {
    if (rule.pattern.test(item.productName)) {
      return rule.url;
    }
  }
  return getCategoryFallbackImage(category);
}

export function getCategoryBadgeClasses(category: ProductCategory): string {
  switch (category) {
    case "electronics":
      return "bg-sky-50/95 text-sky-800 border-sky-200/80";
    case "home":
      return "bg-stone-100/95 text-stone-800 border-stone-200/90";
    case "apparel":
      return "bg-amber-50/95 text-amber-900 border-amber-200/80";
    case "office":
      return "bg-indigo-50/95 text-indigo-800 border-indigo-200/80";
    default:
      return "bg-zinc-100/95 text-zinc-700 border-zinc-200";
  }
}
