import { randomUUID } from "node:crypto";
import { Router } from "express";
import { store } from "../../data/store";
import type { Review } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { HttpError } from "../../middleware/errorHandler";
import { createReviewSchema, reviewsQuerySchema } from "./reviews.schemas";

export const reviewsRouter = Router();

reviewsRouter.get("/", (req, res, next) => {
  try {
    const query = reviewsQuerySchema.parse(req.query);
    const filtered = store.reviews.filter((rev) => {
      if (query.productId && rev.productId !== query.productId) return false;
      if (query.minRating !== undefined && rev.rating < query.minRating) {
        return false;
      }
      return true;
    });
    const { items, pagination } = paginate(filtered, query.page, query.limit);
    res.status(200).json({
      items,
      total: pagination.total,
      pagination,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reviewsRouter.post("/", (req, res, next) => {
  try {
    const input = createReviewSchema.parse(req.body);
    const product = store.products.find((p) => p.id === input.productId);
    if (!product) {
      throw new HttpError(404, "NOT_FOUND", "Product not found.");
    }

    let verifiedPurchase = false;
    if (input.orderId) {
      const order = store.orders.find(
        (o) => o.id.toLowerCase() === input.orderId!.toLowerCase(),
      );
      if (
        order &&
        order.status === "delivered" &&
        order.items.some((item) => item.productId === product.id)
      ) {
        verifiedPurchase = true;
      }
    }

    const review: Review = {
      id: `rev-${randomUUID().slice(0, 8)}`,
      productId: product.id,
      authorId: req.actor.userId ?? `anon-${randomUUID().slice(0, 6)}`,
      authorName: input.authorName,
      orderId: input.orderId,
      verifiedPurchase,
      rating: input.rating,
      title: input.title,
      comment: input.comment,
      createdAt: new Date().toISOString(),
    };

    store.reviews.unshift(review);

    // Update product rating incrementally from stored reviews if present.
    const productReviews = store.reviews.filter((r) => r.productId === product.id);
    const avg =
      productReviews.reduce((sum, r) => sum + r.rating, 0) / productReviews.length;
    product.rating = Number(avg.toFixed(1));
    product.reviewCount = Math.max(product.reviewCount + 1, productReviews.length);

    res.status(201).json({ item: review, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

reviewsRouter.delete("/:id", (req, res, next) => {
  try {
    const idx = store.reviews.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      throw new HttpError(404, "NOT_FOUND", "Review not found.");
    }
    const review = store.reviews[idx];
    const isAdmin = req.actor.role === "admin";
    const isAuthor =
      Boolean(req.actor.userId) && req.actor.userId === review.authorId;

    if (!isAdmin && !isAuthor) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only the review author or an admin can delete this review.",
      );
    }

    store.reviews.splice(idx, 1);
    res.status(200).json({ deleted: true, id: review.id, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
