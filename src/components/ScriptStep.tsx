import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  Sparkles,
  Loader2,
  Volume2,
  Square,
  RotateCcw,
  ArrowRight,
  Clock,
  Wand2,
  Eye,
  Edit3,
  Copy,
  Check,
  AlertCircle,
  Download,
  AudioLines,
} from 'lucide-react';
import { buildFullScript, refineScript, synthesizeSpeechAudio } from '../services/api';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  countWords,
  estimateDurationSeconds,
  extractDataPlaceholders,
  formatDuration,
  stripDeliveryCues,
} from '../utils/speechMetrics';
import {
  GEMINI_VOICES,
  GeminiVoice,
  GroqTextModel,
  ORPHEUS_VOICES,
  OrpheusVoice,
  SpeechProject,
  TtsProviderPref,
  TtsVoice,
} from '../types/speech';

interface ScriptStepProps {
  project: SpeechProject;
  activeModel: GroqTextModel;
  onUpdateProject: (patch: Partial<SpeechProject>) => void;
  onGoToBuild: () => void;
  onGoToRehearse: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const REFINE_PRESETS = [
  { label: 'More Conversational', instruction: 'Make the language warmer, simpler, and more conversational when spoken aloud.' },
  { label: 'Stronger Hook & Close', instruction: 'Punch up the opening 2 sentences and the final closing sentence for maximum impact.' },
  { label: 'Trim to Fit Time', instruction: 'Tighten redundant phrasing so it fits comfortably within the target speaking duration without losing key points.' },
  { label: 'Add Delivery Cues', instruction: 'Add helpful [PAUSE], [EMPHASIS], and [SLOW DOWN] cues at key emotional beats.' },
  { label: 'Simplify Jargon', instruction: 'Replace any academic or technical jargon with plain, vivid everyday language.' },
];

export function renderTextWithCues(
  text: string,
  onPlaceholderClick?: (tag: string) => void
): React.ReactNode {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (!part.startsWith('[') || !part.endsWith(']')) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    const upper = part.toUpperCase();
    if (upper === '[PAUSE]' || upper === '[BREATHE]') {
      return (
        <span
          key={idx}
          className="inline-block mx-1 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-bold tracking-wider align-middle"
        >
          {upper}
        </span>
      );
    }
    if (upper === '[EMPHASIS]') {
      return (
        <span
          key={idx}
          className="inline-block mx-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold tracking-wider align-middle"
        >
          {upper}
        </span>
      );
    }
    if (upper === '[SLOW DOWN]' || upper === '[SMILE]') {
      return (
        <span
          key={idx}
          className="inline-block mx-1 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-bold tracking-wider align-middle"
        >
          {upper}
        </span>
      );
    }
    if (onPlaceholderClick) {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onPlaceholderClick(part)}
          className="inline-block mx-1 px-2 py-0.5 rounded-md bg-rose-500/20 hover:bg-rose-500/35 border border-dashed border-rose-400/60 text-rose-200 text-xs font-semibold align-middle cursor-pointer transition-colors"
          title="Click to replace this placeholder with your real fact or number"
        >
          {part}
        </button>
      );
    }
    return (
      <span
        key={idx}
        className="inline-block mx-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-dashed border-rose-400/50 text-rose-300 text-xs font-semibold align-middle"
        title="Replace this placeholder with your real fact or number"
      >
        {part}
      </span>
    );
  });
}

export const ScriptStep: React.FC<ScriptStepProps> = ({
  project,
  activeModel,
  onUpdateProject,
  onGoToBuild,
  onGoToRehearse,
  onNotify,
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');
  const [viewMode, setViewMode] = useState<'edit' | 'reading'>('edit');
  const [wpm, setWpm] = useState<number>(140);

  // Browser fallback TTS (robotic offline preview)
  const [isSpeakingBrowser, setIsSpeakingBrowser] = useState(false);

  // Neural TTS Studio (Orpheus primary + Gemini 3.8 Flash TTS fallback)
  const [orpheusVoice, setOrpheusVoice] = useState<OrpheusVoice>('troy');
  const [geminiVoice, setGeminiVoice] = useState<GeminiVoice>('Charon');
  const [ttsProvider, setTtsProvider] = useState<TtsProviderPref>('auto');
  const [lastAudioProvider, setLastAudioProvider] = useState<string | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [studioAudioUrl, setStudioAudioUrl] = useState<string | null>(null);
  const [studioPlaybackRate, setStudioPlaybackRate] = useState<number>(1.0);
  const [synthesizedForScript, setSynthesizedForScript] = useState<string | null>(null);
  const studioAudioRef = useRef<HTMLAudioElement | null>(null);

  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [scriptQuickFill, setScriptQuickFill] = useState<{ tag: string; value: string } | null>(null);

  const [isAuditioningVoice, setIsAuditioningVoice] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  const supportsSpeechSynthesis = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (studioAudioRef.current) {
      studioAudioRef.current.playbackRate = studioPlaybackRate;
    }
  }, [studioPlaybackRate, studioAudioUrl]);

  // Stop and clear previous speech audio if user switches speeches
  useEffect(() => {
    if (supportsSpeechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeakingBrowser(false);
    setStudioAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSynthesizedForScript(null);
    setLastAudioProvider(null);
    setTtsNotice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  useEffect(() => {
    return () => {
      if (supportsSpeechSynthesis) {
        window.speechSynthesis.cancel();
      }
      if (studioAudioUrl) {
        URL.revokeObjectURL(studioAudioUrl);
      }
    };
  }, [supportsSpeechSynthesis, studioAudioUrl]);

  const wordCount = countWords(project.script);
  const estSeconds = estimateDurationSeconds(wordCount, wpm);
  const targetSeconds = project.targetMinutes * 60;
  const diffRatio = targetSeconds > 0 ? (estSeconds - targetSeconds) / targetSeconds : 0;

  let pacingStatus = { label: 'On Target', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
  if (wordCount === 0) {
    pacingStatus = { label: 'No Script Yet', color: 'text-zinc-400 bg-zinc-800 border-zinc-700' };
  } else if (diffRatio < -0.2) {
    pacingStatus = { label: 'Under Target Time', color: 'text-sky-300 bg-sky-500/10 border-sky-500/30' };
  } else if (diffRatio > 0.2) {
    pacingStatus = { label: 'Over Target Time', color: 'text-amber-300 bg-amber-500/10 border-amber-500/30' };
  }

  const handleGenerateScript = async () => {
    if (project.elements.length === 0) {
      setErrorMsg('Add at least one talking point in Step 2 (Build) before generating a full script.');
      return;
    }

    setErrorMsg('');
    setIsGenerating(true);

    try {
      const res = await buildFullScript({
        elements: project.elements,
        title: project.title,
        topic: project.topic,
        audience: project.audience,
        goal: project.goal,
        tone: project.tone,
        targetMinutes: project.targetMinutes,
        includeDeliveryCues: project.includeDeliveryCues,
        model: activeModel,
      });

      onUpdateProject({
        previousScript: project.script || undefined,
        script: res.script,
      });
      onNotify('success', 'Full spoken script generated!');
    } catch (err: any) {
      const msg = err?.message || 'Failed to generate script.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRefine = async (instruction: string) => {
    if (!project.script.trim() || !instruction.trim()) return;
    setErrorMsg('');
    setIsRefining(true);

    try {
      const res = await refineScript({
        script: project.script,
        instruction: instruction.trim(),
        topic: project.topic,
        audience: project.audience,
        tone: project.tone,
        targetMinutes: project.targetMinutes,
        model: activeModel,
      });

      onUpdateProject({
        previousScript: project.script,
        script: res.script,
      });
      setCustomInstruction('');
      onNotify('success', 'Script updated!');
    } catch (err: any) {
      const msg = err?.message || 'Failed to refine script.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setIsRefining(false);
    }
  };

  const handleUndo = () => {
    if (!project.previousScript) return;
    onUpdateProject({
      script: project.previousScript,
      previousScript: undefined,
    });
    onNotify('info', 'Restored previous version of your script.');
  };

  const handleToggleBrowserTts = () => {
    if (!supportsSpeechSynthesis || !project.script.trim()) return;

    if (isSpeakingBrowser) {
      window.speechSynthesis.cancel();
      setIsSpeakingBrowser(false);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(stripDeliveryCues(project.script));
    utterance.rate = 1.0;
    utterance.onend = () => setIsSpeakingBrowser(false);
    utterance.onerror = () => setIsSpeakingBrowser(false);
    setIsSpeakingBrowser(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleGenerateStudioAudio = async (auditionOnly = false) => {
    const trimmed = project.script.trim();
    if (!trimmed) return;

    const targetText = auditionOnly
      ? trimmed.slice(0, 190).replace(/\s+\S*$/, '').trim() || trimmed.slice(0, 190)
      : trimmed;

    if (auditionOnly) {
      setIsAuditioningVoice(true);
    } else {
      setIsSynthesizing(true);
    }
    setErrorMsg('');
    setTtsNotice(null);

    try {
      const activeVoice: TtsVoice = ttsProvider === 'gemini' ? geminiVoice : orpheusVoice;
      const { blob, totalChunks, cacheHits, provider } = await synthesizeSpeechAudio({
        text: targetText,
        voice: activeVoice,
        provider: ttsProvider,
        audition: auditionOnly,
      });
      if (studioAudioUrl) URL.revokeObjectURL(studioAudioUrl);
      const url = URL.createObjectURL(blob);
      setStudioAudioUrl(url);
      setLastAudioProvider(provider);
      setSynthesizedForScript(auditionOnly ? null : project.script);

      const usedGemini = provider.includes('gemini');
      const selectedOrpheus = ORPHEUS_VOICES.find((v) => v.id === orpheusVoice);
      const spokenVoiceName = usedGemini
        ? ttsProvider === 'gemini'
          ? geminiVoice
          : selectedOrpheus?.geminiPair || 'Charon'
        : selectedOrpheus?.label || orpheusVoice;
      const geminiLabel = provider.includes('lite')
        ? 'Gemini 3.8 Lite TTS'
        : provider.includes('3.8')
          ? 'Gemini 3.8 Flash TTS'
          : 'Gemini Flash TTS';

      if (usedGemini && ttsProvider === 'auto') {
        setTtsNotice(
          `Groq Orpheus was cooling down — automatically rendered in 1 call with ${geminiLabel} (${spokenVoiceName})!`
        );
      }

      if (auditionOnly) {
        onNotify(
          'success',
          `Auditioned "${spokenVoiceName}" via ${usedGemini ? geminiLabel : 'Groq Orpheus'}!`
        );
      } else if (usedGemini) {
        onNotify(
          'success',
          cacheHits > 0
            ? `${geminiLabel} (${spokenVoiceName}) ready (reused from cache)!`
            : `Generated full speech (${spokenVoiceName}) in 1 call with ${geminiLabel}!`
        );
      } else if (cacheHits > 0 && totalChunks > 0) {
        onNotify(
          'success',
          `Orpheus audio ready (${cacheHits}/${totalChunks} chunks reused from cache)!`
        );
      } else {
        onNotify('success', `Generated Orpheus neural audio (${spokenVoiceName})!`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Orpheus Studio Audio unavailable.';
      if (err?.retryAfterSec) {
        setTtsNotice(msg);
        onNotify('info', msg);
      } else if (err?.fallbackToBrowser) {
        setTtsNotice(msg);
        onNotify('info', `${msg} — use Browser Draft Voice instead.`);
      } else {
        onNotify('error', msg);
      }
    } finally {
      setIsSynthesizing(false);
      setIsAuditioningVoice(false);
    }
  };

  const handleCopyScript = async () => {
    if (!project.script.trim()) return;
    const ok = await copyTextToClipboard(project.script);
    if (ok) {
      setCopied(true);
      onNotify('success', 'Script copied to clipboard!');
      setTimeout(() => setCopied(false), 2000);
    } else {
      onNotify('error', 'Could not copy automatically—select and copy manually.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Metrics Header */}
      <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-amber-400 flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Step 3: Full Script Studio
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              Turn your {project.elements.length} outline block{project.elements.length === 1 ? '' : 's'} into a natural spoken script, then listen with Studio Neural Voice (Groq Orpheus + Gemini 3.8 TTS).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={project.includeDeliveryCues}
                onChange={(e) => onUpdateProject({ includeDeliveryCues: e.target.checked })}
                className="accent-amber-400 rounded"
              />
              Include Delivery Cues ([PAUSE], [EMPHASIS])
            </label>

            <button
              type="button"
              onClick={handleGenerateScript}
              disabled={isGenerating || project.elements.length === 0}
              className="py-2.5 px-4 bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 font-bold rounded-xl transition-colors flex items-center gap-2 text-sm shadow-[0_0_15px_rgba(251,191,36,0.18)] cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Writing Script...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  {project.script.trim() ? 'Regenerate from Outline' : 'Generate Full Script'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Timing & View Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-zinc-800/80 items-center">
          <div className="md:col-span-8 flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 font-medium">
              <strong className="text-amber-400">{wordCount}</strong> spoken words
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 font-medium flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Est. <strong>{formatDuration(estSeconds)}</strong> / {project.targetMinutes}m goal
            </span>
            <span className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${pacingStatus.color}`}>
              {pacingStatus.label}
            </span>
            <label
              className="flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-400"
              title="Adjusts the estimated live speaking duration above — does not change audio playback speed"
            >
              <span>Reading-time est.:</span>
              <select
                value={wpm}
                onChange={(e) => setWpm(Number(e.target.value))}
                className="bg-transparent text-zinc-200 font-medium focus:outline-none cursor-pointer"
                aria-label="Reading-time pace estimate"
              >
                <option value={120} className="bg-zinc-900">120 WPM (Slow)</option>
                <option value={140} className="bg-zinc-900">140 WPM (Normal)</option>
                <option value={160} className="bg-zinc-900">160 WPM (Fast)</option>
              </select>
            </label>
          </div>

          <div className="md:col-span-4 flex flex-wrap items-center justify-start md:justify-end gap-2">
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                  viewMode === 'edit' ? 'bg-zinc-800 text-amber-300 font-semibold' : 'text-zinc-400'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
              <button
                type="button"
                onClick={() => setViewMode('reading')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                  viewMode === 'reading' ? 'bg-zinc-800 text-amber-300 font-semibold' : 'text-zinc-400'
                }`}
              >
                <Eye className="w-3.5 h-3.5" /> Cues View
              </button>
            </div>

            {project.previousScript && (
              <button
                type="button"
                onClick={handleUndo}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Undo AI Edit
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyScript}
              disabled={!project.script.trim()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 disabled:opacity-40 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {/* Neural Voice Studio Bar */}
        <div className="pt-3 border-t border-zinc-800/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
              <AudioLines className="w-4 h-4" />
              Studio Voice:
            </span>
            <select
              value={ttsProvider}
              onChange={(e) => setTtsProvider(e.target.value as TtsProviderPref)}
              className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-1.5 text-xs text-zinc-300 focus:outline-none"
              title="Auto uses Groq Orpheus first and seamlessly switches to Gemini 3.8 Flash TTS (1-call) if Groq hits rate limits"
              aria-label="Voice engine mode"
            >
              <option value="auto">Auto (Orpheus → Gemini 3.8)</option>
              <option value="gemini">Gemini 3.8 TTS (1-call)</option>
              <option value="groq">Groq Orpheus Only</option>
            </select>
            {ttsProvider === 'gemini' ? (
              <select
                value={geminiVoice}
                onChange={(e) => setGeminiVoice(e.target.value as GeminiVoice)}
                className="bg-zinc-950 border border-sky-400/35 rounded-xl px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
                aria-label="Gemini 3.8 speaker voice"
                title="Gemini 3.8 prebuilt studio speaker"
              >
                {GEMINI_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.style}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={orpheusVoice}
                onChange={(e) => setOrpheusVoice(e.target.value as OrpheusVoice)}
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
                aria-label="Speaker voice"
                title={
                  ttsProvider === 'auto'
                    ? 'Groq Orpheus speaker (with automatic paired Gemini 3.8 voice if Groq cools down)'
                    : 'Groq Orpheus neural speaker'
                }
              >
                {ORPHEUS_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {ttsProvider === 'auto'
                      ? `${v.label} / ${v.geminiPair} — ${v.style}`
                      : `${v.label} — ${v.style}`}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => handleGenerateStudioAudio(true)}
              disabled={isSynthesizing || isAuditioningVoice || !project.script.trim()}
              title="Preview just the opening ~190 characters using only 1 API request before rendering the whole script"
              className="px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-amber-400/40 text-zinc-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {isAuditioningVoice ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-amber-400" />
              )}
              {isAuditioningVoice ? 'Testing Voice...' : 'Test Voice (Opening)'}
            </button>

            <button
              type="button"
              onClick={() => handleGenerateStudioAudio(false)}
              disabled={isSynthesizing || isAuditioningVoice || !project.script.trim()}
              className="px-3.5 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {isSynthesizing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {isSynthesizing
                ? project.script.length > 1200
                  ? 'Synthesizing (Paced Safely)...'
                  : 'Synthesizing Audio...'
                : studioAudioUrl
                  ? 'Regenerate Studio Audio'
                  : 'Generate Studio Audio'}
            </button>

            {studioAudioUrl && synthesizedForScript !== null && synthesizedForScript !== project.script && (
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-300 font-medium">
                Script edited — regenerate audio
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 justify-between xl:justify-end">
            {studioAudioUrl && (
              <div className="flex flex-wrap items-center gap-2">
                {lastAudioProvider && (
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                      lastAudioProvider.includes('gemini')
                        ? 'bg-sky-500/15 border-sky-400/35 text-sky-300'
                        : 'bg-amber-400/15 border-amber-400/35 text-amber-300'
                    }`}
                  >
                    {lastAudioProvider.includes('gemini')
                      ? lastAudioProvider.includes('lite')
                        ? 'Gemini 3.8 Lite TTS'
                        : lastAudioProvider.includes('3.8')
                          ? 'Gemini 3.8 TTS'
                          : 'Gemini TTS'
                      : 'Groq Orpheus'}
                  </span>
                )}
                <audio
                  ref={studioAudioRef}
                  controls
                  src={studioAudioUrl}
                  className="h-8 max-w-[240px]"
                />
                <div
                  className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px]"
                  title="Studio audio playback speed"
                >
                  {[0.85, 1.0, 1.15].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setStudioPlaybackRate(rate)}
                      className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                        studioPlaybackRate === rate
                          ? 'bg-amber-400 text-amber-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
                <a
                  href={studioAudioUrl}
                  download={`${(project.title || 'speech').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${lastAudioProvider?.includes('gemini') ? 'gemini' : 'orpheus'}.wav`}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-amber-400/40 text-xs text-zinc-200 flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5 text-amber-400" />
                  .WAV
                </a>
              </div>
            )}

            {supportsSpeechSynthesis && (
              <button
                type="button"
                onClick={handleToggleBrowserTts}
                disabled={!project.script.trim()}
                title="Instant offline robot voice for rough pacing checks (not final audio). Use Orpheus Studio Audio for natural speech."
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                  isSpeakingBrowser
                    ? 'bg-red-500/20 border-red-500/40 text-red-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                {isSpeakingBrowser ? (
                  <Square className="w-3 h-3" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                {isSpeakingBrowser ? 'Stop Draft Voice' : 'Browser Draft Voice (Robotic)'}
              </button>
            )}
          </div>
        </div>

        {ttsNotice && (
          <div className="p-3 bg-amber-500/10 border border-amber-400/30 rounded-xl text-xs text-amber-200 flex items-center justify-between gap-3">
            <span>{ttsNotice}</span>
            <button
              type="button"
              onClick={() => setTtsNotice(null)}
              className="text-amber-400 hover:text-amber-200 font-semibold shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <p className="text-xs text-red-300">{errorMsg}</p>
          </div>
          {project.elements.length === 0 && (
            <button
              type="button"
              onClick={onGoToBuild}
              className="text-xs px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200 hover:text-amber-300 shrink-0 cursor-pointer"
            >
              Go to Step 2
            </button>
          )}
        </div>
      )}

      {/* Script Editor / Cue Reader */}
      {(() => {
        const scriptPlaceholders = extractDataPlaceholders(project.script);
        if (scriptPlaceholders.length === 0) return null;
        const applyScriptReplace = () => {
          if (!scriptQuickFill || !scriptQuickFill.value.trim()) return;
          const next = project.script.split(scriptQuickFill.tag).join(scriptQuickFill.value.trim());
          onUpdateProject({ script: next });
          onNotify('success', `Replaced ${scriptQuickFill.tag}`);
          setScriptQuickFill(null);
        };
        return (
          <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-200 space-y-2">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-rose-300 mr-1">Click a placeholder to fill it in:</strong>
                {scriptPlaceholders.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setScriptQuickFill({ tag, value: '' })}
                    className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-dashed border-rose-400/60 text-rose-200 font-semibold cursor-pointer transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
            {scriptQuickFill && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <span className="text-rose-300 font-semibold">Replace {scriptQuickFill.tag}:</span>
                <input
                  autoFocus
                  type="text"
                  value={scriptQuickFill.value}
                  onChange={(e) => setScriptQuickFill({ ...scriptQuickFill, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyScriptReplace();
                    } else if (e.key === 'Escape') {
                      setScriptQuickFill(null);
                    }
                  }}
                  placeholder="Type verified number or source..."
                  className="flex-1 min-w-[160px] bg-zinc-950 border border-rose-400/40 rounded-lg px-2.5 py-1 text-xs text-zinc-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={applyScriptReplace}
                  className="px-3 py-1 rounded-lg bg-amber-400 text-amber-950 font-bold text-xs cursor-pointer"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => setScriptQuickFill(null)}
                  className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        );
      })()}

      <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5 sm:p-6 shadow-lg">
        {isGenerating || isRefining ? (
          <div className="min-h-[340px] flex flex-col items-center justify-center bg-zinc-950 border border-zinc-800 rounded-xl p-8">
            <Loader2 className="w-8 h-8 text-amber-400 animate-spin mb-3" />
            <p className="text-zinc-200 font-medium text-sm">
              {isGenerating
                ? 'Weaving your outline into a natural spoken script...'
                : 'Polishing your script...'}
            </p>
            <p className="text-zinc-500 text-xs mt-1">
              Balancing pacing, transitions, and spoken rhythm
            </p>
          </div>
        ) : viewMode === 'edit' ? (
          <textarea
            rows={14}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-5 text-zinc-100 text-base leading-relaxed placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-y custom-scrollbar"
            placeholder="Click 'Generate Full Script' above to build your script from Step 2, or type/paste your speech directly here..."
            value={project.script}
            onChange={(e) => onUpdateProject({ script: e.target.value })}
          />
        ) : (
          <div className="min-h-[340px] bg-zinc-950 border border-zinc-800 rounded-xl p-6 text-zinc-100 text-lg leading-loose whitespace-pre-wrap">
            {project.script.trim() ? (
              renderTextWithCues(project.script, (tag) => setScriptQuickFill({ tag, value: '' }))
            ) : (
              <span className="text-zinc-500 text-sm">No script yet—switch to Edit or click Generate Full Script.</span>
            )}
          </div>
        )}

        {/* AI Polish Bar */}
        <div className="mt-5 pt-5 border-t border-zinc-800/80 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
            <Wand2 className="w-3.5 h-3.5 text-amber-400" />
            Quick AI Polish
          </div>

          <div className="flex flex-wrap gap-2">
            {REFINE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={!project.script.trim() || isRefining}
                onClick={() => handleRefine(preset.instruction)}
                className="px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-amber-400/10 border border-zinc-800 hover:border-amber-400/40 text-xs text-zinc-300 hover:text-amber-300 transition-colors disabled:opacity-40 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRefine(customInstruction);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50"
              placeholder="Or type any custom instruction (e.g. 'Add a question for the audience in paragraph 2')..."
              value={customInstruction}
              onChange={(e) => setCustomInstruction(e.target.value)}
            />
            <button
              type="submit"
              disabled={!project.script.trim() || !customInstruction.trim() || isRefining}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
            >
              Apply Edit
            </button>
          </form>
        </div>
      </div>

      {/* Bottom CTA */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onGoToRehearse}
          className="py-3 px-6 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold rounded-xl transition-colors flex items-center gap-2 shadow-[0_0_20px_rgba(251,191,36,0.18)] cursor-pointer text-sm"
        >
          Practice & Rehearse This Speech
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
