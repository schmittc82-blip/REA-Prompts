#!/usr/bin/env python3
"""PostToolUse hook: scan every new or changed agent skill with NVIDIA SkillSpector.

Triggers when Claude writes/edits a file that belongs to a skill (a folder with
a SKILL.md, e.g. Skills/<name>/ or .claude/skills/<name>/). Runs a static scan
(--no-llm). HIGH/CRITICAL findings or a score above 20 are reported back to
Claude (exit 2) so the change gets reviewed before it is kept.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCORE_LIMIT = 20
BLOCKING_SEVERITIES = {"HIGH", "CRITICAL"}
# Vetted upstream skill whose own text trips known false positives (RA1/AE1).
EXCLUDED = {".claude/skills/skill-inspector"}


def find_skill_root(path: Path, project: Path) -> Path | None:
    for parent in [path.parent, *path.parent.parents]:
        if (parent / "SKILL.md").is_file():
            return parent
        if parent == project or parent == parent.parent:
            break
    return None


def main() -> int:
    try:
        event = json.load(sys.stdin)
    except Exception:
        return 0
    tool_input = event.get("tool_input") or {}
    file_path = tool_input.get("file_path") or tool_input.get("notebook_path")
    if not file_path:
        return 0

    project = Path(os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or ".").resolve()
    path = Path(file_path).resolve()
    root = find_skill_root(path, project)
    if root is None:
        return 0
    try:
        rel = root.relative_to(project).as_posix()
    except ValueError:
        rel = str(root)
    if rel in EXCLUDED:
        return 0

    os.environ["PATH"] = os.path.expanduser("~/.local/bin") + os.pathsep + os.environ.get("PATH", "")
    exe = shutil.which("skillspector")
    if not exe:
        print(f"SkillSpector ist nicht installiert – Skill '{rel}' wurde NICHT automatisch "
              "geprüft. Führe eine manuelle Prüfung mit dem skill-inspector Skill durch.",
              file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory() as tmp:
        report_path = Path(tmp) / "report.json"
        proc = subprocess.run(
            [exe, "scan", str(root), "--no-llm", "--format", "json", "--output", str(report_path)],
            capture_output=True, text=True, timeout=240,
        )
        if not report_path.is_file():
            print(f"SkillSpector-Scan von '{rel}' fehlgeschlagen (exit {proc.returncode}):\n"
                  f"{proc.stderr[-1500:]}", file=sys.stderr)
            return 2
        report = json.loads(report_path.read_text())

    risk = report.get("risk_assessment", {})
    score = risk.get("score", 0)
    severity = risk.get("severity", "?")
    recommendation = risk.get("recommendation", "?")
    issues = report.get("issues", [])
    summary = f"SkillSpector '{rel}': {score}/100 · {severity} · {recommendation} · {len(issues)} Finding(s)"

    if score > SCORE_LIMIT or severity in BLOCKING_SEVERITIES:
        lines = [summary, "Findings:"]
        for issue in issues[:15]:
            loc = issue.get("location") or {}
            lines.append(
                f"- {issue.get('id')} [{issue.get('severity')}] {loc.get('file')}:{loc.get('start_line')} "
                f"{issue.get('pattern')}: {str(issue.get('finding'))[:160]}"
            )
        lines.append("Prüfe die Fundstellen mit dem skill-inspector Skill (APPROVE/CAUTION/REJECT) "
                     "und berichte dem Nutzer, bevor diese Änderung behalten wird.")
        print("\n".join(lines), file=sys.stderr)
        return 2

    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse",
                                             "additionalContext": summary}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
