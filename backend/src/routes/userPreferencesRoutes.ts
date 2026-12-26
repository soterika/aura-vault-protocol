import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { getWritePool } from "../db.js";
import { logger } from "../logger.js";

export const userPreferencesRouter = Router();

const widgetSchema = z.object({
  id: z.enum(["hero", "apy", "depositors", "last-harvest", "user-position", "referral"]),
  label: z.string().max(80),
  visible: z.boolean(),
}).strict();

const stellarAddress = /^G[A-Z2-7]{55}$/;
const dashboardSchema = z.object({
  dashboardWidgets: z.array(widgetSchema).max(12).optional(),
  addressAliases: z.record(z.string().regex(stellarAddress), z.string().trim().min(1).max(64).nullable()).optional(),
  appearance: z.object({
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    fontSize: z.enum(["small", "medium", "large"]),
    compactMode: z.boolean(),
  }).strict().optional(),
  notify_on_harvest: z.boolean().optional(),
  harvest_threshold_usd: z.number().nonnegative().optional(),
  notify_on_deposit: z.boolean().optional(),
  token: z.string().min(1).optional(),
}).strict().refine(
  (value) =>
    value.dashboardWidgets !== undefined ||
    value.addressAliases !== undefined ||
    value.appearance !== undefined ||
    value.notify_on_harvest !== undefined ||
    value.harvest_threshold_usd !== undefined ||
    value.notify_on_deposit !== undefined,
);

function userId(req: Request): string | null {
  const id = (req as Request & { user?: { sub?: unknown } }).user?.sub;
  return typeof id === "string" && id.length > 0 ? id : null;
}

userPreferencesRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  const id = userId(req);
  if (!id) { res.status(401).json({ error: "Missing authenticated user" }); return; }
  try {
    const result = await getWritePool().query<{
      preferences: Record<string, unknown>;
      notify_on_harvest: boolean;
      harvest_threshold_usd: string | number;
      notify_on_deposit: boolean;
    }>(
      "SELECT preferences, notify_on_harvest, harvest_threshold_usd, notify_on_deposit FROM user_preferences WHERE user_id = $1",
      [id],
    );
    const row = result.rows[0];
    res.json({
      preferences: row?.preferences ?? {},
      notify_on_harvest: row?.notify_on_harvest ?? false,
      harvest_threshold_usd: Number(row?.harvest_threshold_usd ?? 0),
      notify_on_deposit: row?.notify_on_deposit ?? false,
    });
  } catch (error) {
    logger.error({ error }, "[userPreferences] read failed");
    res.status(500).json({ error: "Unable to load user preferences" });
  }
});

userPreferencesRouter.put("/", async (req: Request, res: Response): Promise<void> => {
  const tokenFromQuery = typeof req.query.token === "string" && req.query.token.length > 0 ? req.query.token : null;
  const parsed = dashboardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid user preferences", details: parsed.error.issues });
    return;
  }
  const id = userId(req) ?? parsed.data.token ?? tokenFromQuery;
  if (!id) { res.status(401).json({ error: "Missing authenticated user" }); return; }
  try {
    const updates = {
      ...(parsed.data.dashboardWidgets ? { dashboardWidgets: parsed.data.dashboardWidgets } : {}),
      ...(parsed.data.addressAliases ? { addressAliases: parsed.data.addressAliases } : {}),
      ...(parsed.data.appearance ? { appearance: parsed.data.appearance } : {}),
    };
    const result = await getWritePool().query<{
      preferences: Record<string, unknown>;
      notify_on_harvest: boolean;
      harvest_threshold_usd: string | number;
      notify_on_deposit: boolean;
    }>(
      `INSERT INTO user_preferences (user_id, preferences, notify_on_harvest, harvest_threshold_usd, notify_on_deposit)
       VALUES ($1, $2::jsonb, COALESCE($3, FALSE), COALESCE($4, 0), COALESCE($5, FALSE))
       ON CONFLICT (user_id) DO UPDATE
       SET preferences = user_preferences.preferences || EXCLUDED.preferences,
           notify_on_harvest = COALESCE($3, user_preferences.notify_on_harvest),
           harvest_threshold_usd = COALESCE($4, user_preferences.harvest_threshold_usd),
           notify_on_deposit = COALESCE($5, user_preferences.notify_on_deposit),
           updated_at = NOW()
       RETURNING preferences, notify_on_harvest, harvest_threshold_usd, notify_on_deposit`,
      [
        id,
        JSON.stringify(updates),
        parsed.data.notify_on_harvest ?? null,
        parsed.data.harvest_threshold_usd ?? null,
        parsed.data.notify_on_deposit ?? null,
      ],
    );
    const row = result.rows[0];
    res.json({
      preferences: row?.preferences ?? {},
      notify_on_harvest: row?.notify_on_harvest ?? false,
      harvest_threshold_usd: Number(row?.harvest_threshold_usd ?? 0),
      notify_on_deposit: row?.notify_on_deposit ?? false,
    });
  } catch (error) {
    logger.error({ error }, "[userPreferences] write failed");
    res.status(500).json({ error: "Unable to save user preferences" });
  }
});
