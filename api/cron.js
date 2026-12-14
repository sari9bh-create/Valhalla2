import { isRequestAuthorized } from "./_lib/auth.js";
import { DEFAULT_CONFIG } from "./_lib/defaultConfig.js";
import {
  dispatchMessageToChannels,
  resolveEffectiveCardImages,
  sendDiscordEmbed
} from "./_lib/discord.js";
import {
  drawRandomHeartWinner,
  evaluateCronTick,
  reorderSentMessages
} from "./_lib/scheduler.js";
import {
  getCronPing,
  getStorageMode,
  loadConfig,
  sanitizeConfigForClient,
  saveConfig,
  saveCronPing
} from "./_lib/storage.js";
import { formatTrilingualDiscordBody, hasCompleteTranslations, translateTitleAndText } from "./_lib/translator.js";
import { appendAuditLogEntry, canRunCheck, resolveTranslationApiKey } from "./_lib/rbac.js";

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

async function resolveTrilingualForDispatch(msg, config) {
  if (hasCompleteTranslations(msg)) {
    return msg.translations;
  }
  try {
    const apiKey = resolveTranslationApiKey(config, msg.channel);
    const tr = await translateTitleAndText({
      title: msg.taskName,
      text: msg.text,
      sourceLang: msg.sourceLang,
      apiKey
    });
    return tr.translations;
  } catch {
    return msg.translations || null;
  }
}

export default async function handler(req, res) {
  try {
    const config = await loadConfig();
    const storageMode = getStorageMode();

    const cronSecret = String(process.env.CRON_SECRET || "").trim();
    const authHeader = String(req.headers?.authorization || req.headers?.Authorization || "").trim();
    const xCronSecret = String(req.headers?.["x-cron-secret"] || req.headers?.["X-Cron-Secret"] || "").trim();
    let querySecret = "";
    try {
      const parsedUrl = new URL(String(req.url || "/api/cron"), "http://localhost");
      querySecret = String(
        parsedUrl.searchParams.get("secret") || parsedUrl.searchParams.get("token") || ""
      ).trim();
    } catch {
      querySecret = "";
    }

    const auth = isRequestAuthorized(req, config);
    const isCronSecretValid = Boolean(
      cronSecret &&
        (authHeader === `Bearer ${cronSecret}` ||
          authHeader === cronSecret ||
          xCronSecret === cronSecret ||
          querySecret === cronSecret)
    );

    if (cronSecret && !auth && !isCronSecretValid) {
      const prevPing = (await getCronPing()) || { external: null, manual: null };
      const prevExtMs = prevPing?.external?.at ? Date.parse(prevPing.external.at) : 0;
      const failEntry = {
        at: new Date().toISOString(),
        ok: false,
        status: 401,
        source: "external",
        error: "فشل التحقق من CRON_SECRET (401) — تأكد من تطابق الرمز في cron-job.org مع Vercel."
      };
      if (!prevPing.external || prevPing.external.status !== 401 || Date.now() - prevExtMs >= 60_000) {
        await saveCronPing({ ...prevPing, external: failEntry });
      }
      return sendJson(res, 401, { ok: false, error: "غير مصرح بتشغيل المجدول." });
    }

    const callerSource = auth && !isCronSecretValid ? "manual" : "external";
    if (callerSource === "manual" && auth?.user && !canRunCheck(auth.user)) {
      return sendJson(res, 403, {
        ok: false,
        error: "تشغيل الفحص متاح فقط للمشرفين المخوّلين بصلاحية تشغيل الفحص أو المدير."
      });
    }

    const now = new Date();
    const evaluation = evaluateCronTick(config, now);
    const logs = [];
    let changed = false;
    const nextSentLog = { ...(config.sentLog || {}) };
    let nextHeart = { ...(config.allianceHeart || {}) };

    const sentWeeklyIds = new Set();
    const sentGollionIds = new Set();
    const translatedWeeklyMap = new Map();
    const translatedGollionMap = new Map();

    // 1. Weekly Scheduled Messages (Asia/Riyadh exact minute)
    for (const item of evaluation.dueWeekly) {
      const { msg, dedupeKey } = item;
      const section = config.sections?.[msg.channel] || {};
      const translations = await resolveTrilingualForDispatch(msg, config);
      if (translations && !hasCompleteTranslations(msg)) {
        translatedWeeklyMap.set(msg.id, translations);
      }
      const imgs = resolveEffectiveCardImages(msg, section);

      const resDispatch = await dispatchMessageToChannels(config, {
        sectionId: msg.channel,
        taskId: msg.id,
        title: section.title || section.name,
        messageTitle: msg.taskName,
        text: msg.text,
        translations,
        color: msg.color ?? section.color,
        thumbnail: imgs.thumbnail,
        image: imgs.image,
        footerText: "إدارة تنبيهات Valhalla"
      });

      if (resDispatch.ok || resDispatch.partialOk) {
        nextSentLog[dedupeKey] = now.toISOString();
        sentWeeklyIds.add(msg.id);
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

    // 2. Gollion 48h Cycle Messages (Asia/Riyadh exact cycleDay & time, no Minute Offset)
    for (const item of evaluation.dueGollion) {
      const { msg, dedupeKey } = item;
      const section = config.sections?.[msg.channel] || {};
      const translations = await resolveTrilingualForDispatch(msg, config);
      if (translations && !hasCompleteTranslations(msg)) {
        translatedGollionMap.set(msg.id, translations);
      }
      const imgs = resolveEffectiveCardImages(msg, section);

      const resDispatch = await dispatchMessageToChannels(config, {
        sectionId: msg.channel,
        taskId: msg.id,
        title: section.title || section.name,
        messageTitle: msg.taskName,
        text: msg.text,
        translations,
        color: msg.color ?? section.color,
        thumbnail: imgs.thumbnail,
        image: imgs.image,
        footerText: "إدارة تنبيهات Valhalla"
      });

      if (resDispatch.ok || resDispatch.partialOk) {
        nextSentLog[dedupeKey] = now.toISOString();
        sentGollionIds.add(msg.id);
        changed = true;
      }

      logs.push({
        type: "gollion",
        id: msg.id,
        taskName: msg.taskName,
        cycleDay: msg.cycleDay,
        ok: resDispatch.ok,
        error: resDispatch.error || null
      });
    }

    // Move sent messages to bottom of list and update nextSendAt for their next cycle
    let nextWeeklyMessages = (config.weeklyMessages || []).map((m) =>
      translatedWeeklyMap.has(m.id) ? { ...m, translations: translatedWeeklyMap.get(m.id) } : m
    );
    if (sentWeeklyIds.size > 0) {
      nextWeeklyMessages = reorderSentMessages(nextWeeklyMessages, sentWeeklyIds, config, now, false);
    }

    let nextGollionMessages = (config.gollionMessages || []).map((m) =>
      translatedGollionMap.has(m.id) ? { ...m, translations: translatedGollionMap.get(m.id) } : m
    );
    if (sentGollionIds.size > 0) {
      nextGollionMessages = reorderSentMessages(nextGollionMessages, sentGollionIds, config, now, true);
    }

    // 3. Alliance Heart 48h Raffle & Empty Alert
    let heartResult = null;
    if (evaluation.heartAction) {
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;
      const heartImgs = resolveEffectiveCardImages(nextHeart, heartSection);

      if (evaluation.heartAction.type === "draw") {
        const { winner, remainingPool } = drawRandomHeartWinner(nextHeart.pool || []);
        if (winner) {
          const baseTr = nextHeart.translations || DEFAULT_CONFIG.allianceHeart.translations;
          const renderedTranslations = {
            ar: {
              title: baseTr.ar?.title || heartSection.title,
              text: String(baseTr.ar?.text || nextHeart.winTemplate || "").replace(/\{name\}/g, winner)
            },
            en: {
              title: baseTr.en?.title || "❤️ Alliance Heart",
              text: String(baseTr.en?.text || nextHeart.winTemplate || "").replace(/\{name\}/g, winner)
            },
            ru: {
              title: baseTr.ru?.title || "❤️ Сердце альянса",
              text: String(baseTr.ru?.text || nextHeart.winTemplate || "").replace(/\{name\}/g, winner)
            }
          };

          const resDispatch = await dispatchMessageToChannels(config, {
            sectionId: "heart",
            title: heartSection.title || heartSection.name,
            messageTitle: heartSection.title || heartSection.name,
            text: renderedTranslations.ar.text,
            translations: renderedTranslations,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: heartImgs.thumbnail,
            image: heartImgs.image,
            footerText: `إدارة تنبيهات Valhalla · دورة #${evaluation.heartAction.cycleIndex + 1}`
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
        const alertTranslations = {
          ar: {
            title: "⚠️ تنبيه قائمة «قلب التحالف»",
            text: "قائمة الأسماء المتبقية للقرعة فارغة حالياً (0 أسماء).\nيرجى الدخول إلى لوحة التحكم وإضافة أسماء جديدة لاستمرار السحب التلقائي."
          },
          en: {
            title: "⚠️ «Alliance Heart» Pool Alert",
            text: "The remaining raffle names list is currently empty (0 names).\nPlease open the dashboard and add new names to continue automatic draws."
          },
          ru: {
            title: "⚠️ Оповещение списка «Сердце альянса»",
            text: "Список оставшихся имён для розыгрыша сейчас пуст (0 имён).\nПожалуйста, откройте панель управления и добавьте новые имена для продолжения автоматического розыгрыша."
          }
        };

        let resAlert;
        if (targetChannel) {
          resAlert = await sendDiscordEmbed({
            webhookUrl: targetChannel.webhook,
            title: heartSection.title || "❤️ قلب التحالف",
            description: formatTrilingualDiscordBody({
              title: alertTranslations.ar.title,
              text: alertTranslations.ar.text,
              translations: alertTranslations
            }),
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: heartImgs.thumbnail,
            image: heartImgs.image,
            footerText: "إدارة تنبيهات Valhalla"
          });
        } else {
          resAlert = await dispatchMessageToChannels(config, {
            sectionId: "heart",
            title: heartSection.title || "❤️ قلب التحالف",
            messageTitle: alertTranslations.ar.title,
            text: alertTranslations.ar.text,
            translations: alertTranslations,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: heartImgs.thumbnail,
            image: heartImgs.image,
            footerText: "إدارة تنبيهات Valhalla"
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
      const latestConfig = await loadConfig();

      let latestWeekly = (latestConfig.weeklyMessages || []).map((m) =>
        translatedWeeklyMap.has(m.id) ? { ...m, translations: translatedWeeklyMap.get(m.id) } : m
      );
      if (sentWeeklyIds.size > 0) {
        latestWeekly = reorderSentMessages(latestWeekly, sentWeeklyIds, latestConfig, now, false);
      }

      let latestGollion = (latestConfig.gollionMessages || []).map((m) =>
        translatedGollionMap.has(m.id) ? { ...m, translations: translatedGollionMap.get(m.id) } : m
      );
      if (sentGollionIds.size > 0) {
        latestGollion = reorderSentMessages(latestGollion, sentGollionIds, latestConfig, now, true);
      }

      let mergedHeart = latestConfig.allianceHeart || {};
      if (heartResult?.type === "draw" && heartResult.winner) {
        const { remainingPool } = drawRandomHeartWinner(
          (latestConfig.allianceHeart?.pool || []).filter((n) => n !== heartResult.winner.name),
          () => 0
        );
        // Preserve latest pool minus the drawn winner, plus any new winners list update
        const latestPoolWithoutWinner = (latestConfig.allianceHeart?.pool || []).filter(
          (n) => n !== heartResult.winner.name
        );
        mergedHeart = {
          ...latestConfig.allianceHeart,
          pool: latestPoolWithoutWinner.length > 0 || (latestConfig.allianceHeart?.pool || []).length > (config.allianceHeart?.pool || []).length
            ? latestPoolWithoutWinner
            : nextHeart.pool,
          winners: [
            heartResult.winner,
            ...(Array.isArray(latestConfig.allianceHeart?.winners) ? latestConfig.allianceHeart.winners : [])
          ].slice(0, 100),
          lastDrawCycle: nextHeart.lastDrawCycle,
          emptyCycleStartedAt:
            (latestPoolWithoutWinner.length === 0 ? now.toISOString() : null),
          lastEmptyAlertAt: null
        };
        void remainingPool;
      } else if (heartResult?.type === "empty_alert") {
        mergedHeart = {
          ...latestConfig.allianceHeart,
          lastDrawCycle: nextHeart.lastDrawCycle,
          emptyCycleStartedAt: latestConfig.allianceHeart?.emptyCycleStartedAt || nextHeart.emptyCycleStartedAt,
          lastEmptyAlertAt: nextHeart.lastEmptyAlertAt
        };
      }

      finalConfig = await saveConfig({
        ...latestConfig,
        weeklyMessages: latestWeekly,
        gollionMessages: latestGollion,
        sentLog: pruneSentLog({ ...(latestConfig.sentLog || {}), ...nextSentLog }),
        allianceHeart: mergedHeart
      });
    }

    const sentCount = logs.filter((l) => l.ok).length;
    const errorCount = logs.filter((l) => !l.ok).length;

    if (callerSource === "manual" && auth?.user) {
      finalConfig = await saveConfig({
        ...finalConfig,
        auditLog: appendAuditLogEntry(finalConfig.auditLog, {
          actor: auth.user,
          action: "cron_manual",
          details: `تشغيل الفحص اليدوي للمجدول (أُرسل: ${sentCount} · أخطاء: ${errorCount})`
        })
      });
    }

    const prevPing = (await getCronPing()) || { external: null, manual: null };
    const entry = {
      at: now.toISOString(),
      ok: errorCount === 0,
      status: 200,
      source: callerSource,
      sentCount,
      errorCount,
      riyadhHhmm: evaluation.riyadh.hhmm,
      error: errorCount > 0 ? logs.find((l) => !l.ok)?.error || "خطأ في إرسال Discord" : null
    };

    let nextPing = {
      external: callerSource === "external" ? entry : prevPing.external || null,
      manual: callerSource === "manual" ? entry : prevPing.manual || null
    };

    const prevExtMs = prevPing?.external?.at ? Date.parse(prevPing.external.at) : 0;
    const shouldWritePing =
      callerSource === "manual" ||
      sentCount > 0 ||
      errorCount > 0 ||
      !prevPing.external ||
      !prevPing.external.ok ||
      prevPing.external.status !== 200 ||
      now.getTime() - prevExtMs >= 120_000;

    if (shouldWritePing) {
      await saveCronPing(nextPing);
    } else if (callerSource === "external") {
      nextPing = { ...prevPing, external: entry };
    }

    return sendJson(res, 200, {
      ok: errorCount === 0,
      storageMode,
      riyadh: evaluation.riyadh,
      gollionInfo: evaluation.gollionInfo,
      checkedAt: now.toISOString(),
      sentCount,
      errorCount,
      logs,
      cronPing: nextPing,
      heartResult,
      config: auth ? sanitizeConfigForClient(finalConfig, auth.user) : undefined
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: `خطأ في المجدول: ${err instanceof Error ? err.message : String(err)}`
    });
  }
}
