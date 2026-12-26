import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { getReadPool, getWritePool } from "./db.js";

export interface Announcement {
  id: string;
  type: "info" | "warning" | "critical";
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
  const allowed = ["info", "warning", "critical"];
  if (!allowed.includes(type)) {
    res
      .status(400)
      .json({ error: `type must be one of: ${allowed.join(", ")}` });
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
