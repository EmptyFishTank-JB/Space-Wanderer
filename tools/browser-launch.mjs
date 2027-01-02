// Shared browser launch for the measuring tools (terrain-descent.mjs, scene-perf.mjs).
//
// By default: Playwright's bundled Chromium, headless, with SwiftShader as the card (the cloud container has no GPU).
// With --realgpu (or SW_REAL_GPU=1): the machine's installed Chrome (SW_BROWSER=msedge for Edge), in a window, on the
// real graphics card through ANGLE's OpenGL backend (SW_ANGLE=d3d11 to try Direct3D 11; OpenGL is the game's default on
// Windows because D3D11's shader compiler hung on the owner's card). Vsync and the frame-rate cap are off so frame
// times are the card's, not the monitor's.
//
// PLAYWRIGHT may name Playwright's index.mjs as a POSIX path, a Windows path (C:\...) or a file:// URL.
import { pathToFileURL } from 'node:url';

export const realGpu = (args = process.argv.slice(2)) => args.includes('--realgpu') || process.env.SW_REAL_GPU === '1';

export async function loadChromium() {
  const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
  const url = /^[A-Za-z]:[\\/]/.test(at) || at.startsWith('/') ? pathToFileURL(at).href : at;
  return (await import(url)).chromium;
}

/** extra: more Chrome switches for a tool's own needs (shader-build-times.mjs: the program caches off, the debug-shaders extension on). */
export function launchOptions(real, extra = []) {
  if (!real) return { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...extra] };
  return {
    channel: process.env.SW_BROWSER || 'chrome',
    headless: false,
    args: [`--use-angle=${process.env.SW_ANGLE || 'gl'}`, '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit',
      // (a window another covers, or in the background, goes on drawing: else a tool's screenshots are stale)
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion', ...extra],
  };
}
