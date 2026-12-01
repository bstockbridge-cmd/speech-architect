export type AppStage = 'plan' | 'build' | 'script' | 'rehearse' | 'export';

export type FrameworkId = 'persuasive' | 'informative' | 'storytelling' | 'debate';

export type AgitationLevel = 'Low (Factual)' | 'Moderate' | 'High (Emotional)';
export type BenefitClarity = 'Implied' | 'Explicit' | 'Massive Return';

export type GroqTextModel =
  | 'openai/gpt-oss-120b'
  | 'qwen/qwen3.8-27b'
  | 'openai/gpt-oss-20b';

export type OrpheusVoice = 'troy' | 'autumn' | 'diana' | 'hannah' | 'austin' | 'daniel';
export type GeminiVoice =
  | 'Charon'
  | 'Kore'
  | 'Aoede'
  | 'Leda'
  | 'Puck'
  | 'Orus'
  | 'Fenrir'
  | 'Zephyr';
export type TtsVoice = OrpheusVoice | GeminiVoice;
export type TtsProviderPref = 'auto' | 'groq' | 'gemini';

export const GROQ_TEXT_MODELS: Array<{
  id: GroqTextModel;
  label: string;
  badge: string;
  description: string;
}> = [
  {
    id: 'openai/gpt-oss-120b',
    label: 'GPT OSS 120B',
    badge: 'Flagship',
    description: 'Best reasoning & persuasive writing',
  },
  {
    id: 'qwen/qwen3.8-27b',
    label: 'Qwen 3.8 27B',
    badge: 'Multimodal',
    description: 'Strong reasoning + Vision support',
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'GPT OSS 20B',
    badge: 'Fast',
    description: 'Ultra-low latency drafting',
  },
];

export const ORPHEUS_VOICES: Array<{
  id: OrpheusVoice;
  label: string;
  style: string;
  geminiPair: GeminiVoice;
}> = [
  { id: 'troy', label: 'Troy', style: 'Warm & confident', geminiPair: 'Charon' },
  { id: 'autumn', label: 'Autumn', style: 'Clear & expressive', geminiPair: 'Kore' },
  { id: 'diana', label: 'Diana', style: 'Poised & engaging', geminiPair: 'Aoede' },
  { id: 'hannah', label: 'Hannah', style: 'Friendly & natural', geminiPair: 'Leda' },
  { id: 'austin', label: 'Austin', style: 'Conversational', geminiPair: 'Puck' },
  { id: 'daniel', label: 'Daniel', style: 'Authoritative', geminiPair: 'Orus' },
];

export const GEMINI_VOICES: Array<{
  id: GeminiVoice;
  label: string;
  style: string;
}> = [
  { id: 'Charon', label: 'Charon', style: 'Informative & warm' },
  { id: 'Kore', label: 'Kore', style: 'Firm & expressive' },
  { id: 'Aoede', label: 'Aoede', style: 'Breezy & poised' },
  { id: 'Leda', label: 'Leda', style: 'Youthful & natural' },
  { id: 'Puck', label: 'Puck', style: 'Upbeat & conversational' },
  { id: 'Orus', label: 'Orus', style: 'Authoritative & deep' },
  { id: 'Fenrir', label: 'Fenrir', style: 'Bold & energetic' },
  { id: 'Zephyr', label: 'Zephyr', style: 'Bright & clear' },
];

export interface FrameworkStep {
  id: string;
  label: string;
  shortLabel: string;
  guidance: string;
  askYourself: string;
  placeholder: string;
}

export interface SpeechFramework {
  id: FrameworkId;
  name: string;
  tagline: string;
  bestFor: string;
  steps: FrameworkStep[];
}

export interface SpeechElement {
  id: string;
  stepId: string;
  elementType: string;
  originalDraft: string;
  persuasiveAlternative: string;
  agitationLevel: AgitationLevel;
  benefitClarity: BenefitClarity;
  boldPromise: string;
  mastered?: boolean;
  dateAdded: string;
}

export interface RehearsalAttempt {
  id: string;
  date: string;
  wpm: number | null;
  fillerCount: number;
  averageScore: number;
  scores: {
    hook: number;
    clarity: number;
    persuasion: number;
    audienceFocus: number;
  };
}

export interface SlideSuggestion {
  slideNumber: number;
  section: string;
  headline: string;
  visualIdea: string;
  speakerNote: string;
}

export interface SpeechProject {
  id: string;
  title: string;
  frameworkId: FrameworkId;
  topic: string;
  audience: string;
  goal: string;
  tone: string;
  targetMinutes: number;
  elements: SpeechElement[];
  script: string;
  previousScript?: string;
  includeDeliveryCues: boolean;
  rehearsals?: RehearsalAttempt[];
  slides?: SlideSuggestion[];
  updatedAt: string;
}

export interface PersuasionOption {
  persuasiveAlternative: string;
  boldPromise: string;
  agitationLevel: AgitationLevel;
  benefitClarity: BenefitClarity;
}

export interface PersuasionResponse {
  options: PersuasionOption[];
  coachingTip?: string;
}

export interface PitchUpgrade {
  original: string;
  upgraded: string;
  explanation: string;
  suggestedStep: string;
}

export interface PitchAnalysisResult {
  scores: {
    hook: number;
    clarity: number;
    persuasion: number;
    audienceFocus: number;
  };
  summary: string;
  strengths: string[];
  upgrades: PitchUpgrade[];
}

export interface QaQuestion {
  persona: string;
  question: string;
  whyTheyAsk: string;
}

export interface QaEvaluation {
  score: number;
  strengths: string;
  improvement: string;
  modelAnswer: string;
}

export interface VisionExtractResult {
  title: string;
  topic: string;
  audience: string;
  goal: string;
  suggestedFramework: FrameworkId;
  keyPoints: string[];
}

export interface PracticeScenario {
  category: 'Academic / Class' | 'Startup / Pitch' | 'Leadership / Club' | 'Career / Interview';
  prompt: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}
