import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG } from "./defaultConfig.js";
import { hashPassword, verifyPassword, signSessionToken, verifySessionToken } from "./auth.js";
import { isValidDiscordWebhookUrl, resolveChannelsForSection } from "./discord.js";
import {
  getRiyadhParts,
  getGollionCycleInfo,
  formatOffsetToRiyadhTime,
  drawRandomHeartWinner,
  parseBulkNames,
  evaluateCronTick
} from "./scheduler.js";

test("getRiyadhParts converts UTC timestamp to GMT+3 day and HH:MM", () => {
  // 2026-12-09T03:00:00Z === 2026-12-09T06:00:00+03:00 (Wednesday, dayOfWeek = 3)
  const d = new Date("2026-12-09T03:00:00Z");
  const parts = getRiyadhParts(d);
  assert.equal(parts.hhmm, "06:00");
  assert.equal(parts.dayOfWeek, 3);
  assert.equal(parts.dateStr, "2026-12-09");
});

test("Gollion 48h cycle math aligns offsets 880, 890, 900, 930 to 20:40, 20:50, 21:00, 21:30 GMT+3", () => {
  const start = DEFAULT_CONFIG.gollionStart;
  assert.equal(formatOffsetToRiyadhTime(start, 0).hhmm, "06:00");
  assert.equal(formatOffsetToRiyadhTime(start, 120).hhmm, "08:00");
  assert.equal(formatOffsetToRiyadhTime(start, 880).hhmm, "20:40");
  assert.equal(formatOffsetToRiyadhTime(start, 890).hhmm, "20:50");
  assert.equal(formatOffsetToRiyadhTime(start, 900).hhmm, "21:00");
  assert.equal(formatOffsetToRiyadhTime(start, 930).hhmm, "21:30");

  // Cycle 1 at +48h + 900 min = 2026-12-11T21:00:00+03:00
  const cycle1Start = new Date("2026-12-11T21:00:00+03:00");
  const info = getGollionCycleInfo(start, cycle1Start);
  assert.ok(info);
  assert.equal(info.started, true);
  assert.equal(info.cycleIndex, 1);
  assert.equal(info.cycleMinute, 900);
});

test("evaluateCronTick triggers weekly and gollion messages and respects deduplication & section toggles", () => {
  // Monday 03:00 GMT+3 -> m2 ("قوة التحدي — ترقية البطل")
  const mon0300 = new Date("2026-12-14T03:00:00+03:00");
  const tick1 = evaluateCronTick(DEFAULT_CONFIG, mon0300);
  assert.ok(tick1.dueWeekly.some((x) => x.msg.id === "m2"));

  // Deduplication prevents double-send in same minute
  const dedupeKey = tick1.dueWeekly.find((x) => x.msg.id === "m2")!.dedupeKey;
  const withSent = {
    ...DEFAULT_CONFIG,
    sentLog: { [dedupeKey]: mon0300.toISOString() }
  };
  const tick2 = evaluateCronTick(withSent, mon0300);
  assert.equal(tick2.dueWeekly.some((x) => x.msg.id === "m2"), false);

  // Disabled section blocks messages
  const disabledSection = {
    ...DEFAULT_CONFIG,
    sections: {
      ...DEFAULT_CONFIG.sections,
      events: { ...DEFAULT_CONFIG.sections.events, enabled: false }
    }
  };
  const tick3 = evaluateCronTick(disabledSection, mon0300);
  assert.equal(tick3.dueWeekly.some((x) => x.msg.id === "m2"), false);
});

test("Alliance Heart raffle draws at offset 890 and triggers empty alert at interval 300", () => {
  const drawTime = new Date("2026-12-11T20:50:00+03:00"); // cycle 1, minute 890
  const cfgWithPool = {
    ...DEFAULT_CONFIG,
    allianceHeart: {
      ...DEFAULT_CONFIG.allianceHeart,
      pool: ["أحمد", "سارة", "خالد"]
    }
  };
  const tickDraw = evaluateCronTick(cfgWithPool, drawTime);
  assert.deepEqual(tickDraw.heartAction, { type: "draw", cycleIndex: 1 });

  const { winner, remainingPool } = drawRandomHeartWinner(cfgWithPool.allianceHeart.pool, () => 0.4);
  assert.equal(winner, "سارة");
  assert.deepEqual(remainingPool, ["أحمد", "خالد"]);

  // Empty pool at draw time -> empty_alert
  const tickEmptyStart = evaluateCronTick(DEFAULT_CONFIG, drawTime);
  assert.deepEqual(tickEmptyStart.heartAction, {
    type: "empty_alert",
    cycleIndex: 1,
    isCycleStart: true
  });

  // 300 minutes later with emptyCycleStartedAt -> repeat empty_alert
  const fiveHoursLater = new Date(drawTime.getTime() + 300 * 60000);
  const cfgWaiting = {
    ...DEFAULT_CONFIG,
    allianceHeart: {
      ...DEFAULT_CONFIG.allianceHeart,
      lastDrawCycle: 1,
      emptyCycleStartedAt: drawTime.toISOString(),
      lastEmptyAlertAt: drawTime.toISOString()
    }
  };
  const tickBefore = evaluateCronTick(cfgWaiting, new Date(drawTime.getTime() + 299 * 60000));
  assert.equal(tickBefore.heartAction, null);

  const tickRepeat = evaluateCronTick(cfgWaiting, fiveHoursLater);
  assert.deepEqual(tickRepeat.heartAction, {
    type: "empty_alert",
    cycleIndex: 1,
    isCycleStart: false
  });
});

test("parseBulkNames parses one name per line and deduplicates cleanly", () => {
  const pool = parseBulkNames("  فهد \n\n نورة \n فهد \n سلطان  ", ["سارة"]);
  assert.deepEqual(pool, ["سارة", "فهد", "نورة", "سلطان"]);
});

test("DEFAULT_CONFIG enforces individual phrasing for events & turbo and group phrasing for group tasks", () => {
  const eventsIndividual = DEFAULT_CONFIG.weeklyMessages.filter(
    (m) => m.channel === "events" && !m.taskName.includes("الزعيم مجموعة")
  );
  assert.ok(eventsIndividual.length > 20);
  for (const m of eventsIndividual) {
    assert.ok(
      m.text.includes("مهمتك الفردية") || m.text.includes("نقاطك الفردية"),
      `Expected individual phrasing in ${m.id}: ${m.taskName}`
    );
  }

  const eventsGroup = DEFAULT_CONFIG.weeklyMessages.filter(
    (m) => m.channel === "events" && m.taskName.includes("الزعيم مجموعة")
  );
  assert.equal(eventsGroup.length, 7);
  for (const m of eventsGroup) {
    assert.ok(m.text.includes("الجماعية") || m.text.includes("شاركوا"));
  }

  const turboMsgs = DEFAULT_CONFIG.weeklyMessages.filter((m) => m.channel === "turbo");
  assert.equal(turboMsgs.length, 7);
  for (const m of turboMsgs) {
    assert.ok(m.text.includes("مهمتك الفردية") && m.text.includes("نقاطك الفردية"));
  }
});

test("Auth hashing, token signing, and Discord webhook validation", () => {
  const hash = hashPassword("Secret123!");
  assert.equal(verifyPassword("Secret123!", { passwordHash: hash }), true);
  assert.equal(verifyPassword("wrong", { passwordHash: hash }), false);

  const token = signSessionToken("leader1");
  const verified = verifySessionToken(token);
  assert.equal(verified?.u, "leader1");

  assert.equal(isValidDiscordWebhookUrl("https://discord.com/api/webhooks/123/abc").valid, true);
  assert.equal(isValidDiscordWebhookUrl("http://127.0.0.1/api/webhooks/1/2").valid, false);
  assert.equal(isValidDiscordWebhookUrl("https://evil.com/api/webhooks/1/2").valid, false);

  const channels = resolveChannelsForSection(DEFAULT_CONFIG, "arcadia");
  assert.equal(channels.length, 1);
  assert.equal(channels[0].id, "ch_arcadia");
});
