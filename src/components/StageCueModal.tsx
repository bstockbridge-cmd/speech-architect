import React, { useEffect, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { SpeechProject } from '../types/speech';
import { countWords, estimateDurationSeconds, formatDuration } from '../utils/speechMetrics';

interface StageCueModalProps {
  open: boolean;
  project: SpeechProject;
  onClose: () => void;
}

export const StageCueModal: React.FC<StageCueModalProps> = ({ open, project, onClose }) => {
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);

  const cards = project.elements;

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setElapsedSec(0);
    setRunning(true);
  }, [open]);

  useEffect(() => {
    if (!open || !running) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [open, running]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' || e.code === 'Space') {
        e.preventDefault();
        setIndex((i) => Math.min(cards.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, cards.length, onClose]);

  if (!open || cards.length === 0) return null;

  const current = cards[Math.min(index, cards.length - 1)];
  const targetSec = project.targetMinutes * 60;
  const isWarning = targetSec > 0 && elapsedSec >= targetSec * 0.85 && elapsedSec <= targetSec;
  const isOver = targetSec > 0 && elapsedSec > targetSec;
  const cardEstSec = estimateDurationSeconds(countWords(current.persuasiveAlternative), 140);

  return (
    <div className="fixed inset-0 z-[90] bg-zinc-950 text-zinc-100 flex flex-col justify-between p-5 sm:p-10">
      {/* Top Podium Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Podium Cue Presenter • Card {index + 1} of {cards.length}
          </div>
          <h2 className="text-lg font-bold text-white truncate max-w-md">
            {project.title || 'Untitled Speech'}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`px-4 py-2 rounded-xl border font-mono text-lg font-bold flex items-center gap-2 ${
              isOver
                ? 'bg-red-500/20 border-red-500/50 text-red-300'
                : isWarning
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-emerald-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            {formatDuration(elapsedSec)}
            <span className="text-xs font-normal opacity-75">/ {project.targetMinutes}m</span>
          </div>

          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-400/40 cursor-pointer"
            title={running ? 'Pause timer' : 'Resume timer'}
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setElapsedSec(0)}
            className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-400/40 cursor-pointer"
            title="Reset timer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" /> Exit
          </button>
        </div>
      </div>

      {/* Main Oversized Card */}
      <div className="flex-1 flex flex-col items-center justify-center max-w-4xl mx-auto w-full py-8">
        <div className="w-full bg-zinc-900/70 border border-zinc-800 rounded-3xl p-8 sm:p-12 shadow-2xl text-center space-y-6">
          <div className="flex items-center justify-center gap-3">
            <span className="px-3.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-xs font-bold uppercase tracking-wider">
              {current.elementType}
            </span>
            <span className="text-xs text-zinc-400 font-mono">~{formatDuration(cardEstSec)}</span>
          </div>

          <p className="text-2xl sm:text-4xl font-bold text-white leading-snug">
            “{current.persuasiveAlternative}”
          </p>

          {current.boldPromise && (
            <div className="bg-amber-400/10 border border-amber-400/30 rounded-2xl p-4 max-w-2xl mx-auto">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400 block mb-1">
                Key Takeaway / Promise
              </span>
              <p className="text-base sm:text-lg text-amber-100 font-medium">
                {current.boldPromise}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Progress & Navigation */}
      <div className="max-w-4xl mx-auto w-full space-y-4">
        <div className="h-2 bg-zinc-900 rounded-full overflow-hidden">
          <div
            className="h-full bg-amber-400 transition-all duration-300"
            style={{ width: `${((index + 1) / cards.length) * 100}%` }}
          />
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
            className="px-5 py-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-400/40 disabled:opacity-35 text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" /> Previous Card
          </button>

          <span className="text-xs text-zinc-500 hidden sm:inline">
            Keys: ← Prev • Space / → Next • Esc Exit
          </span>

          <button
            type="button"
            onClick={() => setIndex((i) => Math.min(cards.length - 1, i + 1))}
            disabled={index === cards.length - 1}
            className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-500 disabled:opacity-35 text-amber-950 text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            Next Card <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
