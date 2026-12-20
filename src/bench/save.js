// Where a finished report goes (src/bench/): through the platform (src/platform.js), so the desktop build writes a file in the user data
// folder (<user data>/reports/, offered to open) and a browser downloads it. Pure of the page: the platform and the clock are passed in.
import { reportFileName } from './report.js';

/** The report's text: JSON, indented one level so a person can read it and a diff of two stays short. */
export const reportText = (report) => JSON.stringify(report, null, 1);

/** Save a report: { ok, where: 'file' | 'download', path, name }. Never throws: a platform that cannot save answers { ok: false }. */
export async function saveReport(report, platform, now = new Date()) {
  const name = reportFileName(now);
  try {
    if (!platform || typeof platform.saveFile !== 'function') return { ok: false, where: 'none', path: null, name };
    const r = await platform.saveFile(name, reportText(report));
    return { ok: !!(r && r.ok), where: (r && r.where) || 'download', path: (r && r.path) || null, name };
  } catch { return { ok: false, where: 'none', path: null, name }; }
}

/** Whether the platform can show the folder the reports go to (the desktop build). */
export const canShowFolder = (platform) => !!platform && platform.name === 'electron' && typeof platform.showFolder === 'function';
/** Open that folder; { ok }. */
export async function showReportFolder(platform) {
  try { return canShowFolder(platform) ? await platform.showFolder() : { ok: false }; } catch { return { ok: false }; }
}
