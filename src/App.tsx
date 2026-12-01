import React, { useState, useEffect, useCallback } from 'react';
import { AlertCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SAMPLE_SPEECHES } from './data/frameworks';
import { checkApiHealth } from './services/api';
import {
  createEmptyProject,
  loadWorkspace,
  saveWorkspace,
} from './utils/storage';
import {
  AppStage,
  GROQ_TEXT_MODELS,
  GroqTextModel,
  SpeechProject,
  ToastMessage,
} from './types/speech';
import { Header } from './components/Header';
import { PlanStep } from './components/PlanStep';
import { BuildStep } from './components/BuildStep';
import { ScriptStep } from './components/ScriptStep';
import { RehearseStep } from './components/RehearseStep';
import { ExportStep } from './components/ExportStep';
import { GuideModal } from './components/GuideModal';
import { ToastContainer } from './components/Toast';

const MODEL_PREF_KEY = 'speechArchitect.model.v2';

export default function App() {
  const [workspace, setWorkspace] = useState<{ projects: SpeechProject[]; activeId: string }>(() =>
    loadWorkspace()
  );
  const [activeStage, setActiveStage] = useState<AppStage>(() => {
    const initial = loadWorkspace();
    const active = initial.projects.find((p) => p.id === initial.activeId) || initial.projects[0];
    if (active?.elements.length > 0 && !active.script.trim()) return 'build';
    return 'plan';
  });

  const [activeModel, setActiveModel] = useState<GroqTextModel>(() => {
    try {
      const saved = localStorage.getItem(MODEL_PREF_KEY) as GroqTextModel | null;
      if (saved && GROQ_TEXT_MODELS.some((m) => m.id === saved)) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'openai/gpt-oss-120b';
  });

  const [showGuide, setShowGuide] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const activeProject =
    workspace.projects.find((p) => p.id === workspace.activeId) || workspace.projects[0];

  useEffect(() => {
    saveWorkspace(workspace.projects, activeProject.id);
  }, [workspace.projects, activeProject.id]);

  useEffect(() => {
    try {
      localStorage.setItem(MODEL_PREF_KEY, activeModel);
    } catch {
      // ignore
    }
  }, [activeModel]);

  useEffect(() => {
    checkApiHealth()
      .then((res) => setAiConfigured(res.aiConfigured))
      .catch(() => setAiConfigured(null));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const updateActiveProject = useCallback(
    (patch: Partial<SpeechProject>) => {
      setWorkspace((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === activeProject.id
            ? { ...p, ...patch, updatedAt: new Date().toISOString() }
            : p
        ),
      }));
    },
    [activeProject.id]
  );

  const handleSelectProject = (id: string) => {
    setWorkspace((prev) => ({ ...prev, activeId: id }));
    const chosen = workspace.projects.find((p) => p.id === id);
    if (chosen) {
      notify('info', `Switched to "${chosen.title || 'Untitled Speech'}"`);
    }
  };

  const handleCreateProject = () => {
    const next = createEmptyProject('persuasive', `Speech #${workspace.projects.length + 1}`);
    setWorkspace((prev) => ({
      projects: [next, ...prev.projects],
      activeId: next.id,
    }));
    setActiveStage('plan');
    notify('success', 'Created a new blank speech!');
  };

  const handleLoadSampleProject = (sampleIndex: number) => {
    const sample = SAMPLE_SPEECHES[sampleIndex] || SAMPLE_SPEECHES[0];
    const cloned: SpeechProject = {
      ...sample,
      id: `speech-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      elements: sample.elements.map((el) => ({
        ...el,
        id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      })),
      updatedAt: new Date().toISOString(),
    };

    setWorkspace((prev) => ({
      projects: [cloned, ...prev.projects],
      activeId: cloned.id,
    }));
    setActiveStage('build');
    notify('success', `Loaded example: "${cloned.title}"`);
  };

  const handleDeleteProject = (id: string) => {
    if (workspace.projects.length <= 1) return;
    const remaining = workspace.projects.filter((p) => p.id !== id);
    setWorkspace({
      projects: remaining,
      activeId: workspace.activeId === id ? remaining[0].id : workspace.activeId,
    });
    notify('info', 'Speech deleted.');
  };

  const handleImportProjects = (imported: SpeechProject[]) => {
    if (imported.length === 0) return;
    setWorkspace((prev) => ({
      projects: [...imported, ...prev.projects],
      activeId: imported[0].id,
    }));
    setActiveStage('build');
  };

  const handleConfirmResetCurrent = () => {
    updateActiveProject({
      title: 'My Speech',
      topic: '',
      audience: '',
      goal: '',
      tone: 'Confident & Direct',
      targetMinutes: 3,
      elements: [],
      script: '',
      previousScript: undefined,
      rehearsals: [],
      slides: [],
    });
    setShowResetConfirm(false);
    setActiveStage('plan');
    notify('info', 'Speech reset—ready for a fresh start!');
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-200 font-sans p-4 md:p-8 lg:p-10 selection:bg-amber-400/30 print:bg-white print:text-black print:p-4">
      <div className="max-w-7xl mx-auto">
        <Header
          activeStage={activeStage}
          onSelectStage={setActiveStage}
          projects={workspace.projects}
          activeProject={activeProject}
          onSelectProject={handleSelectProject}
          onCreateProject={handleCreateProject}
          onRequestReset={() => setShowResetConfirm(true)}
          onLoadSampleProject={handleLoadSampleProject}
          onDeleteProject={handleDeleteProject}
          onOpenGuide={() => setShowGuide(true)}
          aiConfigured={aiConfigured}
          activeModel={activeModel}
          onSelectModel={(m) => {
            setActiveModel(m);
            const label = GROQ_TEXT_MODELS.find((x) => x.id === m)?.label || m;
            notify('info', `Switched Groq AI engine to ${label}`);
          }}
        />

        <main>
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeProject.id}-${activeStage}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {activeStage === 'plan' && (
                <PlanStep
                  project={activeProject}
                  activeModel={activeModel}
                  onUpdateProject={updateActiveProject}
                  onGoToBuild={() => setActiveStage('build')}
                  onLoadSample={handleLoadSampleProject}
                  onRequestReset={() => setShowResetConfirm(true)}
                  onNotify={notify}
                />
              )}

              {activeStage === 'build' && (
                <BuildStep
                  project={activeProject}
                  activeModel={activeModel}
                  onUpdateProject={updateActiveProject}
                  onGoToScript={() => setActiveStage('script')}
                  onNotify={notify}
                />
              )}

              {activeStage === 'script' && (
                <ScriptStep
                  project={activeProject}
                  activeModel={activeModel}
                  onUpdateProject={updateActiveProject}
                  onGoToBuild={() => setActiveStage('build')}
                  onGoToRehearse={() => setActiveStage('rehearse')}
                  onNotify={notify}
                />
              )}

              {activeStage === 'rehearse' && (
                <RehearseStep
                  project={activeProject}
                  activeModel={activeModel}
                  onUpdateProject={updateActiveProject}
                  onGoToScript={() => setActiveStage('script')}
                  onGoToExport={() => setActiveStage('export')}
                  onNotify={notify}
                />
              )}

              {activeStage === 'export' && (
                <ExportStep
                  project={activeProject}
                  activeModel={activeModel}
                  allProjects={workspace.projects}
                  onUpdateProject={updateActiveProject}
                  onImportProjects={handleImportProjects}
                  onRequestReset={() => setShowResetConfirm(true)}
                  onNotify={notify}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <GuideModal open={showGuide} onClose={() => setShowGuide(false)} />

      {showResetConfirm && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[70] print:hidden">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl">
            <h3 className="text-xl font-bold text-amber-400 mb-2 flex items-center">
              <AlertCircle className="w-5 h-5 mr-2" />
              Start Over?
            </h3>
            <p className="text-zinc-300 text-sm mb-5 leading-relaxed">
              Choose whether to start a <strong className="text-white">new blank speech</strong> (keeping “{activeProject.title}” saved) or completely <strong className="text-white">reset this speech</strong> back to Step 1.
            </p>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowResetConfirm(false);
                  handleCreateProject();
                }}
                className="w-full bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold py-2.5 rounded-xl transition-colors cursor-pointer text-sm"
              >
                + Start New Blank Speech (Keep Current Saved)
              </button>
              <button
                type="button"
                onClick={handleConfirmResetCurrent}
                className="w-full bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 font-semibold py-2.5 rounded-xl transition-colors cursor-pointer text-sm"
              >
                Reset & Clear Current Speech
              </button>
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium py-2.5 rounded-xl transition-colors cursor-pointer text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
