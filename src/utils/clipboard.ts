import { SpeechProject } from '../types/speech';
import { countWords, estimateDurationSeconds, formatDuration } from './speechMetrics';

/**
 * Copies text safely inside both standard browsers and sandboxed iframes (like Google AI Studio).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildCueSheetHtml(project: SpeechProject): string {
  const cardsHtml = project.elements
    .map((el, idx) => {
      const sec = estimateDurationSeconds(countWords(el.persuasiveAlternative), 140);
      return `
        <div class="card">
          <div class="card-header">
            <span class="badge">Card ${idx + 1}: ${escapeHtml(el.elementType)}</span>
            <span class="time">~${escapeHtml(formatDuration(sec))}</span>
          </div>
          <p class="spoken">${escapeHtml(el.persuasiveAlternative)}</p>
          ${
            el.boldPromise
              ? `<p class="promise"><strong>Key Takeaway:</strong> ${escapeHtml(el.boldPromise)}</p>`
              : ''
          }
        </div>
      `;
    })
    .join('\n');

  const scriptSection = project.script.trim()
    ? `
      <div class="script-block">
        <h2>Full Spoken Script</h2>
        <pre>${escapeHtml(project.script.trim())}</pre>
      </div>
    `
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(project.title || 'Speaker Cue Cards')} — Speech Architect</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; margin: 28px; line-height: 1.5; }
    header { border-bottom: 2px solid #d1d5db; padding-bottom: 12px; margin-bottom: 20px; }
    h1 { margin: 0 0 4px 0; font-size: 22px; }
    .meta { font-size: 13px; color: #4b5563; margin: 0; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .card { border: 1.5px solid #9ca3af; border-radius: 10px; padding: 14px; break-inside: avoid; page-break-inside: avoid; }
    .card-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin-bottom: 8px; }
    .badge { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #92400e; }
    .time { font-size: 11px; font-family: monospace; color: #4b5563; }
    .spoken { font-size: 15px; font-weight: 500; margin: 0 0 8px 0; }
    .promise { font-size: 12px; background: #fef3c7; border: 1px solid #fcd34d; border-radius: 6px; padding: 6px 8px; margin: 0; }
    .script-block { margin-top: 28px; page-break-before: always; }
    .script-block h2 { font-size: 16px; border-bottom: 1px solid #d1d5db; padding-bottom: 6px; }
    pre { white-space: pre-wrap; font-family: inherit; font-size: 14px; line-height: 1.65; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(project.title || 'Untitled Speech')}</h1>
    <p class="meta">
      ${project.audience ? `Audience: ${escapeHtml(project.audience)} &bull; ` : ''}
      Target: ${project.targetMinutes} min (${escapeHtml(project.tone)}) &bull; ${project.elements.length} Cue Cards
    </p>
  </header>
  <div class="grid">
    ${cardsHtml}
  </div>
  ${scriptSection}
</body>
</html>`;
}

/**
 * Opens a clean print window for Cue Cards, or falls back to downloading a standalone HTML cue sheet
 * if running inside a sandboxed iframe where popups/print are blocked.
 */
export function printOrDownloadCueSheet(project: SpeechProject): 'printed' | 'downloaded' {
  const html = buildCueSheetHtml(project);

  try {
    const popup = window.open('', '_blank', 'width=900,height=700');
    if (popup && popup.document) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      popup.focus();
      setTimeout(() => {
        try {
          popup.print();
        } catch {
          // ignore
        }
      }, 250);
      return 'printed';
    }
  } catch {
    // Popup blocked in iframe sandbox; fall through to download
  }

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = (project.title || 'cue-cards')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  link.href = url;
  link.download = `${slug || 'cue-cards'}-printable.html`;
  link.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

/**
 * Compresses an uploaded photo/screenshot on the client before sending to Qwen 3.8 Vision.
 */
export function compressImageToDataUrl(file: File, maxDim = 1280, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
