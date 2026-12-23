# Lage

Ein Claude-Code-Mod: eine Zeile über dem Prompt der Claude-Desktop-App (Code-Tab). Sie zeigt

- den Prompt-Cache als ablaufenden Datenstrom mit Restminuten, danach wie lange er schon kalt ist,
- die Nutzungslimits (7D, 5H) als Punkte mit Prozent,
- Abweichungen im Git-Repo: ungepushte Commits (Cm), zusätzliche Branches (Br) und Worktrees (Wt),
- die Kontext-Füllung als Balken rechts, gemessen am eingestellten Auto-Compact-Fenster (z. B. 400k), sonst am Fenster des Modells.

Ein kleiner Pfeil klappt eine Detailansicht aus: Cache, Limits mit Reset-Zeit, Branches, Worktrees, ungepushte Commits, Projektfokus und Modell.

## Installation

Am Prompt einer Terminal-Session:

```
/plugin install lage --marketplace 3k-digital/lage-mod
```

Danach `y`, um den Marketplace hinzuzufügen, und einen Scope wählen.

Aus einer Shell:

```
claude plugin install lage --marketplace 3k-digital/lage-mod
```

## Voraussetzungen

- Claude Code mit Mod-Support; die Zeile erscheint nur in der Desktop-App, nicht im Terminal.
- `git` im PATH (macOS: Xcode Command Line Tools). Ohne Git-Repo bleibt der Repo-Teil leer.
- Läuft auf Windows und macOS.

## Hinweise

- Der Cache-Countdown rechnet mit einer TTL von einer Stunde (`TTL_MS` in `hooks/logic.ts`). Läuft dein Cache mit 5 Minuten, zeigt die Anzeige zu lange „warm“.
- Projektfokus und „STATE.md veraltet“ lesen `.planning/STATE.md` im Projekt (Zeile `Current focus:`). Fehlt die Datei, bleiben die Felder leer.
- Beschriftungen sind deutsch.

## Credits

Layout-Idee der Detailansicht und die Pixelbreite des Bands nach [robonuggets/ribbon](https://github.com/robonuggets/ribbon) (MIT).
