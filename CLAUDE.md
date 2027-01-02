# Projektregeln

## Skill-Sicherheit (NVIDIA SkillSpector)

Gescannt wird gezielt, nicht pauschal:

- **Fremdes Material** (Skills, Plugins, MCP-Server, Prompt-Packs, Tools/Repos
  aus GitHub, ZIP oder URL): Vor der Installation oder Nutzung dem Nutzer
  **vorschlagen, ob gescannt werden soll**, mit einem Satz Begründung, und
  seine Antwort abwarten.
  - Scan empfehlen, wenn es Befehle ausführt, Hooks/Skripte mitbringt,
    Netzwerkzugriff hat, Zugangsdaten/Konfiguration anfasst oder von einer
    unbekannten Quelle stammt.
  - Scan als unnötig vorschlagen bei reinem Text ohne Ausführung oder bei
    eigenen Dateien des Nutzers.
  - Wird gescannt: `skill-inspector` Skill anwenden
    (`skillspector scan <ziel> --no-llm`), auf die exakt zu installierende
    Version gepinnt, Urteil `APPROVE`/`CAUTION`/`REJECT` geben.
- **Skills in diesem Repo** (`Skills/*`, `.claude/skills/*`): Der
  PostToolUse-Hook `.claude/hooks/skillspector-check.py` scannt sie still im
  Hintergrund und meldet sich nur bei HIGH/CRITICAL oder Score > 20; dann mit
  dem `skill-inspector` Skill prüfen und dem Nutzer ein Urteil geben.
- LLM-Analyse (`SKILLSPECTOR_PROVIDER`) nur auf ausdrücklichen Wunsch.

Quelle: `.claude/skills/skill-inspector/SKILL.md` aus
https://github.com/NVIDIA/SkillSpector @ `aadffa3c` (v2.13.7), unverändert.
Die CLI installiert der SessionStart-Hook `.claude/hooks/skillspector-install.sh`
auf demselben Commit.

## Gedächtnis
Am Ende jeder Sitzung (und nach größeren Schritten) den Abschnitt
"Aktueller Stand" in dieser Datei nachtragen: erledigt, offen, wichtige
Erkenntnisse. Kurz halten. Vor dem Eintragen die Datei lesen: nichts doppelt
aufnehmen, sondern den vorhandenen Eintrag aktualisieren und Veraltetes
ersetzen. Danach committen und auf dem Arbeitszweig der Sitzung hochladen.

## Aktueller Stand

Siehe `projekt-vorlagen/cloud-konfigurator/CLAUDE.md`; dort nachtragen.

## Sparsam arbeiten
- Sparsam mit Token: nur lesen, was die Aufgabe braucht; nichts erneut
  lesen oder abfragen, was schon bekannt ist; Befehle bündeln; keine
  Subagenten ohne Auftrag; kurz antworten.
