import { describe, it, expect, vi, beforeEach } from "vitest";
import { notifyHarvestDepositors } from "../harvestRepeatableJob.js";
import { enqueueEmail } from "../emailQueue.js";
import { getWritePool } from "../../db.js";

vi.mock("../../db.js", () => ({
  getWritePool: vi.fn(),
}));

vi.mock("../emailQueue.js", () => ({
  enqueueEmail: vi.fn().mockResolvedValue("email-job-1"),
}));

describe("harvest notification integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enqueues email job when notify_on_harvest = true and yield >= threshold", async () => {
    const mockQuery = vi.fn().mockResolvedValue({
      rows: [{ user_id: "user@example.com", harvest_threshold_usd: "50" }],
    });
    vi.mocked(getWritePool).mockReturnValue({ query: mockQuery } as unknown as ReturnType<typeof getWritePool>);

    const count = await notifyHarvestDepositors("CVAULT123", 100, "0xtxhash");

    expect(count).toBe(1);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("notify_on_harvest = TRUE AND harvest_threshold_usd <= $1"),
      [100],
    );
    expect(enqueueEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "user@example.com",
        template: "harvest-notification",
        data: expect.objectContaining({
          vaultContractId: "CVAULT123",
          yieldUsd: 100,
          txHash: "0xtxhash",
          unsubscribeUrl: expect.stringContaining("/api/users/preferences?token=user%40example.com"),
        }),
      }),
    );
  });

  it("enqueues no email jobs when no depositors meet the threshold", async () => {
    const mockQuery = vi.fn().mockResolvedValue({ rows: [] });
    vi.mocked(getWritePool).mockReturnValue({ query: mockQuery } as unknown as ReturnType<typeof getWritePool>);

    const count = await notifyHarvestDepositors("CVAULT123", 10, "0xtxhash");

    expect(count).toBe(0);
    expect(enqueueEmail).not.toHaveBeenCalled();
  });
});
