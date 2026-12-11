import { hashPassword, isRequestAuthorized, signSessionToken, verifyPassword } from "./_lib/auth.js";
import { DEFAULT_CONFIG } from "./_lib/defaultConfig.js";
import { dispatchMessageToChannels, isValidDiscordWebhookUrl, sendDiscordEmbed } from "./_lib/discord.js";
import { drawRandomHeartWinner } from "./_lib/scheduler.js";
import { getStorageMode, loadConfig, mergeWithDefaults, sanitizeConfigForClient, saveConfig } from "./_lib/storage.js";

function sendJson(res, status, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(status).json(payload);
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  try {
    const config = await loadConfig();
    const storageMode = getStorageMode();

    if (req.method === "GET") {
      const auth = isRequestAuthorized(req, config);
      if (!auth) {
        return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول للوصول إلى لوحة التحكم." });
      }
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(config)
      });
    }

    if (req.method !== "POST" && req.method !== "PUT") {
      return sendJson(res, 405, { ok: false, error: "طريقة الطلب غير مدعومة." });
    }

    const body = await readBody(req);
    const action = body?.action || "save_config";

    if (action === "login") {
      const username = String(body?.username || "").trim();
      const password = String(body?.password || "");
      const expectedUser = String(config.auth?.username || "admin");

      if (!username || !password) {
        return sendJson(res, 400, { ok: false, error: "أدخل اسم المستخدم وكلمة المرور." });
      }
      if (username !== expectedUser || !verifyPassword(password, config.auth)) {
        return sendJson(res, 401, { ok: false, error: "اسم المستخدم أو كلمة المرور غير صحيحة." });
      }

      const token = signSessionToken(expectedUser);
      return sendJson(res, 200, {
        ok: true,
        token,
        storageMode,
        config: sanitizeConfigForClient(config)
      });
    }

    const auth = isRequestAuthorized(req, config);
    if (!auth) {
      return sendJson(res, 401, { ok: false, error: "انتهت الجلسة أو غير مصرح بها. يرجى تسجيل الدخول مجدداً." });
    }

    if (action === "update_credentials") {
      const currentPassword = String(body?.currentPassword || "");
      const newUsername = String(body?.newUsername || "").trim();
      const newPassword = String(body?.newPassword || "");

      if (!verifyPassword(currentPassword, config.auth)) {
        return sendJson(res, 403, { ok: false, error: "كلمة المرور الحالية غير صحيحة." });
      }
      if (!newUsername || newUsername.length < 2) {
        return sendJson(res, 400, { ok: false, error: "اسم المستخدم الجديد يجب أن يكون حرفين على الأقل." });
      }
      if (!newPassword || newPassword.length < 3) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل." });
      }

      const updated = {
        ...config,
        auth: {
          username: newUsername,
          passwordHash: hashPassword(newPassword)
        }
      };
      const saved = await saveConfig(updated);
      const token = signSessionToken(newUsername);
      return sendJson(res, 200, {
        ok: true,
        token,
        storageMode,
        config: sanitizeConfigForClient(saved)
      });
    }

    if (action === "save_config") {
      const incoming = body?.config;
      if (!incoming || typeof incoming !== "object") {
        return sendJson(res, 400, { ok: false, error: "بيانات الإعدادات غير صالحة." });
      }

      // Validate channel webhook URLs before saving
      if (Array.isArray(incoming.channels)) {
        for (const ch of incoming.channels) {
          if (ch?.webhook && String(ch.webhook).trim()) {
            const check = isValidDiscordWebhookUrl(String(ch.webhook).trim());
            if (!check.valid) {
              return sendJson(res, 400, {
                ok: false,
                error: `خطأ في قناة "${ch.name || ch.id}": ${check.reason}`
              });
            }
          }
        }
      }

      const nextConfig = mergeWithDefaults({
        ...config,
        ...incoming,
        auth: config.auth,
        sentLog: config.sentLog
      });

      const saved = await saveConfig(nextConfig);
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved)
      });
    }

    if (action === "reset_defaults") {
      const resetConfig = mergeWithDefaults({
        ...DEFAULT_CONFIG,
        auth: config.auth
      });
      const saved = await saveConfig(resetConfig);
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved)
      });
    }

    if (action === "test_send") {
      const { sectionId, taskId, title, text, color, thumbnail, image, webhookUrl, footerText } = body || {};
      if (webhookUrl) {
        const resDiscord = await sendDiscordEmbed({
          webhookUrl,
          title: title || "اختبار اتصال Discord",
          description: text || "تم إرسال هذه الرسالة التجريبية بنجاح من لوحة تحكم التحالف.",
          color: color ?? 0x5865F2,
          thumbnail: thumbnail || "",
          image: image || "",
          footerText: footerText || "اختبار قناة Discord"
        });
        return sendJson(res, resDiscord.ok ? 200 : 400, {
          ok: resDiscord.ok,
          error: resDiscord.error,
          results: [resDiscord]
        });
      }

      if (!sectionId || !text) {
        return sendJson(res, 400, { ok: false, error: "يرجى تحديد القسم ونص الرسالة للاختبار." });
      }

      const dispatchRes = await dispatchMessageToChannels(config, {
        sectionId,
        taskId: taskId || "",
        title,
        text,
        color,
        thumbnail,
        image,
        footerText
      });

      return sendJson(res, dispatchRes.ok ? 200 : 400, {
        ok: dispatchRes.ok,
        error: dispatchRes.error,
        results: dispatchRes.results
      });
    }

    if (action === "draw_heart") {
      const sendToDiscord = Boolean(body?.sendToDiscord);
      const heart = config.allianceHeart || {};
      const pool = Array.isArray(heart.pool) ? heart.pool : [];
      if (pool.length === 0) {
        return sendJson(res, 400, { ok: false, error: "قائمة أسماء قرعة قلب التحالف فارغة حالياً." });
      }

      const { winner, remainingPool } = drawRandomHeartWinner(pool);
      const template = heart.winTemplate || DEFAULT_CONFIG.allianceHeart.winTemplate;
      const renderedText = template.replace(/\{name\}/g, winner);
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;

      let sentToDiscordOk = false;
      let discordError = null;

      if (sendToDiscord) {
        const dispatchRes = await dispatchMessageToChannels(config, {
          sectionId: "heart",
          title: heartSection.title || heartSection.name,
          text: renderedText,
          color: heartSection.color ?? 0xFF4D6D,
          thumbnail: heart.thumbnail || heartSection.thumbnail || "",
          image: heart.image || heartSection.image || "",
          footerText: "قرعة قلب التحالف (سحب يدوي)"
        });
        sentToDiscordOk = dispatchRes.ok;
        if (!dispatchRes.ok) {
          discordError = dispatchRes.error || "فشل إرسال نتيجة القرعة إلى Discord.";
        }
      }

      const winnerRecord = {
        id: `hw_${Date.now()}`,
        name: winner,
        drawnAt: new Date().toISOString(),
        cycleIndex: null,
        manual: true,
        sentToDiscord: sentToDiscordOk
      };

      const nextConfig = {
        ...config,
        allianceHeart: {
          ...heart,
          pool: remainingPool,
          winners: [winnerRecord, ...(Array.isArray(heart.winners) ? heart.winners : [])].slice(0, 100),
          emptyCycleStartedAt: remainingPool.length === 0 ? new Date().toISOString() : null
        }
      };

      const saved = await saveConfig(nextConfig);
      return sendJson(res, 200, {
        ok: true,
        winner: winnerRecord,
        sentToDiscord: sentToDiscordOk,
        discordError,
        storageMode,
        config: sanitizeConfigForClient(saved)
      });
    }

    return sendJson(res, 400, { ok: false, error: `إجراء غير معروف: ${action}` });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: `خطأ في الخادم: ${err instanceof Error ? err.message : String(err)}`
    });
  }
}
