export const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
export const GOLLION_CYCLE_MINUTES = 2880; // 48 hours

export function getRiyadhParts(now = new Date()) {
  const riyadhMs = now.getTime() + RIYADH_OFFSET_MS;
  const d = new Date(riyadhMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dayOfWeek = d.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const hhmm = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dayOfWeek, hours, minutes, hhmm, dateStr, riyadhMs };
}

export function getGollionCycleInfo(gollionStartIso, now = new Date()) {
  const startDate = new Date(gollionStartIso);
  if (Number.isNaN(startDate.getTime())) {
    return null;
  }
  const diffMs = now.getTime() - startDate.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 0) {
    return {
      started: false,
      diffMinutes,
      cycleIndex: -1,
      cycleMinute: -1,
      minutesUntilStart: Math.abs(diffMinutes),
      nextCycleInMinutes: Math.abs(diffMinutes)
    };
  }
  const cycleIndex = Math.floor(diffMinutes / GOLLION_CYCLE_MINUTES);
  const cycleMinute = diffMinutes % GOLLION_CYCLE_MINUTES;
  const nextCycleInMinutes = GOLLION_CYCLE_MINUTES - cycleMinute;
  return {
    started: true,
    diffMinutes,
    cycleIndex,
    cycleMinute,
    minutesUntilStart: 0,
    nextCycleInMinutes
  };
}

export function formatOffsetToRiyadhTime(gollionStartIso, offsetMinutes) {
  const startDate = new Date(gollionStartIso);
  if (Number.isNaN(startDate.getTime())) {
    return { hhmm: "--:--", cycleDay: 1, label: "غير محدد" };
  }
  const offset = Number(offsetMinutes) || 0;
  const targetMs = startDate.getTime() + offset * 60000 + RIYADH_OFFSET_MS;
  const targetDate = new Date(targetMs);
  const hh = String(targetDate.getUTCHours()).padStart(2, "0");
  const mm = String(targetDate.getUTCMinutes()).padStart(2, "0");
  const startRiyadhDay = Math.floor((startDate.getTime() + RIYADH_OFFSET_MS) / 86400000);
  const targetRiyadhDay = Math.floor(targetMs / 86400000);
  const cycleDay = Math.max(1, targetRiyadhDay - startRiyadhDay + 1);
  return {
    hhmm: `${hh}:${mm}`,
    cycleDay,
    label: `اليوم ${cycleDay} · ${hh}:${mm} (GMT+3)`
  };
}

export function drawRandomHeartWinner(pool, randomFn = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) {
    return { winner: null, remainingPool: [] };
  }
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  const winner = pool[index];
  const remainingPool = pool.filter((_, idx) => idx !== index);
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

export function isSectionEnabled(config, sectionId) {
  const sec = config?.sections?.[sectionId];
  if (!sec) return true;
  return sec.enabled !== false;
}

export function evaluateCronTick(config, now = new Date()) {
  const riyadh = getRiyadhParts(now);
  const sentLog = config?.sentLog || {};
  const gollionInfo = getGollionCycleInfo(config?.gollionStart, now);

  const dueWeekly = [];
  for (const msg of config?.weeklyMessages || []) {
    if (!msg || !msg.enabled) continue;
    if (!isSectionEnabled(config, msg.channel)) continue;
    if (!Array.isArray(msg.days) || !msg.days.includes(riyadh.dayOfWeek)) continue;
    if (!Array.isArray(msg.times) || !msg.times.includes(riyadh.hhmm)) continue;

    const dedupeKey = `w:${msg.id}:${riyadh.dateStr}:${riyadh.hhmm}`;
    if (sentLog[dedupeKey]) continue;

    dueWeekly.push({ msg, dedupeKey });
  }

  const dueGollion = [];
  if (gollionInfo && gollionInfo.started) {
    for (const msg of config?.gollionMessages || []) {
      if (!msg || !msg.enabled) continue;
      if (!isSectionEnabled(config, msg.channel)) continue;
      if (Number(msg.offset) !== gollionInfo.cycleMinute) continue;

      const dedupeKey = `g:${msg.id}:c${gollionInfo.cycleIndex}`;
      if (sentLog[dedupeKey]) continue;

      dueGollion.push({ msg, dedupeKey, cycleIndex: gollionInfo.cycleIndex });
    }
  }

  // Alliance Heart Raffle evaluation (on 48h Gollion cycle)
  let heartAction = null;
  const heart = config?.allianceHeart;
  if (heart?.enabled && isSectionEnabled(config, "heart")) {
    const poolEmpty = !Array.isArray(heart.pool) || heart.pool.length === 0;
    const isDueMinute =
      gollionInfo &&
      gollionInfo.started &&
      gollionInfo.cycleMinute === Number(heart.offsetFromGollionStart) &&
      heart.lastDrawCycle !== gollionInfo.cycleIndex;

    if (isDueMinute) {
      if (!poolEmpty) {
        heartAction = { type: "draw", cycleIndex: gollionInfo.cycleIndex };
      } else {
        heartAction = { type: "empty_alert", cycleIndex: gollionInfo.cycleIndex, isCycleStart: true };
      }
    } else if (poolEmpty && heart.emptyCycleStartedAt) {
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

  return {
    riyadh,
    gollionInfo,
    dueWeekly,
    dueGollion,
    heartAction
  };
}
