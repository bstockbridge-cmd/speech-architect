import React, { useRef, useState } from 'react';
import {
  Compass,
  Sparkles,
  ArrowRight,
  Clock,
  Users,
  Target,
  Loader2,
  BookOpen,
  Check,
  AlertCircle,
  Camera,
  RotateCcw,
} from 'lucide-react';
import { FRAMEWORKS, TONE_OPTIONS } from '../data/frameworks';
import { extractBriefFromImage, generateStarterOutline } from '../services/api';
import { compressImageToDataUrl } from '../utils/clipboard';
import {
  AgitationLevel,
  BenefitClarity,
  FrameworkId,
  GroqTextModel,
  SpeechElement,
  SpeechProject,
} from '../types/speech';

interface PlanStepProps {
  project: SpeechProject;
  activeModel: GroqTextModel;
  onUpdateProject: (patch: Partial<SpeechProject>) => void;
  onGoToBuild: () => void;
  onLoadSample: (index: number) => void;
  onRequestReset: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const PlanStep: React.FC<PlanStepProps> = ({
  project,
  activeModel,
  onUpdateProject,
  onGoToBuild,
  onLoadSample,
  onRequestReset,
  onNotify,
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);

  const selectedFramework = FRAMEWORKS[project.frameworkId];
  const estimatedTargetWords = project.targetMinutes * 140;

  const handleFrameworkChange = (frameworkId: FrameworkId) => {
    onUpdateProject({ frameworkId });
  };

  const handleVisionUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setIsScanningImage(true);

    try {
      const imageDataUrl = await compressImageToDataUrl(file);
      const extracted = await extractBriefFromImage({ imageDataUrl });

      const pointsBlock =
        extracted.keyPoints.length > 0
          ? `\n\nKey points from image:\n• ${extracted.keyPoints.join('\n• ')}`
          : '';

      onUpdateProject({
        title: extracted.title || project.title,
        topic: `${extracted.topic}${pointsBlock}`.trim(),
        audience: extracted.audience || project.audience,
        goal: extracted.goal || project.goal,
        frameworkId: extracted.suggestedFramework || project.frameworkId,
      });

      onNotify(
        'success',
        'Notes scanned with Qwen 3.8 Vision! Review your brief and click AI Kickstart.'
      );
    } catch (err: any) {
      const msg = err?.message || 'Could not scan image notes.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setIsScanningImage(false);
      e.target.value = '';
    }
  };

  const handleAiKickstart = async () => {
    if (!project.topic.trim()) {
      setErrorMsg('Write a quick topic or idea first (or scan a photo of your notes) so the AI knows what your speech is about.');
      return;
    }

    setErrorMsg('');
    setIsGenerating(true);

    try {
      const result = await generateStarterOutline({
        topic: project.topic.trim(),
        audience: project.audience.trim() || 'Classmates and instructor',
        goal: project.goal.trim() || 'Keep the audience engaged and persuade them clearly',
        tone: project.tone,
        targetMinutes: project.targetMinutes,
        frameworkName: selectedFramework.name,
        steps: selectedFramework.steps,
        model: activeModel,
      });

      const validAgitations: AgitationLevel[] = ['Low (Factual)', 'Moderate', 'High (Emotional)'];
      const validClarities: BenefitClarity[] = ['Implied', 'Explicit', 'Massive Return'];

      const mappedElements: SpeechElement[] = (result.elements || []).map((item, idx) => {
        const fallbackStep = selectedFramework.steps[idx] || selectedFramework.steps[0];
        const matchedStep =
          selectedFramework.steps.find((s) => s.id === item.stepId) || fallbackStep;

        return {
          id: `el-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          stepId: matchedStep.id,
          elementType: matchedStep.label,
          originalDraft: String(item.originalDraft || ''),
          persuasiveAlternative: String(item.persuasiveAlternative || item.originalDraft || ''),
          boldPromise: String(item.boldPromise || ''),
          agitationLevel: validAgitations.includes(item.agitationLevel as AgitationLevel)
            ? (item.agitationLevel as AgitationLevel)
            : 'Moderate',
          benefitClarity: validClarities.includes(item.benefitClarity as BenefitClarity)
            ? (item.benefitClarity as BenefitClarity)
            : 'Explicit',
          mastered: false,
          dateAdded: new Date().toLocaleDateString(),
        };
      });

      onUpdateProject({
        title:
          project.title === 'Untitled Speech' ||
          project.title === 'My First Speech' ||
          project.title.startsWith('Speech #')
            ? result.title || project.title
            : project.title,
        elements: mappedElements,
      });

      onNotify('success', `Starter outline created with ${mappedElements.length} sections!`);
      onGoToBuild();
    } catch (err: any) {
      const msg = err?.message || 'Failed to generate starter outline.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Student Onboarding Helper */}
      <div className="bg-gradient-to-r from-amber-400/10 via-zinc-900/70 to-zinc-900/50 border border-amber-400/25 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Compass className="w-5 h-5 text-amber-400" />
            Step 1: Plan Your Speech Brief
          </h1>
          <p className="text-zinc-400 text-sm mt-1">
            Type your idea or scan a photo of your notes/rubric, pick a structure, and click AI Kickstart.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onLoadSample(0)}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400" />
            Try Example Pitch
          </button>
          <button
            type="button"
            onClick={() => onLoadSample(1)}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400" />
            Try Class Talk
          </button>
          {(project.topic.trim() || project.elements.length > 0 || project.script.trim()) && (
            <button
              type="button"
              onClick={onRequestReset}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-red-500/10 border border-zinc-700 hover:border-red-500/40 text-xs font-medium text-zinc-300 hover:text-red-300 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Start Over
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Speech Brief Form */}
        <div className="lg:col-span-6 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-amber-400 font-semibold text-base flex items-center gap-2">
              <Target className="w-4 h-4" />
              Your Speech Details
            </h2>

            {/* Qwen 3.8 Vision Notes / Slide Importer */}
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isScanningImage}
              className="px-3 py-1.5 rounded-xl bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Upload a photo of handwritten notes, an assignment prompt, or a slide"
            >
              {isScanningImage ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              {isScanningImage ? 'Scanning Image...' : 'Scan Notes / Rubric (Vision)'}
            </button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={handleVisionUpload}
              className="hidden"
            />
          </div>

          <div>
            <label className="block text-zinc-300 text-sm font-medium mb-1.5">
              Speech Title
            </label>
            <input
              type="text"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50"
              placeholder="e.g. Why Our Campus Needs Solar Study Pods"
              value={project.title}
              onChange={(e) => onUpdateProject({ title: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-zinc-300 text-sm font-medium mb-1.5">
              Topic or Core Idea <span className="text-amber-400">*</span>
            </label>
            <textarea
              rows={4}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 resize-y custom-scrollbar"
              placeholder="What is the main message, proposal, or story you want to share? (1-2 rough sentences—or scan your notes above!)"
              value={project.topic}
              onChange={(e) => {
                setErrorMsg('');
                onUpdateProject({ topic: e.target.value });
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-zinc-300 text-sm font-medium mb-1.5 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-zinc-400" />
                Who is listening?
              </label>
              <input
                type="text"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 text-sm"
                placeholder="e.g. Biology class, Hackathon judges"
                value={project.audience}
                onChange={(e) => onUpdateProject({ audience: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-zinc-300 text-sm font-medium mb-1.5">
                What should they do/feel after?
              </label>
              <input
                type="text"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/50 text-sm"
                placeholder="e.g. Vote yes, remember key takeaway"
                value={project.goal}
                onChange={(e) => onUpdateProject({ goal: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-300 text-sm font-medium mb-2">
              Speaking Tone
            </label>
            <div className="grid grid-cols-2 gap-2">
              {TONE_OPTIONS.map((tone) => {
                const active = project.tone === tone;
                return (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => onUpdateProject({ tone })}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors text-left cursor-pointer ${
                      active
                        ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    {tone}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-zinc-300 text-sm font-medium flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                Target Length: <span className="text-amber-400 font-bold">{project.targetMinutes} min</span>
              </label>
              <span className="text-xs text-zinc-500">≈ {estimatedTargetWords} words at normal pace</span>
            </div>
            <input
              type="range"
              min={1}
              max={15}
              step={1}
              value={project.targetMinutes}
              onChange={(e) => onUpdateProject({ targetMinutes: Number(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-zinc-500 mt-1">
              <span>1 min elevator</span>
              <span>3–5 min class talk</span>
              <span>10–15 min keynote</span>
            </div>
          </div>
        </div>

        {/* Right: Framework Picker + Actions */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg flex-1">
            <h2 className="text-amber-400 font-semibold text-base mb-1">
              Choose a Speech Structure
            </h2>
            <p className="text-zinc-400 text-xs mb-4">
              Each framework gives you proven talking-point slots so your speech flows naturally.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Object.keys(FRAMEWORKS) as FrameworkId[]).map((fwId) => {
                const fw = FRAMEWORKS[fwId];
                const isSelected = project.frameworkId === fwId;
                return (
                  <button
                    key={fwId}
                    type="button"
                    onClick={() => handleFrameworkChange(fwId)}
                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'bg-amber-400/10 border-amber-400/60 shadow-[0_0_20px_rgba(251,191,36,0.08)]'
                        : 'bg-zinc-950/80 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={`font-bold text-sm ${isSelected ? 'text-amber-300' : 'text-zinc-100'}`}>
                          {fw.name}
                        </span>
                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed mb-2">{fw.tagline}</p>
                    </div>
                    <div className="text-[11px] text-zinc-500 border-t border-zinc-800/80 pt-2">
                      {fw.steps.length} steps • {fw.bestFor}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 bg-zinc-950/90 border border-zinc-800 rounded-xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-2">
                {selectedFramework.name} Roadmap
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedFramework.steps.map((s) => (
                  <span
                    key={s.id}
                    className="text-xs px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300"
                  >
                    {s.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-300">{errorMsg}</p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-5 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleAiKickstart}
              disabled={isGenerating}
              className="flex-1 py-3 px-4 bg-amber-400 hover:bg-amber-500 disabled:opacity-60 text-amber-950 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(251,191,36,0.18)] cursor-pointer text-sm"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating Outline...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  AI Kickstart: Generate Starter Outline
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onGoToBuild}
              className="py-3 px-4 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-sm"
            >
              Build Manually
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
