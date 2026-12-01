import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import Groq, { toFile } from "groq-sdk";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const ALLOWED_TEXT_MODELS = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
] as const;

type GroqTextModelId = (typeof ALLOWED_TEXT_MODELS)[number];

const DEFAULT_TEXT_MODEL: GroqTextModelId = ALLOWED_TEXT_MODELS.includes(
  process.env.GROQ_MODEL as GroqTextModelId
)
  ? (process.env.GROQ_MODEL as GroqTextModelId)
  : "openai/gpt-oss-120b";

const VISION_MODEL = "qwen/qwen3.8-27b";
const STT_PRIMARY_MODEL = "whisper-large-v3-turbo";
const STT_FALLBACK_MODEL = "whisper-large-v3";
const TTS_MODEL = "canopylabs/orpheus-v1-english";
const GEMINI_TTS_MODELS = [
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-2.5-flash-preview-tts",
] as const;
const ORPHEUS_VOICES = ["troy", "autumn", "diana", "hannah", "austin", "daniel"] as const;
const GEMINI_VOICES = [
  "Charon",
  "Kore",
  "Aoede",
  "Leda",
  "Puck",
  "Orus",
  "Fenrir",
  "Zephyr",
] as const;

const GEMINI_VOICE_MAP: Record<string, string> = {
  troy: "Charon",
  autumn: "Kore",
  diana: "Aoede",
  hannah: "Leda",
  austin: "Puck",
  daniel: "Orus",
};

function resolveGeminiVoice(voice: unknown): string {
  const raw = String(voice || "").trim();
  const direct = GEMINI_VOICES.find((v) => v.toLowerCase() === raw.toLowerCase());
  if (direct) return direct;
  return GEMINI_VOICE_MAP[raw.toLowerCase()] || "Charon";
}

const AGITATION_LEVELS = ["Low (Factual)", "Moderate", "High (Emotional)"] as const;
const BENEFIT_CLARITIES = ["Implied", "Explicit", "Massive Return"] as const;

const NO_FABRICATED_STATS_RULE = `CRITICAL ACCURACY RULE: Never invent, guess, or fabricate statistics, dollar figures, percentages, timelines, or study citations that the user did not explicitly provide. Whenever a specific number, cost, metric, or proof point would make a line stronger, write a clear bracketed placeholder like [insert annual cost], [insert % improvement], or [insert timeframe] instead of making up a number.`;

function normalizeAgitationLevel(raw: unknown): (typeof AGITATION_LEVELS)[number] {
  const s = String(raw || "").toLowerCase();
  if (s.includes("low") || s.includes("factual")) return "Low (Factual)";
  if (s.includes("high") || s.includes("emotion") || s.includes("urgent")) return "High (Emotional)";
  return "Moderate";
}

function normalizeBenefitClarity(raw: unknown): (typeof BENEFIT_CLARITIES)[number] {
  const s = String(raw || "").toLowerCase();
  if (s.includes("impl") || s.includes("subtl")) return "Implied";
  if (s.includes("mass") || s.includes("bold") || s.includes("big") || s.includes("return")) return "Massive Return";
  return "Explicit";
}

function isAiConfigured(): boolean {
  const key = process.env.GROQ_API_KEY?.trim();
  return Boolean(key && key !== "MY_GROQ_API_KEY");
}

function getGroqClient(): Groq | null {
  if (!isAiConfigured()) return null;
  return new Groq({ apiKey: process.env.GROQ_API_KEY!.trim() });
}

function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== "MY_GEMINI_API_KEY");
}

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!.trim() });
}

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function normalizeCueSpacing(text: string): string {
  return text
    .replace(/([^\s(\["'])(\[(?:PAUSE|EMPHASIS|SLOW DOWN|BREATHE|SMILE)\])/gi, "$1 $2")
    .replace(/(\[(?:PAUSE|EMPHASIS|SLOW DOWN|BREATHE|SMILE)\])([^\s.,!?;:)\]"'\n])/gi, "$1 $2");
}

function extractJson<T>(rawText: string): T {
  const cleaned = stripThinkTags(rawText)
    .replace(/```json/gi, "")
    .replace(/```/gi, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBracket = cleaned.indexOf("[");
    const firstBrace = cleaned.indexOf("{");
    let start = -1;
    let end = -1;

    if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
      start = firstBracket;
      end = cleaned.lastIndexOf("]");
    } else if (firstBrace !== -1) {
      start = firstBrace;
      end = cleaned.lastIndexOf("}");
    }

    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }

    throw new Error("Could not extract valid JSON from AI response");
  }
}

function resolveModel(requested?: string): GroqTextModelId {
  if (requested && ALLOWED_TEXT_MODELS.includes(requested as GroqTextModelId)) {
    return requested as GroqTextModelId;
  }
  return DEFAULT_TEXT_MODEL;
}

async function runChatCompletion(params: {
  groq: Groq;
  model?: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: any }>;
  temperature?: number;
  max_tokens?: number;
}): Promise<{ content: string; modelUsed: string }> {
  const primary = resolveModel(params.model);
  const chain: GroqTextModelId[] = [
    primary,
    ...ALLOWED_TEXT_MODELS.filter((m) => m !== primary),
  ];

  let lastError: any = null;
  for (const candidate of chain) {
    try {
      const response = await params.groq.chat.completions.create({
        model: candidate,
        messages: params.messages,
        temperature: params.temperature ?? 0.7,
        max_tokens: params.max_tokens ?? 4096,
      });
      const content = response.choices[0]?.message?.content || "";
      return { content, modelUsed: candidate };
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || 0);
      const isRetryable = status === 429 || status === 404 || status === 503 || status === 502;
      if (!isRetryable) throw err;
      console.warn(`Model ${candidate} returned ${status}, trying fallback...`);
    }
  }
  throw lastError || new Error("All Groq text models failed");
}

function handleAiError(res: express.Response, error: any, fallbackMessage: string) {
  console.error(fallbackMessage, error);
  const status = typeof error?.status === "number" ? error.status : 500;
  const message = error?.error?.message || error?.message || fallbackMessage;
  return res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
}

// ---------- Orpheus TTS Chunking, Live-Header Rate Pacer, LRU Cache & Lossless WAV Concatenation ----------

const ORPHEUS_MAX_RPM = Math.max(1, Number(process.env.GROQ_TTS_RPM) || 8);
const ORPHEUS_MAX_TPM = Math.max(100, Number(process.env.GROQ_TTS_TPM) || 1050);
const ORPHEUS_WINDOW_MS = 61_000;
const ORPHEUS_MAX_WAIT_MS = 22_000;
const ORPHEUS_CACHE_MAX = 250;

const orpheusCache = new Map<string, Buffer>();
const orpheusWindow: Array<{ ts: number; tokens: number }> = [];
let orpheusQueue: Promise<unknown> = Promise.resolve();

let liveRemainingTokens: number | null = null;
let liveRemainingRequests: number | null = null;
let liveResetAtMs = 0;

class OrpheusCooldownError extends Error {
  status = 429;
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    const mins = Math.floor(retryAfterSec / 60);
    const secs = retryAfterSec % 60;
    const waitLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    super(
      `Groq Orpheus quota reached (ready again in ~${waitLabel}). Use Browser Draft Voice meanwhile, or upgrade your Groq plan for 50,000 TPM.`
    );
    this.retryAfterSec = retryAfterSec;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function estimateOrpheusTokens(text: string): number {
  // Orpheus conditioning overhead + text averages ~140-165 tokens per 195-char chunk
  return Math.ceil(text.length * 0.72) + 25;
}

function parseGroqDurationMs(raw: string | null): number {
  if (!raw) return 0;
  const s = raw.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);

  let totalMs = 0;
  const minMatch = s.match(/(\d+(?:\.\d+)?)m(?!s)/);
  const secMatch = s.match(/(\d+(?:\.\d+)?)s/);
  const msMatch = s.match(/(\d+(?:\.\d+)?)ms/);
  if (minMatch) totalMs += Number(minMatch[1]) * 60_000;
  if (secMatch) totalMs += Number(secMatch[1]) * 1000;
  if (msMatch) totalMs += Number(msMatch[1]);
  return Math.round(totalMs);
}

function formatReadableWait(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function updateLiveRateHeaders(headers: Headers | undefined) {
  if (!headers) return;
  const remTok = headers.get("x-ratelimit-remaining-tokens");
  const remReq = headers.get("x-ratelimit-remaining-requests");
  const resetTok = parseGroqDurationMs(headers.get("x-ratelimit-reset-tokens"));
  const resetReq = parseGroqDurationMs(headers.get("x-ratelimit-reset-requests"));

  if (remTok !== null && !Number.isNaN(Number(remTok))) {
    liveRemainingTokens = Number(remTok);
  }
  if (remReq !== null && !Number.isNaN(Number(remReq))) {
    liveRemainingRequests = Number(remReq);
  }
  const maxReset = Math.max(resetTok, resetReq);
  if (maxReset > 0) {
    liveResetAtMs = Date.now() + maxReset;
  }
}

function enqueueOrpheus<T>(fn: () => Promise<T>): Promise<T> {
  const run = orpheusQueue.then(fn, fn);
  orpheusQueue = run.catch(() => undefined);
  return run;
}

async function waitForOrpheusBudget(tokensNeeded: number): Promise<void> {
  while (true) {
    const now = Date.now();

    // Reset live header counters once the Groq reset window has elapsed
    if (liveResetAtMs > 0 && now >= liveResetAtMs) {
      liveRemainingTokens = null;
      liveRemainingRequests = null;
      liveResetAtMs = 0;
    }

    // Check Groq's own live remaining headers first so we never cross 100%
    if (
      liveResetAtMs > now &&
      ((liveRemainingTokens !== null && liveRemainingTokens < tokensNeeded) ||
        (liveRemainingRequests !== null && liveRemainingRequests <= 0))
    ) {
      const waitMs = liveResetAtMs - now + 250;
      if (waitMs > ORPHEUS_MAX_WAIT_MS) {
        throw new OrpheusCooldownError(Math.ceil(waitMs / 1000));
      }
      await sleep(waitMs);
      continue;
    }

    while (orpheusWindow.length > 0 && now - orpheusWindow[0].ts >= ORPHEUS_WINDOW_MS) {
      orpheusWindow.shift();
    }
    const usedTokens = orpheusWindow.reduce((sum, item) => sum + item.tokens, 0);
    const rpmFull = orpheusWindow.length >= ORPHEUS_MAX_RPM;
    const tpmFull = orpheusWindow.length > 0 && usedTokens + tokensNeeded > ORPHEUS_MAX_TPM;

    if (!rpmFull && !tpmFull) {
      orpheusWindow.push({ ts: now, tokens: tokensNeeded });
      return;
    }

    const oldestTs = orpheusWindow[0]?.ts ?? now;
    const waitMs = Math.max(250, oldestTs + ORPHEUS_WINDOW_MS - now + 150);
    if (waitMs > ORPHEUS_MAX_WAIT_MS) {
      throw new OrpheusCooldownError(Math.ceil(waitMs / 1000));
    }
    await sleep(waitMs);
  }
}

async function synthesizeOrpheusChunkWithRetry(
  groq: Groq,
  voice: string,
  text: string
): Promise<{ buf: Buffer; cacheHit: boolean }> {
  const cacheKey = `${voice}::${text}`;
  const cached = orpheusCache.get(cacheKey);
  if (cached) {
    orpheusCache.delete(cacheKey);
    orpheusCache.set(cacheKey, cached);
    return { buf: cached, cacheHit: true };
  }

  return enqueueOrpheus(async () => {
    const rechecked = orpheusCache.get(cacheKey);
    if (rechecked) {
      orpheusCache.delete(cacheKey);
      orpheusCache.set(cacheKey, rechecked);
      return { buf: rechecked, cacheHit: true };
    }

    const tokensNeeded = estimateOrpheusTokens(text);
    const fallbackDelays = [3000, 8000];

    for (let attempt = 0; attempt <= fallbackDelays.length; attempt++) {
      await waitForOrpheusBudget(tokensNeeded);
      try {
        const audioRes = await groq.audio.speech.create({
          model: TTS_MODEL,
          voice,
          input: text,
          response_format: "wav",
        });
        updateLiveRateHeaders(audioRes.headers);
        const buf = Buffer.from(await audioRes.arrayBuffer());
        orpheusCache.set(cacheKey, buf);
        if (orpheusCache.size > ORPHEUS_CACHE_MAX) {
          const firstKey = orpheusCache.keys().next().value;
          if (firstKey !== undefined) orpheusCache.delete(firstKey);
        }
        return { buf, cacheHit: false };
      } catch (err: any) {
        const status = Number(err?.status || 0);
        if (status === 429) {
          const retryMs = parseGroqDurationMs(err?.headers?.get?.("retry-after"));
          const waitMs = retryMs > 0 ? retryMs + 300 : fallbackDelays[attempt] ?? 30_000;

          if (waitMs > ORPHEUS_MAX_WAIT_MS || attempt >= fallbackDelays.length) {
            liveResetAtMs = Date.now() + waitMs;
            liveRemainingTokens = 0;
            throw new OrpheusCooldownError(Math.ceil(waitMs / 1000));
          }

          console.warn(`Orpheus 429 on chunk; waiting ${formatReadableWait(waitMs)} before retry ${attempt + 1}`);
          await sleep(waitMs);
          continue;
        }
        throw err;
      }
    }

    throw new OrpheusCooldownError(60);
  });
}

interface TtsSegment {
  text: string;
  pauseAfterMs: number;
}

function splitTextForOrpheus(rawText: string, maxChars = 195): TtsSegment[] {
  // Convert [PAUSE] / [BREATHE] into natural ellipsis pauses inside the chunk instead of splitting into extra API calls
  const normalized = rawText
    .replace(/\[(PAUSE|BREATHE)\]/gi, " ... ")
    .replace(/\[(EMPHASIS|SLOW DOWN|SMILE)\]/gi, " ")
    .replace(/\s+\.\.\.\s+/g, "... ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return [];

  const sentences = normalized.match(/[^.!?]+[.!?]*\s*/g) || [normalized];
  const packed: string[] = [];

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length <= maxChars) {
      const prev = packed[packed.length - 1];
      if (prev && prev.length + 1 + sentence.length <= maxChars) {
        packed[packed.length - 1] = `${prev} ${sentence}`;
      } else {
        packed.push(sentence);
      }
    } else {
      const clauses = sentence.split(/(?<=[,;:\u2014])\s+/);
      for (const clause of clauses) {
        if (clause.length <= maxChars) {
          const prev = packed[packed.length - 1];
          if (prev && prev.length + 1 + clause.length <= maxChars) {
            packed[packed.length - 1] = `${prev} ${clause}`;
          } else {
            packed.push(clause);
          }
        } else {
          const words = clause.split(/\s+/);
          let current = "";
          for (const w of words) {
            if (!current) {
              current = w.slice(0, maxChars);
            } else if (current.length + 1 + w.length <= maxChars) {
              current += ` ${w}`;
            } else {
              packed.push(current);
              current = w.slice(0, maxChars);
            }
          }
          if (current) packed.push(current);
        }
      }
    }
  }

  return packed.map((txt) => ({ text: txt, pauseAfterMs: 70 }));
}

function parseWavChunks(buf: Buffer): {
  fmtChunk: Buffer;
  dataChunk: Buffer;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
} {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid WAV audio returned from TTS");
  }

  let offset = 12;
  let fmtChunk: Buffer | null = null;
  let dataChunk: Buffer | null = null;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(buf.length, bodyStart + size);

    if (id === "fmt ") {
      fmtChunk = buf.subarray(bodyStart, bodyEnd);
      if (fmtChunk.length >= 16) {
        numChannels = fmtChunk.readUInt16LE(2);
        sampleRate = fmtChunk.readUInt32LE(4);
        bitsPerSample = fmtChunk.readUInt16LE(14);
      }
    } else if (id === "data") {
      dataChunk = buf.subarray(bodyStart, bodyEnd);
    }

    offset = bodyStart + size + (size % 2);
  }

  if (!fmtChunk || !dataChunk) {
    throw new Error("Missing fmt/data chunk in WAV response");
  }

  return { fmtChunk, dataChunk, sampleRate, numChannels, bitsPerSample };
}

function buildMergedWav(parts: Array<{ buf: Buffer; pauseAfterMs: number }>): Buffer {
  if (parts.length === 0) return Buffer.alloc(0);
  if (parts.length === 1 && parts[0].pauseAfterMs <= 80) {
    return parts[0].buf;
  }

  const parsed = parts.map((p) => ({
    ...parseWavChunks(p.buf),
    pauseAfterMs: p.pauseAfterMs,
  }));

  const { fmtChunk, sampleRate, numChannels, bitsPerSample } = parsed[0];
  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const blockAlign = numChannels * bytesPerSample;

  const pcmBuffers: Buffer[] = [];
  for (let i = 0; i < parsed.length; i++) {
    pcmBuffers.push(parsed[i].dataChunk);
    if (i < parsed.length - 1 && parsed[i].pauseAfterMs > 0) {
      const frames = Math.round((sampleRate * parsed[i].pauseAfterMs) / 1000);
      pcmBuffers.push(Buffer.alloc(frames * blockAlign));
    }
  }

  const totalPcmLength = pcmBuffers.reduce((acc, b) => acc + b.length, 0);
  const header = Buffer.alloc(20 + fmtChunk.length);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(12 + fmtChunk.length + 8 + totalPcmLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(fmtChunk.length, 16);
  fmtChunk.copy(header, 20);

  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(totalPcmLength, 4);

  return Buffer.concat([header, dataHeader, ...pcmBuffers]);
}

// ---------- Gemini 3.8 Flash TTS Fallback (Single-Request Full Speech + PCM-to-WAV) ----------

const GEMINI_TTS_CACHE_MAX = 50;
const geminiTtsCache = new Map<string, { wav: Buffer; modelUsed: string }>();

function pcmToWavBuffer(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function synthesizeWithGeminiTts(
  text: string,
  voice: string,
  audition = false
): Promise<{ wav: Buffer; cacheHit: boolean; modelUsed: string }> {
  const gemini = getGeminiClient();
  if (!gemini) {
    throw new Error("GEMINI_API_KEY is not configured for fallback TTS.");
  }

  const geminiVoice = resolveGeminiVoice(voice);
  // Map Speech Architect cues to Gemini 3.8 native square-bracket delivery tags
  const spokenScript = text
    .replace(/\[(PAUSE|BREATHE)\]/gi, " [short pause] ")
    .replace(/\[SLOW DOWN\]/gi, " [slow] ")
    .replace(/\[(EMPHASIS|SMILE)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const preferLite = audition || spokenScript.length <= 220;
  const candidateModels = preferLite
    ? ([GEMINI_TTS_MODELS[1], GEMINI_TTS_MODELS[0], GEMINI_TTS_MODELS[2]] as const)
    : GEMINI_TTS_MODELS;

  let lastError: any = null;
  for (const modelCandidate of candidateModels) {
    const cacheKey = `${modelCandidate}::${geminiVoice}::${spokenScript}`;
    const cached = geminiTtsCache.get(cacheKey);
    if (cached) {
      geminiTtsCache.delete(cacheKey);
      geminiTtsCache.set(cacheKey, cached);
      return { wav: cached.wav, cacheHit: true, modelUsed: cached.modelUsed };
    }

    try {
      const response = await gemini.models.generateContent({
        model: modelCandidate,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Speak the following presentation naturally as a confident, engaging speaker:\n\n${spokenScript}`,
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: geminiVoice,
              },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts || [];
      const pcmChunks: Buffer[] = [];
      let sampleRate = 24000;

      for (const part of parts) {
        if (part.inlineData?.data) {
          const rateMatch = String(part.inlineData.mimeType || "").match(/rate=(\d+)/i);
          if (rateMatch) sampleRate = Number(rateMatch[1]) || 24000;
          pcmChunks.push(Buffer.from(part.inlineData.data, "base64"));
        }
      }

      if (pcmChunks.length === 0) {
        throw new Error(`Gemini TTS (${modelCandidate}) returned no audio payload.`);
      }

      const wav = pcmToWavBuffer(Buffer.concat(pcmChunks), sampleRate);
      geminiTtsCache.set(cacheKey, { wav, modelUsed: modelCandidate });
      if (geminiTtsCache.size > GEMINI_TTS_CACHE_MAX) {
        const firstKey = geminiTtsCache.keys().next().value;
        if (firstKey !== undefined) geminiTtsCache.delete(firstKey);
      }
      return { wav, cacheHit: false, modelUsed: modelCandidate };
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || 0);
      const msg = String(err?.message || "");
      const isRetryable =
        status === 400 ||
        status === 404 ||
        status === 429 ||
        status === 503 ||
        /not found|quota|exhausted|unavailable|unsupported/i.test(msg);
      if (!isRetryable) throw err;
      console.warn(`Gemini TTS model ${modelCandidate} failed (${status || msg}), trying next fallback...`);
    }
  }

  throw lastError || new Error("All Gemini TTS models failed.");
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "15mb" }));

  // Health & available Groq + Gemini model catalog
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: isAiConfigured(),
      geminiTtsConfigured: isGeminiConfigured(),
      model: DEFAULT_TEXT_MODEL,
      models: {
        text: ALLOWED_TEXT_MODELS,
        vision: VISION_MODEL,
        stt: [STT_PRIMARY_MODEL, STT_FALLBACK_MODEL],
        tts: TTS_MODEL,
        ttsFallback: GEMINI_TTS_MODELS,
        voices: ORPHEUS_VOICES,
        geminiVoices: GEMINI_VOICES,
      },
    });
  });

  // 1. Kickstart: Generate a complete starter outline from the student's brief
  app.post("/api/generate-outline", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server. Add it to your .env or AI Studio Secrets.",
      });
    }

    try {
      const {
        topic,
        audience,
        goal,
        tone = "Confident & Direct",
        targetMinutes = 3,
        frameworkName = "Persuasive Pitch",
        steps,
        model,
      } = req.body;

      if (!topic || !Array.isArray(steps) || steps.length === 0) {
        return res.status(400).json({ error: "Missing topic or framework steps" });
      }

      const stepsText = steps
        .map((s: any, idx: number) => `${idx + 1}. stepId="${s.id}", label="${s.label}" — Guidance: ${s.guidance || ""}`)
        .join("\n");

      const prompt = `You are a friendly, expert speech coach helping a student build a compelling ${targetMinutes}-minute ${frameworkName} speech.

Speech Brief:
- Topic / Core Idea: "${topic}"
- Target Audience: "${audience || "Classmates / General audience"}"
- Goal: "${goal || "Inform and persuade the audience to take action"}"
- Desired Tone: "${tone}"

Framework Steps to populate (create EXACTLY ONE starter block per step, in this exact order):
${stepsText}

For each step, write:
- "stepId": exact stepId from above
- "elementType": exact label from above
- "originalDraft": a short, plain-spoken rough idea (1 sentence) summarizing the point
- "persuasiveAlternative": a strong, natural spoken line the student can actually say out loud (1-3 sentences, vivid, clear, tailored to the audience and tone)
- "boldPromise": a clear takeaway, proof point, or bold guarantee for this step (1 sentence, or empty string "" if not needed for that step)
- "agitationLevel": one of "Low (Factual)", "Moderate", "High (Emotional)"
- "benefitClarity": one of "Implied", "Explicit", "Massive Return"

${NO_FABRICATED_STATS_RULE}

Also suggest a concise, engaging speech "title" (3-7 words).

Return ONLY a raw JSON object with keys "title" and "elements". No markdown blocks or extra text.`;

      const { content, modelUsed } = await runChatCompletion({
        groq,
        model,
        messages: [
          {
            role: "system",
            content: "You are an expert speechwriter and student presentation coach. Always output raw JSON without markdown blocks.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.7,
      });

      const parsed = extractJson<{ title?: string; elements?: any[] }>(content);
      const elements = Array.isArray(parsed?.elements) ? parsed.elements : [];
      res.json({
        title: parsed?.title || topic.slice(0, 60),
        elements,
        modelUsed,
      });
    } catch (error: any) {
      handleAiError(res, error, "Error generating starter outline:");
    }
  });

  // 2. Vision Notes / Slide / Rubric Importer (Qwen 3.8 27B Vision)
  app.post("/api/extract-from-image", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { imageDataUrl, hint } = req.body;
      if (!imageDataUrl || typeof imageDataUrl !== "string") {
        return res.status(400).json({ error: "Missing image data URL" });
      }

      const prompt = `You are a helpful student presentation coach. Read this image (which may be handwritten notes, a class assignment rubric, a whiteboard, or a presentation slide).
${hint ? `Student note: "${hint}"` : ""}

Extract the speech brief and return ONLY a raw JSON object with keys:
- "title": concise speech title (3-8 words)
- "topic": clear 2-3 sentence summary of the topic and core ideas visible in the image
- "audience": likely target audience (e.g. "Classmates and professor", "Judges")
- "goal": main goal of the speech/assignment
- "suggestedFramework": one of "persuasive", "informative", "storytelling", "debate"
- "keyPoints": array of 3-6 concise bullet points extracted from the image

Output ONLY raw JSON. No markdown blocks.`;

      const response = await groq.chat.completions.create({
        model: VISION_MODEL,
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: imageDataUrl } },
              { type: "text", text: prompt },
            ],
          },
        ],
        temperature: 0.4,
        max_tokens: 1500,
      });

      const text = response.choices[0]?.message?.content || "";
      const parsed = extractJson<any>(text);
      const validFrameworks = ["persuasive", "informative", "storytelling", "debate"];

      res.json({
        title: String(parsed?.title || "Imported Notes Speech"),
        topic: String(parsed?.topic || ""),
        audience: String(parsed?.audience || ""),
        goal: String(parsed?.goal || ""),
        suggestedFramework: validFrameworks.includes(parsed?.suggestedFramework)
          ? parsed.suggestedFramework
          : "informative",
        keyPoints: Array.isArray(parsed?.keyPoints) ? parsed.keyPoints.map(String) : [],
        modelUsed: VISION_MODEL,
      });
    } catch (error: any) {
      handleAiError(res, error, "Error extracting brief from image:");
    }
  });

  // 3. Persuade: Generate 9 combinations + coaching tip
  app.post("/api/persuade", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const {
        originalDraft,
        elementType,
        stepGuidance,
        topic,
        audience,
        tone,
        frameworkName,
        model,
      } = req.body;

      if (!originalDraft) {
        return res.status(400).json({ error: "Missing original draft" });
      }

      const contextLines = [
        frameworkName ? `Framework: "${frameworkName}"` : "",
        `Section: "${elementType}"`,
        stepGuidance ? `Section Goal: "${stepGuidance}"` : "",
        topic ? `Speech Topic: "${topic}"` : "",
        audience ? `Target Audience: "${audience}"` : "",
        tone ? `Tone: "${tone}"` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const prompt = `You are an expert speechwriter and persuasion coach helping a student upgrade a talking point into natural, high-impact spoken language.

Context:
${contextLines}
Student's rough draft: "${originalDraft}"

Provide 9 genuinely distinct rewrites covering ALL 9 combinations of:
- Pain Agitation Levels:
  * "Low (Factual)": calm, objective, matter-of-fact framing
  * "Moderate": relatable everyday frustration with clear stakes
  * "High (Emotional)": urgent, vivid, high-stakes human impact
- Benefit Clarity Levels:
  * "Implied": subtle, conversational takeaway
  * "Explicit": clear, direct practical outcome
  * "Massive Return": bold, unmistakable transformation or guarantee

Each combination MUST sound noticeably different from the others in emotional intensity and payoff clarity.
${NO_FABRICATED_STATS_RULE}

Return a raw JSON object with:
1. "coachingTip": one short, encouraging sentence explaining how to make this section land with the audience.
2. "options": a JSON array of exactly 9 objects, each with keys:
   - "persuasiveAlternative" (spoken-ready, natural, non-robotic)
   - "boldPromise" (concrete takeaway or commitment)
   - "agitationLevel" (must match one of the 3 exact strings above)
   - "benefitClarity" (must match one of the 3 exact strings above)

Output ONLY raw JSON. No markdown formatting or extra text.`;

      const { content } = await runChatCompletion({
        groq,
        model,
        messages: [
          {
            role: "system",
            content: "You are an expert speechwriter and persuasion coach. Always output raw JSON without markdown blocks.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.7,
      });

      const parsed = extractJson<any>(content);
      let options: any[] = [];
      let coachingTip = "";

      if (Array.isArray(parsed)) {
        options = parsed;
      } else if (parsed && Array.isArray(parsed.options)) {
        options = parsed.options;
        coachingTip = typeof parsed.coachingTip === "string" ? parsed.coachingTip : "";
      }

      options = options.map((opt) => ({
        persuasiveAlternative: String(opt?.persuasiveAlternative || ""),
        boldPromise: String(opt?.boldPromise || ""),
        agitationLevel: normalizeAgitationLevel(opt?.agitationLevel),
        benefitClarity: normalizeBenefitClarity(opt?.benefitClarity),
      }));

      res.json({ options, coachingTip });
    } catch (error: any) {
      handleAiError(res, error, "Error generating persuasion:");
    }
  });

  // 4. Analyze Pitch: Scorecard + strengths + upgrades
  app.post("/api/analyze-pitch", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { transcript, topic, audience, frameworkSteps, model } = req.body;
      if (!transcript) {
        return res.status(400).json({ error: "Missing transcript" });
      }

      const stepsList =
        Array.isArray(frameworkSteps) && frameworkSteps.length > 0
          ? frameworkSteps.join(", ")
          : "1. Grab Attention, 2. Build Rapport, 3. Target Problem (Agitate), 4. Deliver Solution, 5. Irresistible Offer, 6. Bold Stated Promise";

      const prompt = `You are a supportive, expert student speech and persuasion coach. Analyze this spoken transcript.
${topic ? `Speech Topic: "${topic}"` : ""}
${audience ? `Target Audience: "${audience}"` : ""}
Available Speech Sections: ${stepsList}

Transcript:
"${transcript}"

Evaluate the speech and return a raw JSON object with:
1. "scores": {
   "hook": integer 1-10 (opening attention),
   "clarity": integer 1-10 (easy to follow when heard aloud),
   "persuasion": integer 1-10 (emotional resonance & proof),
   "audienceFocus": integer 1-10 (talks to "you/your" outcomes instead of robotic facts)
}
2. "summary": 2-sentence encouraging coaching overview.
3. "strengths": array of 2-3 specific things the speaker did well.
4. "upgrades": array of up to 5 weak, vague, overly academic, or filler-heavy phrases to upgrade, each with:
   - "original": exact weak phrase from transcript
   - "upgraded": punchy, natural spoken alternative
   - "explanation": brief reason why the upgrade works better
   - "suggestedStep": best matching section from Available Speech Sections

Output ONLY raw JSON. No markdown blocks or extra text.`;

      const { content } = await runChatCompletion({
        groq,
        model,
        messages: [
          {
            role: "system",
            content: "You are an expert speech and persuasion coach. Always output raw JSON without markdown blocks.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.6,
      });

      const parsed = extractJson<any>(content);

      if (Array.isArray(parsed)) {
        return res.json({
          scores: { hook: 7, clarity: 7, persuasion: 6, audienceFocus: 7 },
          summary: "Good foundational ideas. Upgrading a few key phrases below will make your delivery much sharper.",
          strengths: ["Clear core message"],
          upgrades: parsed.map((item) => ({
            original: item.original || "",
            upgraded: item.upgraded || "",
            explanation: item.explanation || "",
            suggestedStep: item.suggestedStep || "",
          })),
        });
      }

      const clampScore = (val: any) => Math.max(1, Math.min(10, Math.round(Number(val) || 7)));
      res.json({
        scores: {
          hook: clampScore(parsed?.scores?.hook),
          clarity: clampScore(parsed?.scores?.clarity),
          persuasion: clampScore(parsed?.scores?.persuasion),
          audienceFocus: clampScore(parsed?.scores?.audienceFocus),
        },
        summary: String(parsed?.summary || ""),
        strengths: Array.isArray(parsed?.strengths) ? parsed.strengths.map(String) : [],
        upgrades: Array.isArray(parsed?.upgrades)
          ? parsed.upgrades.map((u: any) => ({
              original: String(u?.original || ""),
              upgraded: String(u?.upgraded || ""),
              explanation: String(u?.explanation || ""),
              suggestedStep: String(u?.suggestedStep || ""),
            }))
          : [],
      });
    } catch (error: any) {
      handleAiError(res, error, "Error analyzing pitch:");
    }
  });

  // 5. Build Full Script in exact outline order
  app.post("/api/build-script", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const {
        elements,
        title,
        topic,
        audience,
        goal,
        tone = "Confident & Direct",
        targetMinutes = 3,
        includeDeliveryCues = true,
        model,
      } = req.body;

      if (!elements || !Array.isArray(elements) || elements.length === 0) {
        return res.status(400).json({ error: "Missing or invalid elements" });
      }

      const targetWords = Math.max(100, Math.round(Number(targetMinutes) * 140));
      const elementsText = elements
        .map((e: any, index: number) => {
          const spoken = (e.persuasiveAlternative || e.originalDraft || "").trim();
          const promise = (e.boldPromise || "").trim();
          return `${index + 1}. [${e.elementType}]: "${spoken}"${promise ? ` | Key Takeaway/Promise: "${promise}"` : ""}`;
        })
        .join("\n");

      const cuesInstruction = includeDeliveryCues
        ? `- Naturally include concise spoken delivery cues like [PAUSE], [EMPHASIS], and [SLOW DOWN] at key emotional beats or transitions (around 4–8 cues total, never overdone).`
        : `- Do NOT include bracketed delivery cues like [PAUSE] or [EMPHASIS].`;

      const { content } = await runChatCompletion({
        groq,
        model,
        messages: [
          {
            role: "system",
            content:
              "You are an expert speechwriter and presentation coach trained on Nancy Duarte and Carmine Gallo methodologies. Write natural, vivid speeches designed to be spoken aloud.",
          },
          {
            role: "user",
            content: `Write a cohesive, spoken presentation script using the student's ordered outline below.

Speech Context:
${title ? `- Title: ${title}` : ""}
${topic ? `- Topic: ${topic}` : ""}
${audience ? `- Audience: ${audience}` : ""}
${goal ? `- Goal: ${goal}` : ""}
- Tone: ${tone}
- Target Length: ~${targetWords} words (for a ${targetMinutes}-minute delivery at 140 WPM)

Ordered Speech Elements (follow this sequence closely):
${elementsText}

Requirements:
- Weave the elements together seamlessly with natural spoken transitions.
- Use short, punchy sentences mixed with rhythmic pauses so it is easy for a student to deliver aloud.
${cuesInstruction}
- ${NO_FABRICATED_STATS_RULE} (Preserve any [insert ...] placeholders from the outline so the speaker fills in real numbers.)
- Output ONLY the spoken script paragraphs. Do NOT include a title header, stage directions other than the requested cues, or markdown code fences.`,
          },
        ],
        temperature: 0.7,
      });

      const script = normalizeCueSpacing(
        stripThinkTags(content)
          .replace(/```[\s\S]*?```/g, (m) => m.replace(/```/g, ""))
          .trim()
      );
      res.json({ script });
    } catch (error: any) {
      handleAiError(res, error, "Error building script:");
    }
  });

  // 6. Refine Existing Script
  app.post("/api/refine-script", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { script, instruction, topic, audience, tone, targetMinutes, model } = req.body;
      if (!script || !instruction) {
        return res.status(400).json({ error: "Missing script or refinement instruction" });
      }

      const { content } = await runChatCompletion({
        groq,
        model,
        messages: [
          {
            role: "system",
            content: "You are an expert speechwriter. Return only the revised spoken script text.",
          },
          {
            role: "user",
            content: `You are an expert speechwriter helping a student polish their speech script.

Context:
${topic ? `- Topic: ${topic}` : ""}
${audience ? `- Audience: ${audience}` : ""}
${tone ? `- Tone: ${tone}` : ""}
${targetMinutes ? `- Target Duration: ~${targetMinutes} minutes (~${Math.round(Number(targetMinutes) * 140)} words)` : ""}

Current Script:
"""
${script}
"""

Requested Change: "${instruction}"

Apply the requested change while keeping the speech natural to say aloud. Preserve existing [PAUSE] / [EMPHASIS] / [SLOW DOWN] cues (unless asked to change them) and keep any [insert ...] placeholders intact. ${NO_FABRICATED_STATS_RULE} Output ONLY the revised script text without code fences or commentary.`,
          },
        ],
        temperature: 0.65,
      });

      res.json({ script: normalizeCueSpacing(stripThinkTags(content).trim()) });
    } catch (error: any) {
      handleAiError(res, error, "Error refining script:");
    }
  });

  // 7. Whisper Large v3 Turbo Speech-to-Text
  app.post("/api/transcribe", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { audioBase64, mimeType = "audio/webm" } = req.body;
      if (!audioBase64 || typeof audioBase64 !== "string") {
        return res.status(400).json({ error: "Missing audio payload" });
      }

      const cleanedBase64 = audioBase64.includes(",") ? audioBase64.split(",")[1] : audioBase64;
      const buffer = Buffer.from(cleanedBase64, "base64");
      if (buffer.length < 100) {
        return res.status(400).json({ error: "Recording too short. Speak for at least 1–2 seconds." });
      }

      const ext = mimeType.includes("mp4")
        ? "m4a"
        : mimeType.includes("ogg")
          ? "ogg"
          : mimeType.includes("wav")
            ? "wav"
            : "webm";

      const file = await toFile(buffer, `speech-recording.${ext}`, { type: mimeType });

      let result: any;
      let modelUsed = STT_PRIMARY_MODEL;
      try {
        result = await groq.audio.transcriptions.create({
          file,
          model: STT_PRIMARY_MODEL,
          language: "en",
          prompt: "Include natural spoken words and hesitations like um, uh, like, you know.",
        });
      } catch (err: any) {
        console.warn("Primary Whisper model failed, trying whisper-large-v3:", err?.message);
        modelUsed = STT_FALLBACK_MODEL;
        const retryFile = await toFile(buffer, `speech-recording.${ext}`, { type: mimeType });
        result = await groq.audio.transcriptions.create({
          file: retryFile,
          model: STT_FALLBACK_MODEL,
          language: "en",
          prompt: "Include natural spoken words and hesitations like um, uh, like, you know.",
        });
      }

      res.json({ text: (result?.text || "").trim(), modelUsed });
    } catch (error: any) {
      handleAiError(res, error, "Error transcribing audio:");
    }
  });

  // 8. Hybrid Neural TTS: Groq Orpheus primary (packed + cached + paced) -> Gemini 3.8 Flash TTS automatic 1-call fallback
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voice = "troy", provider = "auto", audition = false } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ error: "Missing text to speak" });
      }

      const safeOrpheusVoice = ORPHEUS_VOICES.includes(voice) ? voice : "troy";
      const safeGeminiVoice = resolveGeminiVoice(voice);
      const safeProvider: "auto" | "groq" | "gemini" =
        provider === "groq" || provider === "gemini" ? provider : "auto";
      const isAudition = Boolean(audition);

      const sendGeminiAudio = async () => {
        const { wav, cacheHit, modelUsed } = await synthesizeWithGeminiTts(text, safeGeminiVoice, isAudition);
        res.setHeader("Content-Type", "audio/wav");
        res.setHeader("Content-Length", String(wav.length));
        res.setHeader("X-TTS-Provider", modelUsed);
        res.setHeader("X-TTS-Chunks", "1");
        res.setHeader("X-TTS-Cache-Hits", cacheHit ? "1" : "0");
        return res.send(wav);
      };

      if (safeProvider === "gemini") {
        return await sendGeminiAudio();
      }

      const groqCoolingDown =
        liveResetAtMs > Date.now() &&
        ((liveRemainingTokens !== null && liveRemainingTokens <= 0) ||
          (liveRemainingRequests !== null && liveRemainingRequests <= 0));

      if (safeProvider === "auto" && groqCoolingDown && isGeminiConfigured()) {
        console.warn("Groq Orpheus in active cooldown; routing straight to Gemini 3.8 Flash TTS.");
        return await sendGeminiAudio();
      }

      const groq = getGroqClient();
      if (groq) {
        try {
          const segments = splitTextForOrpheus(text, 195).slice(0, 28);
          if (segments.length === 0) {
            return res.status(400).json({ error: "No speakable text provided" });
          }

          const wavParts: Array<{ buf: Buffer; pauseAfterMs: number }> = [];
          let cacheHits = 0;

          for (const seg of segments) {
            const { buf, cacheHit } = await synthesizeOrpheusChunkWithRetry(groq, safeOrpheusVoice, seg.text);
            if (cacheHit) cacheHits++;
            wavParts.push({ buf, pauseAfterMs: seg.pauseAfterMs });
          }

          const merged = buildMergedWav(wavParts);
          res.setHeader("Content-Type", "audio/wav");
          res.setHeader("Content-Length", String(merged.length));
          res.setHeader("X-TTS-Provider", "groq-orpheus");
          res.setHeader("X-TTS-Chunks", String(segments.length));
          res.setHeader("X-TTS-Cache-Hits", String(cacheHits));
          return res.send(merged);
        } catch (groqErr: any) {
          if (safeProvider === "auto" && isGeminiConfigured()) {
            console.warn(
              "Groq Orpheus unavailable/rate-limited; falling back to Gemini 3.8 Flash TTS:",
              groqErr?.message
            );
            return await sendGeminiAudio();
          }
          throw groqErr;
        }
      } else if (safeProvider === "auto" && isGeminiConfigured()) {
        return await sendGeminiAudio();
      }

      return res.status(503).json({
        error: "Neither GROQ_API_KEY nor GEMINI_API_KEY is configured for TTS.",
        fallbackToBrowser: true,
      });
    } catch (error: any) {
      console.error("Hybrid TTS error:", error);
      const status = Number(error?.status || 500);
      const message = error?.error?.message || error?.message || "Neural TTS unavailable";
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: message,
        retryAfterSec: typeof error?.retryAfterSec === "number" ? error.retryAfterSec : undefined,
        fallbackToBrowser: true,
      });
    }
  });

  // 9. Audience Q&A Sparring Simulator
  app.post("/api/qa-sparring", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { mode, title, topic, audience, scriptOrOutline, question, answer, model } = req.body;

      if (mode === "generate") {
        const prompt = `You are simulating a live audience Q&A session after a student finishes presenting.
Title: "${title || "Student Presentation"}"
Topic: "${topic || "General speech"}"
Audience: "${audience || "Classmates, professor, or judges"}"
Speech content:
"""
${(scriptOrOutline || "").slice(0, 3000)}
"""

Generate 3 realistic, thought-provoking questions the audience would likely ask (ranging from friendly curiosity to a sharp skeptical challenge).
Return ONLY a raw JSON object with key "questions": an array of 3 objects each having:
- "persona": who is asking (e.g. "Skeptical Judge", "Curious Classmate", "Budget Reviewer")
- "question": the exact spoken question
- "whyTheyAsk": 1-sentence hint explaining what concern lies behind the question.`;

        const { content } = await runChatCompletion({
          groq,
          model,
          messages: [
            { role: "system", content: "You are an audience Q&A simulator. Output raw JSON only." },
            { role: "user", content: prompt },
          ],
          temperature: 0.7,
        });

        const parsed = extractJson<{ questions?: any[] }>(content);
        const questions = Array.isArray(parsed?.questions)
          ? parsed.questions.map((q) => ({
              persona: String(q?.persona || "Audience Member"),
              question: String(q?.question || ""),
              whyTheyAsk: String(q?.whyTheyAsk || ""),
            }))
          : [];
        return res.json({ questions });
      }

      if (mode === "evaluate") {
        if (!question || !answer) {
          return res.status(400).json({ error: "Missing question or student answer" });
        }

        const prompt = `You are a presentation coach grading a student's live Q&A response.
Topic: "${topic || "Student presentation"}"
Audience: "${audience || "General audience"}"
Question asked: "${question}"
Student's spoken answer: "${answer}"

Return ONLY a raw JSON object with keys:
- "score": integer 1-10 for clarity, confidence, and directness
- "strengths": 1-2 sentences on what worked well
- "improvement": 1-2 sentences on how to make the answer sharper or more persuasive
- "modelAnswer": a crisp, natural 2-3 sentence 20-second sample answer they could say aloud. (${NO_FABRICATED_STATS_RULE})`;

        const { content } = await runChatCompletion({
          groq,
          model,
          messages: [
            { role: "system", content: "You are a supportive presentation Q&A coach. Output raw JSON only." },
            { role: "user", content: prompt },
          ],
          temperature: 0.6,
        });

        const parsed = extractJson<any>(content);
        return res.json({
          score: Math.max(1, Math.min(10, Math.round(Number(parsed?.score) || 7))),
          strengths: String(parsed?.strengths || ""),
          improvement: String(parsed?.improvement || ""),
          modelAnswer: String(parsed?.modelAnswer || ""),
        });
      }

      return res.status(400).json({ error: "Invalid Q&A mode" });
    } catch (error: any) {
      handleAiError(res, error, "Error in Q&A sparring:");
    }
  });

  // 10. Visual Slide Deck Companion Blueprint
  app.post("/api/suggest-slides", async (req, res) => {
    const groq = getGroqClient();
    if (!groq) {
      return res.status(503).json({
        error: "GROQ_API_KEY is not configured on the server.",
      });
    }

    try {
      const { title, topic, audience, elements, script, model } = req.body;
      const outlineText = Array.isArray(elements)
        ? elements.map((e: any, i: number) => `${i + 1}. [${e.elementType}] ${e.persuasiveAlternative}`).join("\n")
        : "";

      const prompt = `You are a presentation designer trained on Garr Reynolds (Presentation Zen) and Nancy Duarte.
Design clean, high-impact visual slides to accompany this student's speech (NO walls of bullet points!).

Title: "${title || "Student Presentation"}"
Topic: "${topic || ""}"
Audience: "${audience || ""}"
Outline:
${outlineText}
${script ? `Script excerpt:\n${script.slice(0, 2000)}` : ""}

Return ONLY a raw JSON object with key "slides": an array of 5-7 slide objects, each with:
- "slideNumber": integer starting at 1
- "section": speech section label
- "headline": punchy 3-8 word slide headline (a takeaway, not a generic label)
- "visualIdea": concrete visual to put on the slide (photo, single big stat, before/after diagram, short quote)
- "speakerNote": 1 short reminder of what to say while this slide is up.

${NO_FABRICATED_STATS_RULE}`;

      const { content } = await runChatCompletion({
        groq,
        model,
        messages: [
          { role: "system", content: "You are a visual presentation designer. Output raw JSON only." },
          { role: "user", content: prompt },
        ],
        temperature: 0.7,
      });

      const parsed = extractJson<{ slides?: any[] }>(content);
      const slides = Array.isArray(parsed?.slides)
        ? parsed.slides.map((s, idx) => ({
            slideNumber: Number(s?.slideNumber) || idx + 1,
            section: String(s?.section || ""),
            headline: String(s?.headline || ""),
            visualIdea: String(s?.visualIdea || ""),
            speakerNote: String(s?.speakerNote || ""),
          }))
        : [];
      res.json({ slides });
    } catch (error: any) {
      handleAiError(res, error, "Error generating slide suggestions:");
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
