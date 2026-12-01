import React, { useRef, useState } from 'react';
import {
  Printer,
  Copy,
  Download,
  Upload,
  FileText,
  BookOpen,
  Trash2,
  Check,
  Sparkles,
  Maximize2,
  LayoutTemplate,
  Loader2,
} from 'lucide-react';
import { suggestSlideDeck } from '../services/api';
import { copyTextToClipboard, printOrDownloadCueSheet } from '../utils/clipboard';
import {
  buildAnkiTsv,
  buildMarkdownExport,
  buildProsodyStudioPayload,
  buildTextSummary,
  countWords,
  estimateDurationSeconds,
  formatDuration,
} from '../utils/speechMetrics';
import { parseImportedBackup } from '../utils/storage';
import { GroqTextModel, SpeechProject } from '../types/speech';
import { StageCueModal } from './StageCueModal';

interface ExportStepProps {
  project: SpeechProject;
  activeModel: GroqTextModel;
  allProjects: SpeechProject[];
  onUpdateProject: (patch: Partial<SpeechProject>) => void;
  onImportProjects: (imported: SpeechProject[]) => void;
  onRequestReset: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export const ExportStep: React.FC<ExportStepProps> = ({
  project,
  activeModel,
  allProjects,
  onUpdateProject,
  onImportProjects,
  onRequestReset,
  onNotify,
}) => {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [stageCueOpen, setStageCueOpen] = useState(false);
  const [isGeneratingSlides, setIsGeneratingSlides] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCopyAll = async () => {
    const text = buildTextSummary(project);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedSummary(true);
      onNotify('success', 'Copied full outline & script to clipboard!');
      setTimeout(() => setCopiedSummary(false), 2000);
    } else {
      onNotify('error', 'Clipboard blocked—try downloading the Markdown file instead.');
    }
  };

  const handleDownloadMarkdown = () => {
    const slug = (project.title || 'speech')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    downloadTextFile(
      `${slug || 'speech'}.md`,
      buildMarkdownExport(project),
      'text/markdown;charset=utf-8'
    );
    onNotify('success', 'Downloaded speech Markdown script!');
  };

  const handleDownloadProsody = () => {
    const text =
      project.script.trim() ||
      project.elements.map((el) => el.persuasiveAlternative).join('\n\n');
    if (!text) {
      onNotify('error', 'Add outline blocks or a script first.');
      return;
    }
    const payload = buildProsodyStudioPayload(text);
    downloadTextFile(
      'elite-speech-studio-backup.json',
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify('success', 'Downloaded Prosody Studio JSON!');
  };

  const handleDownloadAnki = () => {
    if (project.elements.length === 0) {
      onNotify('error', 'Add outline blocks before exporting Anki cards.');
      return;
    }
    downloadTextFile(
      'persuasion-engine-anki.txt',
      buildAnkiTsv(project.elements),
      'text/tab-separated-values;charset=utf-8'
    );
    onNotify('success', 'Downloaded Anki flashcard deck!');
  };

  const handleDownloadWorkspaceBackup = () => {
    downloadTextFile(
      'speech-architect-backup.json',
      JSON.stringify(allProjects, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify('success', 'Downloaded full workspace JSON backup!');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedBackup(text);
      onImportProjects(imported);
      onNotify('success', `Imported ${imported.length} speech project(s)!`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Could not parse backup JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePrintCueCards = () => {
    const outcome = printOrDownloadCueSheet(project);
    if (outcome === 'printed') {
      onNotify('info', 'Opened printable cue cards window.');
    } else {
      onNotify('success', 'Downloaded standalone printable HTML cue sheet!');
    }
  };

  const handleGenerateSlides = async () => {
    if (project.elements.length === 0 && !project.script.trim()) {
      onNotify('error', 'Add outline blocks or a script before generating slide ideas.');
      return;
    }
    setIsGeneratingSlides(true);
    try {
      const res = await suggestSlideDeck({
        title: project.title,
        topic: project.topic,
        audience: project.audience,
        elements: project.elements,
        script: project.script,
        model: activeModel,
      });
      onUpdateProject({ slides: res.slides });
      onNotify('success', `Created ${res.slides.length}-slide visual companion blueprint!`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Could not generate slide suggestions.');
    } finally {
      setIsGeneratingSlides(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="print:hidden space-y-6">
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-xl font-bold text-amber-400 flex items-center gap-2 mb-1">
                <Download className="w-5 h-5" />
                Step 5: Stage Cue Cards, Slide Blueprint & Export
              </h1>
              <p className="text-xs text-zinc-400">
                Present straight from full-screen podium cards, generate clean companion slides, or export anywhere.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setStageCueOpen(true)}
              disabled={project.elements.length === 0}
              className="px-5 py-2.5 bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 font-bold rounded-xl text-sm flex items-center gap-2 shadow-[0_0_20px_rgba(251,191,36,0.2)] cursor-pointer shrink-0"
            >
              <Maximize2 className="w-4 h-4" />
              Launch Stage Cue Presenter
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Printable Cue Cards */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-amber-400/30 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5 flex items-center gap-2">
                  <Printer className="w-4 h-4 text-amber-400" />
                  Speaker Cue Cards (Print / HTML)
                </h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Print clean white note cards with timing estimates (automatically downloads a printable HTML sheet if popups are blocked).
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrintCueCards}
                disabled={project.elements.length === 0 && !project.script.trim()}
                className="w-full bg-amber-400 hover:bg-amber-500 disabled:opacity-45 text-amber-950 font-bold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print / Save Cue Cards
              </button>
            </div>

            {/* Copy Summary */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5 flex items-center gap-2">
                  <Copy className="w-4 h-4 text-amber-400" />
                  Copy to Google Docs / Notion
                </h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Copy your speech brief, ordered outline, and full script as cleanly formatted plain text.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyAll}
                className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                {copiedSummary ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copiedSummary ? 'Copied!' : 'Copy Full Summary'}
              </button>
            </div>

            {/* Download Markdown */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-400" />
                  Download Script (.md)
                </h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Save a structured Markdown document containing your full script, outline, and slide blueprint.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="w-full border border-amber-400/30 text-amber-300 hover:bg-amber-400/10 font-semibold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Markdown
              </button>
            </div>

            {/* Prosody Studio */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Prosody Studio Export
                </h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Export your script in Elite Speech Studio JSON format for word-level intonation & pacing markup.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadProsody}
                className="w-full border border-amber-400/30 text-amber-300 hover:bg-amber-400/10 font-semibold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Prosody JSON
              </button>
            </div>

            {/* Anki TSV */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-amber-400" />
                  Anki Flashcard Deck (.txt)
                </h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Export your outline blocks as a tab-separated Anki deck for spaced-repetition memorization.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadAnki}
                className="w-full border border-amber-400/30 text-amber-300 hover:bg-amber-400/10 font-semibold py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Anki TSV
              </button>
            </div>

            {/* Backup & Restore */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-zinc-100 mb-1.5">Backup & Restore (.json)</h3>
                <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
                  Save all your speeches to a file or restore a backup (supports legacy v1 backups too).
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDownloadWorkspaceBackup}
                  className="flex-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold py-2.5 px-3 rounded-xl transition-colors flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Backup
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 border border-zinc-700 hover:border-amber-400/40 text-zinc-200 font-semibold py-2.5 px-3 rounded-xl transition-colors flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Import
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </div>

        {/* AI Visual Slide Deck Companion */}
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-6 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                <LayoutTemplate className="w-5 h-5" />
                Visual Slide Deck Companion
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Get clean, zero-clutter slide headlines and visual concepts matched to your spoken script.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateSlides}
              disabled={isGeneratingSlides}
              className="px-4 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
            >
              {isGeneratingSlides ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {project.slides && project.slides.length > 0
                ? 'Regenerate Slide Ideas'
                : 'Generate Slide Blueprint'}
            </button>
          </div>

          {!project.slides || project.slides.length === 0 ? (
            <div className="bg-zinc-950/50 border border-dashed border-zinc-800 rounded-xl p-6 text-center text-xs text-zinc-500">
              Click “Generate Slide Blueprint” to design visual slides that support your voice instead of drowning your audience in bullet points.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {project.slides.map((slide) => (
                <div
                  key={slide.slideNumber}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-amber-400 uppercase tracking-wider">
                      Slide {slide.slideNumber}
                    </span>
                    <span className="text-zinc-500 truncate max-w-[150px]">{slide.section}</span>
                  </div>
                  <h4 className="font-bold text-zinc-100 text-sm">{slide.headline}</h4>
                  <p className="text-xs text-zinc-300 bg-zinc-900/70 border border-zinc-800 rounded-lg p-2.5">
                    <strong className="text-amber-300/90">Visual:</strong> {slide.visualIdea}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    <strong>Say:</strong> {slide.speakerNote}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Danger Zone */}
        <div className="bg-zinc-900/40 border border-red-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-semibold text-red-400 text-sm flex items-center gap-2">
              <Trash2 className="w-4 h-4" />
              Clear Current Speech Data
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Remove all outline blocks and script from “{project.title}” so you can start clean.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestReset}
            className="px-4 py-2 border border-red-500/30 text-red-400 hover:bg-red-500/10 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            Clear Speech Data
          </button>
        </div>
      </div>

      {/* Printable Cue Cards Preview */}
      <div className="print-cue-cards bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5 pb-4 border-b border-zinc-800 print:border-zinc-300">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400 print:text-zinc-600">
              Speaker Cue Cards Preview
            </div>
            <h2 className="text-xl font-bold text-white print:text-black">
              {project.title || 'Untitled Speech'}
            </h2>
            {project.audience && (
              <p className="text-xs text-zinc-400 print:text-zinc-600">
                Audience: {project.audience} • Target: {project.targetMinutes} min ({project.tone})
              </p>
            )}
          </div>
          <div className="text-xs text-zinc-400 print:text-zinc-700 font-medium">
            {project.elements.length} Cue Cards
          </div>
        </div>

        {project.elements.length === 0 ? (
          <p className="text-sm text-zinc-500 py-8 text-center">
            No outline blocks yet—add talking points in Step 2 to generate printable speaker cue cards.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2">
            {project.elements.map((el, idx) => {
              const sec = estimateDurationSeconds(countWords(el.persuasiveAlternative), 140);
              return (
                <div
                  key={el.id}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl p-5 break-inside-avoid print:bg-white print:border-zinc-400 print:text-black"
                >
                  <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-zinc-800/80 print:border-zinc-300">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400 print:text-black">
                      Card {idx + 1}: {el.elementType}
                    </span>
                    <span className="text-[11px] text-zinc-500 print:text-zinc-600 font-mono">
                      ~{formatDuration(sec)}
                    </span>
                  </div>
                  <p className="text-sm sm:text-base font-medium text-zinc-100 leading-relaxed mb-2 print:text-black">
                    {el.persuasiveAlternative}
                  </p>
                  {el.boldPromise && (
                    <p className="text-xs text-amber-300/90 bg-amber-400/5 border border-amber-400/20 rounded-lg px-2.5 py-1.5 print:bg-zinc-100 print:border-zinc-300 print:text-black">
                      <strong>Key Takeaway:</strong> {el.boldPromise}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <StageCueModal
        open={stageCueOpen}
        project={project}
        onClose={() => setStageCueOpen(false)}
      />
    </div>
  );
};
