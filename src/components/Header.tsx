import React, { useState, useRef, useEffect } from 'react';
import {
  Compass,
  Blocks,
  FileText,
  Mic,
  Download,
  HelpCircle,
  Check,
  ChevronDown,
  Plus,
  Sparkles,
  Trash2,
  Cpu,
  RotateCcw,
} from 'lucide-react';
import { FRAMEWORKS } from '../data/frameworks';
import {
  AppStage,
  GROQ_TEXT_MODELS,
  GroqTextModel,
  SpeechProject,
} from '../types/speech';

interface HeaderProps {
  activeStage: AppStage;
  onSelectStage: (stage: AppStage) => void;
  projects: SpeechProject[];
  activeProject: SpeechProject;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onRequestReset: () => void;
  onLoadSampleProject: (sampleIndex: number) => void;
  onDeleteProject: (id: string) => void;
  onOpenGuide: () => void;
  aiConfigured: boolean | null;
  activeModel: GroqTextModel;
  onSelectModel: (model: GroqTextModel) => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeStage,
  onSelectStage,
  projects,
  activeProject,
  onSelectProject,
  onCreateProject,
  onRequestReset,
  onLoadSampleProject,
  onDeleteProject,
  onOpenGuide,
  aiConfigured,
  activeModel,
  onSelectModel,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const framework = FRAMEWORKS[activeProject.frameworkId];
  const coveredStepsCount = new Set(activeProject.elements.map((e) => e.stepId)).size;
  const totalSteps = framework.steps.length;

  const isPlanDone = Boolean(activeProject.topic.trim());
  const isBuildDone = activeProject.elements.length > 0;
  const isScriptDone = Boolean(activeProject.script.trim());

  const steps: Array<{
    id: AppStage;
    num: number;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    done: boolean;
    badge?: string;
  }> = [
    {
      id: 'plan',
      num: 1,
      label: 'Plan',
      subtitle: 'Topic & style',
      icon: <Compass className="w-4 h-4" />,
      done: isPlanDone,
    },
    {
      id: 'build',
      num: 2,
      label: 'Build',
      subtitle: 'Outline blocks',
      icon: <Blocks className="w-4 h-4" />,
      done: isBuildDone,
      badge: `${coveredStepsCount}/${totalSteps}`,
    },
    {
      id: 'script',
      num: 3,
      label: 'Script',
      subtitle: 'Full speech',
      icon: <FileText className="w-4 h-4" />,
      done: isScriptDone,
    },
    {
      id: 'rehearse',
      num: 4,
      label: 'Rehearse',
      subtitle: 'Coach & Q&A',
      icon: <Mic className="w-4 h-4" />,
      done: (activeProject.rehearsals?.length || 0) > 0,
    },
    {
      id: 'export',
      num: 5,
      label: 'Export',
      subtitle: 'Cards & slides',
      icon: <Download className="w-4 h-4" />,
      done: false,
    },
  ];

  return (
    <header className="mb-8 pb-6 border-b border-zinc-800 print:hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
        <div className="flex items-center space-x-4">
          <img
            src="https://storage.googleapis.com/ai-studio-bucket-162400446775-asia-southeast1/site_logo.svg"
            alt="Speech Architect Logo"
            className="h-10 w-auto"
          />
          <div className="flex flex-col justify-center">
            <span className="text-xl font-bold tracking-wider text-white leading-none mb-1.5">
              SPEECH ARCHITECT
            </span>
            <span className="text-[10px] md:text-xs font-bold tracking-widest text-[#FFB800] uppercase leading-none">
              MULTIMODAL STUDENT SPEECH STUDIO
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {aiConfigured === false ? (
            <span
              className="text-xs px-2.5 py-1 rounded-full bg-red-500/10 border border-red-500/30 text-red-300"
              title="Set GROQ_API_KEY in .env or AI Studio Secrets to enable AI features"
            >
              AI Key Missing
            </span>
          ) : (
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400">
              Saved locally
            </span>
          )}

          {/* Groq Engine Selector */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
            <Cpu className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              value={activeModel}
              onChange={(e) => onSelectModel(e.target.value as GroqTextModel)}
              className="bg-transparent text-zinc-200 font-medium focus:outline-none cursor-pointer"
              title="Choose Groq AI reasoning model"
              aria-label="Choose Groq AI model"
            >
              {GROQ_TEXT_MODELS.map((m) => (
                <option key={m.id} value={m.id} className="bg-zinc-900 text-zinc-100">
                  {m.label} ({m.badge})
                </option>
              ))}
            </select>
          </div>

          {/* Project Switcher */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-400/40 text-sm text-zinc-200 transition-colors cursor-pointer"
            >
              <span className="max-w-[150px] sm:max-w-[200px] truncate font-medium">
                {activeProject.title || 'Untitled Speech'}
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-amber-400 font-semibold">
                {framework.name.split(' ')[0]}
              </span>
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl p-2 z-50">
                <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Your Speeches ({projects.length})
                </div>
                <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-1">
                  {projects.map((p) => {
                    const isCurrent = p.id === activeProject.id;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-sm transition-colors ${
                          isCurrent
                            ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                            : 'text-zinc-300 hover:bg-zinc-800/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProject(p.id);
                            setMenuOpen(false);
                          }}
                          className="flex-1 text-left truncate pr-2 cursor-pointer"
                        >
                          <div className="font-medium truncate">{p.title || 'Untitled Speech'}</div>
                          <div className="text-[11px] text-zinc-500">
                            {FRAMEWORKS[p.frameworkId].name} • {p.elements.length} blocks
                          </div>
                        </button>
                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteProject(p.id)}
                            className="text-zinc-500 hover:text-red-400 p-1 rounded cursor-pointer"
                            title="Delete speech"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="border-t border-zinc-800 mt-2 pt-2 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      onCreateProject();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-sm font-medium text-amber-400 hover:bg-amber-400/10 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    New Blank Speech
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSampleProject(0);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Example: Solar Study Pods (Pitch)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSampleProject(1);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Example: Sleep & Memory (Class)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestReset();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Start Over (Clear Current)
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onCreateProject}
            className="text-amber-300 hover:text-amber-200 bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-sm font-semibold flex items-center transition-colors px-3 py-2 rounded-xl cursor-pointer"
            title="Start a brand-new blank speech while keeping this one saved"
          >
            <Plus className="w-4 h-4 mr-1" />
            New
          </button>

          <button
            type="button"
            onClick={onRequestReset}
            className="text-zinc-300 hover:text-red-300 bg-zinc-900 border border-zinc-800 hover:border-red-500/35 text-sm flex items-center transition-colors px-3 py-2 rounded-xl cursor-pointer"
            title="Reset current speech and start over"
          >
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Start Over
          </button>

          <button
            type="button"
            onClick={onOpenGuide}
            className="text-zinc-300 hover:text-amber-400 bg-zinc-900 border border-zinc-800 hover:border-amber-400/30 text-sm flex items-center transition-colors px-3 py-2 rounded-xl cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 mr-1.5" />
            How It Works
          </button>
        </div>
      </div>

      {/* 5-Step Workflow Stepper */}
      <nav aria-label="Speech builder workflow" className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {steps.map((step) => {
          const isActive = activeStage === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => onSelectStage(step.id)}
              className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'bg-amber-400 text-amber-950 border-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.18)]'
                  : 'bg-zinc-900/60 border-zinc-800/90 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
              }`}
            >
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                  isActive
                    ? 'bg-amber-950/15 text-amber-950'
                    : step.done
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-zinc-800 text-zinc-400 group-hover:text-zinc-200'
                }`}
              >
                {step.done && !isActive ? <Check className="w-3.5 h-3.5" /> : step.num}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-bold leading-tight truncate">{step.label}</span>
                  {step.badge && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        isActive
                          ? 'bg-amber-950/15 text-amber-950'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {step.badge}
                    </span>
                  )}
                </div>
                <div
                  className={`text-[11px] truncate ${
                    isActive ? 'text-amber-950/75 font-medium' : 'text-zinc-500'
                  }`}
                >
                  {step.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </nav>
    </header>
  );
};
