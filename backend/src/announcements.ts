import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { getReadPool, getWritePool } from "./db.js";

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
  startsAt?: string;
  endsAt?: string;
  createdAt: string;
}

interface AnnouncementRow {
  id: string;
  type: "info" | "warning" | "critical";
  title: string;
  message: string | null;
  starts_at: Date | string | null;
  ends_at: Date | string | null;
  created_at: Date | string;
}

const EXPLICIT_OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

function parseUtcTimestamp(value: unknown, field: string): { iso?: string; error?: string } {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== "string" || !EXPLICIT_OFFSET_RE.test(value.trim())) {
    return { error: `${field} must be an ISO-8601 timestamp with an explicit timezone offset` };
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    return { error: `${field} is not a valid timestamp` };
  }
  return { iso: new Date(ms).toISOString() };
}

function toAnnouncement(row: AnnouncementRow): Announcement {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    ...(row.message !== null ? { message: row.message } : {}),
    ...(row.starts_at !== null
      ? { startsAt: new Date(row.starts_at).toISOString() }
      : {}),
    ...(row.ends_at !== null
      ? { endsAt: new Date(row.ends_at).toISOString() }
      : {}),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function getAnnouncements(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    const now = new Date().toISOString();
    const result = await getReadPool().query<AnnouncementRow>(
      `SELECT id, type, title, message, starts_at, ends_at, created_at
       FROM announcements
       WHERE (starts_at IS NULL OR starts_at <= $1)
         AND (ends_at IS NULL OR ends_at > $1)
       ORDER BY created_at ASC, id ASC`,
      [now],
    );
    res.json(result.rows.map(toAnnouncement));
  } catch {
    res.status(500).json({ error: "Failed to fetch announcements" });
  }
}

export async function createAnnouncement(
  req: Request,
  res: Response,
): Promise<void> {
  const { type, title, message, startsAt, endsAt } =
    req.body as Partial<Announcement>;
  if (!type || !title) {
    res.status(400).json({ error: "type and title are required" });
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

  const parsedStart = parseUtcTimestamp(startsAt, "startsAt");
  if (parsedStart.error) {
    res.status(400).json({ error: parsedStart.error });
    return;
  }
  const parsedEnd = parseUtcTimestamp(endsAt, "endsAt");
  if (parsedEnd.error) {
    res.status(400).json({ error: parsedEnd.error });
    return;
  }
  if (
    parsedStart.iso &&
    parsedEnd.iso &&
    Date.parse(parsedStart.iso) >= Date.parse(parsedEnd.iso)
  ) {
    res.status(400).json({ error: "startsAt must be before endsAt" });
    return;
  }

  const id = `ann-${randomUUID()}`;
  try {
    const result = await getWritePool().query<AnnouncementRow>(
      `INSERT INTO announcements (id, type, title, message, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, type, title, message, starts_at, ends_at, created_at`,
      [
        id,
        type,
        title,
        message ?? null,
        parsedStart.iso ?? null,
        parsedEnd.iso ?? null,
      ],
    );
    res.status(201).json(toAnnouncement(result.rows[0]));
  } catch {
    res.status(500).json({ error: "Failed to create announcement" });
  }
}
