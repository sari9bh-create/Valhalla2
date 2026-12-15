import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG } from "./defaultConfig.js";
import {
  findUserByIdentifier,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken
} from "./auth.js";
import {
  isValidDiscordWebhookUrl,
  resolveChannelsForSection,
  resolveEffectiveCardImages,
  sendHeartEmptyAlertToChannel
} from "./discord.js";
import {
  computeNextSendAt,
  drawRandomHeartWinner,
  enforcePoolWinnerLockOnSave,
  evaluateCronTick,
  formatTime12HourAr,
  getGollionCycleDayInfo,
  getRiyadhParts,
  mergeHeartPoolWithWinnerLock,
  parseBulkNames,
  recordHeartDrawTransition,
  reorderSentMessages,
  resolveHeartEmptyAlertTranslations,
  resolveHeartWinTranslations
} from "./scheduler.js";
import { getCronPing, mergeWithDefaults, sanitizeConfigForClient, saveCronPing } from "./storage.js";
import { detectLanguage, formatTrilingualDiscordBody, hasCompleteTranslations } from "./translator.js";

test("getRiyadhParts converts timestamp exclusively to Asia/Riyadh (UTC+3) and 12h formatting", () => {
  const d = new Date("2026-12-09T03:00:00Z"); // 06:00 Riyadh (Wednesday)
  const parts = getRiyadhParts(d);
  assert.equal(parts.hhmm, "06:00");
  assert.equal(parts.dayOfWeek, 3);
  assert.equal(parts.dateStr, "2026-12-09");

  assert.equal(formatTime12HourAr("06:00"), "06:00 صباحاً (AM)");
  assert.equal(formatTime12HourAr("20:50"), "08:50 مساءً (PM)");
  assert.equal(formatTime12HourAr("00:05"), "12:05 صباحاً (AM)");
  assert.equal(formatTime12HourAr("12:30"), "12:30 مساءً (PM)");
});

test("Gollion 48h cycle uses cycleDay (1 or 2) and Asia/Riyadh HH:MM with zero Minute Offset", () => {
  const anchor = DEFAULT_CONFIG.gollionAnchorDate; // 2026-12-09
  const day1Info = getGollionCycleDayInfo(anchor, new Date("2026-12-09T21:00:00+03:00"));
  assert.equal(day1Info.started, true);
  assert.equal(day1Info.cycleIndex, 0);
  assert.equal(day1Info.cycleDay, 1);

  const day2Info = getGollionCycleDayInfo(anchor, new Date("2026-12-10T21:00:00+03:00"));
  assert.equal(day2Info.started, true);
  assert.equal(day2Info.cycleIndex, 0);
  assert.equal(day2Info.cycleDay, 2);

  const cycle1Day1Info = getGollionCycleDayInfo(anchor, new Date("2026-12-11T21:00:00+03:00"));
  assert.equal(cycle1Day1Info.cycleIndex, 1);
  assert.equal(cycle1Day1Info.cycleDay, 1);
});

test("evaluateCronTick triggers weekly and gollion messages accurately and respects deduplication & section toggles", () => {
  const mon0300 = new Date("2026-12-14T03:00:00+03:00");
  const tick1 = evaluateCronTick(DEFAULT_CONFIG, mon0300);
  assert.ok(tick1.dueWeekly.some((x) => x.msg.id === "m2"));

  const dedupeKey = tick1.dueWeekly.find((x) => x.msg.id === "m2")!.dedupeKey;
  const withSent = {
    ...DEFAULT_CONFIG,
    sentLog: { [dedupeKey]: mon0300.toISOString() }
  };
  const tick2 = evaluateCronTick(withSent, mon0300);
  assert.equal(tick2.dueWeekly.some((x) => x.msg.id === "m2"), false);

  const disabledSection = {
    ...DEFAULT_CONFIG,
    sections: {
      ...DEFAULT_CONFIG.sections,
      events: { ...DEFAULT_CONFIG.sections.events, enabled: false }
    }
  };
  const tick3 = evaluateCronTick(disabledSection, mon0300);
  assert.equal(tick3.dueWeekly.some((x) => x.msg.id === "m2"), false);

  // If external cron ticks 1 minute late (e.g. 03:01 due to jitter), m2 (03:00) is still caught once
  const mon0301 = new Date("2026-12-14T03:01:00+03:00");
  const tickJitter = evaluateCronTick(DEFAULT_CONFIG, mon0301);
  assert.ok(tickJitter.dueWeekly.some((x) => x.msg.id === "m2"));
  assert.ok(tickJitter.dueWeekly.some((x) => x.msg.id === "m3"));

  // Once m2 has dedupeKey logged, 03:01 will NOT re-send m2
  const tickJitterDeduped = evaluateCronTick(withSent, mon0301);
  assert.equal(tickJitterDeduped.dueWeekly.some((x) => x.msg.id === "m2"), false);
  assert.ok(tickJitterDeduped.dueWeekly.some((x) => x.msg.id === "m3"));
});

test("reorderSentMessages updates nextSendAt and moves sent message to the bottom of the list", () => {
  const mon0300 = new Date("2026-12-14T03:00:00+03:00");
  const sample = DEFAULT_CONFIG.weeklyMessages.slice(0, 4);
  const targetId = sample[0].id;

  const reordered = reorderSentMessages(sample, new Set([targetId]), DEFAULT_CONFIG, mon0300, false);
  assert.equal(reordered[reordered.length - 1].id, targetId);
  assert.equal(reordered[reordered.length - 1].lastSentAt, mon0300.toISOString());

  const expectedNext = computeNextSendAt(
    sample[0],
    DEFAULT_CONFIG,
    new Date(mon0300.getTime() + 60000),
    false
  );
  assert.equal(reordered[reordered.length - 1].nextSendAt, expectedNext);
});

test("Alliance Heart raffle draws at exact cycleDay + drawTime and triggers empty alert at interval 300", () => {
  const drawTime = new Date("2026-12-11T20:50:00+03:00"); // cycle 1, day 1, 20:50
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

  const tickEmptyStart = evaluateCronTick(DEFAULT_CONFIG, drawTime);
  assert.deepEqual(tickEmptyStart.heartAction, {
    type: "empty_alert",
    cycleIndex: 1,
    isCycleStart: true
  });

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

test("Group boss is treated as individual internally and all Discord texts omit individual/group task phrasing", () => {
  const groupBossMsgs = DEFAULT_CONFIG.weeklyMessages.filter((m) =>
    m.taskName.includes("الزعيم مجموعة")
  );
  assert.equal(groupBossMsgs.length, 7);
  for (const m of groupBossMsgs) {
    assert.equal(m.taskType, "individual");
  }

  const forbiddenTerms = ["مهمتك الفردية", "مهمة فردية", "نقاطك الفردية", "الجماعية", "individual mission", "solo mission", "group mission", "индивидуальн"];
  const allMessages = [...DEFAULT_CONFIG.gollionMessages, ...DEFAULT_CONFIG.weeklyMessages];
  for (const m of allMessages) {
    const tr = m.translations!;
    const combined = `${m.text}\n${tr.ar.text}\n${tr.en.text}\n${tr.ru.text}`.toLowerCase();
    for (const term of forbiddenTerms) {
      assert.equal(
        combined.includes(term.toLowerCase()),
        false,
        `Forbidden term "${term}" found in message ${m.id}`
      );
    }
  }
});

test("formatTrilingualDiscordBody strictly orders Arabic -> ------ -> English -> ------ -> Russian with translated titles", () => {
  assert.equal(detectLanguage("مرحبا بالجميع"), "ar");
  assert.equal(detectLanguage("Hello alliance"), "en");
  assert.equal(detectLanguage("Привет альянс"), "ru");

  const formatted = formatTrilingualDiscordBody({
    title: "Title",
    text: "Body",
    translations: {
      ar: { title: "عنوان عربي", text: "نص عربي" },
      en: { title: "English Title", text: "English Body" },
      ru: { title: "Русский заголовок", text: "Русский текст" }
    }
  });

  const expected =
    "عنوان عربي\n\nنص عربي\n\n\n------\n\nEnglish Title\n\nEnglish Body\n\n------\n\nРусский заголовок\n\nРусский текст";
  assert.equal(formatted, expected);

  // All default messages must have complete non-duplicate trilingual translations
  for (const m of [...DEFAULT_CONFIG.gollionMessages, ...DEFAULT_CONFIG.weeklyMessages]) {
    assert.equal(hasCompleteTranslations(m), true, `Default message ${m.id} incomplete`);
  }

  // Duplicate Arabic copied into EN/RU must be flagged as incomplete so server translates it
  assert.equal(
    hasCompleteTranslations({
      translations: {
        ar: { title: "تذكير", text: "مرحباً بالجميع" },
        en: { title: "تذكير", text: "مرحباً بالجميع" },
        ru: { title: "تذكير", text: "مرحباً بالجميع" }
      }
    }),
    false
  );

  // Legacy custom message without translations must remain marked incomplete after mergeWithDefaults
  const mergedCustom = mergeWithDefaults({
    weeklyMessages: [
      {
        id: "custom_legacy_1",
        taskName: "مهمة مخصصة",
        text: "رسالة عربية جديدة",
        days: [1],
        times: ["10:00"],
        channel: "siege"
      }
    ]
  });
  assert.equal(hasCompleteTranslations(mergedCustom.weeklyMessages[0]), false);
});

test("Discord card images fall back to Admin confirmed default images when member clears card image", () => {
  const sectionWithAdminDefaults = {
    thumbnail: "",
    image: "",
    defaultThumbnail: "https://cdn.example.com/admin-thumb.png",
    defaultImage: "https://cdn.example.com/admin-banner.png"
  };

  // Member sets custom thumbnail -> member image used; clears banner -> admin default returns
  const overridden = resolveEffectiveCardImages(
    {
      thumbnail: "https://cdn.example.com/member-thumb.png",
      image: "",
      defaultThumbnail: "https://cdn.example.com/msg-admin-thumb.png",
      defaultImage: "https://cdn.example.com/msg-admin-banner.png"
    },
    sectionWithAdminDefaults
  );
  assert.equal(overridden.thumbnail, "https://cdn.example.com/member-thumb.png");
  assert.equal(overridden.image, "https://cdn.example.com/msg-admin-banner.png");

  // Member deletes both -> message admin defaults return, or section defaults
  const restored = resolveEffectiveCardImages(
    {
      thumbnail: "",
      image: "",
      defaultThumbnail: "",
      defaultImage: ""
    },
    sectionWithAdminDefaults
  );
  assert.equal(restored.thumbnail, "https://cdn.example.com/admin-thumb.png");
  assert.equal(restored.image, "https://cdn.example.com/admin-banner.png");
});

test("Multi-user auth supports username or email login and hides personal users list from non-admin members", () => {
  const hash = hashPassword("Secret123!");
  assert.equal(verifyPassword("Secret123!", { passwordHash: hash }), true);
  assert.equal(verifyPassword("wrong", { passwordHash: hash }), false);

  const token = signSessionToken({ sid: "s1", uid: "u2", username: "member1", role: "member" });
  const verified = verifySessionToken(token);
  assert.equal(verified?.u, "member1");
  assert.equal(verified?.role, "member");

  const multiConfig = {
    ...DEFAULT_CONFIG,
    users: [
      ...DEFAULT_CONFIG.users,
      {
        id: "u_member",
        role: "member",
        name: "قائد ميداني",
        username: "member1",
        email: "member1@valhalla.gg",
        passwordHash: hash,
        enabled: true
      }
    ]
  };

  assert.equal(findUserByIdentifier(multiConfig, "member1")?.id, "u_member");
  assert.equal(findUserByIdentifier(multiConfig, "MEMBER1@VALHALLA.GG")?.id, "u_member");

  const adminView = sanitizeConfigForClient(multiConfig, multiConfig.users[0]);
  assert.equal(Array.isArray(adminView.users), true);
  assert.equal(adminView.users.length, 2);
  assert.equal(adminView.users[0].username, multiConfig.users[0].username);

  const memberView = sanitizeConfigForClient(multiConfig, multiConfig.users[1]);
  assert.equal(Array.isArray(memberView.users), true);
  const adminEntryInMemberView = memberView.users.find((u: any) => u.role === "admin");
  assert.equal(adminEntryInMemberView, undefined);
  assert.equal(memberView.users.length, 1);
  assert.equal(memberView.currentUser?.username, "member1");

  assert.equal(isValidDiscordWebhookUrl("https://discord.com/api/webhooks/123/abc").valid, true);
  assert.equal(isValidDiscordWebhookUrl("http://127.0.0.1/api/webhooks/1/2").valid, false);
  assert.equal(isValidDiscordWebhookUrl("https://evil.com/api/webhooks/1/2").valid, false);

  const channels = resolveChannelsForSection(DEFAULT_CONFIG, "arcadia");
  assert.equal(channels.length, 1);
  assert.equal(channels[0].id, "ch_arcadia");
});

test("saveCronPing and getCronPing persist external and manual diagnostics cleanly", async () => {
  const samplePing = {
    external: {
      at: "2026-12-12T21:51:00.000Z",
      ok: true,
      status: 200,
      source: "external" as const,
      sentCount: 1,
      errorCount: 0,
      riyadhHhmm: "00:51",
      error: null
    },
    manual: {
      at: "2026-12-12T21:52:00.000Z",
      ok: true,
      status: 200,
      source: "manual" as const,
      sentCount: 0,
      errorCount: 0,
      riyadhHhmm: "00:52",
      error: null
    }
  };
  await saveCronPing(samplePing);
  const loaded = await getCronPing();
  assert.deepEqual(loaded, samplePing);
});

test("Alliance Heart transfers winner to winners list, blocks re-adding until pool is 0, and unlocks after last name", () => {
  const startHeart = {
    ...DEFAULT_CONFIG.allianceHeart,
    pool: ["أحمد", "سارة"],
    winners: [],
    cycleWinners: []
  };

  // Draw 1st winner ("أحمد")
  const afterDraw1 = recordHeartDrawTransition(
    startHeart,
    "أحمد",
    { id: "w1", name: "أحمد", drawnAt: "2026-12-14T10:00:00.000Z", cycleIndex: null, manual: true },
    new Date("2026-12-14T10:00:00.000Z")
  );
  assert.deepEqual(afterDraw1.pool, ["سارة"]);
  assert.equal(afterDraw1.winners.length, 1);
  assert.equal(afterDraw1.winners[0].name, "أحمد");
  assert.deepEqual(afterDraw1.cycleWinners, ["أحمد"]);
  assert.equal(afterDraw1.emptyCycleStartedAt, null);

  // Supervisor tries to re-add "أحمد" + new "خالد" while "سارة" is still in pool
  const mergedWhileActive = mergeHeartPoolWithWinnerLock({
    rawText: "أحمد\nخالد",
    currentPool: afterDraw1.pool,
    cycleWinners: afterDraw1.cycleWinners,
    mode: "append"
  });
  assert.deepEqual(mergedWhileActive.blockedNames, ["أحمد"]);
  assert.deepEqual(mergedWhileActive.nextPool, ["سارة", "خالد"]);

  // Server-side save guard also strips "أحمد" if forced
  const guardedSave = enforcePoolWinnerLockOnSave(
    ["سارة", "أحمد"],
    afterDraw1.pool,
    afterDraw1.cycleWinners
  );
  assert.deepEqual(guardedSave, ["سارة"]);

  // Draw last remaining name ("سارة") -> pool hits 0, cycleWinners unlocks
  const afterDrawLast = recordHeartDrawTransition(
    afterDraw1,
    "سارة",
    { id: "w2", name: "سارة", drawnAt: "2026-12-14T10:05:00.000Z", cycleIndex: null, manual: true },
    new Date("2026-12-14T10:05:00.000Z")
  );
  assert.deepEqual(afterDrawLast.pool, []);
  assert.equal(afterDrawLast.winners.length, 2);
  assert.deepEqual(afterDrawLast.cycleWinners, []);
  assert.ok(afterDrawLast.emptyCycleStartedAt);

  // Now previously drawn "أحمد" and "سارة" CAN be added back cleanly for a new round
  const newRoundMerge = mergeHeartPoolWithWinnerLock({
    rawText: "أحمد\nسارة",
    currentPool: afterDrawLast.pool,
    cycleWinners: afterDrawLast.cycleWinners,
    mode: "append"
  });
  assert.deepEqual(newRoundMerge.blockedNames, []);
  assert.deepEqual(newRoundMerge.nextPool, ["أحمد", "سارة"]);
});

test("Edited Alliance Heart winTemplate and emptyAlertTemplate take precedence over stale default translations", () => {
  const editedHeart = {
    ...DEFAULT_CONFIG.allianceHeart,
    winTemplate: "مبروك يا {name} فزت بقلب التحالف الجديد!",
    sourceLang: "ar",
    needsTranslation: true
  };
  const resolvedWin = resolveHeartWinTranslations(editedHeart, DEFAULT_CONFIG.sections.heart, "فهد");
  assert.equal(resolvedWin.ar.text, "مبروك يا فهد فزت بقلب التحالف الجديد!");
  assert.equal(resolvedWin.en.text, "مبروك يا فهد فزت بقلب التحالف الجديد!");

  const editedAlert = {
    ...DEFAULT_CONFIG.allianceHeart,
    emptyAlertTitle: "تنبيه خاص للادارة",
    emptyAlertTemplate: "يرجى تعبئة قائمة قلب التحالف فوراً.",
    emptyAlertSourceLang: "ar",
    emptyAlertNeedsTranslation: true
  };
  const resolvedAlert = resolveHeartEmptyAlertTranslations(editedAlert);
  assert.equal(resolvedAlert.ar.title, "تنبيه خاص للادارة");
  assert.equal(resolvedAlert.ar.text, "يرجى تعبئة قائمة قلب التحالف فوراً.");
});

test("Standalone channels (empty sectionId) are excluded from section broadcasts and empty-pool alert never broadcasts to heart channels", async () => {
  const cfgWithStandalone = {
    ...DEFAULT_CONFIG,
    channels: [
      ...DEFAULT_CONFIG.channels,
      {
        id: "ch_standalone_admin",
        name: "تنبيهات-الإدارة",
        webhook: "https://discord.com/api/webhooks/123456/abcdef",
        sectionId: "",
        taskId: "",
        enabled: true
      }
    ]
  };

  assert.deepEqual(resolveChannelsForSection(cfgWithStandalone, ""), []);
  const heartChannels = resolveChannelsForSection(cfgWithStandalone, "heart");
  assert.equal(heartChannels.some((c: { id: string }) => c.id === "ch_standalone_admin"), false);

  // When emptyAlertChannelId is empty, sendHeartEmptyAlertToChannel skips rather than broadcasting to heart section channels
  const resNoChannel = await sendHeartEmptyAlertToChannel(cfgWithStandalone, {
    heart: { ...cfgWithStandalone.allianceHeart, emptyAlertChannelId: "" },
    heartSection: cfgWithStandalone.sections.heart,
    heartImgs: { thumbnail: "", image: "" },
    alertTranslations: resolveHeartEmptyAlertTranslations(cfgWithStandalone.allianceHeart)
  });
  assert.equal(resNoChannel.ok, false);
  assert.equal(resNoChannel.skipped, true);
});


