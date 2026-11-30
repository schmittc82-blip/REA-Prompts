# Projektregeln

## Skill-Sicherheit (NVIDIA SkillSpector)

Alles Neue wird geprüft, bevor es genutzt oder behalten wird:

- **Neue oder geänderte Skills in diesem Repo** (`Skills/*`, `.claude/skills/*`):
  Der PostToolUse-Hook `.claude/hooks/skillspector-check.py` scannt sie automatisch.
  Meldet er HIGH/CRITICAL oder einen Score > 20, mit dem `skill-inspector` Skill
  prüfen und dem Nutzer ein Urteil (`APPROVE`/`CAUTION`/`REJECT`) geben.
- **Externe Skills, Plugins, MCP-Server oder Prompt-Packs** (GitHub, ZIP, URL):
  Vor jeder Installation den `skill-inspector` Skill anwenden
  (`skillspector scan <ziel> --no-llm`), auf die exakt zu installierende Version
  gepinnt. Nichts installieren, bevor das Urteil vorliegt.
- LLM-Analyse (`SKILLSPECTOR_PROVIDER`) nur auf ausdrücklichen Wunsch.

Quelle: `.claude/skills/skill-inspector/SKILL.md` aus
https://github.com/NVIDIA/SkillSpector @ `aadffa3c` (v2.13.7), unverändert.
Die CLI installiert der SessionStart-Hook `.claude/hooks/skillspector-install.sh`
auf demselben Commit.
