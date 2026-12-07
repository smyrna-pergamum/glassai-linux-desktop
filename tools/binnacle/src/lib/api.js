// IPC bridge to the "Resource Management Service".
// Inside GlassAI every call goes to the Node backend (electron/tools/binnacle.js)
// through window.glassTool. Outside it (plain browser / vite dev) a clearly-labelled
// simulator is used so the UI can be developed — it is never used on the desktop.
const bridge = typeof window !== 'undefined' ? window.glassTool : null;

export const native = !!bridge;
let mock = null;

async function sim() {
  if (!mock) mock = await import('./mock.js');
  return mock;
}

export async function call(cmd, args = {}) {
  if (!native) return (await sim()).handle(cmd, args);
  try {
    return await bridge.invoke(cmd, args);
  } catch (e) {
    // The views expect plain-string rejections (as Tauri delivered them).
    throw String(e?.message ?? e).replace(/^Error:\s*/, '');
  }
}

export async function on(event, cb) {
  if (native) return bridge.on(event, cb);
  return (await sim()).subscribe(event, cb);
}

/** True when an error string means "the OS denied this — elevation may help". */
export const needsElevation = (e) => /denied|permission|not permitted|ELEVATION_REQUIRED|EPERM|access/i.test(String(e));
