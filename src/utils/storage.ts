import { FRAMEWORKS } from '../data/frameworks';
import {
  AgitationLevel,
  BenefitClarity,
  FrameworkId,
  SpeechElement,
  SpeechProject,
} from '../types/speech';

const PROJECTS_KEY = 'speechArchitect.projects.v2';
const ACTIVE_ID_KEY = 'speechArchitect.activeId.v2';
const LEGACY_KEY = 'persuasionElements';

export function createEmptyProject(frameworkId: FrameworkId = 'persuasive', title = 'Untitled Speech'): SpeechProject {
  return {
    id: `speech-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    frameworkId,
    topic: '',
    audience: '',
    goal: '',
    tone: 'Confident & Direct',
    targetMinutes: 3,
    elements: [],
    script: '',
    includeDeliveryCues: true,
    updatedAt: new Date().toISOString(),
  };
}

function mapLegacyElementToStepId(elementType: string, frameworkId: FrameworkId): string {
  const framework = FRAMEWORKS[frameworkId];
  const exact = framework.steps.find((s) => s.label === elementType);
  if (exact) return exact.id;

  const numMatch = elementType.match(/^(\d+)\./);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (framework.steps[idx]) return framework.steps[idx].id;
  }

  return framework.steps[0].id;
}

function normalizeElement(raw: any, frameworkId: FrameworkId): SpeechElement {
  const stepId = typeof raw.stepId === 'string' && raw.stepId
    ? raw.stepId
    : mapLegacyElementToStepId(String(raw.elementType || ''), frameworkId);

  const framework = FRAMEWORKS[frameworkId];
  const step = framework.steps.find((s) => s.id === stepId);

  const validAgitations: AgitationLevel[] = ['Low (Factual)', 'Moderate', 'High (Emotional)'];
  const validClarities: BenefitClarity[] = ['Implied', 'Explicit', 'Massive Return'];

  return {
    id: String(raw.id || `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
    stepId,
    elementType: raw.elementType && raw.elementType !== 'Pitch Lab Extract'
      ? String(raw.elementType)
      : (step?.label || framework.steps[0].label),
    originalDraft: String(raw.originalDraft || ''),
    persuasiveAlternative: String(raw.persuasiveAlternative || ''),
    agitationLevel: validAgitations.includes(raw.agitationLevel) ? raw.agitationLevel : 'Moderate',
    benefitClarity: validClarities.includes(raw.benefitClarity) ? raw.benefitClarity : 'Explicit',
    boldPromise: String(raw.boldPromise || ''),
    mastered: Boolean(raw.mastered),
    dateAdded: String(raw.dateAdded || new Date().toLocaleDateString()),
  };
}

export function loadWorkspace(): { projects: SpeechProject[]; activeId: string } {
  try {
    const savedRaw = localStorage.getItem(PROJECTS_KEY);
    if (savedRaw) {
      const parsed = JSON.parse(savedRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const activeIdRaw = localStorage.getItem(ACTIVE_ID_KEY);
        const activeExists = parsed.some((p: SpeechProject) => p.id === activeIdRaw);
        return {
          projects: parsed,
          activeId: activeExists && activeIdRaw ? activeIdRaw : parsed[0].id,
        };
      }
    }

    // Automatic migration from legacy v1 `persuasionElements`
    const legacyRaw = localStorage.getItem(LEGACY_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
        const migrated = createEmptyProject('persuasive', 'My Imported Speech');
        // Legacy prepended newest first; sort chronologically by step number for natural speech order
        const normalized = [...legacyParsed]
          .reverse()
          .map((item) => normalizeElement(item, 'persuasive'));

        migrated.elements = normalized;
        return {
          projects: [migrated],
          activeId: migrated.id,
        };
      }
    }
  } catch (e) {
    console.error('Error loading workspace from localStorage:', e);
  }

  const initial = createEmptyProject('persuasive', 'My First Speech');
  return {
    projects: [initial],
    activeId: initial.id,
  };
}

export function saveWorkspace(projects: SpeechProject[], activeId: string): void {
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
    localStorage.setItem(ACTIVE_ID_KEY, activeId);
  } catch (e) {
    console.error('Error saving workspace to localStorage:', e);
  }
}

export function parseImportedBackup(rawText: string): SpeechProject[] {
  const parsed = JSON.parse(rawText);

  // V2 project array or single project object
  if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.frameworkId) {
    return parsed.map((proj: any) => {
      const frameworkId: FrameworkId = FRAMEWORKS[proj.frameworkId as FrameworkId] ? proj.frameworkId : 'persuasive';
      return {
        ...createEmptyProject(frameworkId, String(proj.title || 'Imported Speech')),
        ...proj,
        id: `speech-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        frameworkId,
        elements: Array.isArray(proj.elements)
          ? proj.elements.map((el: any) => normalizeElement(el, frameworkId))
          : [],
        updatedAt: new Date().toISOString(),
      };
    });
  }

  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.projects)) {
    return parseImportedBackup(JSON.stringify(parsed.projects));
  }

  if (parsed && typeof parsed === 'object' && parsed.frameworkId && Array.isArray(parsed.elements)) {
    return parseImportedBackup(JSON.stringify([parsed]));
  }

  // Legacy v1 persuasion-engine-backup.json (array of elements)
  if (Array.isArray(parsed)) {
    const project = createEmptyProject('persuasive', 'Imported Backup Speech');
    project.elements = parsed.map((item) => normalizeElement(item, 'persuasive'));
    return [project];
  }

  throw new Error('Unrecognized backup JSON format.');
}
