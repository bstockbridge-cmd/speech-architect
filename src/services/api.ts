import {
  FrameworkStep,
  GroqTextModel,
  OrpheusVoice,
  PersuasionResponse,
  PitchAnalysisResult,
  QaEvaluation,
  QaQuestion,
  SlideSuggestion,
  SpeechElement,
  TtsProviderPref,
  VisionExtractResult,
} from '../types/speech';

async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export async function checkApiHealth(): Promise<{
  ok: boolean;
  aiConfigured: boolean;
  model: string;
}> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Health check failed');
  return res.json();
}

export async function generateStarterOutline(params: {
  topic: string;
  audience: string;
  goal: string;
  tone: string;
  targetMinutes: number;
  frameworkName: string;
  steps: FrameworkStep[];
  model?: GroqTextModel;
}): Promise<{ title: string; elements: Array<Partial<SpeechElement>>; modelUsed?: string }> {
  return postJson('/api/generate-outline', {
    ...params,
    steps: params.steps.map((s) => ({ id: s.id, label: s.label, guidance: s.guidance })),
  });
}

export async function extractBriefFromImage(params: {
  imageDataUrl: string;
  hint?: string;
}): Promise<VisionExtractResult> {
  return postJson('/api/extract-from-image', params);
}

export async function persuadeDraft(params: {
  originalDraft: string;
  elementType: string;
  stepGuidance?: string;
  topic?: string;
  audience?: string;
  tone?: string;
  frameworkName?: string;
  model?: GroqTextModel;
}): Promise<PersuasionResponse> {
  return postJson('/api/persuade', params);
}

export async function buildFullScript(params: {
  elements: SpeechElement[];
  title?: string;
  topic?: string;
  audience?: string;
  goal?: string;
  tone?: string;
  targetMinutes?: number;
  includeDeliveryCues?: boolean;
  model?: GroqTextModel;
}): Promise<{ script: string }> {
  return postJson('/api/build-script', params);
}

export async function refineScript(params: {
  script: string;
  instruction: string;
  topic?: string;
  audience?: string;
  tone?: string;
  targetMinutes?: number;
  model?: GroqTextModel;
}): Promise<{ script: string }> {
  return postJson('/api/refine-script', params);
}

export async function analyzePitchTranscript(params: {
  transcript: string;
  topic?: string;
  audience?: string;
  frameworkSteps?: string[];
  model?: GroqTextModel;
}): Promise<PitchAnalysisResult> {
  return postJson('/api/analyze-pitch', params);
}

export async function synthesizeSpeechAudio(params: {
  text: string;
  voice: OrpheusVoice;
  provider?: TtsProviderPref;
  audition?: boolean;
}): Promise<{ blob: Blob; totalChunks: number; cacheHits: number; provider: string }> {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    const err = new Error(errData?.error || `TTS failed (${response.status})`) as Error & {
      fallbackToBrowser?: boolean;
      retryAfterSec?: number;
    };
    err.fallbackToBrowser = Boolean(errData?.fallbackToBrowser);
    if (typeof errData?.retryAfterSec === 'number') {
      err.retryAfterSec = errData.retryAfterSec;
    }
    throw err;
  }

  const totalChunks = Number(response.headers.get('X-TTS-Chunks') || 0);
  const cacheHits = Number(response.headers.get('X-TTS-Cache-Hits') || 0);
  const provider = response.headers.get('X-TTS-Provider') || 'groq-orpheus';
  const blob = await response.blob();
  return { blob, totalChunks, cacheHits, provider };
}

export async function transcribeAudioBlob(blob: Blob): Promise<{ text: string; modelUsed: string }> {
  const base64: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode audio recording'));
    reader.readAsDataURL(blob);
  });

  return postJson('/api/transcribe', {
    audioBase64: base64,
    mimeType: blob.type || 'audio/webm',
  });
}

export async function generateQaQuestions(params: {
  title: string;
  topic: string;
  audience: string;
  scriptOrOutline: string;
  model?: GroqTextModel;
}): Promise<{ questions: QaQuestion[] }> {
  return postJson('/api/qa-sparring', { mode: 'generate', ...params });
}

export async function evaluateQaAnswer(params: {
  question: string;
  answer: string;
  topic: string;
  audience: string;
  model?: GroqTextModel;
}): Promise<QaEvaluation> {
  return postJson('/api/qa-sparring', { mode: 'evaluate', ...params });
}

export async function suggestSlideDeck(params: {
  title: string;
  topic: string;
  audience: string;
  elements: SpeechElement[];
  script: string;
  model?: GroqTextModel;
}): Promise<{ slides: SlideSuggestion[] }> {
  return postJson('/api/suggest-slides', params);
}
