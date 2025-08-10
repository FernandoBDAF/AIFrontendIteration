// runner/run-and-screenshot.js
import { spawn } from "cross-spawn";
import kill from "tree-kill";
import waitOn from "wait-on";
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs/promises";
import fssync from "node:fs";
import minimist from "minimist";
import { fileURLToPath } from "node:url";
import { runSteps } from "./actions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseViewports(vps) {
  if (!vps) return [];
  const arr = Array.isArray(vps) ? vps : [vps];
  return arr.map(s => {
    const [w, h] = String(s).split(/[xX]/).map(Number);
    if (!w || !h) throw new Error(`Bad --viewport value: ${s}`);
    return { width: w, height: h };
  });
}

const argv = minimist(process.argv.slice(2), {
  string: ["app","startUrl","paths","out","install","build","start","steps","viewport","port","waitTimeout"],
  boolean: ["trace"],
  default: {
    app: path.resolve(__dirname, "../app"),
    port: "3000",
    startUrl: null,
    paths: "/",
    out: path.resolve(process.cwd(), "artifacts"),
    install: "", // auto-detect
    build: "",   // auto-detect
    start: "",   // auto-detect
    waitTimeout: "60000",
    trace: false
  },
  alias: {
    app: "a",
    out: "o"
  }
});

const CONFIG = {
  APP_DIR: argv.app,
  PORT: String(argv.port || "3000"),
  START_URL: argv.startUrl || `http://localhost:${argv.port || "3000"}`,
  PATHS: (argv.paths || "/").split(/[ ,]+/).filter(Boolean),
  OUT_DIR: argv.out,
  INSTALL_CMD: argv.install || "",
  BUILD_CMD: argv.build || "",
  START_CMD: argv.start || "",
  WAIT_TIMEOUT_MS: Number(argv.waitTimeout || 60000),
  TRACE: !!argv.trace,
  STEPS_FILE: argv.steps || null,
  VIEWPORTS: parseViewports(argv.viewport)
};

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function slugify(s) {
  if (s === "/") return "root";
  return s.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

async function writeJSON(p, obj) {
  await fs.writeFile(p, JSON.stringify(obj, null, 2), "utf8");
}

async function run(cmd, cwd, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, { cwd, shell: true, stdio: "inherit", env: { ...process.env, ...env } });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Command failed: ${cmd} (code ${code})`))));
  });
}

function startServer(cmd, cwd, env = {}) {
  const child = spawn(cmd, { cwd, shell: true, stdio: "inherit", env: { ...process.env, ...env } });
  return child;
}

async function ensureDir(p) {
  await fs.mkdir(p, { recursive: true });
}

async function readPackageScripts(appDir) {
  try {
    const pkgPath = path.join(appDir, "package.json");
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
    return pkg.scripts || {};
  } catch {
    return {};
  }
}

async function defaultCmds(appDir) {
  const scripts = await readPackageScripts(appDir);
  const install = "npm ci || npm i";
  const build = scripts.build ? "npm run build" : "next build";
  const start = scripts.start ? "npm run start" : "next start";
  return { install, build, start };
}

async function dumpDOM(page, outPath) {
  const html = await page.content();
  await fs.writeFile(outPath, html, "utf8");
}

async function withLogWriter(dir) {
  const logPath = path.join(dir, "actions.log");
  const stream = fssync.createWriteStream(logPath, { flags: "a" });
  return [(line) => stream.write(line), () => stream.end()];
}

async function main() {
  const iter = process.env.ITER || "0";
  const stamp = nowStamp();
  const runDir = path.join(CONFIG.OUT_DIR, `${stamp}-iter${iter}`);
  await ensureDir(runDir);

  const summary = {
    startedAt: new Date().toISOString(),
    config: CONFIG,
    iteration: iter,
    artifactsDir: runDir,
    stepsUsed: null,
    viewports: CONFIG.VIEWPORTS.length ? CONFIG.VIEWPORTS : [{ width: 1280, height: 800 }],
    timings: {},
    errors: []
  };

  const t0 = Date.now();

  // Resolve commands
  const defaults = await defaultCmds(CONFIG.APP_DIR);
  const INSTALL_CMD = CONFIG.INSTALL_CMD || defaults.install;
  const BUILD_CMD = CONFIG.BUILD_CMD || defaults.build;
  const START_CMD = CONFIG.START_CMD || defaults.start;

  try {
    summary.timings.installStart = Date.now();
    await run(INSTALL_CMD, CONFIG.APP_DIR);
    summary.timings.installEnd = Date.now();

    summary.timings.buildStart = Date.now();
    await run(BUILD_CMD, CONFIG.APP_DIR);
    summary.timings.buildEnd = Date.now();

    summary.timings.startServerStart = Date.now();
    const server = startServer(START_CMD, CONFIG.APP_DIR, { PORT: CONFIG.PORT });
    summary.serverPid = server.pid;

    try {
      await waitOn({
        resources: [CONFIG.START_URL],
        timeout: CONFIG.WAIT_TIMEOUT_MS,
        interval: 500,
        window: 500,
        validateStatus: (status) => status >= 200 && status < 500
      });
    } catch (e) {
      throw new Error(`Server did not become ready at ${CONFIG.START_URL}: ${e.message}`);
    }
    summary.timings.serverReady = Date.now();

    const tracePath = path.join(runDir, "trace.zip");
    const browser = await chromium.launch();
    const context = await browser.newContext();
    if (CONFIG.TRACE) {
      await context.tracing.start({ screenshots: true, snapshots: true });
    }
    const page = await context.newPage();

    const [writeLog, closeLog] = await withLogWriter(runDir);

    try {
      // ROUTE SCREENSHOTS
      if (CONFIG.PATHS && CONFIG.PATHS.length) {
        for (const vp of summary.viewports) {
          await page.setViewportSize(vp);
          for (let i = 0; i < CONFIG.PATHS.length; i++) {
            const pth = CONFIG.PATHS[i];
            const url = `${CONFIG.START_URL}${pth.startsWith("/") ? pth : "/" + pth}`;
            const slug = `${String(i).padStart(2,"0")}-${slugify(pth)}@${vp.width}x${vp.height}`;
            const shotPath = path.join(runDir, `shot-${slug}.png`);
            const domPath = path.join(runDir, `dom-${slug}.html`);

            writeLog(`[paths] goto ${url}\n`);
            await page.goto(url, { waitUntil: "networkidle" });
            await page.screenshot({ path: shotPath, fullPage: true });
            await dumpDOM(page, domPath);
          }
        }
      }

      // STEPS
      if (CONFIG.STEPS_FILE) {
        const buf = await fs.readFile(CONFIG.STEPS_FILE, "utf8");
        const steps = JSON.parse(buf);
        summary.stepsUsed = steps;
        await runSteps(page, steps, writeLog);
      }

      if (CONFIG.TRACE) {
        await context.tracing.stop({ path: tracePath });
      }

      await browser.close();
      await dumpMeta(runDir, page, CONFIG);

    } finally {
      closeLog();
    }

    // Shutdown server
    await new Promise((res) => kill(server.pid, "SIGTERM", res));

    summary.timings.end = Date.now();
    summary.durationMs = summary.timings.end - t0;
    await writeJSON(path.join(runDir, "summary.json"), summary);

  } catch (err) {
    summary.errors.push(String(err && err.stack || err));
    summary.timings.end = Date.now();
    summary.durationMs = summary.timings.end - t0;
    await writeJSON(path.join(runDir, "summary.json"), summary);
    console.error("ERROR:", err);
    process.exit(1);
  }
}

async function dumpMeta(runDir, page, config) {
  // Placeholder for future metrics; write a text summary too
  const lines = [];
  lines.push(`# Run summary`);
  lines.push(`Base URL: ${config.START_URL}`);
  lines.push(`Paths: ${config.PATHS.join(", ")}`);
  lines.push(`Trace: ${config.TRACE}`);
  await fs.writeFile(path.join(runDir, "SUMMARY.txt"), lines.join("\n"), "utf8");
}

main();
