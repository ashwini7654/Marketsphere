import { randomUUID } from "node:crypto";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config/env";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";

export const uploadsRouter = Router();

const ALLOWED_EXTENSIONS = new Map<string, string[]>([
  [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]],
  [".jpeg", ["image/jpeg"]],
  [".webp", ["image/webp"]],
  [".csv", ["text/csv", "application/csv"]],
]);

const uploadRequestSchema = z.object({
  filename: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(3).max(80),
  contentBase64: z.string().trim().min(1),
});

function hasValidMagicBytes(ext: string, buf: Buffer): boolean {
  if (ext === ".png") {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === ".webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (ext === ".csv") {
    // Reject binary null bytes in CSV text uploads.
    return !buf.includes(0x00);
  }
  return false;
}

export function sanitizeFilename(raw: string): string {
  // Reject null bytes or explicit traversal characters up front.
  if (raw.includes("\0") || raw.includes("..") || /[\\/]/.test(raw)) {
    throw new HttpError(
      400,
      "INVALID_FILENAME",
      "Filename contains disallowed path characters.",
    );
  }

  const base = path.basename(raw);
  const ext = path.extname(base).toLowerCase();
  const rawStem = base.slice(0, base.length - ext.length).toLowerCase();

  // Block double-extension tricks like shell.php.png or page.html.jpg BEFORE sanitizing dots.
  if (/\.(php|exe|sh|bat|cmd|js|mjs|html|htm|svg|jsp|asp|py)$/i.test(rawStem)) {
    throw new HttpError(
      400,
      "DISALLOWED_EXTENSION",
      "Double extensions with executable or active content are rejected.",
    );
  }

  const stem = rawStem
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  if (!stem) {
    throw new HttpError(400, "INVALID_FILENAME", "Filename is invalid.");
  }

  return `${stem}${ext}`;
}

uploadsRouter.post(
  "/product-media",
  requireRole("seller", "admin"),
  (req, res, next) => {
    try {
      const input = uploadRequestSchema.parse(req.body);
      const safeName = sanitizeFilename(input.filename);
      const ext = path.extname(safeName).toLowerCase();
      const allowedMimes = ALLOWED_EXTENSIONS.get(ext);
      if (!allowedMimes) {
        throw new HttpError(
          400,
          "DISALLOWED_EXTENSION",
          "Allowed file types: PNG, JPEG, WEBP, CSV.",
        );
      }

      const normalizedMime = input.mimeType.toLowerCase();
      if (!allowedMimes.includes(normalizedMime)) {
        throw new HttpError(
          400,
          "MIME_MISMATCH",
          "Uploaded MIME type does not match the file extension.",
        );
      }

      const contentBuffer = Buffer.from(input.contentBase64, "base64");
      if (contentBuffer.length === 0) {
        throw new HttpError(400, "EMPTY_FILE", "Uploaded file is empty.");
      }
      if (contentBuffer.length > config.maxUploadBytes) {
        throw new HttpError(
          413,
          "FILE_TOO_LARGE",
          `File exceeds maximum size of ${config.maxUploadBytes} bytes.`,
        );
      }

      if (!hasValidMagicBytes(ext, contentBuffer)) {
        throw new HttpError(
          400,
          "INVALID_FILE_SIGNATURE",
          "File contents do not match the declared file type.",
        );
      }

      const ownerSegment = req.actor.vendorId ?? "platform";
      const storageKey = `uploads/${ownerSegment}/${randomUUID().slice(0, 8)}-${safeName}`;

      res.status(201).json({
        file: {
          storageKey,
          originalFilename: safeName,
          mimeType: normalizedMime,
          sizeBytes: contentBuffer.length,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
