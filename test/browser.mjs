import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const filePath = path.resolve(ROOT, rel);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath);
      const contentType = MIME[ext] || "application/octet-stream";
      const stat = fs.statSync(filePath);
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
          if (start <= end && start < stat.size) {
            res.writeHead(206, {
              "Content-Type": contentType,
              "Accept-Ranges": "bytes",
              "Content-Range": `bytes ${start}-${end}/${stat.size}`,
              "Content-Length": end - start + 1,
            });
            fs.createReadStream(filePath, { start, end }).pipe(res);
            return;
          }
        }
      }
      res.writeHead(200, {
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Content-Length": stat.size,
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

async function runSuiteForBrowser(browserName, launcher, baseUrl) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HTTP_PROXY;
  delete cleanEnv.HTTPS_PROXY;
  delete cleanEnv.http_proxy;
  delete cleanEnv.https_proxy;
  const browser = await launcher.launch({ env: cleanEnv });
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(baseUrl, { waitUntil: "networkidle" });

    // 1. Initial load, Endless default mode, & HiDPI swatches.
    assert((await page.title()) === "Disk Defragmenter", `${browserName}: title`);
    assert((await page.locator("#stat-fs").textContent()).includes("FAT32"), `${browserName}: stats loaded`);
    assert((await page.locator("#mode").inputValue()) === "endless", `${browserName}: Endless is default mode`);
    const swatchDims = await page.locator(".legend canvas").first().evaluate((el) => ({ w: el.width, h: el.height }));
    assert(swatchDims.w === 28 && swatchDims.h === 28, `${browserName}: HiDPI swatch scaled (${swatchDims.w}x${swatchDims.h})`);

    // 2. Drive selection & Analyze on Turbo (Drive E).
    await page.selectOption("#drive", "E");
    assert((await page.locator("#stat-capacity").textContent()).includes("8.4 GB"), `${browserName}: drive E selected`);
    await page.selectOption("#speed", "turbo");
    await page.click("#analyze-button");
    await page.waitForSelector("#analysis-dialog:not([hidden])", { timeout: 10000 });
    const elapsedAnalyze = await page.locator("#elapsed").inputValue();
    assert(/^\d{2}:\d{2}:\d{2}\.\d{2}$/.test(elapsedAnalyze), `${browserName}: sub-second elapsed (${elapsedAnalyze})`);
    await page.click("#analysis-close");
    await page.locator("#analysis-dialog").waitFor({ state: "hidden" });
    const activeAfterAnalysis = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    assert(activeAfterAnalysis !== "BODY", `${browserName}: focus restored after analysis dialog (${activeAfterAnalysis})`);

    // 3a. Endless mode runs multiple cycles automatically without blocking completion modals.
    await page.click("#defrag-button");
    await page.waitForFunction(() => document.querySelector("#mode").disabled === true);
    await page.waitForFunction(() => Number((document.querySelector("#stat-passes").textContent || "0").replace(/,/g, "")) >= 2, null, { timeout: 20000 });
    assert(await page.locator("#done-dialog").isHidden(), `${browserName}: no blocking done-dialog between Endless cycles`);
    await page.click("#stop-button");
    await page.waitForFunction(() => document.querySelector("#stop-button").disabled);
    const endlessStopStatus = await page.locator("#status-text").textContent();
    assert(endlessStopStatus.startsWith("Continuous defragmentation stopped."), `${browserName}: Endless stop status (${endlessStopStatus})`);
    assert(await page.locator("#mode").isEnabled(), `${browserName}: mode re-enabled after stop`);

    // Check Session Details dialog shows cumulative Endless counters.
    await page.click("#details-button");
    await page.waitForSelector("#details-dialog:not([hidden])");
    const detailPasses = Number((await page.locator("#detail-passes").textContent()).replace(/,/g, ""));
    const detailEvents = Number((await page.locator("#detail-events").textContent()).replace(/,/g, ""));
    assert(detailPasses >= 2 && detailEvents > 0, `${browserName}: details stats populated (passes=${detailPasses}, events=${detailEvents})`);
    await page.click("#details-ok");
    await page.locator("#details-dialog").waitFor({ state: "hidden" });

    // 3b. Classic mode retains finite single-pass behavior and opens completion dialog.
    await page.selectOption("#mode", "classic");
    await page.click("#reset-button");
    await page.click("#defrag-button");
    await page.waitForSelector("#done-dialog:not([hidden])", { timeout: 15000 });
    assert((await page.locator("#stat-frag").textContent()) === "0.0%", `${browserName}: Classic drive E defragmented to 0.0%`);
    await page.click("#done-ok");
    await page.locator("#done-dialog").waitFor({ state: "hidden" });
    const activeAfterDone = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    assert(activeAfterDone !== "BODY", `${browserName}: focus restored after done dialog (${activeAfterDone})`);
    await page.selectOption("#mode", "endless");

    // 4. Pause, Resume (keyboard activation verifies focus handoff across Chromium, Firefox, and WebKit), Stop, and Reset on Drive C.
    await page.selectOption("#drive", "C");
    await page.selectOption("#speed", "normal");
    await page.click("#defrag-button");
    await page.waitForFunction(() => !document.querySelector("#pause-button").disabled);
    await page.focus("#pause-button");
    await page.keyboard.press("Enter");
    assert((await page.locator("#status-text").textContent()) === "Paused.", `${browserName}: paused status`);
    const focusedOnPause = await page.evaluate(() => document.activeElement?.id);
    assert(focusedOnPause === "resume-button", `${browserName}: focus moved to resume (${focusedOnPause})`);
    await page.keyboard.press("Enter");
    const focusedOnResume = await page.evaluate(() => document.activeElement?.id);
    assert(focusedOnResume === "pause-button", `${browserName}: focus moved to pause (${focusedOnResume})`);
    await page.waitForTimeout(250);
    await page.click("#stop-button");
    await page.waitForFunction(() => document.querySelector("#stop-button").disabled);
    const stopStatus = await page.locator("#status-text").textContent();
    assert(stopStatus.startsWith("Continuous defragmentation stopped."), `${browserName}: stop status (${stopStatus})`);

    // Reset during active defrag.
    await page.click("#defrag-button");
    await page.waitForFunction(() => !document.querySelector("#stop-button").disabled);
    await page.click("#reset-button");
    assert((await page.locator("#progress-readout").textContent()) === "0%", `${browserName}: reset cleared progress`);
    assert((await page.locator("#status-text").textContent()) === "Drive reset with a new layout.", `${browserName}: reset status`);

    // 5. Modal focus trap & backdrop click.
    await page.click("#about-button");
    await page.waitForSelector("#about-dialog:not([hidden])");
    assert(await page.evaluate(() => document.querySelector("#shell").inert === true), `${browserName}: shell inert while modal open`);
    await page.mouse.click(10, 10); // backdrop click
    await page.keyboard.press("Tab");
    const trappedInside = await page.evaluate(() => document.querySelector("#about-dialog").contains(document.activeElement));
    assert(trappedInside, `${browserName}: focus stayed inside modal after backdrop click + Tab`);
    await page.keyboard.press("Escape");
    await page.locator("#about-dialog").waitFor({ state: "hidden" });
    assert(await page.evaluate(() => document.querySelector("#shell").inert === false), `${browserName}: shell un-inert after modal close`);
    assert((await page.evaluate(() => document.activeElement?.id)) === "about-button", `${browserName}: Escape restored focus to about-button`);

    // 6. Start menu keyboard interaction & link safety.
    await page.focus("#task-start");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#start-menu:not([hidden])");
    assert((await page.evaluate(() => document.activeElement?.id)) === "start-about", `${browserName}: start menu moved focus to start-about`);
    const linkTarget = await page.locator("#start-menu a").getAttribute("target");
    assert(linkTarget === "_blank", `${browserName}: start menu tommi.fun opens in _blank`);
    await page.click("#start-about");
    await page.waitForSelector("#about-dialog:not([hidden])");
    await page.keyboard.press("Escape");
    assert((await page.evaluate(() => document.activeElement?.id)) === "task-start", `${browserName}: About from Start restored focus to task-start`);

    // 7. Minimize preserves active session; Close stops active session.
    await page.selectOption("#drive", "F");
    await page.selectOption("#speed", "fast");
    await page.click("#analyze-button");
    await page.waitForFunction(() => !document.querySelector("#pause-button").disabled);
    await page.click("#min-button");
    assert(await page.locator("#app-window").isHidden(), `${browserName}: minimized hides window`);
    await page.waitForTimeout(250);
    await page.click("#task-window");
    assert(await page.locator("#app-window").isVisible(), `${browserName}: task-window restores window`);
    assert(!(await page.locator("#stop-button").isDisabled()), `${browserName}: minimize kept session running`);

    await page.click("#close-button");
    assert(await page.locator("#app-window").isHidden(), `${browserName}: close hides window`);
    assert(await page.locator("#launcher").isVisible(), `${browserName}: launcher visible after close`);
    await page.click("#launcher");
    assert(await page.locator("#app-window").isVisible(), `${browserName}: launcher reopens window`);
    assert(await page.locator("#stop-button").isDisabled(), `${browserName}: close stopped active session`);

    // 8. Maximize zero overflow on Desktop (1280x800).
    await page.click("#max-button");
    const desktopOverflow = await page.evaluate(() => ({
      v: document.documentElement.scrollHeight - window.innerHeight,
      h: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert(desktopOverflow.v <= 0 && desktopOverflow.h <= 0, `${browserName}: maximized overflow v=${desktopOverflow.v} h=${desktopOverflow.h}`);
    await page.click("#max-button");

    // 9. Tablet & Mobile viewports without horizontal overflow + tiny cell color check.
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 375, height: 667 },
    ]) {
      await page.setViewportSize(vp);
      const horiz = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(horiz <= 0, `${browserName}: ${vp.width}x${vp.height} horizontal overflow=${horiz}`);
    }

    // Verify 1px cell rendering preserves cluster base colors (e.g., Drive F at 1x DPR on a very narrow width).
    const tinyCtx = await browser.newContext({ viewport: { width: 200, height: 600 }, deviceScaleFactor: 1 });
    const tinyPage = await tinyCtx.newPage();
    await tinyPage.goto(baseUrl, { waitUntil: "networkidle" });
    await tinyPage.selectOption("#drive", "F");
    await tinyPage.waitForTimeout(100);
    const cellCheck = await tinyPage.evaluate(() => {
      const canvas = document.querySelector("#map");
      const ctx = canvas.getContext("2d");
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let hasContiguousBlue = false;
      let hasFragmentedRed = false;
      let hasFreeWhite = false;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r === 0 && g === 0 && b === 128) hasContiguousBlue = true;
        if (r === 192 && g === 0 && b === 0) hasFragmentedRed = true;
        if (r === 255 && g === 255 && b === 255) hasFreeWhite = true;
      }
      return { w: canvas.width, hasContiguousBlue, hasFragmentedRed, hasFreeWhite };
    });
    assert(
      cellCheck.hasContiguousBlue && cellCheck.hasFragmentedRed && cellCheck.hasFreeWhite,
      `${browserName}: small cell colors preserved (${JSON.stringify(cellCheck)})`
    );
    await tinyCtx.close();

    // 10. Reduced-motion mode completes analysis without errors.
    const reducedCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
    });
    const reducedPage = await reducedCtx.newPage();
    await reducedPage.goto(baseUrl, { waitUntil: "networkidle" });
    await reducedPage.selectOption("#speed", "turbo");
    await reducedPage.click("#analyze-button");
    await reducedPage.waitForSelector("#analysis-dialog:not([hidden])", { timeout: 10000 });
    await reducedPage.click("#analysis-close");
    await reducedCtx.close();

    // 11. Mechanical Hard Drive Audio (sound.mp3) UI, lifecycle, preview, Endless integration, and cleanup.
    await page.setViewportSize({ width: 1280, height: 800 });
    const initialAudio = await page.evaluate(() => window.__defraggleAudio.getState());
    assert(initialAudio.enabled === false, `${browserName}: audio disabled by default`);
    assert(initialAudio.initialized === false, `${browserName}: no audio decks initialized while disabled`);
    assert(Math.abs(initialAudio.volume - 0.25) < 0.001, `${browserName}: default volume is 25% (${initialAudio.volume})`);
    assert(initialAudio.src === "sound.mp3", `${browserName}: audio source is sound.mp3`);

    // Open Sound Properties dialog & test Preview while disabled.
    await page.click("#sound-button");
    await page.waitForSelector("#sound-dialog:not([hidden])");
    assert(await page.evaluate(() => document.querySelector("#shell").inert === true), `${browserName}: shell inert while sound dialog open`);
    await page.click("#sound-preview");
    await page.waitForTimeout(150);
    const previewState = await page.evaluate(() => ({
      state: window.__defraggleAudio.getState(),
      metrics: window.__defraggleAudio.getMetrics(),
    }));
    assert(previewState.metrics.previewsStarted >= 1, `${browserName}: preview started`);
    assert(previewState.state.initialized === true || !previewState.state.available, `${browserName}: preview initialized audio decks`);

    // Enable sounds and adjust volume slider.
    await page.click('label[for="sound-enabled"]');
    await page.locator("#sound-volume").evaluate((el) => {
      el.value = "40";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert((await page.locator("#sound-volume-readout").textContent()) === "40%", `${browserName}: volume readout updated to 40%`);
    await page.keyboard.press("Escape");
    await page.locator("#sound-dialog").waitFor({ state: "hidden" });
    assert((await page.evaluate(() => document.activeElement?.id)) === "sound-button", `${browserName}: Escape restored focus to sound-button`);

    // Taskbar mute control.
    await page.click("#task-mute");
    assert((await page.locator("#task-mute").getAttribute("aria-pressed")) === "true", `${browserName}: taskbar mute pressed`);
    assert((await page.evaluate(() => window.__defraggleAudio.getState().muted)) === true, `${browserName}: engine muted`);
    await page.click("#task-mute");
    assert((await page.locator("#task-mute").getAttribute("aria-pressed")) === "false", `${browserName}: taskbar mute unpressed`);

    // Run Endless mode with audio enabled across multiple passes + Pause/Resume/Stop/Reset/Close.
    await page.selectOption("#drive", "E");
    await page.selectOption("#mode", "endless");
    await page.selectOption("#speed", "turbo");
    await page.click("#reset-button");
    await page.click("#defrag-button");
    await page.waitForFunction(() => Number((document.querySelector("#stat-passes").textContent || "0").replace(/,/g, "")) >= 2, null, { timeout: 20000 });

    const duringEndless = await page.evaluate(() => ({
      state: window.__defraggleAudio.getState(),
      metrics: window.__defraggleAudio.getMetrics(),
    }));
    assert(duringEndless.metrics.decksCreated === 2, `${browserName}: exactly 2 looping decks reused (${duringEndless.metrics.decksCreated})`);
    assert(duringEndless.state.sessionActive === true, `${browserName}: audio session active during Endless`);

    // Pause & Resume with audio.
    await page.click("#pause-button");
    assert((await page.evaluate(() => window.__defraggleAudio.getState().sessionPaused)) === true, `${browserName}: audio paused with simulation`);
    await page.click("#resume-button");
    assert((await page.evaluate(() => window.__defraggleAudio.getState().sessionPaused)) === false, `${browserName}: audio resumed with simulation`);

    // Simulated hidden-tab suspension & visibility restore.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(80);
    const hiddenAudio = await page.evaluate(() => window.__defraggleAudio.getState());
    assert(hiddenAudio.hidden === true && hiddenAudio.playing === false, `${browserName}: audio paused when tab hidden`);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(80);
    assert((await page.evaluate(() => window.__defraggleAudio.getState().hidden)) === false, `${browserName}: audio restored on visible`);

    // Stop fades out and halts playback.
    await page.click("#stop-button");
    await page.waitForFunction(() => document.querySelector("#stop-button").disabled);
    await page.waitForFunction(() => window.__defraggleAudio.getState().playing === false, null, { timeout: 3000 });
    assert((await page.evaluate(() => window.__defraggleAudio.getState().playing)) === false, `${browserName}: stop halted playback`);

    // Close window stops active session and halts audio cleanly.
    await page.click("#defrag-button");
    await page.waitForFunction(() => !document.querySelector("#stop-button").disabled);
    await page.click("#close-button");
    await page.waitForFunction(() => window.__defraggleAudio.getState().playing === false, null, { timeout: 3000 });
    await page.click("#launcher");

    // Disable audio checkbox cleanly resets enabled state.
    await page.click("#sound-button");
    await page.waitForSelector("#sound-dialog:not([hidden])");
    await page.click('label[for="sound-enabled"]');
    await page.click("#sound-ok");
    const afterDisable = await page.evaluate(() => window.__defraggleAudio.getState());
    assert(afterDisable.enabled === false && afterDisable.playing === false, `${browserName}: disabling audio stops playback`);

    assert(consoleErrors.length === 0, `${browserName}: console errors (${consoleErrors.join("; ")})`);
    assert(pageErrors.length === 0, `${browserName}: page errors (${pageErrors.join("; ")})`);
    await context.close();
  } finally {
    await browser.close();
  }
}

const requested = (process.env.BROWSERS || "chromium,firefox,webkit")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const map = { chromium, firefox, webkit };

const { server, url } = await startServer();
try {
  for (const name of requested) {
    if (!map[name]) {
      console.error("Unknown browser:", name);
      failed += 1;
      continue;
    }
    console.log("Running browser smoke tests on", name, "...");
    await runSuiteForBrowser(name, map[name], url);
  }
} finally {
  server.close();
}

if (failed) {
  console.error(failed + " browser assertion(s) failed");
  process.exit(1);
}
console.log("All browser smoke tests passed.");
