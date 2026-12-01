import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Plus,
  Sparkles,
  Loader2,
  Trash2,
  Edit3,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Lock,
  Unlock,
  Check,
  Lightbulb,
  BookOpen,
  AlertCircle,
  Volume2,
  Square,
} from 'lucide-react';
import { FRAMEWORKS } from '../data/frameworks';
import { persuadeDraft, synthesizeSpeechAudio } from '../services/api';
import { extractDataPlaceholders, sortElementsByFramework } from '../utils/speechMetrics';
import {
  AgitationLevel,
  BenefitClarity,
  GroqTextModel,
  PersuasionOption,
  SpeechElement,
  SpeechProject,
} from '../types/speech';

interface BuildStepProps {
  project: SpeechProject;
  activeModel: GroqTextModel;
  onUpdateProject: (patch: Partial<SpeechProject>) => void;
  onGoToScript: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const AGITATION_OPTIONS: Array<{ value: AgitationLevel; label: string; hint: string }> = [
  { value: 'Low (Factual)', label: 'Factual', hint: 'Calm & data-led' },
  { value: 'Moderate', label: 'Balanced', hint: 'Clear stakes' },
  { value: 'High (Emotional)', label: 'High Emotion', hint: 'Urgent & vivid' },
];

const CLARITY_OPTIONS: Array<{ value: BenefitClarity; label: string; hint: string }> = [
  { value: 'Implied', label: 'Subtle', hint: 'Natural takeaway' },
  { value: 'Explicit', label: 'Clear', hint: 'Direct benefit' },
  { value: 'Massive Return', label: 'Bold Return', hint: 'Big payoff' },
];

function renderHighlightedPlaceholders(
  text: string,
  onPlaceholderClick?: (tag: string) => void
): React.ReactNode {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      if (onPlaceholderClick) {
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlaceholderClick(part);
            }}
            title="Click to fill in this placeholder"
            className="inline-block mx-0.5 px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-dashed border-rose-400/60 text-rose-200 text-xs font-semibold align-baseline cursor-pointer transition-colors"
          >
            {part}
          </button>
        );
      }
      return (
        <span
          key={idx}
          className="inline-block mx-0.5 px-1.5 py-0.5 rounded bg-rose-500/15 border border-dashed border-rose-400/50 text-rose-300 text-xs font-semibold align-baseline"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const BuildStep: React.FC<BuildStepProps> = ({
  project,
  activeModel,
  onUpdateProject,
  onGoToScript,
  onNotify,
}) => {
  const framework = FRAMEWORKS[project.frameworkId];
  const steps = framework.steps;

  const [selectedStepId, setSelectedStepId] = useState<string>(steps[0].id);
  const activeStep = steps.find((s) => s.id === selectedStepId) || steps[0];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [inlineEditCardId, setInlineEditCardId] = useState<string | null>(null);
  const [originalDraft, setOriginalDraft] = useState('');
  const [persuasiveAlternative, setPersuasiveAlternative] = useState('');
  const [boldPromise, setBoldPromise] = useState('');
  const [agitationLevel, setAgitationLevel] = useState<AgitationLevel>('Moderate');
  const [benefitClarity, setBenefitClarity] = useState<BenefitClarity>('Explicit');

  const [pinAlternative, setPinAlternative] = useState(false);
  const [pinPromise, setPinPromise] = useState(false);

  const [isPersuading, setIsPersuading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [coachingTip, setCoachingTip] = useState('');
  const [generatedOptions, setGeneratedOptions] = useState<PersuasionOption[] | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'selected'>('all');

  // Click-to-fill placeholder state
  const [quickFill, setQuickFill] = useState<{
    target: 'banner' | string;
    tag: string;
    value: string;
  } | null>(null);

  // Quick Voice Preview State
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const stopPreviewAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => stopPreviewAudio();
  }, []);

  const syncEditingElement = useCallback(
    (targetId: string, patch: Partial<SpeechElement>) => {
      const updated = project.elements.map((el) =>
        el.id === targetId ? { ...el, ...patch } : el
      );
      onUpdateProject({ elements: updated });
    },
    [project.elements, onUpdateProject]
  );

  const loadBlockIntoEditor = useCallback((el: SpeechElement) => {
    setEditingId(el.id);
    setSelectedStepId(el.stepId);
    setOriginalDraft(el.originalDraft);
    setPersuasiveAlternative(el.persuasiveAlternative);
    setBoldPromise(el.boldPromise);
    setAgitationLevel(el.agitationLevel);
    setBenefitClarity(el.benefitClarity);
    setPinAlternative(false);
    setPinPromise(false);
    setGeneratedOptions(null);
    setCoachingTip('');
    setAiError('');
  }, []);

  const openBlankAddMode = useCallback((stepId: string) => {
    setEditingId(null);
    setInlineEditCardId(null);
    setSelectedStepId(stepId);
    setOriginalDraft('');
    setPersuasiveAlternative('');
    setBoldPromise('');
    setAgitationLevel('Moderate');
    setBenefitClarity('Explicit');
    setPinAlternative(false);
    setPinPromise(false);
    setGeneratedOptions(null);
    setCoachingTip('');
    setAiError('');
  }, []);

  const selectStep = useCallback(
    (stepId: string) => {
      setInlineEditCardId(null);
      const existing = project.elements.find((e) => e.stepId === stepId);
      if (existing) {
        loadBlockIntoEditor(existing);
      } else {
        openBlankAddMode(stepId);
      }
    },
    [project.elements, loadBlockIntoEditor, openBlankAddMode]
  );

  useEffect(() => {
    const firstStep = steps[0];
    const matchForFirst = project.elements.find((e) => e.stepId === firstStep.id);
    const initialEl = matchForFirst || project.elements[0];
    if (initialEl) {
      loadBlockIntoEditor(initialEl);
    } else {
      openBlankAddMode(firstStep.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.frameworkId]);

  const handlePreviewVoice = async (key: string, text: string) => {
    if (!text.trim()) return;
    if (playingId === key) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    setPlayingId(key);

    try {
      const { blob } = await synthesizeSpeechAudio({
        text: text.trim(),
        voice: 'troy',
        audition: true,
      });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        onNotify('info', 'Playing offline browser voice (Orpheus unavailable).');
        const u = new SpeechSynthesisUtterance(text.trim());
        u.onend = () => setPlayingId(null);
        u.onerror = () => setPlayingId(null);
        window.speechSynthesis.speak(u);
      } else {
        setPlayingId(null);
      }
    }
  };

  const applyTuningCombination = (
    nextAgitation: AgitationLevel,
    nextClarity: BenefitClarity,
    optionsList: PersuasionOption[] | null
  ) => {
    if (!optionsList || optionsList.length === 0) return;
    const match =
      optionsList.find(
        (opt) => opt.agitationLevel === nextAgitation && opt.benefitClarity === nextClarity
      ) ||
      optionsList.find((opt) => opt.agitationLevel === nextAgitation) ||
      optionsList[0];

    if (!match) return;
    const nextAlt = !pinAlternative ? match.persuasiveAlternative : persuasiveAlternative;
    const nextPromise = !pinPromise ? match.boldPromise : boldPromise;

    if (!pinAlternative) setPersuasiveAlternative(match.persuasiveAlternative);
    if (!pinPromise) setBoldPromise(match.boldPromise);

    if (editingId) {
      syncEditingElement(editingId, {
        agitationLevel: nextAgitation,
        benefitClarity: nextClarity,
        persuasiveAlternative: nextAlt,
        boldPromise: nextPromise,
      });
    }
  };

  const handlePersuade = async () => {
    const seedDraft = originalDraft.trim() || persuasiveAlternative.trim();
    if (!seedDraft) return;
    if (!originalDraft.trim()) {
      setOriginalDraft(seedDraft);
    }
    setIsPersuading(true);
    setAiError('');

    try {
      const response = await persuadeDraft({
        originalDraft: seedDraft,
        elementType: activeStep.label,
        stepGuidance: activeStep.guidance,
        topic: project.topic,
        audience: project.audience,
        tone: project.tone,
        frameworkName: framework.name,
        model: activeModel,
      });

      const options = Array.isArray(response?.options) ? response.options : [];
      if (options.length === 0) {
        throw new Error('AI returned no rewrite options. Try rephrasing your rough draft.');
      }

      setGeneratedOptions(options);
      setCoachingTip(response.coachingTip || '');
      applyTuningCombination(agitationLevel, benefitClarity, options);
      onNotify('success', 'Generated 9 tuned versions—switch sliders to compare!');
    } catch (err: any) {
      const msg = err?.message || 'Failed to enhance draft.';
      setAiError(msg);
      onNotify('error', msg);
    } finally {
      setIsPersuading(false);
    }
  };

  const handleApplyQuickFill = () => {
    if (!quickFill || !quickFill.value.trim()) return;
    const replacement = quickFill.value.trim();

    const updated = project.elements.map((el) => {
      if (quickFill.target !== 'banner' && el.id !== quickFill.target) {
        return el;
      }
      const nextAlt = el.persuasiveAlternative.split(quickFill.tag).join(replacement);
      const nextPromise = el.boldPromise.split(quickFill.tag).join(replacement);
      if (editingId === el.id) {
        setPersuasiveAlternative(nextAlt);
        setBoldPromise(nextPromise);
      }
      return {
        ...el,
        persuasiveAlternative: nextAlt,
        boldPromise: nextPromise,
      };
    });

    onUpdateProject({ elements: updated });
    onNotify('success', `Replaced ${quickFill.tag} with "${replacement}"`);
    setQuickFill(null);
  };

  const handleSaveBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!originalDraft.trim() && !persuasiveAlternative.trim()) return;

    const spokenText = (persuasiveAlternative || originalDraft).trim();
    const draftText = (originalDraft || persuasiveAlternative).trim();

    if (editingId) {
      const updated = project.elements.map((el) =>
        el.id === editingId
          ? {
              ...el,
              stepId: activeStep.id,
              elementType: activeStep.label,
              originalDraft: draftText,
              persuasiveAlternative: spokenText,
              agitationLevel,
              benefitClarity,
              boldPromise: boldPromise.trim(),
            }
          : el
      );
      const sorted = sortElementsByFramework(updated, project.frameworkId);
      onUpdateProject({ elements: sorted });

      const currentIdx = steps.findIndex((s) => s.id === activeStep.id);
      const nextStep = steps[currentIdx + 1];
      if (nextStep) {
        selectStep(nextStep.id);
        onNotify('success', `Saved "${activeStep.shortLabel}" → moved to ${nextStep.label}`);
      } else {
        onNotify('success', `Saved "${activeStep.shortLabel}" — all sections ready!`);
      }
    } else {
      const newEl: SpeechElement = {
        id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        stepId: activeStep.id,
        elementType: activeStep.label,
        originalDraft: draftText,
        persuasiveAlternative: spokenText,
        agitationLevel,
        benefitClarity,
        boldPromise: boldPromise.trim(),
        mastered: false,
        dateAdded: new Date().toLocaleDateString(),
      };

      const nextElements = sortElementsByFramework(
        [...project.elements, newEl],
        project.frameworkId
      );
      onUpdateProject({ elements: nextElements });

      const currentIdx = steps.findIndex((s) => s.id === activeStep.id);
      const nextStep = steps[currentIdx + 1];
      onNotify('success', `Added to ${activeStep.label}`);
      if (nextStep) {
        const nextExisting = nextElements.find((el) => el.stepId === nextStep.id);
        if (nextExisting) {
          loadBlockIntoEditor(nextExisting);
        } else {
          openBlankAddMode(nextStep.id);
        }
      } else {
        loadBlockIntoEditor(newEl);
      }
    }
  };

  const handleDeleteBlock = (id: string) => {
    const remaining = project.elements.filter((el) => el.id !== id);
    onUpdateProject({ elements: remaining });
    if (inlineEditCardId === id) setInlineEditCardId(null);
    if (editingId === id) {
      const anotherForStep = remaining.find((el) => el.stepId === activeStep.id);
      if (anotherForStep) {
        loadBlockIntoEditor(anotherForStep);
      } else {
        openBlankAddMode(activeStep.id);
      }
    }
  };

  const handleMoveBlock = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= project.elements.length) return;
    const copy = [...project.elements];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    onUpdateProject({ elements: copy });
  };

  const coveredStepIds = new Set(project.elements.map((e) => e.stepId));
  const completenessPct = Math.round((coveredStepIds.size / steps.length) * 100);
  const existingForActiveStep = project.elements.filter((e) => e.stepId === activeStep.id);

  const visibleElements =
    filterMode === 'selected' ? existingForActiveStep : project.elements;

  const outlinePlaceholders = Array.from(
    new Set(
      project.elements.flatMap((el) => [
        ...extractDataPlaceholders(el.persuasiveAlternative),
        ...extractDataPlaceholders(el.boldPromise),
      ])
    )
  );

  return (
    <div className="space-y-6">
      {/* Guided Section Roadmap Bar */}
      <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">
              {framework.name} — Section Roadmap
            </h2>
            <p className="text-xs text-zinc-400">
              Click any section pill—or any card on the right—to edit, tune, or add talking points.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-32 h-2 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${completenessPct}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-zinc-300">
              {coveredStepIds.size}/{steps.length} sections
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {steps.map((s) => {
            const count = project.elements.filter((e) => e.stepId === s.id).length;
            const isSelected = s.id === activeStep.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => selectStep(s.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-amber-400 text-amber-950 border-amber-300 font-bold shadow-[0_0_12px_rgba(251,191,36,0.18)]'
                    : count > 0
                      ? 'bg-zinc-950 border-emerald-500/30 text-zinc-200 hover:border-amber-400/40'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                {count > 0 && !isSelected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{s.label}</span>
                {count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      isSelected ? 'bg-amber-950/20 text-amber-950' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Guided Block Composer */}
        <div className="lg:col-span-5 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                  editingId
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                }`}
              >
                {editingId ? 'Editing Existing Block' : 'Adding New Block'}
              </span>
              {editingId && (
                <span className="text-[11px] text-emerald-400 font-medium">Auto-saved ✓</span>
              )}
            </div>

            {editingId ? (
              <button
                type="button"
                onClick={() => openBlankAddMode(activeStep.id)}
                className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 cursor-pointer font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Add Another Block
              </button>
            ) : (
              existingForActiveStep.length > 0 && (
                <button
                  type="button"
                  onClick={() => loadBlockIntoEditor(existingForActiveStep[0])}
                  className="text-xs text-sky-300 hover:text-sky-200 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 cursor-pointer font-medium"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Saved Block
                </button>
              )
            )}
          </div>

          <h3 className="text-amber-400 font-semibold flex items-center text-lg mb-4">
            {editingId ? <Edit3 className="w-5 h-5 mr-2 shrink-0" /> : <Plus className="w-5 h-5 mr-2 shrink-0" />}
            {activeStep.label}
          </h3>

          <div className="bg-amber-400/5 border border-amber-400/20 rounded-xl p-3.5 mb-5">
            <p className="text-xs text-zinc-200 leading-relaxed mb-1">{activeStep.guidance}</p>
            <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5 font-medium">
              <Lightbulb className="w-3.5 h-3.5 shrink-0" />
              Ask yourself: {activeStep.askYourself}
            </p>
          </div>

          <form onSubmit={handleSaveBlock} className="space-y-4">
            <div>
              <label className="block text-zinc-300 text-xs font-bold uppercase tracking-wider mb-1.5">
                A. Your Rough Idea
              </label>
              <div className="relative">
                <textarea
                  rows={2}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-3.5 pr-28 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-none"
                  placeholder={activeStep.placeholder}
                  value={originalDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOriginalDraft(val);
                    if (editingId) syncEditingElement(editingId, { originalDraft: val });
                  }}
                />
                <button
                  type="button"
                  onClick={handlePersuade}
                  disabled={(!originalDraft.trim() && !persuasiveAlternative.trim()) || isPersuading}
                  className="absolute right-2 top-2 bottom-2 px-3 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 text-xs font-semibold rounded-lg flex items-center transition-colors disabled:opacity-40 cursor-pointer"
                >
                  {isPersuading ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Enhance
                </button>
              </div>
            </div>

            {aiError && (
              <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-300">{aiError}</p>
              </div>
            )}

            {coachingTip && (
              <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-xs text-emerald-200">
                <strong className="text-emerald-400">Coach Tip:</strong> {coachingTip}
              </div>
            )}

            <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-300 text-xs font-bold uppercase tracking-wider">
                  B. Tune Delivery Style
                </span>
                {generatedOptions ? (
                  <span className="text-[11px] text-emerald-400 font-semibold">
                    Live AI variations active
                  </span>
                ) : (
                  <span className="text-[11px] text-zinc-500">
                    Click Enhance to generate 9 tuned lines
                  </span>
                )}
              </div>

              <div>
                <div className="text-[11px] text-zinc-400 mb-1.5">Emotional Intensity</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {AGITATION_OPTIONS.map((opt) => {
                    const active = agitationLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setAgitationLevel(opt.value);
                          if (generatedOptions) {
                            applyTuningCombination(opt.value, benefitClarity, generatedOptions);
                          } else if (editingId) {
                            syncEditingElement(editingId, { agitationLevel: opt.value });
                          }
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[10px] opacity-75">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-zinc-400 mb-1.5">Benefit Clarity</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CLARITY_OPTIONS.map((opt) => {
                    const active = benefitClarity === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setBenefitClarity(opt.value);
                          if (generatedOptions) {
                            applyTuningCombination(agitationLevel, opt.value, generatedOptions);
                          } else if (editingId) {
                            syncEditingElement(editingId, { benefitClarity: opt.value });
                          }
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[10px] opacity-75">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-zinc-300 text-xs font-bold uppercase tracking-wider">
                  C. Spoken Line (Say This Out Loud)
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!persuasiveAlternative.trim()}
                    onClick={() => handlePreviewVoice('composer', persuasiveAlternative)}
                    className="flex items-center text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 hover:text-amber-300 disabled:opacity-40 cursor-pointer"
                    title="Hear how this line sounds aloud"
                  >
                    {playingId === 'composer' ? (
                      <Square className="w-3 h-3 mr-1 text-red-400" />
                    ) : (
                      <Volume2 className="w-3 h-3 mr-1 text-amber-400" />
                    )}
                    {playingId === 'composer' ? 'Stop' : 'Hear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinAlternative((p) => !p)}
                    className={`flex items-center text-[11px] px-2 py-0.5 rounded transition-colors cursor-pointer ${
                      pinAlternative
                        ? 'bg-amber-400/20 text-amber-300'
                        : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {pinAlternative ? <Lock className="w-3 h-3 mr-1" /> : <Unlock className="w-3 h-3 mr-1" />}
                    {pinAlternative ? 'Pinned' : 'Pin Edit'}
                  </button>
                </div>
              </div>
              <textarea
                rows={3}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-none"
                placeholder="Click 'Enhance' above to generate a natural spoken line, or write your own..."
                value={persuasiveAlternative}
                onChange={(e) => {
                  const val = e.target.value;
                  setPersuasiveAlternative(val);
                  if (editingId) syncEditingElement(editingId, { persuasiveAlternative: val });
                }}
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-zinc-400 text-xs font-medium">
                  Key Takeaway or Bold Promise (Optional)
                </label>
                <button
                  type="button"
                  onClick={() => setPinPromise((p) => !p)}
                  className={`flex items-center text-[11px] px-2 py-0.5 rounded transition-colors cursor-pointer ${
                    pinPromise
                      ? 'bg-amber-400/20 text-amber-300'
                      : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {pinPromise ? <Lock className="w-3 h-3 mr-1" /> : <Unlock className="w-3 h-3 mr-1" />}
                  {pinPromise ? 'Pinned' : 'Pin Edit'}
                </button>
              </div>
              <textarea
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-none"
                placeholder="What specific proof, benefit, or guarantee backs this up?"
                value={boldPromise}
                onChange={(e) => {
                  const val = e.target.value;
                  setBoldPromise(val);
                  if (editingId) syncEditingElement(editingId, { boldPromise: val });
                }}
              />
            </div>

            <button
              type="submit"
              disabled={!originalDraft.trim() && !persuasiveAlternative.trim()}
              className="w-full py-3 bg-amber-400 hover:bg-amber-500 disabled:opacity-40 text-amber-950 rounded-xl font-bold transition-colors shadow-[0_0_15px_rgba(251,191,36,0.12)] cursor-pointer text-sm"
            >
              {editingId ? 'Done — Move to Next Section →' : `Add to ${activeStep.shortLabel}`}
            </button>
          </form>
        </div>

        {/* Right Column: Ordered Speech Outline */}
        <div className="lg:col-span-7 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg flex flex-col min-h-[620px] max-h-[780px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 shrink-0">
            <div>
              <h3 className="text-amber-400 font-semibold flex items-center text-lg">
                <BookOpen className="w-5 h-5 mr-2" />
                Your Speech Outline ({project.elements.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Click any <span className="text-rose-300">[placeholder]</span> to fill it in, click pencil/double-click to edit inline, or click a card to tune on the left.
              </p>
            </div>

            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  filterMode === 'all' ? 'bg-amber-400 text-amber-950 font-bold' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                All Steps
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('selected')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  filterMode === 'selected' ? 'bg-amber-400 text-amber-950 font-bold' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {activeStep.shortLabel} Only
              </button>
            </div>
          </div>

          {outlinePlaceholders.length > 0 && (
            <div className="mb-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-200 shrink-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-rose-300 mr-1">Click a placeholder to fill it in:</strong>
                {outlinePlaceholders.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuickFill({ target: 'banner', tag, value: '' })}
                    className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-dashed border-rose-400/60 text-rose-200 font-semibold cursor-pointer transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>

              {quickFill?.target === 'banner' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-rose-300 font-semibold">Replace {quickFill.tag}:</span>
                  <input
                    autoFocus
                    type="text"
                    value={quickFill.value}
                    onChange={(e) => setQuickFill({ ...quickFill, value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyQuickFill();
                      } else if (e.key === 'Escape') {
                        setQuickFill(null);
                      }
                    }}
                    placeholder="Type real number or fact..."
                    className="flex-1 min-w-[160px] bg-zinc-950 border border-rose-400/40 rounded-lg px-2.5 py-1 text-xs text-zinc-100 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyQuickFill}
                    className="px-3 py-1 rounded-lg bg-amber-400 text-amber-950 font-bold text-xs cursor-pointer"
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickFill(null)}
                    className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto pr-1 space-y-3 custom-scrollbar min-h-0">
            {visibleElements.length === 0 ? (
              <div className="border border-dashed border-zinc-800 rounded-2xl h-full min-h-[340px] flex flex-col items-center justify-center text-center p-8 bg-zinc-950/40">
                <BookOpen className="w-10 h-10 text-zinc-700 mb-3" />
                <p className="text-zinc-300 font-medium text-sm mb-1">
                  {project.elements.length === 0
                    ? 'Your speech outline is empty'
                    : `No blocks yet for "${activeStep.label}"`}
                </p>
                <p className="text-zinc-500 text-xs max-w-sm">
                  Write a rough idea on the left and click Enhance, or go back to Step 1 and run AI Kickstart to fill all sections automatically.
                </p>
              </div>
            ) : (
              visibleElements.map((el) => {
                const fullIndex = project.elements.findIndex((item) => item.id === el.id);
                const isEditingThis = editingId === el.id;
                const isInlineEditing = inlineEditCardId === el.id;
                const isPlayingThis = playingId === el.id;

                return (
                  <div
                    key={el.id}
                    onClick={() => loadBlockIntoEditor(el)}
                    className={`bg-zinc-950/90 p-4 sm:p-5 rounded-2xl border transition-colors cursor-pointer ${
                      isEditingThis
                        ? 'border-amber-400/60 ring-1 ring-amber-400/30'
                        : 'border-zinc-800/90 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 bg-amber-400/10 px-2.5 py-1 rounded-lg">
                          {el.elementType}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {el.agitationLevel.split(' ')[0]} • {el.benefitClarity}
                        </span>
                        {isEditingThis && (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30">
                            ← Editing
                          </span>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handlePreviewVoice(el.id, el.persuasiveAlternative)}
                          className="p-1.5 text-zinc-500 hover:text-amber-400 rounded-lg hover:bg-zinc-900 cursor-pointer"
                          title={isPlayingThis ? 'Stop playback' : 'Hear spoken line'}
                        >
                          {isPlayingThis ? (
                            <Square className="w-3.5 h-3.5 text-red-400" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveBlock(fullIndex, -1)}
                          disabled={fullIndex <= 0}
                          className="p-1.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30 rounded-lg hover:bg-zinc-900 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveBlock(fullIndex, 1)}
                          disabled={fullIndex === project.elements.length - 1}
                          className="p-1.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30 rounded-lg hover:bg-zinc-900 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            loadBlockIntoEditor(el);
                            setInlineEditCardId((curr) => (curr === el.id ? null : el.id));
                          }}
                          className={`p-1.5 rounded-lg hover:bg-zinc-900 cursor-pointer ${
                            isInlineEditing
                              ? 'text-amber-400 bg-amber-400/10'
                              : 'text-zinc-500 hover:text-amber-400'
                          }`}
                          title={isInlineEditing ? 'Finish inline edit' : 'Edit text directly on this card'}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBlock(el.id)}
                          className="p-1.5 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-900 cursor-pointer"
                          title="Delete block"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isInlineEditing ? (
                      <div
                        className="space-y-2.5 mb-2"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
                            Spoken Line (Auto-saves as you type)
                          </label>
                          <textarea
                            autoFocus
                            rows={3}
                            value={el.persuasiveAlternative}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPersuasiveAlternative(val);
                              syncEditingElement(el.id, { persuasiveAlternative: val });
                            }}
                            className="w-full bg-zinc-900 border border-amber-400/40 rounded-xl p-2.5 text-sm text-zinc-100 focus:outline-none resize-y"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                            Takeaway / Bold Promise
                          </label>
                          <textarea
                            rows={2}
                            value={el.boldPromise}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBoldPromise(val);
                              syncEditingElement(el.id, { boldPromise: val });
                            }}
                            placeholder="Optional takeaway or promise..."
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2.5 text-xs text-zinc-200 focus:outline-none resize-y"
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setInlineEditCardId(null)}
                            className="px-3 py-1 rounded-lg bg-amber-400 text-amber-950 font-bold text-xs cursor-pointer"
                          >
                            Done Editing
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            loadBlockIntoEditor(el);
                            setInlineEditCardId(el.id);
                          }}
                          title="Double-click to edit text right here"
                          className="text-zinc-100 font-medium text-sm sm:text-base leading-relaxed mb-2"
                        >
                          “{renderHighlightedPlaceholders(el.persuasiveAlternative, (tag) =>
                            setQuickFill({ target: el.id, tag, value: '' })
                          )}”
                        </p>

                        {el.originalDraft && el.originalDraft !== el.persuasiveAlternative && (
                          <p className="text-xs text-zinc-500 mb-2">
                            <span className="uppercase font-semibold tracking-wider text-zinc-600 mr-1.5">
                              From rough draft:
                            </span>
                            {el.originalDraft}
                          </p>
                        )}

                        {el.boldPromise && (
                          <div className="mt-2 bg-zinc-900/70 rounded-xl px-3 py-2 border border-zinc-800/80 text-xs text-zinc-300">
                            <span className="text-amber-400/90 font-bold uppercase tracking-wider mr-1.5">
                              Takeaway:
                            </span>
                            {renderHighlightedPlaceholders(el.boldPromise, (tag) =>
                              setQuickFill({ target: el.id, tag, value: '' })
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Per-Card Inline Quick-Fill for Placeholders */}
                    {quickFill?.target === el.id && (
                      <div
                        onClick={(ev) => ev.stopPropagation()}
                        className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center gap-2"
                      >
                        <span className="text-xs text-rose-200 font-semibold">
                          Fill {quickFill.tag}:
                        </span>
                        <input
                          autoFocus
                          type="text"
                          value={quickFill.value}
                          onChange={(e) => setQuickFill({ ...quickFill, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleApplyQuickFill();
                            } else if (e.key === 'Escape') {
                              setQuickFill(null);
                            }
                          }}
                          placeholder="Type real stat or fact..."
                          className="flex-1 min-w-[140px] bg-zinc-950 border border-rose-400/40 rounded-lg px-2.5 py-1 text-xs text-zinc-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleApplyQuickFill}
                          className="px-3 py-1 rounded-lg bg-amber-400 text-amber-950 font-bold text-xs cursor-pointer"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => setQuickFill(null)}
                          className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="pt-4 mt-4 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-zinc-400">
              {project.elements.length === 0
                ? 'Add at least 1 block to generate a full spoken script.'
                : `${project.elements.length} outline block${project.elements.length === 1 ? '' : 's'} ready to weave into a script.`}
            </div>
            <button
              type="button"
              onClick={onGoToScript}
              className="py-2.5 px-5 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm shadow-[0_0_15px_rgba(251,191,36,0.15)]"
            >
              Continue to Script Studio
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
