import { isRequestAuthorized } from "./_lib/auth.js";
import { DEFAULT_CONFIG } from "./_lib/defaultConfig.js";
import {
  buildSectionDiscordFooter,
  dispatchMessageToChannels,
  resolveEffectiveCardImages,
  sendHeartEmptyAlertToChannel,
  sendReviewRequiredDiscordAlert
} from "./_lib/discord.js";
import {
  drawRandomHeartWinner,
  evaluateCronTick,
  evaluateReviewAlertDispatch,
  recordHeartDrawTransition,
  reorderSentMessages,
  resolveHeartEmptyAlertTranslations,
  resolveHeartWinTranslations
} from "./_lib/scheduler.js";
import {
  getCronPing,
  getStorageMode,
  loadConfig,
  sanitizeConfigForClient,
  saveConfig,
  saveCronPing
} from "./_lib/storage.js";
import { hasCompleteTranslations, translateTitleAndText } from "./_lib/translator.js";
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
  if (msg?.autoTranslate === false) {
    return msg.translations || null;
  }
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
        footerText: buildSectionDiscordFooter(config, msg.channel)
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
        footerText: buildSectionDiscordFooter(config, msg.channel)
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
        const { winner } = drawRandomHeartWinner(nextHeart.pool || []);
        if (winner) {
          if (nextHeart.needsTranslation && nextHeart.winAutoTranslate !== false && nextHeart.winTemplate) {
            try {
              const apiKey = resolveTranslationApiKey(config, "heart");
              const tr = await translateTitleAndText({
                title: heartSection.title || heartSection.name,
                text: nextHeart.winTemplate,
                sourceLang: nextHeart.sourceLang,
                apiKey
              });
              nextHeart = {
                ...nextHeart,
                sourceLang: tr.sourceLang,
                translations: tr.translations,
                needsTranslation: false
              };
            } catch {
              // fallback to current template
            }
          }

          const renderedTranslations = resolveHeartWinTranslations(nextHeart, heartSection, winner);

          const resDispatch = await dispatchMessageToChannels(config, {
            sectionId: "heart",
            title: heartSection.title || heartSection.name,
            messageTitle: heartSection.title || heartSection.name,
            text: renderedTranslations.ar.text,
            translations: renderedTranslations,
            color: heartSection.color ?? 0xFF4D6D,
            thumbnail: heartImgs.thumbnail,
            image: heartImgs.image,
            footerText: buildSectionDiscordFooter(config, "heart", `دورة #${evaluation.heartAction.cycleIndex + 1}`)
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
            ...recordHeartDrawTransition(nextHeart, winner, winnerRecord, now),
            lastDrawCycle: evaluation.heartAction.cycleIndex,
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

          // Immediately notify dedicated Admin-selected channel when the last name finishes!
          if (nextHeart.pool.length === 0 && String(nextHeart.emptyAlertChannelId || "").trim()) {
            if (
              nextHeart.emptyAlertNeedsTranslation &&
              nextHeart.emptyAlertAutoTranslate !== false &&
              nextHeart.emptyAlertTemplate
            ) {
              try {
                const apiKey = resolveTranslationApiKey(config, "heart");
                const trAlert = await translateTitleAndText({
                  title: nextHeart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
                  text: nextHeart.emptyAlertTemplate,
                  sourceLang: nextHeart.emptyAlertSourceLang,
                  apiKey
                });
                nextHeart = {
                  ...nextHeart,
                  emptyAlertSourceLang: trAlert.sourceLang,
                  emptyAlertTranslations: trAlert.translations,
                  emptyAlertNeedsTranslation: false
                };
              } catch {
                // ignore
              }
            }
            const alertTr = resolveHeartEmptyAlertTranslations(nextHeart);
            const resAlert = await sendHeartEmptyAlertToChannel(config, {
              heart: nextHeart,
              heartSection,
              heartImgs,
              alertTranslations: alertTr
            });
            if (resAlert.ok) {
              nextHeart = { ...nextHeart, lastEmptyAlertAt: now.toISOString() };
            }
            if (!resAlert.skipped) {
              logs.push({
                type: "heart_empty_alert",
                taskName: "تنبيه نفاد قائمة قلب التحالف",
                ok: resAlert.ok,
                error: resAlert.error || null
              });
            }
          }
        }
      } else if (evaluation.heartAction.type === "empty_alert") {
        if (
          nextHeart.emptyAlertNeedsTranslation &&
          nextHeart.emptyAlertAutoTranslate !== false &&
          nextHeart.emptyAlertTemplate
        ) {
          try {
            const apiKey = resolveTranslationApiKey(config, "heart");
            const trAlert = await translateTitleAndText({
              title: nextHeart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
              text: nextHeart.emptyAlertTemplate,
              sourceLang: nextHeart.emptyAlertSourceLang,
              apiKey
            });
            nextHeart = {
              ...nextHeart,
              emptyAlertSourceLang: trAlert.sourceLang,
              emptyAlertTranslations: trAlert.translations,
              emptyAlertNeedsTranslation: false
            };
          } catch {
            // ignore
          }
        }
        const alertTranslations = resolveHeartEmptyAlertTranslations(nextHeart);
        const resAlert = await sendHeartEmptyAlertToChannel(config, {
          heart: nextHeart,
          heartSection,
          heartImgs,
          alertTranslations
        });

        nextHeart = {
          ...nextHeart,
          lastDrawCycle: evaluation.heartAction.isCycleStart
            ? evaluation.heartAction.cycleIndex
            : nextHeart.lastDrawCycle,
          emptyCycleStartedAt: nextHeart.emptyCycleStartedAt || now.toISOString(),
          lastEmptyAlertAt: resAlert.ok ? now.toISOString() : nextHeart.lastEmptyAlertAt || now.toISOString()
        };
        changed = true;

        heartResult = {
          type: "empty_alert",
          ok: resAlert.ok,
          error: resAlert.error || null
        };
        if (!resAlert.skipped) {
          logs.push({
            type: "heart_empty_alert",
            taskName: "تنبيه نفاد قائمة قلب التحالف",
            ok: resAlert.ok,
            error: resAlert.error || null
          });
        }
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
        const transitioned = recordHeartDrawTransition(
          {
            ...latestConfig.allianceHeart,
            translations: nextHeart.translations,
            needsTranslation: nextHeart.needsTranslation,
            emptyAlertTranslations: nextHeart.emptyAlertTranslations,
            emptyAlertNeedsTranslation: nextHeart.emptyAlertNeedsTranslation
          },
          heartResult.winner.name,
          heartResult.winner,
          now
        );
        mergedHeart = {
          ...transitioned,
          lastDrawCycle: nextHeart.lastDrawCycle,
          lastEmptyAlertAt: nextHeart.lastEmptyAlertAt
        };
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

    // 4. Batched 5-minute / repeating 5-hour Section Review Discord alerts
    const reviewDispatchVerdict = evaluateReviewAlertDispatch(finalConfig, now);
    if (reviewDispatchVerdict.shouldResetState) {
      finalConfig = await saveConfig({
        ...finalConfig,
        reviewDispatchState: {
          firstPendingEventAt: null,
          lastPendingEventAt: null,
          lastDiscordAlertAt: null
        }
      });
    } else if (reviewDispatchVerdict.due) {
      try {
        const resRev = await sendReviewRequiredDiscordAlert(finalConfig, {
          pendingItems: reviewDispatchVerdict.pendingItems,
          reason: reviewDispatchVerdict.reason
        });
        if (resRev?.ok) {
          const prevRevState = finalConfig.reviewDispatchState || {};
          finalConfig = await saveConfig({
            ...finalConfig,
            reviewDispatchState: {
              firstPendingEventAt: prevRevState.firstPendingEventAt || now.toISOString(),
              lastPendingEventAt: prevRevState.lastPendingEventAt || now.toISOString(),
              lastDiscordAlertAt: now.toISOString()
            }
          });
        }
        logs.push({
          type: "review_alert",
          taskName: "تنبيه مراجعة الرسائل — إدارة الأقسام",
          ok: Boolean(resRev?.ok),
          error: resRev?.error || null
        });
      } catch {
        // non-fatal
      }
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
