import { isRequestAuthorized } from "./_lib/auth.js";
import { DEFAULT_CONFIG } from "./_lib/defaultConfig.js";
import { dispatchMessageToChannels, sendDiscordEmbed } from "./_lib/discord.js";
import { drawRandomHeartWinner, evaluateCronTick } from "./_lib/scheduler.js";
import { getStorageMode, loadConfig, sanitizeConfigForClient, saveConfig } from "./_lib/storage.js";

function sendJson(res, status, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(status).json(payload);
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function pruneSentLog(sentLog) {
  const entries = Object.entries(sentLog || {});
  if (entries.length <= 300) return sentLog || {};
  entries.sort((a, b) => String(b[1]).localeCompare(String(a[1])));
  return Object.fromEntries(entries.slice(0, 300));
}

export default async function handler(req, res) {
  try {
    const config = await loadConfig();
    const storageMode = getStorageMode();

    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers?.authorization || req.headers?.Authorization || "";
    const isAdmin = Boolean(isRequestAuthorized(req, config));
    const isCronSecretValid = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (cronSecret && !isAdmin && !isCronSecretValid) {
      return sendJson(res, 401, { ok: false, error: "غير مصرح بتشغيل المجدول." });
    }

    const now = new Date();
    const evaluation = evaluateCronTick(config, now);
    const logs = [];
    let changed = false;
    const nextSentLog = { ...(config.sentLog || {}) };
    let nextHeart = { ...(config.allianceHeart || {}) };

    // 1. Weekly Scheduled Messages
    for (const item of evaluation.dueWeekly) {
      const { msg, dedupeKey } = item;
      const section = config.sections?.[msg.channel] || {};
      const resDispatch = await dispatchMessageToChannels(config, {
        sectionId: msg.channel,
        taskId: msg.id,
        title: section.title || section.name,
        text: msg.text,
        color: section.color,
        thumbnail: msg.thumbnail || section.thumbnail || "",
        image: msg.image || section.image || "",
        footerText: msg.taskName
      });

      if (resDispatch.ok || resDispatch.partialOk) {
        nextSentLog[dedupeKey] = now.toISOString();
        changed = true;
      }

      logs.push({
        type: "weekly",
        id: msg.id,
        taskName: msg.taskName,
        sectionId: msg.channel,
        ok: resDispatch.ok,
        error: resDispatch.error || null
      });
    }

    // 2. Gollion 48h Cycle Messages
    for (const item of evaluation.dueGollion) {
      const { msg, dedupeKey } = item;
      const section = config.sections?.[msg.channel] || {};
      const resDispatch = await dispatchMessageToChannels(config, {
        sectionId: msg.channel,
        taskId: msg.id,
        title: section.title || section.name,
        text: msg.text,
        color: section.color,
        thumbnail: msg.thumbnail || section.thumbnail || "",
        image: msg.image || section.image || "",
        footerText: msg.taskName
      });

      if (resDispatch.ok || resDispatch.partialOk) {
        nextSentLog[dedupeKey] = now.toISOString();
        changed = true;
      }

      logs.push({
        type: "gollion",
        id: msg.id,
        taskName: msg.taskName,
        offset: msg.offset,
        ok: resDispatch.ok,
        error: resDispatch.error || null
      });
    }

    // 3. Alliance Heart 48h Raffle & Empty Alert
    let heartResult = null;
    if (evaluation.heartAction) {
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;

      if (evaluation.heartAction.type === "draw") {
        const { winner, remainingPool } = drawRandomHeartWinner(nextHeart.pool || []);
        if (winner) {
          const template = nextHeart.winTemplate || DEFAULT_CONFIG.allianceHeart.winTemplate;
          const rendered = template.replace(/\{name\}/g, winner);

          const resDispatch = await dispatchMessageToChannels(config, {
            sectionId: "heart",
            title: heartSection.title || heartSection.name,
            text: rendered,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: nextHeart.thumbnail || heartSection.thumbnail || "",
            image: nextHeart.image || heartSection.image || "",
            footerText: `قرعة قلب التحالف · دورة #${evaluation.heartAction.cycleIndex + 1}`
          });

          const winnerRecord = {
            id: `hw_${Date.now()}`,
            name: winner,
            drawnAt: now.toISOString(),
            cycleIndex: evaluation.heartAction.cycleIndex,
            manual: false,
            sentToDiscord: resDispatch.ok
          };

          nextHeart = {
            ...nextHeart,
            pool: remainingPool,
            winners: [winnerRecord, ...(Array.isArray(nextHeart.winners) ? nextHeart.winners : [])].slice(0, 100),
            lastDrawCycle: evaluation.heartAction.cycleIndex,
            emptyCycleStartedAt: remainingPool.length === 0 ? now.toISOString() : null,
            lastEmptyAlertAt: null
          };
          changed = true;

          heartResult = {
            type: "draw",
            winner: winnerRecord,
            ok: resDispatch.ok,
            error: resDispatch.error || null
          };
          logs.push({
            type: "heart_draw",
            taskName: `قرعة قلب التحالف (${winner})`,
            ok: resDispatch.ok,
            error: resDispatch.error || null
          });
        }
      } else if (evaluation.heartAction.type === "empty_alert") {
        const alertChannelId = nextHeart.emptyAlertChannelId;
        const targetChannel = (config.channels || []).find((ch) => ch.id === alertChannelId && ch.enabled);
        const alertText =
          "⚠️ تنبيه إدارة قرعة «قلب التحالف»!\n" +
          "قائمة الأسماء المتبقية للقرعة فارغة حالياً (0 أسماء).\n" +
          "يرجى الدخول إلى لوحة التحكم وإضافة أسماء جديدة في قائمة قلب التحالف لاستمرار السحب التلقائي.";

        let resAlert;
        if (targetChannel) {
          resAlert = await sendDiscordEmbed({
            webhookUrl: targetChannel.webhook,
            title: heartSection.title || "❤️ قلب التحالف — نفاد القائمة",
            description: alertText,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: nextHeart.thumbnail || heartSection.thumbnail || "",
            image: nextHeart.image || heartSection.image || "",
            footerText: "تنبيه نفاد قائمة قرعة قلب التحالف"
          });
        } else {
          resAlert = await dispatchMessageToChannels(config, {
            sectionId: "heart",
            title: heartSection.title || "❤️ قلب التحالف — نفاد القائمة",
            text: alertText,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: nextHeart.thumbnail || heartSection.thumbnail || "",
            image: nextHeart.image || heartSection.image || "",
            footerText: "تنبيه نفاد قائمة قرعة قلب التحالف"
          });
        }

        nextHeart = {
          ...nextHeart,
          lastDrawCycle: evaluation.heartAction.isCycleStart
            ? evaluation.heartAction.cycleIndex
            : nextHeart.lastDrawCycle,
          emptyCycleStartedAt: nextHeart.emptyCycleStartedAt || now.toISOString(),
          lastEmptyAlertAt: now.toISOString()
        };
        changed = true;

        heartResult = {
          type: "empty_alert",
          ok: resAlert.ok,
          error: resAlert.error || null
        };
        logs.push({
          type: "heart_empty_alert",
          taskName: "تنبيه نفاد قائمة قلب التحالف",
          ok: resAlert.ok,
          error: resAlert.error || null
        });
      }
    }

    let finalConfig = config;
    if (changed) {
      finalConfig = await saveConfig({
        ...config,
        sentLog: pruneSentLog(nextSentLog),
        allianceHeart: nextHeart
      });
    }

    const sentCount = logs.filter((l) => l.ok).length;
    const errorCount = logs.filter((l) => !l.ok).length;

    return sendJson(res, 200, {
      ok: errorCount === 0,
      storageMode,
      riyadh: evaluation.riyadh,
      gollionInfo: evaluation.gollionInfo,
      checkedAt: now.toISOString(),
      sentCount,
      errorCount,
      logs,
      heartResult,
      config: isAdmin ? sanitizeConfigForClient(finalConfig) : undefined
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: `خطأ في المجدول: ${err instanceof Error ? err.message : String(err)}`
    });
  }
}
