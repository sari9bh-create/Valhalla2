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

export function resolveChannelsForSection(config, sectionId, taskId = "") {
  const channels = Array.isArray(config?.channels) ? config.channels : [];
  const matching = channels.filter((ch) => {
    if (!ch || !ch.enabled) return false;
    if (ch.sectionId !== sectionId) return false;
    if (ch.taskId && taskId && ch.taskId !== taskId) return false;
    if (ch.taskId && !taskId) return false;
    return true;
  });
  return matching;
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

export async function dispatchMessageToChannels(config, { sectionId, taskId = "", title, text, color, thumbnail = "", image = "", footerText = "" }) {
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
  const effectiveThumb = thumbnail || section.thumbnail || "";
  const effectiveImage = image || section.image || "";

  const results = [];
  for (const ch of channels) {
    const res = await sendDiscordEmbed({
      webhookUrl: ch.webhook,
      title: effectiveTitle,
      description: text,
      color: effectiveColor,
      thumbnail: effectiveThumb,
      image: effectiveImage,
      footerText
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
