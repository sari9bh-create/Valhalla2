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
  buildSectionDiscordFooter,
  getSectionSupervisorNames,
  isValidDiscordWebhookUrl,
  resolveChannelsForSection,
  resolveEffectiveCardImages,
  sendHeartEmptyAlertToChannel
} from "./discord.js";
import {
  REVIEW_ALERT_BATCH_DELAY_MS,
  REVIEW_ALERT_REPEAT_INTERVAL_MS,
  collectPendingReviewItems,
  computeNextSendAt,
  drawRandomHeartWinner,
  enforcePoolWinnerLockOnSave,
  evaluateCronTick,
  evaluateReviewAlertDispatch,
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
import { canReviewSections, normalizePermissions } from "./rbac.js";
import {
  detectLanguage,
  formatTrilingualDiscordBody,
  hasCompleteTranslations,
  resolveSectionTranslations
} from "./translator.js";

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

test("canReviewSections grants access to admins, fullAccess, and explicit canManageSectionsReview officers only", () => {
  assert.equal(canReviewSections({ id: "admin", role: "admin", enabled: true }), true);
  assert.equal(canReviewSections({ id: "u_sec", role: "secondary_admin", enabled: true }), true);
  assert.equal(
    canReviewSections({
      id: "u_full",
      role: "member",
      enabled: true,
      permissions: normalizePermissions({ fullAccess: true }, "member")
    }),
    true
  );
  assert.equal(
    canReviewSections({
      id: "u_reviewer",
      role: "member",
      enabled: true,
      permissions: normalizePermissions({ canManageSectionsReview: true }, "member")
    }),
    true
  );
  assert.equal(
    canReviewSections({
      id: "u_regular",
      role: "member",
      enabled: true,
      permissions: normalizePermissions({ canRunCheck: true }, "member")
    }),
    false
  );
  assert.equal(
    canReviewSections({
      id: "u_disabled",
      role: "member",
      enabled: false,
      permissions: normalizePermissions({ canManageSectionsReview: true }, "member")
    }),
    false
  );
});

test("resolveSectionTranslations and formatTrilingualDiscordBody output language-matched section headers without duplicating identical titles", () => {
  const secTr = resolveSectionTranslations({
    id: "custom_sec",
    name: "قسم مخصص",
    title: "🛡️ قسم مخصص",
    translations: {
      ar: { title: "🛡️ قسم مخصص", text: "قسم مخصص" },
      en: { title: "🛡️ Custom Section", text: "Custom Section" },
      ru: { title: "🛡️ Особый раздел", text: "Особый раздел" }
    }
  });

  const body = formatTrilingualDiscordBody({
    title: "تذكير المهمة",
    text: "نص عربي",
    translations: {
      ar: { title: "تذكير المهمة", text: "نص عربي" },
      en: { title: "Task Reminder", text: "English body" },
      ru: { title: "Напоминание", text: "Русский текст" }
    },
    sectionTranslations: secTr
  });

  assert.equal(
    body,
    "🛡️ قسم مخصص\nتذكير المهمة\n\nنص عربي\n\n\n------\n\n🛡️ Custom Section\nTask Reminder\n\nEnglish body\n\n------\n\n🛡️ Особый раздел\nНапоминание\n\nРусский текст"
  );

  // When section header title equals message title (e.g. Alliance Heart), do not repeat the title twice
  const dedupedHeartBody = formatTrilingualDiscordBody({
    title: "❤️ قلب التحالف",
    text: "مبروك",
    translations: {
      ar: { title: "❤️ قلب التحالف", text: "مبروك" },
      en: { title: "❤️ Alliance Heart", text: "Congrats" },
      ru: { title: "❤️ Сердце альянса", text: "Поздравляем" }
    },
    sectionTranslations: resolveSectionTranslations(DEFAULT_CONFIG.sections.heart)
  });
  assert.equal(
    dedupedHeartBody,
    "❤️ قلب التحالف\n\nمبروك\n\n\n------\n\n❤️ Alliance Heart\n\nCongrats\n\n------\n\n❤️ Сердце альянса\n\nПоздравляем"
  );
});

test("evaluateCronTick skips messages pending initial review and storage preserves review metadata & gates reviewAlerts", () => {
  const mon0300 = new Date("2026-12-14T03:00:00+03:00");
  const cfgWithPendingNew = {
    ...DEFAULT_CONFIG,
    weeklyMessages: [
      ...DEFAULT_CONFIG.weeklyMessages,
      {
        id: "m_new_pending",
        taskName: "رسالة جديدة بانتظار المراجعة",
        enabled: true,
        days: [1],
        times: ["03:00"],
        channel: "siege",
        text: "محتوى قيد المراجعة",
        reviewStatus: "pending_review",
        pendingInitialReview: true
      }
    ]
  };
  const tickBeforeApproval = evaluateCronTick(cfgWithPendingNew, mon0300);
  assert.equal(tickBeforeApproval.dueWeekly.some((x) => x.msg.id === "m_new_pending"), false);

  const cfgApproved = {
    ...cfgWithPendingNew,
    weeklyMessages: cfgWithPendingNew.weeklyMessages.map((m) =>
      m.id === "m_new_pending" ? { ...m, reviewStatus: "reviewed", pendingInitialReview: false } : m
    )
  };
  const tickAfterApproval = evaluateCronTick(cfgApproved, mon0300);
  assert.equal(tickAfterApproval.dueWeekly.some((x) => x.msg.id === "m_new_pending"), true);

  const merged = mergeWithDefaults({
    sections: {
      ...DEFAULT_CONFIG.sections,
      arcadia: {
        ...DEFAULT_CONFIG.sections.arcadia,
        autoTranslate: false,
        translations: {
          ar: { title: "عربي يدوي", text: "عربي يدوي" },
          en: { title: "Manual EN", text: "Manual EN" },
          ru: { title: "Ручной RU", text: "Ручной RU" }
        }
      }
    },
    weeklyMessages: [
      {
        ...DEFAULT_CONFIG.weeklyMessages[0],
        autoTranslate: false,
        reviewStatus: "pending_review",
        pendingEdit: {
          taskName: "عنوان معدل",
          text: "نص معدل",
          sourceLang: "ar",
          autoTranslate: false,
          needsTranslation: false,
          translations: {
            ar: { title: "عنوان معدل", text: "نص معدل" },
            en: { title: "Edited EN", text: "Edited body" },
            ru: { title: "Изменено RU", text: "Изменённый текст" }
          },
          editedBy: "u_sup",
          editedByName: "مشرف تجريبي",
          editedAt: "2026-12-15T00:00:00.000Z"
        }
      }
    ],
    reviewAlerts: [
      {
        id: "ra_1",
        status: "unread",
        sectionId: "siege",
        sectionName: "حصار التحالف",
        taskName: "عنوان معدل",
        editedByName: "مشرف تجريبي"
      }
    ]
  });

  assert.equal(merged.sections.arcadia.autoTranslate, false);
  assert.equal(merged.sections.arcadia.translations.en.title, "Manual EN");
  assert.equal(merged.weeklyMessages[0].autoTranslate, false);
  assert.equal(merged.weeklyMessages[0].reviewStatus, "pending_review");
  assert.equal(merged.weeklyMessages[0].pendingEdit?.taskName, "عنوان معدل");

  const reviewerUser = {
    id: "u_rev",
    role: "member",
    username: "reviewer1",
    name: "مراجع الأقسام",
    enabled: true,
    permissions: normalizePermissions({ canManageSectionsReview: true }, "member"),
    assignedSections: []
  };
  const regularUser = {
    id: "u_reg",
    role: "member",
    username: "regular1",
    name: "مشرف عادي",
    enabled: true,
    permissions: normalizePermissions({}, "member"),
    assignedSections: ["siege"]
  };

  const reviewerView = sanitizeConfigForClient(merged, reviewerUser);
  assert.equal(reviewerView.reviewAlerts.length, 1);
  assert.equal(reviewerView.reviewAlerts[0].id, "ra_1");

  const regularView = sanitizeConfigForClient(merged, regularUser);
  assert.deepEqual(regularView.reviewAlerts, []);
});

test("evaluateReviewAlertDispatch batches edits for 5 minutes and repeats reminders every 5 hours until cleared", () => {
  const t0 = new Date("2026-12-15T10:00:00.000Z");
  const alertChannel = {
    id: "ch_review_alerts",
    name: "تنبيهات-المراجعة",
    webhook: "https://discord.com/api/webhooks/999/xyz",
    sectionId: "",
    taskId: "",
    enabled: true
  };

  const baseCfg = {
    ...DEFAULT_CONFIG,
    channels: [...DEFAULT_CONFIG.channels, alertChannel],
    reviewAlertChannelId: "ch_review_alerts",
    weeklyMessages: [
      {
        ...DEFAULT_CONFIG.weeklyMessages[0],
        reviewStatus: "pending_review",
        pendingEdit: {
          taskName: "تعديل أول",
          text: "نص معدل",
          editedBy: "u1",
          editedByName: "مشرف ١",
          editedAt: t0.toISOString()
        }
      },
      ...DEFAULT_CONFIG.weeklyMessages.slice(1)
    ],
    reviewDispatchState: {
      firstPendingEventAt: t0.toISOString(),
      lastPendingEventAt: t0.toISOString(),
      lastDiscordAlertAt: null
    }
  };

  assert.equal(collectPendingReviewItems(baseCfg).length, 1);

  // At 4m 59s -> still waiting in 5m batch window
  const before5m = new Date(t0.getTime() + REVIEW_ALERT_BATCH_DELAY_MS - 1000);
  const resBefore5m = evaluateReviewAlertDispatch(baseCfg, before5m);
  assert.equal(resBefore5m.due, false);
  assert.equal(resBefore5m.reason, "waiting_batch");

  // At 5m 00s -> initial batch due!
  const at5m = new Date(t0.getTime() + REVIEW_ALERT_BATCH_DELAY_MS);
  const resAt5m = evaluateReviewAlertDispatch(baseCfg, at5m);
  assert.equal(resAt5m.due, true);
  assert.equal(resAt5m.reason, "initial_batch");
  assert.equal(resAt5m.pendingCount, 1);

  // Burst edit: 2nd message edited 3m later -> resets quiet timer to 3m + 5m = 8m
  const t3m = new Date(t0.getTime() + 3 * 60 * 1000);
  const burstCfg = {
    ...baseCfg,
    weeklyMessages: [
      baseCfg.weeklyMessages[0],
      {
        ...DEFAULT_CONFIG.weeklyMessages[1],
        reviewStatus: "pending_review",
        pendingEdit: {
          taskName: "تعديل ثاني",
          text: "نص معدل ثاني",
          editedBy: "u2",
          editedByName: "مشرف ٢",
          editedAt: t3m.toISOString()
        }
      },
      ...DEFAULT_CONFIG.weeklyMessages.slice(2)
    ],
    reviewDispatchState: {
      firstPendingEventAt: t0.toISOString(),
      lastPendingEventAt: t3m.toISOString(),
      lastDiscordAlertAt: null
    }
  };

  const resBurstAt5m = evaluateReviewAlertDispatch(burstCfg, at5m);
  assert.equal(resBurstAt5m.due, false);
  assert.equal(resBurstAt5m.reason, "waiting_batch");

  const at8m = new Date(t3m.getTime() + REVIEW_ALERT_BATCH_DELAY_MS);
  const resBurstAt8m = evaluateReviewAlertDispatch(burstCfg, at8m);
  assert.equal(resBurstAt8m.due, true);
  assert.equal(resBurstAt8m.reason, "initial_batch");
  assert.equal(resBurstAt8m.pendingCount, 2);

  // After Discord alert sent at 8m -> wait 5h before repeating
  const afterSentCfg = {
    ...burstCfg,
    reviewDispatchState: {
      ...burstCfg.reviewDispatchState,
      lastDiscordAlertAt: at8m.toISOString()
    }
  };

  const before5h = new Date(at8m.getTime() + REVIEW_ALERT_REPEAT_INTERVAL_MS - 1000);
  const resBefore5h = evaluateReviewAlertDispatch(afterSentCfg, before5h);
  assert.equal(resBefore5h.due, false);
  assert.equal(resBefore5h.reason, "waiting_reminder");

  const at5h = new Date(at8m.getTime() + REVIEW_ALERT_REPEAT_INTERVAL_MS);
  const resAt5h = evaluateReviewAlertDispatch(afterSentCfg, at5h);
  assert.equal(resAt5h.due, true);
  assert.equal(resAt5h.reason, "reminder_5h");
  assert.equal(resAt5h.pendingCount, 2);

  // Once all pending items are reviewed, state signals reset
  const clearedCfg = {
    ...DEFAULT_CONFIG,
    channels: afterSentCfg.channels,
    reviewAlertChannelId: "ch_review_alerts",
    reviewDispatchState: afterSentCfg.reviewDispatchState
  };
  const resCleared = evaluateReviewAlertDispatch(clearedCfg, at5h);
  assert.equal(resCleared.due, false);
  assert.equal(resCleared.shouldResetState, true);
});

test("buildSectionDiscordFooter excludes Primary Admin and unassigned fullAccess users and formats multiple supervisors", () => {
  const cfg = {
    ...DEFAULT_CONFIG,
    users: [
      { id: "admin", role: "admin", name: "الادمن الخفي", username: "admin", enabled: true, assignedSections: ["arcadia"] },
      {
        id: "u_sec_unassigned",
        role: "secondary_admin",
        name: "Redhat",
        username: "redhat",
        enabled: true,
        assignedSections: []
      },
      {
        id: "u_sup1",
        role: "member",
        name: "جيجي خانو",
        username: "jiji",
        enabled: true,
        assignedSections: ["arcadia", "tank"]
      },
      {
        id: "u_sup2",
        role: "member",
        name: "Dori",
        username: "dori",
        enabled: true,
        assignedSections: ["arcadia"]
      },
      {
        id: "u_disabled",
        role: "member",
        name: "معطل",
        username: "disabled",
        enabled: false,
        assignedSections: ["arcadia"]
      }
    ]
  };

  assert.deepEqual(getSectionSupervisorNames(cfg, "arcadia"), ["جيجي خانو", "Dori"]);
  assert.equal(buildSectionDiscordFooter(cfg, "arcadia"), "valhalla • جيجي خانو • Dori");
  assert.equal(buildSectionDiscordFooter(cfg, "tank"), "valhalla • جيجي خانو");
  assert.equal(buildSectionDiscordFooter(cfg, "siege"), "valhalla");
  assert.equal(buildSectionDiscordFooter(cfg, "siege", "تحذير"), "valhalla • تحذير");
});

test("mergeWithDefaults hydrates default channel translations and preserves reviewDispatchState", () => {
  const merged = mergeWithDefaults({
    channels: [
      {
        id: "ch_arcadia",
        name: "قناة الغزو الأركادي",
        webhook: "",
        sectionId: "arcadia",
        taskId: "",
        enabled: true
      },
      {
        id: "ch_custom",
        name: "قناة مخصصة",
        webhook: "",
        sectionId: "siege",
        taskId: "",
        enabled: true
      }
    ],
    reviewDispatchState: {
      firstPendingEventAt: "2026-12-15T01:00:00.000Z",
      lastPendingEventAt: "2026-12-15T01:02:00.000Z",
      lastDiscordAlertAt: null
    }
  });

  const arcadiaCh = merged.channels.find((c: any) => c.id === "ch_arcadia");
  assert.equal(arcadiaCh?.translations?.en?.title, "Arcadian Invasion Channel");
  assert.equal(arcadiaCh?.translations?.ru?.title, "Канал Аркадийского вторжения");

  const customCh = merged.channels.find((c: any) => c.id === "ch_custom");
  assert.equal(customCh?.needsTranslation, true);
  assert.equal(merged.reviewDispatchState?.lastPendingEventAt, "2026-12-15T01:02:00.000Z");
});




