import React from 'react';
import { X, Compass, Blocks, FileText, Mic, Printer, Sparkles } from 'lucide-react';

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const GuideModal: React.FC<GuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  const steps = [
    {
      num: '1',
      title: 'Plan Your Speech Brief',
      icon: Compass,
      desc: 'Pick a speech style (Persuasive Pitch, Class Presentation, Story, or Debate), scan a photo of handwritten notes or a rubric with Qwen 3.8 Vision, or click AI Kickstart.',
    },
    {
      num: '2',
      title: 'Build Section by Section',
      icon: Blocks,
      desc: 'Follow the numbered roadmap. Write a rough idea, click Enhance with AI, tune Emotional Intensity & Benefit Clarity sliders, and preview lines aloud.',
    },
    {
      num: '3',
      title: 'Generate & Listen with Studio Neural Voice',
      icon: FileText,
      desc: 'Weave your outline into a flowing spoken script sized to your minute goal, listen with Studio Neural Voice — Groq Orpheus & Gemini 3.8 TTS (.wav download), and polish [PAUSE] and [EMPHASIS] cues.',
    },
    {
      num: '4',
      title: 'Rehearse, Record & Spar Q&A',
      icon: Mic,
      desc: 'Practice with the Teleprompter, record with Whisper Large v3 Turbo (filler-word & WPM tracking + take-by-take score history), spar tough Q&A questions, or drill Flashcards.',
    },
    {
      num: '5',
      title: 'Stage Presenter, Slides & Export',
      icon: Printer,
      desc: 'Launch the full-screen Podium Cue Presenter with live timer, generate a clean Visual Slide Deck Blueprint, print cue cards, or export to Prosody Studio, Anki, or JSON.',
    },
  ];

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[70]">
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 md:p-8 max-w-2xl w-full shadow-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between mb-4 shrink-0">
          <div>
            <h3 className="text-2xl font-bold text-amber-400">How Speech Architect Works</h3>
            <p className="text-xs text-zinc-400 mt-1">
              From rough class idea to confident stage delivery in 5 guided steps.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-200 p-1 rounded-lg transition-colors"
            aria-label="Close guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto custom-scrollbar pr-2 space-y-3 min-h-0">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.num}
                className="bg-zinc-950/80 border border-zinc-800/80 rounded-2xl p-4 flex items-start gap-4"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400 flex items-center justify-center shrink-0 font-bold text-sm">
                  {s.num}
                </div>
                <div className="flex-1">
                  <h4 className="text-zinc-100 font-semibold text-sm flex items-center gap-2 mb-1">
                    <Icon className="w-4 h-4 text-amber-400" />
                    {s.title}
                  </h4>
                  <p className="text-zinc-400 text-sm leading-relaxed">{s.desc}</p>
                </div>
              </div>
            );
          })}

          <div className="bg-amber-400/5 border border-amber-400/20 rounded-2xl p-4 mt-2">
            <h4 className="text-amber-400 font-semibold text-xs uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Sparkles className="w-3.5 h-3.5" /> Three Secrets of Great Student Speeches
            </h4>
            <ul className="text-zinc-300 text-xs space-y-1.5 leading-relaxed list-disc pl-4">
              <li>
                <strong className="text-zinc-100">Skip the "Professor Trap":</strong> Don’t just list facts—show why the problem matters to the people sitting in front of you.
              </li>
              <li>
                <strong className="text-zinc-100">Speak in Short Beats:</strong> Written essays use long sentences; great speeches use short phrases and intentional pauses.
              </li>
              <li>
                <strong className="text-zinc-100">End with One Clear Promise:</strong> Give your audience a specific takeaway or action they can remember hours later.
              </li>
            </ul>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold py-3 rounded-xl transition-colors shrink-0 cursor-pointer"
        >
          Let’s Build a Speech
        </button>
      </div>
    </div>
  );
};
