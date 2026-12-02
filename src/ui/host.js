// Hosted mode: the editor runs inside another app (SIDIK) in an <iframe srcdoc>.
// The host exposes `window.__sidikEditorHost` (contract v1, see the SIDIK repo
// docs/RENCANA_INTEGRASI_TMDL_EDITOR.md §3.3). Standalone pages have no host and
// every caller falls back to the normal behaviour.

/**
 * @typedef {Object} HostInput
 * @property {'script'|'files'} kind
 * @property {string} name      model name
 * @property {string} source    where the host got it (Clipboard, TMDL, Folder, Fabric · GCS, …)
 * @property {{path:string, text:string}[]} docs
 * @property {string=} note     shown above the editor (e.g. "script reconstructed")
 * @property {string=} extractedBy  'pbi-tools' when the files come from a pbi-tools extract of a PBIX
 */

/**
 * @typedef {Object} HostAi
 * @property {{gemini?:string, claude?:string, copilotku?:string}} keys
 * @property {string=} active   provider selected in the host's own AI settings
 */

/**
 * @typedef {Object} EditorHost
 * @property {number} version
 * @property {string} name
 * @property {() => HostInput|null} getInput
 * @property {() => HostAi} getAi
 * @property {() => void} openAiSettings
 * @property {() => ('light'|'dark')} theme
 * @property {(() => ('dark'|'standard'|'blueprint'))=} themeName  exact host theme (SIDIK skin)
 * @property {(() => string)=} fontCss   @font-face rules of the host fonts (data: URLs)
 * @property {() => void} close
 */

/** @returns {EditorHost|null} */
export function getHost() {
  try {
    if (window.parent === window) return null;
    const h = /** @type {any} */ (window.parent).__sidikEditorHost;
    return h && h.version === 1 ? h : null;
  } catch {
    return null; // cross-origin parent: not our host
  }
}

export const host = getHost();
