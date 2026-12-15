import { GoogleGenAI, Type } from "@google/genai";

const aiClients = new Map();

function getGeminiClient(customApiKey = "") {
  const apiKey = String(customApiKey || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  if (!aiClients.has(apiKey)) {
    aiClients.set(
      apiKey,
      new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      })
    );
  }
  return aiClients.get(apiKey);
}

export function detectLanguage(text) {
  const sample = String(text || "");
  if (/[\u0600-\u06FF]/.test(sample)) return "ar";
  if (/[\u0400-\u04FF]/.test(sample)) return "ru";
  return "en";
}

async function translateViaGoogleGtx(text, sourceLang, targetLang) {
  if (!text || !text.trim()) return "";
  if (sourceLang === targetLang) return text.trim();
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}` +
    `&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(2500)
      : undefined
  });
  if (!res.ok) {
    throw new Error(`Translation service error (${res.status})`);
  }
  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error("Unexpected translation response format");
  }
  return data[0]
    .map((chunk) => (Array.isArray(chunk) ? chunk[0] : ""))
    .join("")
    .trim();
}

async function translateViaMyMemory(text, sourceLang, targetLang) {
  if (!text || !text.trim()) return "";
  if (sourceLang === targetLang) return text.trim();
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}` +
    `&langpair=${encodeURIComponent(`${sourceLang}|${targetLang}`)}`;
  const res = await fetch(url, {
    method: "GET",
    signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(2500)
      : undefined
  });
  if (!res.ok) {
    throw new Error(`Fallback translation error (${res.status})`);
  }
  const data = await res.json();
  const translated = String(data?.responseData?.translatedText || "").trim();
  if (!translated) {
    throw new Error("Empty fallback translation");
  }
  return translated;
}

async function translateSingleFree(text, sourceLang, targetLang) {
  try {
    return await translateViaGoogleGtx(text, sourceLang, targetLang);
  } catch {
    return await translateViaMyMemory(text, sourceLang, targetLang);
  }
}

export async function translateTitleAndText({ title, text, sourceLang, apiKey }) {
  const cleanTitle = String(title || "").trim();
  const cleanText = String(text || "").trim();
  const detected = sourceLang || detectLanguage(`${cleanTitle}\n${cleanText}`);

  if (!cleanTitle && !cleanText) {
    return {
      sourceLang: detected,
      translations: {
        ar: { title: "", text: "" },
        en: { title: "", text: "" },
        ru: { title: "", text: "" }
      }
    };
  }

  const ai = getGeminiClient(apiKey);
  if (ai) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents:
            `Translate the following game alliance alert title and message body into Arabic (ar), English (en), and Russian (ru).\n` +
            `Rules:\n` +
            `1. Keep the source language (${detected}) accurate and natural, and preserve emojis, formatting, line breaks, and placeholders like {name}.\n` +
            `2. Do NOT add labels stating whether the mission is individual/solo or group/team.\n` +
            `3. Return strict JSON with keys ar, en, ru, each having "title" and "text".\n\n` +
            `Source Title:\n${cleanTitle}\n\nSource Body:\n${cleanText}`,
          config: {
            systemInstruction:
              "You are a precise multilingual localization engine for an international mobile strategy alliance (Arabic, English, Russian). Preserve line breaks and emojis.",
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                ar: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    text: { type: Type.STRING }
                  },
                  required: ["title", "text"]
                },
                en: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    text: { type: Type.STRING }
                  },
                  required: ["title", "text"]
                },
                ru: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    text: { type: Type.STRING }
                  },
                  required: ["title", "text"]
                }
              },
              required: ["ar", "en", "ru"]
            }
          }
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Gemini translation timeout")), 3500)
        )
      ]);

      const parsed = JSON.parse((response.text ?? "{}").trim());
      if (parsed?.ar && parsed?.en && parsed?.ru) {
        return {
          sourceLang: detected,
          translations: {
            ar: {
              title: detected === "ar" ? cleanTitle : String(parsed.ar.title || cleanTitle).trim(),
              text: detected === "ar" ? cleanText : String(parsed.ar.text || cleanText).trim()
            },
            en: {
              title: detected === "en" ? cleanTitle : String(parsed.en.title || cleanTitle).trim(),
              text: detected === "en" ? cleanText : String(parsed.en.text || cleanText).trim()
            },
            ru: {
              title: detected === "ru" ? cleanTitle : String(parsed.ru.title || cleanTitle).trim(),
              text: detected === "ru" ? cleanText : String(parsed.ru.text || cleanText).trim()
            }
          }
        };
      }
    } catch {
      // Fall through to free translation fallback below
    }
  }

  // Fallback via Google Translate GTX / MyMemory when Gemini key is unavailable or timed out
  const langs = ["ar", "en", "ru"];
  const result = {
    ar: { title: cleanTitle, text: cleanText },
    en: { title: cleanTitle, text: cleanText },
    ru: { title: cleanTitle, text: cleanText }
  };

  for (const lang of langs) {
    if (lang === detected) continue;
    const [tTitle, tText] = await Promise.all([
      cleanTitle ? translateSingleFree(cleanTitle, detected, lang) : Promise.resolve(""),
      cleanText ? translateSingleFree(cleanText, detected, lang) : Promise.resolve("")
    ]);
    result[lang] = {
      title: tTitle || cleanTitle,
      text: tText || cleanText
    };
  }

  return {
    sourceLang: detected,
    translations: result
  };
}

export function resolveSectionTranslations(section) {
  if (!section) return null;
  const fallbackTitle = String(section.title || section.name || "").trim();
  const fallbackName = String(section.name || section.title || "").trim();
  const tr = section.translations || {};
  return {
    ar: {
      title: String(tr.ar?.title || tr.ar?.text || fallbackTitle).trim(),
      text: String(tr.ar?.text || tr.ar?.title || fallbackName).trim()
    },
    en: {
      title: String(tr.en?.title || tr.en?.text || fallbackTitle).trim(),
      text: String(tr.en?.text || tr.en?.title || fallbackName).trim()
    },
    ru: {
      title: String(tr.ru?.title || tr.ru?.text || fallbackTitle).trim(),
      text: String(tr.ru?.text || tr.ru?.title || fallbackName).trim()
    }
  };
}

function formatSingleLangDiscordBlock(langTitle, langText, secTitle = "") {
  const cleanSec = String(secTitle || "").trim();
  const cleanTitle = String(langTitle || "").trim();
  const cleanText = String(langText || "").trim();
  const includeSec =
    Boolean(cleanSec) && cleanSec.toLowerCase() !== cleanTitle.toLowerCase();
  const header = includeSec && cleanTitle ? `${cleanSec}\n${cleanTitle}` : cleanTitle || cleanSec;
  return header ? `${header}\n\n${cleanText}` : cleanText;
}

export function formatTrilingualDiscordBody({
  title,
  text,
  translations,
  sectionTranslations = null
}) {
  const arTitle = String(translations?.ar?.title || title || "").trim();
  const arText = String(translations?.ar?.text || text || "").trim();
  const enTitle = String(translations?.en?.title || arTitle).trim();
  const enText = String(translations?.en?.text || arText).trim();
  const ruTitle = String(translations?.ru?.title || arTitle).trim();
  const ruText = String(translations?.ru?.text || arText).trim();

  const arSec = sectionTranslations
    ? String(sectionTranslations?.ar?.title || sectionTranslations?.ar?.text || "").trim()
    : "";
  const enSec = sectionTranslations
    ? String(sectionTranslations?.en?.title || sectionTranslations?.en?.text || "").trim()
    : "";
  const ruSec = sectionTranslations
    ? String(sectionTranslations?.ru?.title || sectionTranslations?.ru?.text || "").trim()
    : "";

  const arBlock = formatSingleLangDiscordBlock(arTitle, arText, arSec);
  const enBlock = formatSingleLangDiscordBlock(enTitle, enText, enSec);
  const ruBlock = formatSingleLangDiscordBlock(ruTitle, ruText, ruSec);

  return `${arBlock}\n\n\n------\n\n${enBlock}\n\n------\n\n${ruBlock}`;
}

function hasArabicChars(str) {
  return /[\u0600-\u06FF]/.test(String(str || ""));
}

function hasCyrillicChars(str) {
  return /[\u0400-\u04FF]/.test(String(str || ""));
}

function hasLatinChars(str) {
  return /[A-Za-z]/.test(String(str || ""));
}

export function hasCompleteTranslations(msg) {
  const tr = msg?.translations;
  if (!tr) return false;

  const arTitle = String(tr.ar?.title || "").trim();
  const arText = String(tr.ar?.text || "").trim();
  const enTitle = String(tr.en?.title || "").trim();
  const enText = String(tr.en?.text || "").trim();
  const ruTitle = String(tr.ru?.title || "").trim();
  const ruText = String(tr.ru?.text || "").trim();

  if (!arTitle || !arText || !enTitle || !enText || !ruTitle || !ruText) {
    return false;
  }

  // Reject cases where Arabic source text/title was copied verbatim into English or Russian
  if (hasArabicChars(arText) && (hasArabicChars(enText) || hasArabicChars(ruText))) {
    return false;
  }
  if (hasArabicChars(arTitle) && (hasArabicChars(enTitle) || hasArabicChars(ruTitle))) {
    return false;
  }

  // Reject cases where English/Russian source text was copied verbatim into other languages
  if (hasLatinChars(enText) && enText.length > 6 && (enText === arText || enText === ruText)) {
    return false;
  }
  if (hasCyrillicChars(ruText) && ruText.length > 6 && (ruText === arText || ruText === enText)) {
    return false;
  }

  return true;
}
