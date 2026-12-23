// Printing a page to PDF in the desktop app (documents, worksheets, sheet music, plans…).
// The HTML is served from memory on a private scheme, in a private in-memory session, rather than as a data: URL:
// Chromium refuses URLs over 2 MB, and a long score or a document full of pictures is often bigger. The page runs no
// JavaScript, cannot read local files (only file: pages may), is asked for no permissions and downloads no spelling
// dictionaries. The window is closed, not destroyed: destroying it right after printing made the next print fail.
import { BrowserWindow, session } from 'electron';

const SCHEME = 'enterprise-print';
const jobs = new Map();
let seq = 0, ses = null;

function printSession() {
  if (ses) return ses;
  ses = session.fromPartition('enterprise-print');
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setSpellCheckerEnabled(false);
  ses.protocol.handle(SCHEME, (req) => {
    const html = jobs.get(new URL(req.url).hostname);
    return html == null ? new Response('Not found', { status: 404 }) : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  return ses;
}

/**
 * Prints html and returns the PDF as a Buffer.
 * pageSize {width, height} in inches prints edge to edge at exactly that size (with the page's own CSS page size);
 * otherwise A4 with default margins, or a 16:9 slide page when landscape.
 */
export async function htmlToPDF(html, { landscape = false, pageSize = null } = {}) {
  const id = `job${++seq}`;
  jobs.set(id, String(html ?? ''));
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, spellcheck: false, session: printSession() } });
  try {
    await pw.loadURL(`${SCHEME}://${id}/`);
    const custom = pageSize && pageSize.width > 0 && pageSize.height > 0 ? { width: Math.max(1, Math.min(200, +pageSize.width)), height: Math.max(1, Math.min(200, +pageSize.height)) } : null;
    return await pw.webContents.printToPDF(custom
      ? { printBackground: true, pageSize: custom, margins: { marginType: 'none' }, preferCSSPageSize: true }
      : { printBackground: true, landscape: !!landscape, pageSize: landscape ? { width: 13.333, height: 7.5 } : 'A4', margins: landscape ? { marginType: 'none' } : { marginType: 'default' } });
  } finally {
    jobs.delete(id);
    pw.close();
  }
}
