import { describe, expect, it } from "vitest";
import { settingSchemas } from "@/lib/settings";
import { dueSummary, istDay, nextSummaryAt, timeLabel } from "@/lib/telegram/summary-time";

const at = (ist: string) => new Date(`${ist}:00+05:30`);
const on = { enabled: true, time: "20:00" };

describe("daily summary time", () => {
  it("is 8 pm in India unless changed", () => {
    expect(settingSchemas.telegram.parse({}).summary).toEqual({ enabled: true, time: "20:00", to: "owner" });
    expect(settingSchemas.telegram.parse({ botUsername: "b", menuButton: "commands" }).summary.time).toBe("20:00");
    expect(settingSchemas.telegram.shape.summary.safeParse({ time: "24:00" }).success).toBe(false);
  });
  it("is due from its time on, for three hours", () => {
    expect(dueSummary(on, at("2026-12-27T19:59"))).toBeNull();
    expect(dueSummary(on, at("2026-12-27T20:00"))).toEqual(at("2026-12-27T20:00"));
    expect(dueSummary(on, at("2026-12-27T22:59"))).toEqual(at("2026-12-27T20:00"));
    expect(dueSummary(on, at("2026-12-27T23:00"))).toBeNull();
    expect(dueSummary({ ...on, enabled: false }, at("2026-12-27T20:00"))).toBeNull();
  });
  it("belongs to the evening before when it is caught up after midnight", () => {
    expect(dueSummary({ enabled: true, time: "23:30" }, at("2026-12-28T00:10"))).toEqual(at("2026-12-27T23:30"));
  });
  it("waits for the next day when the new time had already passed", () => {
    const now = at("2026-12-27T18:00");
    expect(dueSummary({ enabled: true, time: "17:00", since: now.toISOString() }, now)).toBeNull();
    expect(istDay(nextSummaryAt("17:00", now))).toBe("2026-12-28");
    expect(istDay(nextSummaryAt("20:00", now))).toBe("2026-12-27");
    expect(dueSummary({ enabled: true, time: "17:00", since: now.toISOString() }, at("2026-12-28T17:00"))).toEqual(at("2026-12-28T17:00"));
  });
  it("reads as a time of day", () => {
    expect([timeLabel("20:00"), timeLabel("00:05"), timeLabel("12:30")]).toEqual(["8:00 pm", "12:05 am", "12:30 pm"]);
  });
});
