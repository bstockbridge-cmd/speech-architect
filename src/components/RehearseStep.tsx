import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Loader2,
  Zap,
  Eye,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Check,
  AlertCircle,
  Lightbulb,
  Target,
  MonitorPlay,
  ArrowRight,
  Clock,
  BookOpen,
  MessageSquare,
  TrendingUp,
} from 'lucide-react';
import { FRAMEWORKS, SPEAKING_SCENARIOS } from '../data/frameworks';
import {
  analyzePitchTranscript,
  evaluateQaAnswer,
  generateQaQuestions,
  transcribeAudioBlob,
} from '../services/api';
import {
  countWords,
  detectFillerWords,
  formatDuration,
  sortElementsByFramework,
} from '../utils/speechMetrics';
import { renderTextWithCues } from './ScriptStep';
import {
  GroqTextModel,
  PitchAnalysisResult,
  QaEvaluation,
  QaQuestion,
  RehearsalAttempt,
  SpeechElement,
  SpeechProject,
} from '../types/speech';

interface RehearseStepProps {
  project: SpeechProject;
  activeModel: GroqTextModel;
  onUpdateProject: (patch: Partial<SpeechProject>) => void;
  onGoToScript: () => void;
  onGoToExport: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type RehearseTab = 'teleprompter' | 'coach' | 'qa' | 'flashcards';

export const RehearseStep: React.FC<RehearseStepProps> = ({
  project,
  activeModel,
  onUpdateProject,
  onGoToScript,
  onGoToExport,
  onNotify,
}) => {
  const framework = FRAMEWORKS[project.frameworkId];
  const [subTab, setSubTab] = useState<RehearseTab>(
    project.script.trim() ? 'teleprompter' : 'coach'
  );

  // ---------------- TELEPROMPTER STATE ----------------
  const [isScrolling, setIsScrolling] = useState(false);
  const [prompterWpm, setPrompterWpm] = useState(135);
  const [fontSize, setFontSize] = useState<'md' | 'lg' | 'xl'>('lg');
  const [elapsedSec, setElapsedSec] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // ---------------- STUDIO RECORDER + WHISPER STATE ----------------
  const [pitchText, setPitchText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [micError, setMicError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);
  const shouldRecordRef = useRef(false);
  const transcriptSnapshotRef = useRef('');
  const latestTranscriptRef = useRef('');
  const recordTargetRef = useRef<'coach' | 'qa'>('coach');

  // Q&A Answer state (defined early so recorder callback can update either Coach or Q&A)
  const [qaAnswer, setQaAnswer] = useState('');

  useEffect(() => {
    latestTranscriptRef.current = pitchText;
  }, [pitchText]);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const stopAllMedia = useCallback(() => {
    shouldRecordRef.current = false;
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    setMicLevel(0);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      stopAllMedia();
      if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    };
  }, [stopAllMedia, recordedAudioUrl]);

  // Teleprompter timer & smooth scroll
  useEffect(() => {
    if (!isScrolling) return;
    const timerId = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    const scrollId = window.setInterval(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const sizeMultiplier = fontSize === 'xl' ? 1.45 : fontSize === 'lg' ? 1.15 : 0.9;
      const pxPerTick = (prompterWpm / 135) * 1.1 * sizeMultiplier;
      el.scrollTop += pxPerTick;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) {
        setIsScrolling(false);
      }
    }, 50);

    return () => {
      window.clearInterval(timerId);
      window.clearInterval(scrollId);
    };
  }, [isScrolling, prompterWpm, fontSize]);

  const resetPrompter = () => {
    setIsScrolling(false);
    setElapsedSec(0);
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
  };

  const startStudioRecording = async (target: 'coach' | 'qa', resetTimer = false) => {
    setMicError('');
    if (isRecording) {
      stopAllMedia();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone API unavailable in this browser. Paste your transcript manually below.');
      return;
    }

    recordTargetRef.current = target;
    if (resetTimer || (target === 'coach' && !pitchText.trim())) {
      setRecordSeconds(0);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      // Live mic level meter via Web Audio API
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const tickLevel = () => {
            analyser.getByteFrequencyData(dataArray);
            const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
            setMicLevel(Math.min(100, Math.round((avg / 128) * 100)));
            analyserRafRef.current = requestAnimationFrame(tickLevel);
          };
          tickLevel();
        }
      } catch {
        // Level meter optional
      }

      // MediaRecorder for Whisper Large v3 Turbo + audio playback
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const chunks = audioChunksRef.current;
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });

        if (target === 'coach') {
          if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
          setRecordedAudioUrl(URL.createObjectURL(blob));
        }

        // Send to Groq Whisper Large v3 Turbo for studio-grade transcription
        if (blob.size > 500) {
          setIsTranscribing(true);
          try {
            const res = await transcribeAudioBlob(blob);
            if (res.text) {
              if (target === 'coach') {
                setPitchText(res.text);
                latestTranscriptRef.current = res.text;
              } else {
                setQaAnswer(res.text);
              }
              onNotify('success', `Transcribed cleanly with ${res.modelUsed}!`);
            }
          } catch (err: any) {
            // Keep any live Web Speech text if Whisper call failed
            onNotify('info', err?.message || 'Whisper transcription unavailable; keeping browser transcript.');
          } finally {
            setIsTranscribing(false);
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);

      // Optional live Web Speech preview while recording
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition && target === 'coach') {
        const recognition = new SpeechRecognition();
        const isAndroid = /Android/i.test(navigator.userAgent);
        recognition.continuous = true;
        recognition.interimResults = !isAndroid;
        recognition.lang = 'en-US';
        transcriptSnapshotRef.current = latestTranscriptRef.current;
        shouldRecordRef.current = true;

        recognition.onresult = (event: any) => {
          let sessionTxt = '';
          for (let i = 0; i < event.results.length; i++) {
            const chunk = event.results[i][0].transcript;
            if (
              isAndroid &&
              sessionTxt &&
              chunk.toLowerCase().startsWith(sessionTxt.toLowerCase().trim())
            ) {
              sessionTxt = chunk;
            } else {
              if (sessionTxt && !chunk.startsWith(' ') && !sessionTxt.endsWith(' ')) {
                sessionTxt += ' ';
              }
              sessionTxt += chunk;
            }
          }
          const base = transcriptSnapshotRef.current;
          const spacer =
            base && sessionTxt && !base.endsWith(' ') && !sessionTxt.startsWith(' ') ? ' ' : '';
          const combined = base + spacer + sessionTxt;
          setPitchText(combined);
          latestTranscriptRef.current = combined;
        };

        recognition.onerror = () => {
          shouldRecordRef.current = false;
        };

        recognition.onend = () => {
          if (shouldRecordRef.current) {
            transcriptSnapshotRef.current = latestTranscriptRef.current;
            try {
              recognition.start();
            } catch {
              shouldRecordRef.current = false;
            }
          }
        };

        recognitionRef.current = recognition;
        try {
          recognition.start();
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      setMicError(
        err?.name === 'NotAllowedError'
          ? 'Microphone access was denied. Enable mic permissions in your browser (or open in a full tab) to record.'
          : err?.message || 'Could not start microphone recording.'
      );
      stopAllMedia();
    }
  };

  // ---------------- AI COACH STATE ----------------
  const [coachMode, setCoachMode] = useState<'current' | 'impromptu'>('current');
  const [showReference, setShowReference] = useState(false);
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<PitchAnalysisResult | null>(null);
  const [addedUpgradeIdx, setAddedUpgradeIdx] = useState<Set<number>>(new Set());
  const [upgradeStepMap, setUpgradeStepMap] = useState<Record<number, string>>({});
  const [coachError, setCoachError] = useState('');

  const spokenWords = countWords(pitchText);
  const liveWpm =
    recordSeconds >= 5 && spokenWords > 0
      ? Math.round((spokenWords / recordSeconds) * 60)
      : null;
  const fillers = detectFillerWords(pitchText);

  const handleAnalyze = async () => {
    if (!pitchText.trim()) return;
    setCoachError('');
    setIsAnalyzing(true);
    setAnalysis(null);
    setAddedUpgradeIdx(new Set());

    try {
      const res = await analyzePitchTranscript({
        transcript: pitchText.trim(),
        topic: coachMode === 'current' ? project.topic : SPEAKING_SCENARIOS[scenarioIdx].prompt,
        audience: coachMode === 'current' ? project.audience : 'General audience',
        frameworkSteps: framework.steps.map((s) => s.label),
        model: activeModel,
      });
      setAnalysis(res);

      // Save rehearsal take to history
      const avg = Number(
        (
          (res.scores.hook +
            res.scores.clarity +
            res.scores.persuasion +
            res.scores.audienceFocus) /
          4
        ).toFixed(1)
      );
      const attempt: RehearsalAttempt = {
        id: `take-${Date.now()}`,
        date: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        wpm: liveWpm,
        fillerCount: fillers.total,
        averageScore: avg,
        scores: res.scores,
      };
      onUpdateProject({
        rehearsals: [...(project.rehearsals || []), attempt].slice(-10),
      });

      const initialMap: Record<number, string> = {};
      res.upgrades.forEach((u, i) => {
        const match = framework.steps.find(
          (s) =>
            s.label.toLowerCase() === (u.suggestedStep || '').toLowerCase() ||
            s.shortLabel.toLowerCase() === (u.suggestedStep || '').toLowerCase()
        );
        initialMap[i] = match ? match.id : framework.steps[0].id;
      });
      setUpgradeStepMap(initialMap);
      onNotify('success', `Coach Take #${(project.rehearsals?.length || 0) + 1} scored ${avg}/10!`);
    } catch (err: any) {
      const msg = err?.message || 'Failed to analyze pitch.';
      setCoachError(msg);
      onNotify('error', msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAddUpgradeToOutline = (idx: number) => {
    if (!analysis) return;
    const upgrade = analysis.upgrades[idx];
    const targetStepId = upgradeStepMap[idx] || framework.steps[0].id;
    const step = framework.steps.find((s) => s.id === targetStepId) || framework.steps[0];

    const newElement: SpeechElement = {
      id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stepId: step.id,
      elementType: step.label,
      originalDraft: upgrade.original,
      persuasiveAlternative: upgrade.upgraded,
      agitationLevel: 'Moderate',
      benefitClarity: 'Explicit',
      boldPromise: '',
      mastered: false,
      dateAdded: new Date().toLocaleDateString(),
    };

    const nextElements = sortElementsByFramework(
      [...project.elements, newElement],
      project.frameworkId
    );
    onUpdateProject({ elements: nextElements });
    setAddedUpgradeIdx((prev) => new Set(prev).add(idx));
    onNotify('success', `Added upgrade to "${step.label}" in your outline.`);
  };

  // ---------------- TOUGH Q&A SPARRING STATE ----------------
  const [qaQuestions, setQaQuestions] = useState<QaQuestion[]>([]);
  const [selectedQaIdx, setSelectedQaIdx] = useState(0);
  const [isGeneratingQa, setIsGeneratingQa] = useState(false);
  const [isEvaluatingQa, setIsEvaluatingQa] = useState(false);
  const [qaEval, setQaEval] = useState<QaEvaluation | null>(null);

  const scriptTextToShow =
    project.script.trim() ||
    project.elements.map((e) => e.persuasiveAlternative).join('\n\n');

  const handleGenerateQa = async () => {
    setIsGeneratingQa(true);
    setQaEval(null);
    setQaAnswer('');
    try {
      const res = await generateQaQuestions({
        title: project.title,
        topic: project.topic,
        audience: project.audience,
        scriptOrOutline: scriptTextToShow || project.topic,
        model: activeModel,
      });
      setQaQuestions(res.questions || []);
      setSelectedQaIdx(0);
      onNotify('success', 'Audience Q&A questions ready—try answering one!');
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to generate Q&A questions.');
    } finally {
      setIsGeneratingQa(false);
    }
  };

  const handleEvaluateQa = async () => {
    const activeQ = qaQuestions[selectedQaIdx];
    if (!activeQ || !qaAnswer.trim()) return;
    setIsEvaluatingQa(true);
    setQaEval(null);
    try {
      const res = await evaluateQaAnswer({
        question: activeQ.question,
        answer: qaAnswer.trim(),
        topic: project.topic,
        audience: project.audience,
        model: activeModel,
      });
      setQaEval(res);
      onNotify('success', `Q&A response scored ${res.score}/10`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to evaluate Q&A answer.');
    } finally {
      setIsEvaluatingQa(false);
    }
  };

  // ---------------- FLASHCARDS STATE ----------------
  const [cardIndex, setCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [onlyNeedsWork, setOnlyNeedsWork] = useState(false);

  const flashcardDeck = onlyNeedsWork
    ? project.elements.filter((e) => !e.mastered)
    : project.elements;
  const safeCardIndex = flashcardDeck.length > 0 ? cardIndex % flashcardDeck.length : 0;
  const currentCard = flashcardDeck[safeCardIndex];
  const masteredCount = project.elements.filter((e) => e.mastered).length;

  const nextCard = useCallback(() => {
    if (flashcardDeck.length === 0) return;
    setShowAnswer(false);
    setCardIndex((prev) => (prev + 1) % flashcardDeck.length);
  }, [flashcardDeck.length]);

  const prevCard = useCallback(() => {
    if (flashcardDeck.length === 0) return;
    setShowAnswer(false);
    setCardIndex((prev) => (prev - 1 + flashcardDeck.length) % flashcardDeck.length);
  }, [flashcardDeck.length]);

  useEffect(() => {
    if (subTab !== 'flashcards' || flashcardDeck.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setShowAnswer((s) => !s);
      } else if (e.code === 'ArrowRight') {
        nextCard();
      } else if (e.code === 'ArrowLeft') {
        prevCard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab, flashcardDeck.length, nextCard, prevCard]);

  const toggleMastered = (id: string, mastered: boolean) => {
    onUpdateProject({
      elements: project.elements.map((el) => (el.id === id ? { ...el, mastered } : el)),
    });
    setShowAnswer(false);
    if (flashcardDeck.length > 1) {
      setCardIndex((prev) => prev % Math.max(1, flashcardDeck.length - (onlyNeedsWork && mastered ? 1 : 0)));
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4">
        <div>
          <h1 className="text-xl font-bold text-amber-400">Step 4: Rehearse, Record & Spar</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Read with the teleprompter, record with Whisper Large v3 Turbo, practice tough Q&A, or drill flashcards.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-zinc-950 p-1.5 rounded-xl border border-zinc-800">
          <button
            type="button"
            onClick={() => setSubTab('teleprompter')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'teleprompter'
                ? 'bg-amber-400 text-amber-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MonitorPlay className="w-4 h-4" />
            Teleprompter
          </button>
          <button
            type="button"
            onClick={() => setSubTab('coach')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'coach'
                ? 'bg-amber-400 text-amber-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Mic className="w-4 h-4" />
            AI Delivery Coach
          </button>
          <button
            type="button"
            onClick={() => setSubTab('qa')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'qa'
                ? 'bg-amber-400 text-amber-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            Q&A Sparring
          </button>
          <button
            type="button"
            onClick={() => setSubTab('flashcards')}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'flashcards'
                ? 'bg-amber-400 text-amber-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Zap className="w-4 h-4" />
            Flashcards ({project.elements.length})
          </button>
        </div>
      </div>

      {/* 1. TELEPROMPTER */}
      {subTab === 'teleprompter' && (
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5 sm:p-6 shadow-lg space-y-5">
          {!scriptTextToShow ? (
            <div className="text-center py-12 px-4 bg-zinc-950/60 border border-dashed border-zinc-800 rounded-2xl">
              <MonitorPlay className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
              <h3 className="text-zinc-200 font-semibold mb-1">No script or outline to read yet</h3>
              <p className="text-zinc-500 text-sm mb-4">
                Generate your full script in Step 3, or try the AI Delivery Coach for impromptu practice.
              </p>
              <button
                type="button"
                onClick={onGoToScript}
                className="px-4 py-2 bg-amber-400 text-amber-950 font-bold rounded-xl text-sm cursor-pointer"
              >
                Go to Step 3: Script Studio
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-800">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsScrolling((s) => !s)}
                    className={`px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-2 transition-colors cursor-pointer ${
                      isScrolling
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                        : 'bg-amber-400 hover:bg-amber-500 text-amber-950'
                    }`}
                  >
                    {isScrolling ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {isScrolling ? 'Pause Scroll' : 'Start Teleprompter'}
                  </button>

                  <button
                    type="button"
                    onClick={resetPrompter}
                    className="px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>

                  <button
                    type="button"
                    onClick={() => startStudioRecording('coach', true)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isRecording
                        ? 'bg-red-500/20 border-red-500/40 text-red-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-amber-400/40'
                    }`}
                  >
                    <Mic className={`w-3.5 h-3.5 ${isRecording ? 'animate-pulse' : ''}`} />
                    {isRecording ? 'Stop & Transcribe' : 'Record While Reading'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <Clock className="w-4 h-4 text-amber-400" />
                    <span className="font-mono text-sm font-bold">{formatDuration(elapsedSec)}</span>
                    <span className="text-zinc-500">/ {project.targetMinutes}m</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400">Speed:</span>
                    <input
                      type="range"
                      min={90}
                      max={200}
                      step={5}
                      value={prompterWpm}
                      onChange={(e) => setPrompterWpm(Number(e.target.value))}
                      className="w-24 accent-amber-400 cursor-pointer"
                    />
                    <span className="text-amber-400 font-semibold w-14">{prompterWpm} WPM</span>
                  </div>

                  <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5">
                    {(['md', 'lg', 'xl'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setFontSize(sz)}
                        className={`px-2 py-1 rounded text-[11px] font-bold uppercase cursor-pointer ${
                          fontSize === sz ? 'bg-zinc-800 text-amber-300' : 'text-zinc-500'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {isRecording && (
                <div className="flex items-center gap-3 px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/25">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="text-xs text-red-300 font-semibold">
                    Recording ({formatDuration(recordSeconds)})
                  </span>
                  <div className="flex-1 h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 transition-all duration-75"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                </div>
              )}

              {micError && (
                <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-xl flex items-start gap-2 text-xs text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{micError}</span>
                </div>
              )}

              <div
                ref={scrollContainerRef}
                className={`bg-zinc-950 border border-zinc-800 rounded-2xl p-6 sm:p-10 h-[380px] overflow-y-auto custom-scrollbar whitespace-pre-wrap leading-relaxed text-zinc-100 ${
                  fontSize === 'xl'
                    ? 'text-2xl sm:text-3xl leading-loose'
                    : fontSize === 'lg'
                      ? 'text-xl sm:text-2xl leading-relaxed'
                      : 'text-base sm:text-lg leading-relaxed'
                }`}
              >
                {renderTextWithCues(scriptTextToShow)}
                <div className="h-44" />
              </div>

              {(pitchText.trim() || isTranscribing) && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-950/90 border border-amber-400/25 rounded-xl p-4">
                  <div className="text-xs text-zinc-300 flex items-center gap-2">
                    {isTranscribing ? (
                      <>
                        <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
                        <span>Transcribing with Whisper Large v3 Turbo...</span>
                      </>
                    ) : (
                      <span>
                        Captured <strong className="text-amber-400">{spokenWords}</strong> spoken words
                        {fillers.total > 0 && ` • ${fillers.total} filler word(s) detected`}.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('coach')}
                    className="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    Open in AI Delivery Coach
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 2. AI DELIVERY COACH */}
      {subTab === 'coach' && (
        <div className="space-y-6">
          {/* Take-by-Take Progression Strip */}
          {project.rehearsals && project.rehearsals.length > 0 && (
            <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  Your Rehearsal Progress ({project.rehearsals.length} Take
                  {project.rehearsals.length === 1 ? '' : 's'})
                </span>
                <span className="text-[11px] text-zinc-400">
                  Latest avg: <strong className="text-emerald-400">{project.rehearsals[project.rehearsals.length - 1].averageScore}/10</strong>
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
                {project.rehearsals.map((take, idx) => (
                  <div
                    key={take.id}
                    className="shrink-0 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs min-w-[130px]"
                  >
                    <div className="flex items-center justify-between text-zinc-400 mb-1">
                      <span>Take #{idx + 1}</span>
                      <span className="text-[10px]">{take.date}</span>
                    </div>
                    <div className="font-bold text-amber-400 text-sm">{take.averageScore}/10</div>
                    <div className="text-[11px] text-zinc-500">
                      {take.wpm ? `${take.wpm} WPM` : 'Pasted'} • {take.fillerCount} fillers
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setCoachMode('current')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    coachMode === 'current'
                      ? 'bg-amber-400 text-amber-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Rehearse My Speech
                </button>
                <button
                  type="button"
                  onClick={() => setCoachMode('impromptu')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    coachMode === 'impromptu'
                      ? 'bg-amber-400 text-amber-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Impromptu Practice Prompt
                </button>
              </div>

              {coachMode === 'current' && scriptTextToShow && (
                <button
                  type="button"
                  onClick={() => setShowReference((r) => !r)}
                  className="text-xs px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-amber-400/40 text-zinc-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                  {showReference ? 'Hide Script Reference' : 'Peek at Script / Outline'}
                </button>
              )}
            </div>

            {coachMode === 'impromptu' && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    {SPEAKING_SCENARIOS[scenarioIdx].category}
                  </span>
                  <p className="text-sm text-zinc-200 mt-0.5">
                    {SPEAKING_SCENARIOS[scenarioIdx].prompt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setScenarioIdx((i) => (i + 1) % SPEAKING_SCENARIOS.length)}
                  className="px-3.5 py-2 rounded-xl border border-amber-400/30 text-amber-300 hover:bg-amber-400/10 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  New Scenario
                </button>
              </div>
            )}

            {coachMode === 'current' && showReference && scriptTextToShow && (
              <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-4 max-h-44 overflow-y-auto custom-scrollbar text-sm text-zinc-300 whitespace-pre-wrap leading-relaxed">
                {scriptTextToShow}
              </div>
            )}

            {/* Live Recording Status + Level Meter */}
            {isRecording && (
              <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                <span className="text-xs text-red-300 font-semibold">
                  Studio Mic Active ({formatDuration(recordSeconds)}) — Whisper Large v3 Turbo ready
                </span>
                <div className="flex-1 h-2 bg-zinc-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            )}

            {isTranscribing && (
              <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400/10 border border-amber-400/25 text-xs text-amber-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                Transcribing your recording accurately with Groq Whisper Large v3 Turbo...
              </div>
            )}

            <div className="relative">
              <textarea
                rows={7}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 pr-16 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-y custom-scrollbar text-sm sm:text-base"
                placeholder="Click the microphone button to record your pitch (transcribed with Whisper Large v3 Turbo), or paste a transcript below..."
                value={pitchText}
                onChange={(e) => setPitchText(e.target.value)}
              />

              <button
                type="button"
                onClick={() => startStudioRecording('coach', false)}
                className={`absolute bottom-4 right-4 p-3.5 rounded-full transition-colors flex items-center justify-center shadow-lg cursor-pointer ${
                  isRecording
                    ? 'bg-red-500/25 text-red-400 border border-red-500/40'
                    : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                }`}
                title={isRecording ? 'Stop recording & transcribe' : 'Record with Studio Mic'}
              >
                <Mic className={`w-5 h-5 ${isRecording ? 'animate-pulse' : ''}`} />
              </button>
            </div>

            {recordedAudioUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                <span className="text-xs font-medium text-zinc-300">Play Back Your Recording:</span>
                <audio controls src={recordedAudioUrl} className="h-8 max-w-full" />
              </div>
            )}

            {micError && (
              <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-xl flex items-start gap-2 text-xs text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{micError}</span>
              </div>
            )}

            {/* Instant Client-Side Delivery Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Spoken Words
                </div>
                <div className="text-xl font-bold text-zinc-100 mt-0.5">
                  {spokenWords}
                  {recordSeconds > 0 && (
                    <span className="text-xs font-normal text-zinc-400 ml-2">
                      ({formatDuration(recordSeconds)})
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Speaking Pace
                </div>
                <div className="text-xl font-bold text-zinc-100 mt-0.5 flex items-center gap-2">
                  {liveWpm ? `${liveWpm} WPM` : '—'}
                  {liveWpm && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                        liveWpm < 115
                          ? 'bg-sky-500/15 text-sky-300'
                          : liveWpm > 165
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {liveWpm < 115 ? 'Slow' : liveWpm > 165 ? 'Fast' : 'Ideal Pace'}
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Filler Word Radar
                </div>
                <div className="text-xl font-bold text-zinc-100 mt-0.5 flex items-center gap-2">
                  <span className={fillers.total > 3 ? 'text-amber-400' : 'text-emerald-400'}>
                    {fillers.total}
                  </span>
                  <span className="text-xs font-normal text-zinc-400 truncate">
                    {fillers.breakdown.length > 0
                      ? fillers.breakdown.map((b) => `${b.label} (${b.count})`).join(', ')
                      : 'Clean delivery'}
                  </span>
                </div>
              </div>
            </div>

            {coachError && (
              <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-xl flex items-start gap-2 text-xs text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{coachError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={!pitchText.trim() || isAnalyzing}
                className="px-6 py-3 bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 rounded-xl font-bold flex items-center gap-2 transition-colors shadow-[0_0_20px_rgba(251,191,36,0.18)] cursor-pointer text-sm"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isAnalyzing ? 'Coaching Your Speech...' : 'Get AI Delivery Coaching'}
              </button>

              {pitchText && (
                <button
                  type="button"
                  onClick={() => {
                    setPitchText('');
                    setRecordSeconds(0);
                    setAnalysis(null);
                  }}
                  className="px-4 py-3 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 rounded-xl text-xs font-medium cursor-pointer"
                >
                  Clear Transcript
                </button>
              )}
            </div>
          </div>

          {analysis && (
            <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg space-y-6">
              <div>
                <h3 className="text-lg font-bold text-amber-400 flex items-center gap-2 mb-2">
                  <Target className="w-5 h-5" />
                  Speech Scorecard
                </h3>
                <p className="text-sm text-zinc-300 leading-relaxed">{analysis.summary}</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(
                  [
                    { label: 'Opening Hook', val: analysis.scores.hook },
                    { label: 'Clarity Aloud', val: analysis.scores.clarity },
                    { label: 'Persuasion', val: analysis.scores.persuasion },
                    { label: 'Audience Focus', val: analysis.scores.audienceFocus },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.label}
                    className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5"
                  >
                    <div className="flex justify-between items-center text-xs text-zinc-400 mb-2">
                      <span>{item.label}</span>
                      <span className="font-bold text-amber-400">{item.val}/10</span>
                    </div>
                    <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400 rounded-full"
                        style={{ width: `${item.val * 10}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {analysis.strengths.length > 0 && (
                <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-2">
                    What Worked Well
                  </div>
                  <ul className="space-y-1 text-sm text-zinc-200 list-disc pl-5">
                    {analysis.strengths.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {analysis.upgrades.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-sm font-bold text-zinc-200 uppercase tracking-wider">
                    Phrase Upgrades (Add Directly to Your Outline)
                  </h4>
                  {analysis.upgrades.map((u, i) => {
                    const isAdded = addedUpgradeIdx.has(i);
                    return (
                      <div
                        key={i}
                        className="bg-zinc-950 p-5 rounded-2xl border border-zinc-800 flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center"
                      >
                        <div className="flex-1 space-y-2">
                          <div>
                            <span className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider">
                              Weak phrase:
                            </span>
                            <p className="text-zinc-400 text-sm line-through decoration-zinc-600">
                              {u.original}
                            </p>
                          </div>
                          <div>
                            <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
                              Stronger spoken line:
                            </span>
                            <p className="text-zinc-100 font-medium text-base">{u.upgraded}</p>
                          </div>
                          <p className="text-zinc-400 text-xs bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-800">
                            <strong className="text-zinc-300">Why it works:</strong> {u.explanation}
                          </p>
                        </div>

                        <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0 w-full lg:w-52">
                          <select
                            value={upgradeStepMap[i] || framework.steps[0].id}
                            onChange={(e) =>
                              setUpgradeStepMap((prev) => ({ ...prev, [i]: e.target.value }))
                            }
                            disabled={isAdded}
                            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-300 focus:outline-none"
                          >
                            {framework.steps.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleAddUpgradeToOutline(i)}
                            disabled={isAdded}
                            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                              isAdded
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                : 'bg-zinc-900 border-amber-400/40 text-amber-300 hover:bg-amber-400/10'
                            }`}
                          >
                            {isAdded ? 'Added to Outline ✓' : '+ Add to Outline'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. TOUGH Q&A SPARRING */}
      {subTab === 'qa' && (
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                <MessageSquare className="w-5 h-5" />
                Live Audience Q&A Sparring
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Practice answering tough questions from judges, professors, or skeptical listeners before presentation day.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateQa}
              disabled={isGeneratingQa || (!scriptTextToShow && !project.topic.trim())}
              className="px-4 py-2.5 bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 font-bold rounded-xl text-xs flex items-center gap-2 cursor-pointer shrink-0"
            >
              {isGeneratingQa ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {qaQuestions.length > 0 ? 'New Questions' : 'Generate Tough Questions'}
            </button>
          </div>

          {qaQuestions.length === 0 ? (
            <div className="bg-zinc-950/60 border border-dashed border-zinc-800 rounded-2xl p-10 text-center">
              <MessageSquare className="w-10 h-10 text-zinc-700 mx-auto mb-3" />
              <p className="text-sm text-zinc-300 font-medium mb-1">
                Ready to test your thinking on your feet?
              </p>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Click “Generate Tough Questions” above and our AI audience will challenge your speech from 3 different viewpoints.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-3">
                {qaQuestions.map((q, idx) => {
                  const active = idx === selectedQaIdx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedQaIdx(idx);
                        setQaEval(null);
                        setQaAnswer('');
                      }}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-amber-400/10 border-amber-400/50'
                          : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400 mb-1">
                        {q.persona}
                      </div>
                      <p className="text-sm font-semibold text-zinc-100 leading-snug mb-1.5">
                        “{q.question}”
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        <strong>Behind the question:</strong> {q.whyTheyAsk}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7 bg-zinc-950 border border-zinc-800 rounded-2xl p-5 space-y-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    Answer {qaQuestions[selectedQaIdx]?.persona}
                  </span>
                  <p className="text-base font-bold text-white mt-1">
                    “{qaQuestions[selectedQaIdx]?.question}”
                  </p>
                </div>

                <div className="relative">
                  <textarea
                    rows={4}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3.5 pr-14 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-none"
                    placeholder="Type your response or click the mic to answer aloud..."
                    value={qaAnswer}
                    onChange={(e) => setQaAnswer(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => startStudioRecording('qa', true)}
                    className={`absolute bottom-3 right-3 p-2.5 rounded-full transition-colors cursor-pointer ${
                      isRecording
                        ? 'bg-red-500/25 text-red-400 border border-red-500/40'
                        : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                    }`}
                    title={isRecording ? 'Stop & transcribe answer' : 'Speak your answer'}
                  >
                    <Mic className={`w-4 h-4 ${isRecording ? 'animate-pulse' : ''}`} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleEvaluateQa}
                  disabled={isEvaluatingQa || !qaAnswer.trim()}
                  className="px-5 py-2.5 bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 font-bold rounded-xl text-xs flex items-center gap-2 cursor-pointer"
                >
                  {isEvaluatingQa ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {isEvaluatingQa ? 'Grading Response...' : 'Grade My Q&A Answer'}
                </button>

                {qaEval && (
                  <div className="pt-4 border-t border-zinc-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                        Composure & Clarity Score
                      </span>
                      <span className="text-lg font-bold text-amber-400">{qaEval.score}/10</span>
                    </div>
                    <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
                      <strong>What worked:</strong> {qaEval.strengths}
                    </p>
                    <p className="text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-xl p-3">
                      <strong>How to sharpen:</strong> {qaEval.improvement}
                    </p>
                    <div className="bg-amber-400/5 border border-amber-400/25 rounded-xl p-3.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 block mb-1">
                        Model 20-Second Spoken Answer
                      </span>
                      <p className="text-sm text-zinc-100 leading-relaxed">“{qaEval.modelAnswer}”</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. FLASHCARDS */}
      {subTab === 'flashcards' && (
        <div className="max-w-4xl mx-auto bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 md:p-8 shadow-lg">
          {project.elements.length === 0 ? (
            <div className="text-center py-12">
              <Zap className="w-12 h-12 text-amber-400/40 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-zinc-200 mb-1">No Outline Cards Yet</h3>
              <p className="text-sm text-zinc-400">
                Add talking points in Step 2 (Build) to drill them as interactive memory flashcards.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                <div>
                  <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                    <Zap className="w-5 h-5" />
                    Key-Line Memory Drill
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Mastered {masteredCount} of {project.elements.length} lines • Shortcuts: Space to flip, ← / → to navigate
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyNeedsWork((w) => !w);
                      setCardIndex(0);
                      setShowAnswer(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                      onlyNeedsWork
                        ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    {onlyNeedsWork ? 'Showing: Needs Work' : 'Filter: Needs Work'}
                  </button>
                  <span className="text-xs font-semibold text-zinc-400 px-2">
                    {flashcardDeck.length > 0 ? `${safeCardIndex + 1} / ${flashcardDeck.length}` : '0 / 0'}
                  </span>
                </div>
              </div>

              {flashcardDeck.length === 0 ? (
                <div className="bg-zinc-950 border border-emerald-500/30 rounded-2xl p-10 text-center">
                  <Check className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
                  <h3 className="text-zinc-100 font-bold mb-1">All lines marked Got It!</h3>
                  <p className="text-zinc-400 text-sm mb-4">
                    Turn off the "Needs Work" filter to review your full deck again.
                  </p>
                  <button
                    type="button"
                    onClick={() => setOnlyNeedsWork(false)}
                    className="px-4 py-2 bg-zinc-800 text-zinc-200 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Show All Cards
                  </button>
                </div>
              ) : (
                <>
                  <div className="bg-zinc-950 p-6 sm:p-8 rounded-2xl border border-zinc-800 text-center min-h-[280px] flex flex-col justify-center">
                    <div className="flex items-center justify-center gap-2 mb-5">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-400 bg-amber-400/10 px-3 py-1 rounded-full">
                        {currentCard.elementType}
                      </span>
                      {currentCard.mastered && (
                        <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full">
                          Got It ✓
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                      Cue / Rough Idea
                    </div>
                    <p className="text-lg sm:text-xl text-zinc-300 font-medium leading-relaxed mb-6">
                      “{currentCard.originalDraft || currentCard.elementType}”
                    </p>

                    {!showAnswer ? (
                      <button
                        type="button"
                        onClick={() => setShowAnswer(true)}
                        className="mx-auto flex items-center justify-center px-6 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-xl transition-colors font-medium text-sm cursor-pointer"
                      >
                        <Eye className="w-4 h-4 mr-2" />
                        Reveal Spoken Line
                      </button>
                    ) : (
                      <div className="space-y-4">
                        <hr className="border-zinc-800" />
                        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                          Say This Out Loud
                        </div>
                        <p className="text-xl sm:text-2xl text-white font-bold leading-relaxed">
                          “{currentCard.persuasiveAlternative}”
                        </p>
                        {currentCard.boldPromise && (
                          <div className="bg-zinc-900/70 p-3 rounded-xl border border-zinc-800 inline-block max-w-xl text-xs text-zinc-300">
                            <strong className="text-amber-400 mr-1.5">Takeaway:</strong>
                            {currentCard.boldPromise}
                          </div>
                        )}
                        <div className="flex justify-center gap-3 pt-2">
                          <button
                            type="button"
                            onClick={() => toggleMastered(currentCard.id, false)}
                            className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-amber-400/50 text-xs font-semibold text-zinc-300 cursor-pointer"
                          >
                            Needs Work
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleMastered(currentCard.id, true)}
                            className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 hover:bg-emerald-500/30 text-xs font-semibold text-emerald-300 cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Got It
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-between items-center mt-6">
                    <button
                      type="button"
                      onClick={prevCard}
                      className="flex items-center px-4 py-2 text-zinc-400 hover:text-amber-400 hover:bg-amber-400/10 rounded-xl transition-colors text-sm cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4 mr-1" /> Prev
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCardIndex(Math.floor(Math.random() * flashcardDeck.length));
                        setShowAnswer(false);
                      }}
                      className="p-2.5 text-zinc-400 hover:text-amber-400 bg-zinc-950 rounded-full border border-zinc-800 hover:border-amber-400/40 cursor-pointer"
                      title="Shuffle card"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={nextCard}
                      className="flex items-center px-4 py-2 text-zinc-400 hover:text-amber-400 hover:bg-amber-400/10 rounded-xl transition-colors text-sm cursor-pointer"
                    >
                      Next <ChevronRight className="w-4 h-4 ml-1" />
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Bottom CTA */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onGoToExport}
          className="py-3 px-6 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold rounded-xl transition-colors flex items-center gap-2 shadow-[0_0_20px_rgba(251,191,36,0.18)] cursor-pointer text-sm"
        >
          Print Cue Cards, Slides & Export
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
