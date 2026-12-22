"use client";

import { useEffect, useState } from "react";
import { getCategoryFallbackImage } from "@/lib/productImages";
import type { ProductCategory } from "@/lib/types";

interface ProductImageProps {
  src: string;
  alt: string;
  category: ProductCategory;
  className?: string;
  priority?: boolean;
}

export function ProductImage({
  src,
  alt,
  category,
  className = "",
  priority = false,
}: ProductImageProps) {
  const fallbackSrc = getCategoryFallbackImage(category);
  const [currentSrc, setCurrentSrc] = useState(src || fallbackSrc);

  useEffect(() => {
    setCurrentSrc(src || fallbackSrc);
  }, [src, fallbackSrc]);

  return (
    <img
      src={currentSrc}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      onError={() => {
        if (currentSrc !== fallbackSrc) {
          setCurrentSrc(fallbackSrc);
        }
      }}
      className={className}
    />
  );
}
