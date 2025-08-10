#!/usr/bin/env python3
import argparse, json, subprocess, sys, time, os, pathlib
from pathlib import Path

def run_runner(app:str, out:str, paths:list[str]|None, steps:str|None, port:int, iteration:int, trace:bool, viewports:list[str]):
    cmd = ["node", "runner/run-and-screenshot.js",
           "--app", app,
           "--out", out,
           "--port", str(port)]
    if paths:
        cmd += ["--paths", ",".join(paths)]
    if steps:
        cmd += ["--steps", steps]
    if trace:
        cmd += ["--trace"]
    for vp in viewports:
        cmd += ["--viewport", vp]

    env = os.environ.copy()
    env["ITER"] = str(iteration)

    print("==> Running:", " ".join(cmd))
    proc = subprocess.run(cmd, env=env, cwd=str(Path(__file__).resolve().parents[1]))
    if proc.returncode != 0:
        raise RuntimeError(f"Runner failed with code {proc.returncode}")

def find_latest_summary(out_dir:Path)->Path|None:
    run_dirs = sorted([p for p in out_dir.glob("*-iter*") if p.is_dir()], key=lambda p: p.stat().st_mtime, reverse=True)
    for d in run_dirs:
        s = d / "summary.json"
        if s.exists():
            return s
    return None

def trivial_score(summary:dict)->float:
    # Placeholder: better scoring could analyze screenshots/DOM. For now:
    errs = summary.get("errors", [])
    return 1.0 if not errs else 0.0

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", default="../app", help="Path to Next.js app")
    ap.add_argument("--out", default="./artifacts", help="Artifacts directory")
    ap.add_argument("--paths", default="/", help="Comma-separated paths, e.g. '/,/about'")
    ap.add_argument("--steps", default=None, help="Path to steps JSON")
    ap.add_argument("--iterations", type=int, default=1, help="How many iterations to run")
    ap.add_argument("--port", type=int, default=3000)
    ap.add_argument("--trace", action="store_true")
    ap.add_argument("--viewport", action="append", default=[], help="Viewport WxH; can repeat, e.g., 1280x800")
    ap.add_argument("--score-threshold", type=float, default=1.0, help="Stop if score >= threshold")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    paths = [p for p in args.paths.replace(" ", "").split(",") if p]

    for i in range(args.iterations):
        print(f"\n=== Iteration {i} ===")
        # (1) Hook: here is where your LLM would edit code in args.app before we run
        # e.g., call a script or function to apply changes

        # (2) Run the Node runner
        run_runner(app=args.app, out=args.out, paths=paths, steps=args.steps,
                   port=args.port, iteration=i, trace=args.trace, viewports=args.viewport)

        # (3) Load latest summary and score (placeholder logic)
        summary_path = find_latest_summary(out_dir)
        if not summary_path:
            print("No summary.json found; continuing.")
            continue

        with open(summary_path, "r") as f:
            summary = json.load(f)

        score = trivial_score(summary)
        print(f"Score: {score:.2f}")
        if score >= args.score_threshold:
            print("Reached score threshold. Stopping.")
            break

    print("\nAll done. Artifacts at:", out_dir.resolve())

if __name__ == "__main__":
    main()
