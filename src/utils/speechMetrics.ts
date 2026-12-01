import { FRAMEWORKS } from '../data/frameworks';
import { SpeechElement, SpeechProject } from '../types/speech';

const FILLER_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'um / uh', regex: /\b(um+|uh+|er+)\b/gi },
  { label: 'like', regex: /\blike\b/gi },
  { label: 'you know', regex: /\byou know\b/gi },
  { label: 'basically', regex: /\bbasically\b/gi },
  { label: 'actually', regex: /\bactually\b/gi },
  { label: 'literally', regex: /\bliterally\b/gi },
  { label: 'kind of / sort of', regex: /\b(kind of|sort of|kinda|sorta)\b/gi },
  { label: 'so yeah', regex: /\bso yeah\b/gi },
];

export function stripDeliveryCues(text: string): string {
  return text.replace(/\[(PAUSE|EMPHASIS|SLOW DOWN|BREATHE|SMILE)\]/gi, ' ').replace(/\s+/g, ' ').trim();
}

const DELIVERY_CUE_SET = new Set(['PAUSE', 'EMPHASIS', 'SLOW DOWN', 'BREATHE', 'SMILE']);

/**
 * Extracts bracketed data placeholders such as `[insert annual cost]` while ignoring delivery cues.
 */
export function extractDataPlaceholders(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/\[[^\]]+\]/g) || [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const tag of matches) {
    const inner = tag.slice(1, -1).trim();
    if (!inner || DELIVERY_CUE_SET.has(inner.toUpperCase())) continue;
    if (!seen.has(tag)) {
      seen.add(tag);
      result.push(tag);
    }
  }
  return result;
}

export function countWords(text: string): number {
  const clean = stripDeliveryCues(text);
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export function estimateDurationSeconds(wordCount: number, wpm = 140): number {
  if (wordCount <= 0 || wpm <= 0) return 0;
  return Math.round((wordCount / wpm) * 60);
}

export function formatDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0s';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function detectFillerWords(text: string): {
  total: number;
  breakdown: Array<{ label: string; count: number }>;
} {
  if (!text.trim()) return { total: 0, breakdown: [] };
  const breakdown: Array<{ label: string; count: number }> = [];
  let total = 0;

  for (const item of FILLER_PATTERNS) {
    const matches = text.match(item.regex);
    if (matches && matches.length > 0) {
      total += matches.length;
      breakdown.push({ label: item.label, count: matches.length });
    }
  }

  return { total, breakdown };
}

export function sortElementsByFramework(elements: SpeechElement[], frameworkId: SpeechProject['frameworkId']): SpeechElement[] {
  const steps = FRAMEWORKS[frameworkId].steps;
  const orderMap = new Map(steps.map((s, idx) => [s.id, idx]));

  return [...elements].sort((a, b) => {
    const idxA = orderMap.get(a.stepId) ?? 999;
    const idxB = orderMap.get(b.stepId) ?? 999;
    return idxA - idxB;
  });
}

export function buildProsodyStudioPayload(text: string) {
  const wordsCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const arrayLength = wordsCount + 100;

  return {
    text,
    wordIntonations: Array(arrayLength).fill(0),
    wordPacings: Array(arrayLength).fill(0),
    spaceIntonations: Array(arrayLength).fill(0),
    spacePacings: Array(arrayLength).fill(0),
  };
}

export function buildAnkiTsv(elements: SpeechElement[]): string {
  let tsvContent = '';
  elements.forEach((el) => {
    const front = (el.originalDraft || '').replace(/[\t\n\r]/g, ' ');
    let back = (el.persuasiveAlternative || '').replace(/[\t\n\r]/g, ' ');
    if (el.boldPromise) {
      back += ` <br><br><b>Bold Promise:</b> ${el.boldPromise.replace(/[\t\n\r]/g, ' ')}`;
    }
    back += ` <br><br><i>[${el.elementType}] - ${el.agitationLevel} Agitation, ${el.benefitClarity} Clarity</i>`;
    tsvContent += `${front}\t${back}\n`;
  });
  return tsvContent;
}

export function buildTextSummary(project: SpeechProject): string {
  const lines: string[] = [];
  lines.push(`🎙️ ${project.title || 'Speech Architect Project'}`);
  lines.push('====================================');
  if (project.topic) lines.push(`Topic: ${project.topic}`);
  if (project.audience) lines.push(`Audience: ${project.audience}`);
  if (project.goal) lines.push(`Goal: ${project.goal}`);
  lines.push(`Target Length: ${project.targetMinutes} min (${project.tone})`);
  lines.push('');

  if (project.elements.length > 0) {
    lines.push('--- SPEECH OUTLINE ---');
    project.elements.forEach((el, index) => {
      lines.push(`${index + 1}. [${el.elementType}]`);
      if (el.originalDraft) lines.push(`   * Draft: "${el.originalDraft}"`);
      lines.push(`   * Spoken Line: "${el.persuasiveAlternative}"`);
      lines.push(`   * Style: ${el.agitationLevel} Agitation, ${el.benefitClarity} Clarity`);
      if (el.boldPromise) lines.push(`   * Key Takeaway / Promise: ${el.boldPromise}`);
      lines.push('');
    });
  }

  if (project.script.trim()) {
    lines.push('--- FULL SPOKEN SCRIPT ---');
    lines.push(project.script.trim());
    lines.push('');
  }

  return lines.join('\n');
}

export function buildMarkdownExport(project: SpeechProject): string {
  const lines: string[] = [];
  lines.push(`# ${project.title || 'Speech Script'}`);
  lines.push('');
  if (project.topic) lines.push(`- **Topic:** ${project.topic}`);
  if (project.audience) lines.push(`- **Audience:** ${project.audience}`);
  if (project.goal) lines.push(`- **Goal:** ${project.goal}`);
  lines.push(`- **Tone:** ${project.tone}`);
  lines.push(`- **Target Duration:** ${project.targetMinutes} min`);
  lines.push('');

  if (project.script.trim()) {
    lines.push('## Full Script');
    lines.push('');
    lines.push(project.script.trim());
    lines.push('');
  }

  if (project.elements.length > 0) {
    lines.push('## Speech Architecture Outline');
    lines.push('');
    project.elements.forEach((el, index) => {
      lines.push(`### ${index + 1}. ${el.elementType}`);
      lines.push(`- **Spoken Line:** ${el.persuasiveAlternative}`);
      if (el.boldPromise) lines.push(`- **Bold Promise / Takeaway:** ${el.boldPromise}`);
      if (el.originalDraft) lines.push(`- **Original Rough Draft:** ${el.originalDraft}`);
      lines.push('');
    });
  }

  if (project.slides && project.slides.length > 0) {
    lines.push('## Visual Slide Deck Blueprint');
    lines.push('');
    project.slides.forEach((s) => {
      lines.push(`### Slide ${s.slideNumber}: ${s.headline}`);
      lines.push(`- **Section:** ${s.section}`);
      lines.push(`- **Visual Concept:** ${s.visualIdea}`);
      lines.push(`- **Speaker Note:** ${s.speakerNote}`);
      lines.push('');
    });
  }

  return lines.join('\n');
}
