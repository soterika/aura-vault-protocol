import type { Request, Response } from "express";

export const ANNOUNCEMENT_TYPES = ["info", "warning", "critical"] as const;
export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];

/** Minimum length for a trimmed announcement title. */
export const ANNOUNCEMENT_TITLE_MIN_LENGTH = 1;
/** Maximum length for a trimmed announcement title. */
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 120;
/** Maximum length for an optional trimmed announcement message. */
export const ANNOUNCEMENT_MESSAGE_MAX_LENGTH = 1000;

export interface Announcement {
  id: string;
  type: AnnouncementType;
  title: string;
  message?: string;
  createdAt: string;
}

// In-memory store — replace with DB in production
const store: Announcement[] = [
  {
    id: "ann-001",
    type: "info",
    title: "Welcome to Aura Vault",
    message: "Deposits and withdrawals are live on Stellar testnet.",
    createdAt: new Date().toISOString(),
  },
];

export function getAnnouncements(_req: Request, res: Response): void {
  res.json(store);
}

export function createAnnouncement(req: Request, res: Response): void {
  const body = req.body as unknown;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    res.status(400).json({
      error: "Validation failed",
      details: { body: "Request body must be a JSON object" },
    });
    return;
  }

  const record = body as Record<string, unknown>;
  const details: Record<string, string> = {};

  const rawType = record.type;
  if (
    typeof rawType !== "string" ||
    !(ANNOUNCEMENT_TYPES as readonly string[]).includes(rawType)
  ) {
    details.type = `type must be one of: ${ANNOUNCEMENT_TYPES.join(", ")}`;
  }

  const rawTitle = record.title;
  let trimmedTitle = "";
  if (typeof rawTitle !== "string") {
    details.title = "title must be a non-empty string";
  } else {
    trimmedTitle = rawTitle.trim();
    if (trimmedTitle.length < ANNOUNCEMENT_TITLE_MIN_LENGTH) {
      details.title = "title must not be blank";
    } else if (trimmedTitle.length > ANNOUNCEMENT_TITLE_MAX_LENGTH) {
      details.title = `title must be at most ${ANNOUNCEMENT_TITLE_MAX_LENGTH} characters`;
    }
  }

  const rawMessage = record.message;
  let normalizedMessage: string | undefined;
  if (rawMessage !== undefined) {
    if (typeof rawMessage !== "string") {
      details.message = "message must be a string";
    } else {
      const trimmedMessage = rawMessage.trim();
      if (trimmedMessage.length > ANNOUNCEMENT_MESSAGE_MAX_LENGTH) {
        details.message = `message must be at most ${ANNOUNCEMENT_MESSAGE_MAX_LENGTH} characters`;
      } else if (trimmedMessage.length > 0) {
        normalizedMessage = trimmedMessage;
      }
    }
  }

  if (Object.keys(details).length > 0) {
    res.status(400).json({ error: "Validation failed", details });
    return;
  }

  const ann: Announcement = {
    id: `ann-${Date.now()}`,
    type: rawType as AnnouncementType,
    title: trimmedTitle,
    ...(normalizedMessage !== undefined ? { message: normalizedMessage } : {}),
    createdAt: new Date().toISOString(),
  };
  store.push(ann);
  res.status(201).json(ann);
}
