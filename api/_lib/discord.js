import nodemailer from "nodemailer";
import { normalizeAssignedSections } from "./rbac.js";
import { formatTrilingualDiscordBody, resolveSectionTranslations } from "./translator.js";

export function getSectionSupervisorNames(config, sectionId) {
  const sid = String(sectionId || "").trim();
  if (!sid) return [];
  const sec = config?.sections?.[sid] || null;
  const users = Array.isArray(config?.users) ? config.users : [];
  const names = [];
  const seen = new Set();
  for (const u of users) {
    if (!u || u.enabled === false || u.role === "admin") continue;
    const assigned = normalizeAssignedSections(u.assignedSections);
    const isCreator = Boolean(sec?.createdBy && sec.createdBy !== "admin" && sec.createdBy === u.id);
    if (!assigned.includes(sid) && !isCreator) continue;
    const display = String(u.name || u.username || "").trim();
    if (!display || seen.has(display)) continue;
    seen.add(display);
    names.push(display);
  }
  return names;
}

export function buildSectionDiscordFooter(config, sectionId, suffix = "") {
  const supervisors = getSectionSupervisorNames(config, sectionId);
  const parts = ["valhalla", ...supervisors];
  if (suffix && String(suffix).trim()) {
    parts.push(String(suffix).trim());
  }
  return parts.join(" • ");
}

const ALLOWED_DISCORD_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "canary.discord.com",
  "ptb.discord.com"
]);

export function isValidDiscordWebhookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { valid: false, reason: "رابط الـ Webhook فارغ." };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: "صيغة رابط الـ Webhook غير صالحة." };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "يجب أن يبدأ رابط الـ Webhook بـ https://." };
  }
  if (!ALLOWED_DISCORD_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { valid: false, reason: "يُسمح فقط بروابط Discord Webhooks الرسمية." };
  }
  if (!parsed.pathname.startsWith("/api/webhooks/")) {
    return { valid: false, reason: "مسار رابط الـ Webhook غير صحيح (يجب أن يبدأ بـ /api/webhooks/)." };
  }
  return { valid: true, url: parsed.toString() };
}

function parseDataImageUri(dataUri) {
  if (typeof dataUri !== "string" || !dataUri.startsWith("data:image/")) return null;
  const match = dataUri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const mime = match[1];
  const ext = mime.split("/")[1]?.replace("+xml", "") || "png";
  const buffer = Buffer.from(match[2], "base64");
  return { mime, ext, buffer };
}

function isHttpUrl(val) {
  if (typeof val !== "string" || !val.trim()) return false;
  try {
    const u = new URL(val.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function resolveEffectiveCardImages(item, section) {
  const thumbnail =
    (item?.thumbnail && String(item.thumbnail).trim()) ||
    (item?.defaultThumbnail && String(item.defaultThumbnail).trim()) ||
    (section?.thumbnail && String(section.thumbnail).trim()) ||
    (section?.defaultThumbnail && String(section.defaultThumbnail).trim()) ||
    "";

  const image =
    (item?.image && String(item.image).trim()) ||
    (item?.defaultImage && String(item.defaultImage).trim()) ||
    (section?.image && String(section.image).trim()) ||
    (section?.defaultImage && String(section.defaultImage).trim()) ||
    "";

  return { thumbnail, image };
}

export function resolveChannelsForSection(config, sectionId, taskId = "") {
  if (!sectionId) return [];
  const channels = Array.isArray(config?.channels) ? config.channels : [];
  return channels.filter((ch) => {
    if (!ch || !ch.enabled) return false;
    if (ch.sectionId !== sectionId) return false;
    if (ch.taskId && taskId && ch.taskId !== taskId) return false;
    if (ch.taskId && !taskId) return false;
    return true;
  });
}

export async function sendDiscordEmbed({
  webhookUrl,
  title,
  description,
  color = 0x5865F2,
  thumbnail = "",
  image = "",
  footerText = ""
}) {
  const check = isValidDiscordWebhookUrl(webhookUrl);
  if (!check.valid) {
    return { ok: false, status: 400, error: check.reason };
  }

  const embed = {
    title: title ? String(title).slice(0, 256) : undefined,
    description: description ? String(description).slice(0, 4096) : undefined,
    color: Number.isFinite(Number(color)) ? Number(color) : 0x5865F2,
    timestamp: new Date().toISOString()
  };

  if (footerText) {
    embed.footer = { text: String(footerText).slice(0, 2048) };
  }

  const attachments = [];

  if (thumbnail && typeof thumbnail === "string") {
    const dataImg = parseDataImageUri(thumbnail.trim());
    if (dataImg) {
      const filename = `thumbnail.${dataImg.ext}`;
      attachments.push({ filename, ...dataImg });
      embed.thumbnail = { url: `attachment://${filename}` };
    } else if (isHttpUrl(thumbnail)) {
      embed.thumbnail = { url: thumbnail.trim() };
    }
  }

  if (image && typeof image === "string") {
    const dataImg = parseDataImageUri(image.trim());
    if (dataImg) {
      const filename = `image.${dataImg.ext}`;
      attachments.push({ filename, ...dataImg });
      embed.image = { url: `attachment://${filename}` };
    } else if (isHttpUrl(image)) {
      embed.image = { url: image.trim() };
    }
  }

  const payload = { embeds: [embed] };

  try {
    let response;
    if (attachments.length > 0) {
      const form = new FormData();
      form.append("payload_json", JSON.stringify(payload));
      attachments.forEach((att, idx) => {
        const blob = new Blob([att.buffer], { type: att.mime });
        form.append(`files[${idx}]`, blob, att.filename);
      });
      response = await fetch(check.url, {
        method: "POST",
        body: form
      });
    } else {
      response = await fetch(check.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    }

    if (!response.ok) {
      const rawText = await response.text().catch(() => "");
      let detail = rawText;
      try {
        const parsed = JSON.parse(rawText);
        if (parsed?.message) detail = parsed.message;
      } catch {
        // keep raw text
      }
      return {
        ok: false,
        status: response.status,
        error: `فشل الإرسال إلى Discord (${response.status}): ${detail || response.statusText}`
      };
    }

    return { ok: true, status: response.status };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `تعذر الاتصال بخادم Discord: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function dispatchMessageToChannels(
  config,
  {
    sectionId,
    taskId = "",
    title,
    messageTitle,
    text,
    translations,
    color,
    thumbnail = "",
    image = "",
    defaultThumbnail = "",
    defaultImage = "",
    footerText = ""
  }
) {
  const section = config?.sections?.[sectionId] || {};
  const channels = resolveChannelsForSection(config, sectionId, taskId);

  if (channels.length === 0) {
    return {
      ok: false,
      results: [],
      error: `لا توجد قناة مفعّلة في قسم ديسكورد مرتبطة بالحدث (${section.name || sectionId}).`
    };
  }

  const effectiveTitle = title ?? section.title ?? section.name ?? "تنبيه التحالف";
  const effectiveColor = color ?? section.color ?? 0x5865F2;
  const resolvedImages = resolveEffectiveCardImages(
    { thumbnail, image, defaultThumbnail, defaultImage },
    section
  );
  const sectionTranslations = resolveSectionTranslations(section);

  const formattedBody = formatTrilingualDiscordBody({
    title: messageTitle || title || section.title || section.name,
    text,
    translations,
    sectionTranslations
  });

  const resolvedFooterText = footerText || buildSectionDiscordFooter(config, sectionId);
  const results = [];
  for (const ch of channels) {
    const res = await sendDiscordEmbed({
      webhookUrl: ch.webhook,
      title: effectiveTitle,
      description: formattedBody,
      color: effectiveColor,
      thumbnail: resolvedImages.thumbnail,
      image: resolvedImages.image,
      footerText: resolvedFooterText
    });
    results.push({
      channelId: ch.id,
      channelName: ch.name,
      ...res
    });
  }

  const anySuccess = results.some((r) => r.ok);
  const errors = results.filter((r) => !r.ok).map((r) => `${r.channelName}: ${r.error}`);

  return {
    ok: anySuccess && errors.length === 0,
    partialOk: anySuccess,
    results,
    error: errors.length > 0 ? errors.join(" | ") : undefined
  };
}

export async function sendHeartEmptyAlertToChannel(
  config,
  {
    heart,
    heartSection,
    heartImgs,
    alertTranslations
  }
) {
  const alertChannelId = String(heart?.emptyAlertChannelId || "").trim();
  const targetChannel = alertChannelId
    ? (config?.channels || []).find((ch) => ch && ch.id === alertChannelId && ch.enabled)
    : null;

  if (!targetChannel) {
    return {
      ok: false,
      skipped: true,
      error: "لم يتم اختيار قناة مفعّلة لتنبيه نفاد أسماء قلب التحالف (لن يتم الإرسال لباقي قنوات القسم)."
    };
  }

  const res = await sendDiscordEmbed({
    webhookUrl: targetChannel.webhook,
    title: heartSection?.title || heartSection?.name || "❤️ قلب التحالف",
    description: formatTrilingualDiscordBody({
      title: alertTranslations?.ar?.title,
      text: alertTranslations?.ar?.text,
      translations: alertTranslations
    }),
    color: heartSection?.color ?? 0xFF4D6D,
    thumbnail: heartImgs?.thumbnail || "",
    image: heartImgs?.image || "",
    footerText: buildSectionDiscordFooter(config, "heart")
  });

  return {
    ...res,
    channelId: targetChannel.id,
    channelName: targetChannel.name
  };
}

export async function sendReviewRequiredDiscordAlert(
  config,
  { alertItem = null, pendingItems = null, section = null, reason = "initial_batch" } = {}
) {
  const alertChannelId = String(config?.reviewAlertChannelId || "").trim();
  const targetChannel = alertChannelId
    ? (config?.channels || []).find((ch) => ch && ch.id === alertChannelId && ch.enabled)
    : null;

  if (!targetChannel) {
    return { ok: false, skipped: true };
  }

  const items =
    Array.isArray(pendingItems) && pendingItems.length > 0
      ? pendingItems
      : alertItem
      ? [alertItem]
      : [];

  const isReminder = reason === "reminder_5h";
  const listLines = items.slice(0, 10).map((it) => {
    const secLabel =
      config?.sections?.[it.sectionId]?.name ||
      section?.name ||
      it.sectionName ||
      it.sectionId ||
      "—";
    const taskLabel = it.taskName || "—";
    const ed = it.editedByName || "مشرف";
    return `• **${secLabel}** — ${taskLabel} (${ed})`;
  });
  const extraCount = items.length > 10 ? `\n• ... (+${items.length - 10})` : "";
  const itemsBlock = listLines.length > 0 ? `\n\n${listLines.join("\n")}${extraCount}` : "";

  const arNotice =
    "عزيزي مشرف إدارة الأقسام، توجد رسالة قام بتعديلها أو إضافتها، الرجاء التوجه إلى الموقع ومراجعة الرسالة.";
  const enNotice =
    "Dear Sections Management Supervisor, a message has been edited or added. Please open the dashboard and review it.";
  const ruNotice =
    "Уважаемый руководитель управления разделами, сообщение было изменено или добавлено. Пожалуйста, перейдите на сайт и проверьте его.";

  const title = isReminder
    ? `⏰ تذكير مراجعة الرسائل (${items.length}) — إدارة الأقسام`
    : `🔴 رسالة بانتظار المراجعة (${items.length || 1}) — إدارة الأقسام`;

  const description =
    `🇸🇦 **العربية**\n${arNotice}${itemsBlock}\n\n` +
    `🇬🇧 **English**\n${enNotice} (${items.length || 1})\n\n` +
    `🇷🇺 **Русский**\n${ruNotice} (${items.length || 1})`;

  return sendDiscordEmbed({
    webhookUrl: targetChannel.webhook,
    title,
    description,
    color: 0xEF4444,
    footerText: "valhalla"
  });
}

function escapeHtml(val) {
  return String(val || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendPasswordResetEmail({ toEmail, toName, username, code }) {
  const emailUser = String(process.env.EMAIL_USER || "").trim();
  const emailPass = String(process.env.EMAIL_PASS || "").trim();

  if (!emailUser || !emailPass) {
    return {
      ok: false,
      error:
        "خدمة إرسال البريد الإلكتروني غير مفعّلة بعد (يتطلب إضافة متغيري EMAIL_USER و EMAIL_PASS في Vercel). يمكن للـ Admin إعادة تعيين كلمة المرور مباشرة من لوحة التحكم."
    };
  }

  const safeName = escapeHtml(toName || username);
  const safeUsername = escapeHtml(username);
  const safeCode = escapeHtml(code);

  const html = `
    <div dir="rtl" style="font-family: Arial, sans-serif; padding: 20px; background: #0B0F17; color: #F1F5F9; border-radius: 12px;">
      <h2 style="color: #818CF8;">استعادة بيانات الدخول — إدارة تنبيهات Valhalla</h2>
      <p>مرحباً ${safeName}،</p>
      <p>اسم المستخدم الخاص بك: <strong>${safeUsername}</strong></p>
      <p>رمز التحقق لإعادة تعيين كلمة المرور (صالح لمدة 15 دقيقة):</p>
      <div style="font-size: 24px; font-weight: bold; letter-spacing: 4px; background: #121826; padding: 12px 20px; display: inline-block; border-radius: 8px; color: #34D399;">
        ${safeCode}
      </div>
    </div>
  `;

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: emailUser,
        pass: emailPass
      }
    });

    await transporter.sendMail({
      from: `"إدارة تنبيهات Valhalla" <${emailUser}>`,
      to: toEmail,
      subject: "رمز استعادة كلمة المرور — إدارة تنبيهات Valhalla",
      html
    });

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: `تعذر إرسال البريد عبر Gmail SMTP: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}
