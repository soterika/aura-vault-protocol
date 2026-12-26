import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Request, Response } from "express";

interface StoredRow {
  id: string;
  type: "info" | "warning" | "critical";
  title: string;
  message: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  created_at: Date;
}

// Shared in-memory table simulating a PostgreSQL database across API restarts/replicas
let sharedDbRows: StoredRow[] = [];
let tick = 0;

const mockPool = {
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes("INSERT INTO announcements")) {
      const [id, type, title, message, startsAt, endsAt] = params as [
        string,
        "info" | "warning" | "critical",
        string,
        string | null,
        string | null,
        string | null,
      ];
      const row: StoredRow = {
        id,
        type,
        title,
        message,
        starts_at: startsAt ? new Date(startsAt) : null,
        ends_at: endsAt ? new Date(endsAt) : null,
        created_at: new Date(1700000000000 + tick++ * 10),
      };
      sharedDbRows.push(row);
      return { rows: [row] };
    }
    if (sql.includes("SELECT id, type, title, message, starts_at, ends_at, created_at")) {
      const nowMs = Date.parse((params as [string])[0]);
      const visible = sharedDbRows.filter((row) => {
        const afterStart =
          row.starts_at === null || row.starts_at.getTime() <= nowMs;
        const beforeEnd =
          row.ends_at === null || row.ends_at.getTime() > nowMs;
        return afterStart && beforeEnd;
      });
      const sorted = [...visible].sort((a, b) => {
        const diff = a.created_at.getTime() - b.created_at.getTime();
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });
      return { rows: sorted };
    }
    return { rows: [] };
  }),
};

vi.mock("./db.js", () => ({
  getWritePool: () => mockPool,
  getReadPool: () => mockPool,
}));

function makeRes() {
  const res: Partial<Response> = {
    statusCode: 200,
    status(code: number) {
      this.statusCode = code;
      return this as Response;
    },
    json(body: unknown) {
      (this as { body?: unknown }).body = body;
      return this as Response;
    },
  };
  return res as Response & { body?: unknown; statusCode: number };
}

describe("announcements persistence across restarts and replicas", () => {
  beforeEach(() => {
    sharedDbRows = [];
    tick = 0;
    vi.resetModules();
  });

  it("persists two concurrent notices across module reload and reads them in deterministic order", async () => {
    const instance1 = await import("./announcements.js");

    const req1 = {
      body: { type: "info", title: "Notice A", message: "First" },
    } as Request;
    const req2 = {
      body: { type: "warning", title: "Notice B" },
    } as Request;
    const res1 = makeRes();
    const res2 = makeRes();

    await Promise.all([
      instance1.createAnnouncement(req1, res1),
      instance1.createAnnouncement(req2, res2),
    ]);

    expect(res1.statusCode).toBe(201);
    expect(res2.statusCode).toBe(201);

    // Simulate API restart / second replica by re-importing the module
    const instance2 = await import("./announcements.js");
    const readRes = makeRes();
    await instance2.getAnnouncements({} as Request, readRes);

    const list = readRes.body as Array<{
      id: string;
      type: string;
      title: string;
      message?: string;
      createdAt: string;
    }>;
    expect(list).toHaveLength(2);
    expect(list.map((a) => a.title)).toEqual(["Notice A", "Notice B"]);
    expect(list[0].id).not.toBe(list[1].id);
    expect(list[0].createdAt).toBeTruthy();
    expect(list[1].message).toBeUndefined();
  });
});

describe("announcements scheduling and automatic expiry", () => {
  beforeEach(() => {
    sharedDbRows = [];
    tick = 0;
    vi.useFakeTimers();
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes explicit-offset timestamps to UTC and rejects missing offsets or inverted windows", async () => {
    const { createAnnouncement } = await import("./announcements.js");

    const badOffsetRes = makeRes();
    await createAnnouncement(
      {
        body: {
          type: "info",
          title: "No offset",
          startsAt: "2026-12-18T10:00:00",
        },
      } as Request,
      badOffsetRes,
    );
    expect(badOffsetRes.statusCode).toBe(400);

    const invertedRes = makeRes();
    await createAnnouncement(
      {
        body: {
          type: "warning",
          title: "Inverted",
          startsAt: "2026-12-18T12:00:00+02:00",
          endsAt: "2026-12-18T09:00:00Z",
        },
      } as Request,
      invertedRes,
    );
    expect(invertedRes.statusCode).toBe(400);

    const validRes = makeRes();
    await createAnnouncement(
      {
        body: {
          type: "critical",
          title: "Maintenance",
          startsAt: "2026-12-18T12:00:00+02:00",
          endsAt: "2026-12-18T06:00:00-05:00",
        },
      } as Request,
      validRes,
    );
    expect(validRes.statusCode).toBe(201);
    expect(validRes.body).toMatchObject({
      startsAt: "2026-12-18T10:00:00.000Z",
      endsAt: "2026-12-18T11:00:00.000Z",
    });
  });

  it("filters public reads with inclusive start, exclusive end, and keeps undated notices visible", async () => {
    const { createAnnouncement, getAnnouncements } = await import(
      "./announcements.js"
    );

    await createAnnouncement(
      { body: { type: "info", title: "Always visible" } } as Request,
      makeRes(),
    );
    await createAnnouncement(
      {
        body: {
          type: "warning",
          title: "Scheduled window",
          startsAt: "2026-12-18T12:00:00+02:00", // 10:00:00Z
          endsAt: "2026-12-18T06:00:00-05:00", // 11:00:00Z
        },
      } as Request,
      makeRes(),
    );

    const readTitlesAt = async (iso: string) => {
      vi.setSystemTime(new Date(iso));
      const res = makeRes();
      await getAnnouncements({} as Request, res);
      return (res.body as Array<{ title: string }>).map((a) => a.title);
    };

    // Before start
    expect(await readTitlesAt("2026-12-18T09:59:59.999Z")).toEqual([
      "Always visible",
    ]);
    // At start (inclusive)
    expect(await readTitlesAt("2026-12-18T10:00:00.000Z")).toEqual([
      "Always visible",
      "Scheduled window",
    ]);
    // Before end
    expect(await readTitlesAt("2026-12-18T10:59:59.999Z")).toEqual([
      "Always visible",
      "Scheduled window",
    ]);
    // At end (exclusive)
    expect(await readTitlesAt("2026-12-18T11:00:00.000Z")).toEqual([
      "Always visible",
    ]);
    // After end
    expect(await readTitlesAt("2026-12-18T12:00:00.000Z")).toEqual([
      "Always visible",
    ]);
  });
});
