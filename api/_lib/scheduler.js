export const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getRiyadhParts(now = new Date()) {
  const riyadhMs = now.getTime() + RIYADH_OFFSET_MS;
  const d = new Date(riyadhMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dayOfWeek = d.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();
  const hhmm = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  const hhmmss = `${hhmm}:${String(seconds).padStart(2, "0")}`;
  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dayOfWeek, hours, minutes, seconds, hhmm, hhmmss, dateStr, riyadhMs };
}

export function formatTime12HourAr(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const period = isPm ? "مساءً (PM)" : "صباحاً (AM)";
  return `${String(h12).padStart(2, "0")}:${mm} ${period}`;
}

export function formatTime12HourCompact(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "م" : "ص"}`;
}

function parseRiyadhDateDayNumber(dateStr) {
  const m = String(dateStr || "2026-12-09").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return Math.floor(Date.UTC(2026, 11, 9) / DAY_MS);
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

export function getGollionCycleDayInfo(anchorDateStr, now = new Date()) {
  const riyadh = getRiyadhParts(now);
  const anchorDayNum = parseRiyadhDateDayNumber(anchorDateStr || "2026-12-09");
  const currentDayNum = parseRiyadhDateDayNumber(riyadh.dateStr);
  const diffDays = currentDayNum - anchorDayNum;

  if (diffDays < 0) {
    return {
      started: false,
      cycleIndex: -1,
      cycleDay: 1,
      daysUntilStart: Math.abs(diffDays)
    };
  }

  const cycleIndex = Math.floor(diffDays / 2);
  const cycleDay = (diffDays % 2) + 1; // 1 or 2
  return {
    started: true,
    cycleIndex,
    cycleDay,
    daysUntilStart: 0
  };
}

function makeRiyadhTimestampMs(dayNum, hhmm) {
  const [hStr, mStr] = String(hhmm || "00:00").split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  // Riyadh wall-clock millis minus 3h gives exact epoch ms
  return dayNum * DAY_MS + h * 3600000 + m * 60000 - RIYADH_OFFSET_MS;
}

export function computeNextSendAt(msg, config, fromDate = new Date(), isGollion = false) {
  const fromMs = fromDate.getTime();
  const riyadh = getRiyadhParts(fromDate);
  const todayDayNum = parseRiyadhDateDayNumber(riyadh.dateStr);
  const times = Array.isArray(msg?.times) && msg.times.length > 0 ? msg.times : ["09:00"];

  if (isGollion) {
    const anchorDayNum = parseRiyadhDateDayNumber(config?.gollionAnchorDate || "2026-12-09");
    const targetCycleDay = msg?.cycleDay === 2 ? 2 : 1;
    let bestMs = null;

    // Scan next 6 days to find earliest valid occurrence >= fromMs
    for (let offsetDay = 0; offsetDay <= 6; offsetDay += 1) {
      const candidateDayNum = Math.max(anchorDayNum, todayDayNum + offsetDay);
      const diff = candidateDayNum - anchorDayNum;
      const candidateCycleDay = (diff % 2) + 1;
      if (candidateCycleDay !== targetCycleDay) continue;

      for (const t of times) {
        const ts = makeRiyadhTimestampMs(candidateDayNum, t);
        if (ts >= fromMs && (bestMs === null || ts < bestMs)) {
          bestMs = ts;
        }
      }
    }
    return bestMs ? new Date(bestMs).toISOString() : null;
  }

  // Weekly schedule
  const days = Array.isArray(msg?.days) && msg.days.length > 0 ? msg.days : [];
  if (days.length === 0) return null;

  let bestMs = null;
  for (let offsetDay = 0; offsetDay <= 8; offsetDay += 1) {
    const candidateDayNum = todayDayNum + offsetDay;
    const candidateDow = (riyadh.dayOfWeek + offsetDay) % 7;
    if (!days.includes(candidateDow)) continue;

    for (const t of times) {
      const ts = makeRiyadhTimestampMs(candidateDayNum, t);
      if (ts >= fromMs && (bestMs === null || ts < bestMs)) {
        bestMs = ts;
      }
    }
  }
  return bestMs ? new Date(bestMs).toISOString() : null;
}

export function computeNextHeartDrawAt(heart, config, fromDate = new Date()) {
  if (!heart?.enabled) return null;
  return computeNextSendAt(
    {
      cycleDay: heart.cycleDay === 2 ? 2 : 1,
      times: [heart.drawTime || "20:50"]
    },
    config,
    fromDate,
    true
  );
}

export function reorderSentMessages(messages, sentIdsSet, config, sentAt = new Date(), isGollion = false) {
  if (!Array.isArray(messages) || !sentIdsSet || sentIdsSet.size === 0) {
    return messages;
  }
  const afterSendDate = new Date(sentAt.getTime() + 60000);
  const notSent = [];
  const justSent = [];

  for (const m of messages) {
    if (sentIdsSet.has(m.id)) {
      justSent.push({
        ...m,
        lastSentAt: sentAt.toISOString(),
        nextSendAt: computeNextSendAt(m, config, afterSendDate, isGollion)
      });
    } else {
      notSent.push(m);
    }
  }

  return [...notSent, ...justSent];
}

export function drawRandomHeartWinner(pool, randomFn = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) {
    return { winner: null, remainingPool: [] };
  }
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  const winner = pool[index];
  const winnerKey = String(winner || "").trim().toLowerCase();
  const remainingPool = pool.filter(
    (name, idx) => idx !== index && String(name || "").trim().toLowerCase() !== winnerKey
  );
  return { winner, remainingPool };
}

export function parseBulkNames(rawText, existingPool = [], { deduplicate = true } = {}) {
  const incoming = String(rawText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!deduplicate) {
    return [...existingPool, ...incoming];
  }

  const seen = new Set(existingPool.map((n) => n.trim().toLowerCase()));
  const result = [...existingPool];
  for (const name of incoming) {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  return result;
}

export function mergeHeartPoolWithWinnerLock({
  rawText,
  currentPool = [],
  cycleWinners = [],
  mode = "append",
  deduplicate = true
}) {
  const poolArr = Array.isArray(currentPool) ? currentPool : [];
  const winnersArr = Array.isArray(cycleWinners) ? cycleWinners : [];
  const lockActive = poolArr.length > 0 && winnersArr.length > 0;
  const lockedSet = new Set(
    lockActive ? winnersArr.map((n) => String(n || "").trim().toLowerCase()).filter(Boolean) : []
  );

  const candidates = parseBulkNames(rawText, [], { deduplicate });
  const allowed = [];
  const blockedNames = [];
  const blockedSeen = new Set();

  for (const name of candidates) {
    const key = String(name || "").trim().toLowerCase();
    if (lockActive && lockedSet.has(key)) {
      if (!blockedSeen.has(key)) {
        blockedSeen.add(key);
        blockedNames.push(name);
      }
      continue;
    }
    allowed.push(name);
  }

  if (mode === "replace") {
    if (lockActive && allowed.length === 0 && blockedNames.length > 0) {
      return { nextPool: [...poolArr], blockedNames, addedCount: 0 };
    }
    const nextPool = parseBulkNames(allowed.join("\n"), [], { deduplicate });
    return { nextPool, blockedNames, addedCount: nextPool.length };
  }

  const nextPool = parseBulkNames(allowed.join("\n"), poolArr, { deduplicate });
  return {
    nextPool,
    blockedNames,
    addedCount: Math.max(0, nextPool.length - poolArr.length)
  };
}

export function enforcePoolWinnerLockOnSave(newPool = [], oldPool = [], cycleWinners = []) {
  const nextArr = Array.isArray(newPool) ? newPool.map((x) => String(x || "").trim()).filter(Boolean) : [];
  const prevArr = Array.isArray(oldPool) ? oldPool : [];
  const winnersArr = Array.isArray(cycleWinners) ? cycleWinners : [];

  if (prevArr.length === 0 || winnersArr.length === 0) {
    return nextArr;
  }

  const lockedSet = new Set(winnersArr.map((n) => String(n || "").trim().toLowerCase()).filter(Boolean));
  return nextArr.filter((name) => !lockedSet.has(name.toLowerCase()));
}

export function recordHeartDrawTransition(heart, winnerName, winnerRecord, now = new Date()) {
  const pool = Array.isArray(heart?.pool) ? heart.pool : [];
  const winnerKey = String(winnerName || "").trim().toLowerCase();
  const remainingPool = pool.filter((n) => String(n || "").trim().toLowerCase() !== winnerKey);

  const prevCycleWinners = Array.isArray(heart?.cycleWinners) ? heart.cycleWinners : [];
  const cycleSet = new Set(prevCycleWinners.map((n) => String(n || "").trim().toLowerCase()).filter(Boolean));
  const mergedCycleWinners = [...prevCycleWinners];
  if (winnerName && !cycleSet.has(winnerKey)) {
    mergedCycleWinners.push(winnerName);
  }

  // Unlock all winners once the entire pool is exhausted (0 names left)
  const nextCycleWinners = remainingPool.length === 0 ? [] : mergedCycleWinners;

  return {
    ...heart,
    pool: remainingPool,
    winners: [winnerRecord, ...(Array.isArray(heart?.winners) ? heart.winners : [])].slice(0, 500),
    cycleWinners: nextCycleWinners,
    emptyCycleStartedAt: remainingPool.length === 0 ? now.toISOString() : null
  };
}

function detectTextLanguage(text) {
  const s = String(text || "");
  if (/[\u0600-\u06FF]/.test(s)) return "ar";
  if (/[\u0400-\u04FF]/.test(s)) return "ru";
  return "en";
}

export function resolveHeartWinTranslations(heart, heartSection, winnerName = "") {
  const rawTemplate = String(heart?.winTemplate || "").trim();
  const srcLang = heart?.sourceLang || detectTextLanguage(rawTemplate);
  const tr = heart?.translations || {};
  const isTranslationsSynced =
    !heart?.needsTranslation &&
    Boolean(tr[srcLang]?.text) &&
    String(tr[srcLang].text).trim() === rawTemplate;

  const replaceName = (str) =>
    winnerName ? String(str || "").replace(/\{name\}/g, winnerName) : String(str || "");

  const arTitle = String(tr.ar?.title || heartSection?.title || heartSection?.name || "❤️ قلب التحالف");
  const enTitle = String(tr.en?.title || "❤️ Alliance Heart");
  const ruTitle = String(tr.ru?.title || "❤️ Сердце альянса");

  const arRaw =
    srcLang === "ar"
      ? rawTemplate || String(tr.ar?.text || "")
      : isTranslationsSynced && tr.ar?.text
      ? String(tr.ar.text)
      : rawTemplate;
  const enRaw =
    srcLang === "en"
      ? rawTemplate || String(tr.en?.text || "")
      : isTranslationsSynced && tr.en?.text
      ? String(tr.en.text)
      : rawTemplate;
  const ruRaw =
    srcLang === "ru"
      ? rawTemplate || String(tr.ru?.text || "")
      : isTranslationsSynced && tr.ru?.text
      ? String(tr.ru.text)
      : rawTemplate;

  return {
    ar: { title: arTitle, text: replaceName(arRaw) },
    en: { title: enTitle, text: replaceName(enRaw) },
    ru: { title: ruTitle, text: replaceName(ruRaw) }
  };
}

export function resolveHeartEmptyAlertTranslations(heart) {
  const defaultArTitle = "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»";
  const defaultArText =
    "انتهت جميع الأسماء من جدول قرعة «قلب التحالف» (0 أسماء متبقية).\nتم ترحيل جميع الفائزين إلى قائمة الفائزين.\nيرجى الدخول إلى لوحة التحكم وإضافة أسماء جديدة لبدء دورة قرعة جديدة.";
  const rawTitle = String(heart?.emptyAlertTitle || defaultArTitle).trim();
  const rawTemplate = String(heart?.emptyAlertTemplate || defaultArText).trim();
  const srcLang = heart?.emptyAlertSourceLang || detectTextLanguage(`${rawTitle}\n${rawTemplate}`);
  const tr = heart?.emptyAlertTranslations || {};
  const isSynced =
    !heart?.emptyAlertNeedsTranslation &&
    Boolean(tr[srcLang]?.text) &&
    String(tr[srcLang].text).trim() === rawTemplate &&
    String(tr[srcLang]?.title || "").trim() === rawTitle;

  return {
    ar: {
      title: srcLang === "ar" ? rawTitle : isSynced && tr.ar?.title ? tr.ar.title : rawTitle,
      text: srcLang === "ar" ? rawTemplate : isSynced && tr.ar?.text ? tr.ar.text : rawTemplate
    },
    en: {
      title: srcLang === "en" ? rawTitle : isSynced && tr.en?.title ? tr.en.title : rawTitle,
      text: srcLang === "en" ? rawTemplate : isSynced && tr.en?.text ? tr.en.text : rawTemplate
    },
    ru: {
      title: srcLang === "ru" ? rawTitle : isSynced && tr.ru?.title ? tr.ru.title : rawTitle,
      text: srcLang === "ru" ? rawTemplate : isSynced && tr.ru?.text ? tr.ru.text : rawTemplate
    }
  };
}

export function isSectionEnabled(config, sectionId) {
  const sec = config?.sections?.[sectionId];
  if (!sec) return true;
  return sec.enabled !== false;
}

export function evaluateCronTick(config, now = new Date()) {
  const riyadh = getRiyadhParts(now);
  const sentLog = config?.sentLog || {};
  const gollionInfo = getGollionCycleDayInfo(config?.gollionAnchorDate, now);

  const dueWeekly = [];
  const seenWeeklyIds = new Set();
  const dueGollion = [];
  const seenGollionIds = new Set();
  let heartAction = null;

  // Check current minute (0) plus up to 2 minutes back (1, 2) so slight cron-job jitter never skips a task
  for (let offsetMin = 0; offsetMin <= 2; offsetMin += 1) {
    const checkDate = offsetMin === 0 ? now : new Date(now.getTime() - offsetMin * 60000);
    const checkRiyadh = offsetMin === 0 ? riyadh : getRiyadhParts(checkDate);
    const checkGollion =
      offsetMin === 0 ? gollionInfo : getGollionCycleDayInfo(config?.gollionAnchorDate, checkDate);

    for (const msg of config?.weeklyMessages || []) {
      if (!msg || !msg.enabled || msg.pendingInitialReview || seenWeeklyIds.has(msg.id)) continue;
      if (!isSectionEnabled(config, msg.channel)) continue;
      if (!Array.isArray(msg.days) || !msg.days.includes(checkRiyadh.dayOfWeek)) continue;
      if (!Array.isArray(msg.times) || !msg.times.includes(checkRiyadh.hhmm)) continue;

      const dedupeKey = `w:${msg.id}:${checkRiyadh.dateStr}:${checkRiyadh.hhmm}`;
      if (sentLog[dedupeKey]) continue;

      seenWeeklyIds.add(msg.id);
      dueWeekly.push({ msg, dedupeKey });
    }

    if (checkGollion && checkGollion.started) {
      for (const msg of config?.gollionMessages || []) {
        if (!msg || !msg.enabled || msg.pendingInitialReview || seenGollionIds.has(msg.id)) continue;
        if (!isSectionEnabled(config, msg.channel)) continue;
        const targetCycleDay = msg.cycleDay === 2 ? 2 : 1;
        if (targetCycleDay !== checkGollion.cycleDay) continue;
        if (!Array.isArray(msg.times) || !msg.times.includes(checkRiyadh.hhmm)) continue;

        const dedupeKey = `g:${msg.id}:c${checkGollion.cycleIndex}:${checkRiyadh.hhmm}`;
        if (sentLog[dedupeKey]) continue;

        seenGollionIds.add(msg.id);
        dueGollion.push({ msg, dedupeKey, cycleIndex: checkGollion.cycleIndex });
      }
    }

    // Alliance Heart Raffle evaluation (exact Asia/Riyadh cycleDay + drawTime, no Minute Offset)
    if (!heartAction) {
      const heart = config?.allianceHeart;
      if (heart?.enabled && isSectionEnabled(config, "heart")) {
        const poolEmpty = !Array.isArray(heart.pool) || heart.pool.length === 0;
        const targetCycleDay = heart.cycleDay === 2 ? 2 : 1;
        const targetDrawTime = heart.drawTime || "20:50";
        const isDueMinute =
          checkGollion &&
          checkGollion.started &&
          checkGollion.cycleDay === targetCycleDay &&
          checkRiyadh.hhmm === targetDrawTime &&
          heart.lastDrawCycle !== checkGollion.cycleIndex;

        if (isDueMinute) {
          if (!poolEmpty) {
            heartAction = { type: "draw", cycleIndex: checkGollion.cycleIndex };
          } else {
            heartAction = { type: "empty_alert", cycleIndex: checkGollion.cycleIndex, isCycleStart: true };
          }
        } else if (offsetMin === 0 && poolEmpty && heart.emptyCycleStartedAt) {
          const intervalMin = Math.max(1, Number(heart.emptyAlertIntervalMinutes) || 300);
          const lastAlertMs = heart.lastEmptyAlertAt ? new Date(heart.lastEmptyAlertAt).getTime() : 0;
          if (!lastAlertMs || now.getTime() - lastAlertMs >= intervalMin * 60000) {
            heartAction = {
              type: "empty_alert",
              cycleIndex: gollionInfo?.cycleIndex ?? null,
              isCycleStart: false
            };
          }
        }
      }
    }
  }

  return {
    riyadh,
    gollionInfo,
    dueWeekly,
    dueGollion,
    heartAction
  };
}

export const REVIEW_ALERT_BATCH_DELAY_MS = 5 * 60 * 1000;
export const REVIEW_ALERT_REPEAT_INTERVAL_MS = 5 * 60 * 60 * 1000;

export function collectPendingReviewItems(config) {
  const items = [];
  const sections = config?.sections || {};
  const addList = (list, itemType) => {
    for (const m of list || []) {
      if (!m) continue;
      if (m.reviewStatus === "pending_review" || m.pendingInitialReview || m.pendingEdit) {
        const draft = m.pendingEdit || {};
        items.push({
          itemType,
          messageId: m.id,
          sectionId: m.channel || "",
          sectionName: sections[m.channel]?.name || m.channel || "",
          taskName: draft.taskName || m.taskName || "",
          editedBy: draft.editedBy || "",
          editedByName: draft.editedByName || "",
          editedAt: draft.editedAt || ""
        });
      }
    }
  };
  addList(config?.weeklyMessages, "weekly");
  addList(config?.gollionMessages, "gollion");

  const heart = config?.allianceHeart || {};
  if (heart.winReviewStatus === "pending_review" || heart.winPendingEdit) {
    const draft = heart.winPendingEdit || {};
    items.push({
      itemType: "heart_win",
      messageId: "heart_win",
      sectionId: "heart",
      sectionName: sections.heart?.name || "قلب التحالف",
      taskName: draft.taskName || "رسالة إعلان الفائز — قلب التحالف",
      editedBy: draft.editedBy || "",
      editedByName: draft.editedByName || "",
      editedAt: draft.editedAt || ""
    });
  }
  if (heart.emptyAlertReviewStatus === "pending_review" || heart.emptyAlertPendingEdit) {
    const draft = heart.emptyAlertPendingEdit || {};
    items.push({
      itemType: "heart_empty",
      messageId: "heart_empty",
      sectionId: "heart",
      sectionName: sections.heart?.name || "قلب التحالف",
      taskName: draft.taskName || "رسالة تنبيه انتهاء أسماء القرعة",
      editedBy: draft.editedBy || "",
      editedByName: draft.editedByName || "",
      editedAt: draft.editedAt || ""
    });
  }
  return items;
}

export function evaluateReviewAlertDispatch(config, now = new Date()) {
  const pendingItems = collectPendingReviewItems(config);
  const state =
    config?.reviewDispatchState && typeof config.reviewDispatchState === "object"
      ? config.reviewDispatchState
      : {};
  const hasAnyState = Boolean(
    state.firstPendingEventAt || state.lastPendingEventAt || state.lastDiscordAlertAt
  );

  if (pendingItems.length === 0) {
    return {
      due: false,
      reason: "none",
      pendingItems: [],
      pendingCount: 0,
      shouldResetState: hasAnyState
    };
  }

  const alertChannelId = String(config?.reviewAlertChannelId || "").trim();
  const targetChannel = alertChannelId
    ? (config?.channels || []).find((ch) => ch && ch.id === alertChannelId && ch.enabled)
    : null;
  if (!targetChannel) {
    return {
      due: false,
      reason: "no_channel",
      pendingItems,
      pendingCount: pendingItems.length,
      shouldResetState: false
    };
  }

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let maxItemEditMs = 0;
  for (const item of pendingItems) {
    if (item.editedAt) {
      const ms = Date.parse(item.editedAt);
      if (Number.isFinite(ms) && ms > maxItemEditMs) {
        maxItemEditMs = ms;
      }
    }
  }
  const stateLastMs = state.lastPendingEventAt ? Date.parse(state.lastPendingEventAt) : 0;
  const stateFirstMs = state.firstPendingEventAt ? Date.parse(state.firstPendingEventAt) : 0;
  const lastAlertMs = state.lastDiscordAlertAt ? Date.parse(state.lastDiscordAlertAt) : 0;
  const latestEditMs = Math.max(
    Number.isFinite(maxItemEditMs) ? maxItemEditMs : 0,
    Number.isFinite(stateLastMs) ? stateLastMs : 0
  );

  // If edits exist without any timestamp (legacy/manual), wait 5m from now unless state exists
  if (!latestEditMs && !stateFirstMs) {
    return {
      due: false,
      reason: "waiting_batch",
      pendingItems,
      pendingCount: pendingItems.length,
      shouldResetState: false
    };
  }

  const effectiveLatestMs = latestEditMs || stateFirstMs;
  const hasUnalertedEdits = !lastAlertMs || effectiveLatestMs > lastAlertMs;

  if (hasUnalertedEdits) {
    const waitElapsed = nowMs - effectiveLatestMs;
    if (waitElapsed >= REVIEW_ALERT_BATCH_DELAY_MS) {
      return {
        due: true,
        reason: lastAlertMs ? "new_batch" : "initial_batch",
        pendingItems,
        pendingCount: pendingItems.length,
        shouldResetState: false
      };
    }
    return {
      due: false,
      reason: "waiting_batch",
      pendingItems,
      pendingCount: pendingItems.length,
      waitRemainingMs: Math.max(0, REVIEW_ALERT_BATCH_DELAY_MS - waitElapsed),
      shouldResetState: false
    };
  }

  const reminderElapsed = nowMs - lastAlertMs;
  if (reminderElapsed >= REVIEW_ALERT_REPEAT_INTERVAL_MS) {
    return {
      due: true,
      reason: "reminder_5h",
      pendingItems,
      pendingCount: pendingItems.length,
      shouldResetState: false
    };
  }

  return {
    due: false,
    reason: "waiting_reminder",
    pendingItems,
    pendingCount: pendingItems.length,
    nextReminderRemainingMs: Math.max(0, REVIEW_ALERT_REPEAT_INTERVAL_MS - reminderElapsed),
    shouldResetState: false
  };
}
