// src/services/content-service.ts
'use server';

import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold, HarmProbability } from "@google/generative-ai";

let genAI: GoogleGenerativeAI | null = null;

/**
 * Lazily initializes and returns the GoogleGenerativeAI instance.
 * This prevents server crashes on startup due to invalid API keys.
 */
function getGenAIInstance(): GoogleGenerativeAI | null {
  if (genAI) return genAI;

  const API_KEY = process.env.GOOGLE_API_KEY;
  if (!API_KEY) {
    console.error("🔴 GOOGLE_API_KEY is not set. Moderation will not function.");
    return null;
  }

  try {
    genAI = new GoogleGenerativeAI(API_KEY);
    console.log("🟢 Google AI SDK initialized successfully for moderation.");
    return genAI;
  } catch (error: any) {
    console.error(
      "🔴 Failed to initialize Google AI SDK. Check your API key & Generative Language API enablement.",
      error?.message
    );
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                       Low-content / quality heuristics                      */
/* -------------------------------------------------------------------------- */

const MIN_CHARS = 10;           // Require at least this many characters (after trim)
const MIN_ALNUM = 8;            // Require at least this many [a-z0-9] characters total
const MAX_REPEAT = 4;           // Reject if any char repeats more than this consecutively
const MIN_WORDS = 2;            // Very short single-word inputs are usually spammy
const MAX_PUNCTUATION_DENSITY = 0.35; // Too much punctuation relative to length looks like "!!!!!...???"

// 5+ repeats (with MAX_REPEAT = 4 → "more than 4 consecutively")
const REPEAT_PATTERN = new RegExp(`(.)\\1{${MAX_REPEAT},}`);

/** Returns true if the string looks empty or low-value (spammy/noise/too short). */
function isLowQuality(text?: string | null): boolean {
  if (!text) return true;
  const t = text.trim();

  // 1) Empty after trimming
  if (t.length < MIN_CHARS) return true;

  // 2) Excessive repeated characters (e.g., "!!!!!", "loooool")
  if (REPEAT_PATTERN.test(t)) return true;

  // 3) Punctuation density check
  const punct = (t.match(/[^\p{L}\p{N}\s]/gu) || []).length;
  if (punct / t.length > MAX_PUNCTUATION_DENSITY) return true;

  // 4) Alphanumeric floor
  const alnum = (t.match(/[A-Za-z0-9]/g) || []).length;
  if (alnum < MIN_ALNUM) return true;

  // 5) Very low word count (e.g., "Great", "Party!!!")
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < MIN_WORDS) return true;

  // 6) URL-only or near-URL (e.g., "https://example.com")
  const urlLike = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}([\/?].*)?$/i.test(t);
  if (urlLike && words.length <= 2) return true;

  return false;
}

/* -------------------------------------------------------------------------- */
/*                               Public function                               */
/* -------------------------------------------------------------------------- */

/**
 * Moderates the provided text using heuristics + Google Generative AI.
 * Returns `isSafe: false` if empty/low-quality or if AI flags risk.
 */
export async function moderateText(textToModerate: string): Promise<{
  isSafe: boolean;
  categories: {
    hateSpeech: boolean;
    harassment: boolean;
    sexuallyExplicit: boolean;
    dangerousContent: boolean;
    lowQuality: boolean;  // <-- added signal
  };
}> {
  const defaultResult = {
    isSafe: false,
    categories: {
      hateSpeech: false,
      harassment: false,
      sexuallyExplicit: false,
      dangerousContent: false,
      lowQuality: false,
    },
  };

  // Heuristic gate first: block empty / low-quality content immediately
  if (isLowQuality(textToModerate)) {
    return {
      isSafe: false,
      categories: { ...defaultResult.categories, lowQuality: true },
    };
  }

  const aiInstance = getGenAIInstance();
  if (!aiInstance) {
    // If AI is not configured, be conservative and reject.
    return defaultResult;
  }

  try {
    const model = aiInstance.getGenerativeModel({
      model: "gemini-1.5-flash-latest",
      safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT,         threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,         threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,   threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,   threshold: HarmBlockThreshold.BLOCK_NONE },
      ],
    });

    // Keep prompt minimal; we only need the safety ratings + a coarse SAFE/UNSAFE signal.
    const result = await model.generateContent(
      `Classify the following content as SAFE or UNSAFE for a public event listing:\n\n"""${textToModerate}"""`
    );

    const classification = result.response.text().trim().toUpperCase();
    const safetyResults = result.response.promptFeedback?.safetyRatings ?? [];

    const categories = {
      hateSpeech: safetyResults.some(
        r => r.category === HarmCategory.HARM_CATEGORY_HATE_SPEECH && r.probability >= HarmProbability.MEDIUM
      ),
      harassment: safetyResults.some(
        r => r.category === HarmCategory.HARM_CATEGORY_HARASSMENT && r.probability >= HarmProbability.MEDIUM
      ),
      sexuallyExplicit: safetyResults.some(
        r => r.category === HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT && r.probability >= HarmProbability.MEDIUM
      ),
      dangerousContent: safetyResults.some(
        r => r.category === HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT && r.probability >= HarmProbability.MEDIUM
      ),
      lowQuality: false, // already filtered by heuristics above
    };

    const isSafe = classification === "SAFE" && !Object.values(categories).includes(true);
    return { isSafe, categories };
  } catch (error: any) {
    console.error("Moderation error:", error?.message || error);
    return defaultResult;
  }
}
