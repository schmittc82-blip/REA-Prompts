#!/usr/bin/env bash
# SessionStart hook: make sure the NVIDIA SkillSpector CLI is available.
# Pinned to a reviewed upstream commit; bump SKILLSPECTOR_REF deliberately.
set -u
SKILLSPECTOR_REF="aadffa3c4284877924df1b63e559ec3e8318281c"   # v2.13.7
export PATH="$HOME/.local/bin:$PATH"

if command -v skillspector >/dev/null 2>&1; then
  exit 0
fi
if ! command -v uv >/dev/null 2>&1; then
  echo "skillspector: CLI fehlt und uv ist nicht installiert – Skill-Prüfung läuft nur manuell." >&2
  exit 0
fi
if uv tool install --quiet --python 3.13 \
     "git+https://github.com/NVIDIA/SkillSpector.git@${SKILLSPECTOR_REF}" >/dev/null 2>&1; then
  echo "skillspector $(skillspector --version 2>/dev/null) installiert."
else
  echo "skillspector: Installation fehlgeschlagen – Skill-Prüfung läuft nur manuell." >&2
fi
exit 0
