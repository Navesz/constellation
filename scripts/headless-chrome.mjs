// A small driver for the Chrome that is already installed: no dependency, no window.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
];

const WAIT_MS = 10_000;
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function openChrome() {
  const path = CANDIDATES.find((candidate) => candidate && existsSync(candidate));
  if (!path) throw new Error("Chrome was not found; set CHROME_PATH");

  const profile = mkdtempSync(join(tmpdir(), "constellation-chrome-"));
  const chrome = spawn(path, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--hide-scrollbars",
    "--mute-audio",
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });

  const address = await new Promise((resolve, reject) => {
    let log = "";
    chrome.once("exit", (code) => reject(new Error(`Chrome left with code ${code}: ${log.slice(-600)}`)));
    chrome.stderr.on("data", (chunk) => {
      log += chunk;
      const found = log.match(/ws:\/\/\S+/);
      if (found) resolve(found[0]);
    });
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Chrome refused the connection"));
  });

  let lastId = 0;
  const waiting = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else {
      listeners.get(message.sessionId)?.(message.method, message.params);
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    waiting.set(++lastId, { resolve, reject });
    socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
  });

  /** A page of its own: no cookies, storage or cache from the ones before it. */
  async function visit({ width, height, languages = "en-US,en", respond }) {
    const { browserContextId } = await send("Target.createBrowserContext");
    // The buttons that save files are pressed too; nothing is written on this computer.
    await send("Browser.setDownloadBehavior", { behavior: "deny", browserContextId });
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const problems = [];
    const requests = [];

    listeners.set(sessionId, (method, params) => {
      if (method === "Runtime.exceptionThrown") {
        const { exception, text } = params.exceptionDetails;
        problems.push(exception?.description ?? text);
      }
      if (method === "Runtime.consoleAPICalled" && params.type === "error") {
        problems.push(params.args.map((argument) => argument.value ?? argument.description).join(" "));
      }
      if (method === "Log.entryAdded" && params.entry.level === "error") {
        problems.push(`${params.entry.text} ${params.entry.url ?? ""}`);
      }
      if (method === "Fetch.requestPaused") {
        const { requestId, request } = params;
        // GitHub grants every preflight, also for an address that then answers 404.
        const preflight = request.method === "OPTIONS";
        if (!preflight) requests.push(request.url);
        const answer = preflight ? Promise.resolve(new Response(null, { status: 204 })) : respond(request.url);
        // No answer at all is a lost connection.
        answer.then(async (response) => (response === null ? call("Fetch.failRequest", {
          requestId,
          errorReason: "InternetDisconnected",
        }) : call("Fetch.fulfillRequest", {
          requestId,
          responseCode: response.status,
          responseHeaders: [
            ...[...response.headers].map(([name, value]) => ({ name, value })),
            // GitHub allows the page of anyone to read it, version header included.
            { name: "Access-Control-Allow-Origin", value: "*" },
            { name: "Access-Control-Allow-Headers", value: "*" },
          ],
          body: Buffer.from(await response.arrayBuffer()).toString("base64"),
        }))).catch((error) => problems.push(`could not answer ${request.url}: ${error.message}`));
      }
    });

    for (const domain of ["Page", "Runtime", "Log"]) await call(`${domain}.enable`);
    await call("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
    const mobile = width < 700;
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    await call("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    const { userAgent } = await call("Browser.getVersion");
    await call("Emulation.setUserAgentOverride", {
      userAgent: userAgent.replace("Headless", ""),
      acceptLanguage: languages,
    });

    /** Runs a function inside the page. */
    async function run(callback, ...args) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", {
        expression: `(${callback})(...${JSON.stringify(args)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }

    /** Asks the page again and again until the answer is something. */
    async function until(what, callback, ...args) {
      const deadline = Date.now() + WAIT_MS;
      while (Date.now() < deadline) {
        // A page that is still loading has no document to ask.
        const { result } = await call("Runtime.evaluate", {
          expression: `Boolean((${callback})(...${JSON.stringify(args)}))`,
          returnByValue: true,
        });
        if (result.value === true) return;
        await pause(60);
      }
      throw new Error(`waited ${WAIT_MS / 1000} seconds for ${what}`);
    }

    return {
      problems,
      requests,
      run,
      until,
      pause,
      open: (url) => call("Page.navigate", { url }),
      /** Runs a function in every page from now on, before its own scripts. */
      watch: (callback) => call("Page.addScriptToEvaluateOnNewDocument", { source: `(${callback})()` }),
      async click(selector) {
        const point = await run((target) => {
          const element = document.querySelector(target);
          element.scrollIntoView({ block: "center", behavior: "instant" });
          const { x, y, width: w, height: h } = element.getBoundingClientRect();
          return { x: x + w / 2, y: y + h / 2 };
        }, selector);
        for (const type of ["mousePressed", "mouseReleased"]) {
          await call("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
        }
      },
      async type(selector, text) {
        await run((target) => {
          const field = document.querySelector(target);
          field.focus();
          field.select();
        }, selector);
        await call("Input.insertText", { text });
        const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
        await call("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...enter });
        await call("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
      },
      async picture(file, { full = true } = {}) {
        const page = await run(() => ({ width: innerWidth, height: document.documentElement.scrollHeight }));
        const { data } = await call("Page.captureScreenshot", {
          format: "png",
          ...(full && { captureBeyondViewport: true, clip: { x: 0, y: 0, ...page, scale: 1 } }),
        });
        writeFileSync(file, Buffer.from(data, "base64"));
      },
      async close() {
        listeners.delete(sessionId);
        await send("Target.disposeBrowserContext", { browserContextId });
      },
    };
  }

  return { visit, close: () => chrome.kill() };
}
