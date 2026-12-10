# Kita Sonnenschein – Arbeitszeiterfassung

Schulprojekt (LF10a/LF11a, WIT3, BBS2 Leer). Beschäftigte erfassen Kernzeit,
Verfügungszeit und Abwesenheiten. Die festen Zeiten (Dienstplan) werden
automatisch eingetragen. Soll, Pause, Wochen- und Monatssaldo und Übertrag
rechnet die App selbst. Es gibt nur erfundene Beispieldaten.

## Start

Voraussetzung: **Node.js ab Version 22.13** (LTS). Es gibt keine weiteren Pakete, also auch
kein `npm install`.

```bash
npm start
```

Dann `http://127.0.0.1:5000` öffnen. Beim ersten Start wird `kita.db` mit Beispieldaten
angelegt (zum Zurücksetzen Datei löschen). Einstellungen über Umgebungsvariablen:
`PORT` (Standard 5000), `HOST` (Standard `127.0.0.1`, im WLAN der Kita `0.0.0.0`) und
`KITA_DB` (Pfad der Datenbankdatei). Wo der Server in der Kita läuft (Büro-PC, Mini-Rechner,
gemieteter Server), ist noch offen.

Tests: `npm test`

Hinweis zur Datenbank: Hat die App eine ältere `kita.db` vor sich (z. B. von einem früheren Start), erkennt sie
das an der Versionsnummer und legt die Datenbank mit den aktuellen Beispieldaten neu an. Dabei geht der Inhalt
der alten Datei verloren, das ist für die Demo gedacht. Von Hand zurücksetzen geht, indem ihr die App beendet
und `kita.db` löscht.

## Demo-Zugänge (erfunden)

| Rolle | Benutzer | Passwort | Kann |
|-------|----------|----------|------|
| Mitarbeiterin | `anna` | `demo-anna-2026` | eigene Zeiten sehen und eintragen |
| Leitung (Admin) | `leitung` | `demo-leitung-2026` | alle sehen, für andere eintragen, Personen und Dienstpläne verwalten |
| Träger | `traeger` | `demo-traeger-2026` | alle Zeiten nur lesen |

Jede Beispielperson hat ihr **eigenes Passwort** nach dem Muster `demo-<Benutzername>-2026`. Jede Person kann
es in der App unter „Konto“ ändern. Dazu zehn weitere Beispielpersonen, die die Leitung unter „Verwaltung“
und in der Personenauswahl sieht:

| Benutzer | Passwort | Fall |
|----------|----------|------|
| `clara` | `demo-clara-2026` | Gruppenleitung, 30 + 4 Std., Fortbildung, Elternabend, Urlaubswoche |
| `bernd` | `demo-bernd-2026` | Frühdienst 07:00–12:00, Krank, ein Tag Freizeitausgleich |
| `dennis` | `demo-dennis-2026` | Spätdienst 12:00–17:00, 3,5 Std. Verfügungszeit, Minus aus dem Vormonat |
| `emma` | `demo-emma-2026` | Teilzeit mit 4 Arbeitstagen (Tagessoll 5:30), Entlastungstag |
| `fatma` | `demo-fatma-2026` | ungleiche Tage wie im Interview (Mo/Mi 8–17 mit Pause, Di/Do 14–17), Krank |
| `gerd` | `demo-gerd-2026` | Vollzeit 40 Std. mit Pause als Lücke, rund +41 Plusstunden (nahe der 40-bis-50-Grenze) |
| `hanna` | `demo-hanna-2026` | Urlaubswoche, leichtes Minus |
| `ines` | `demo-ines-2026` | neue Kraft, Start im Dezember |
| `jonas` | `demo-jonas-2026` | viel Plus, baut mit zwei freien Tagen ab (Freizeitausgleich) |
| `katja` | `demo-katja-2026` | drei Tage Krank, Entlastungstag |

## Funktionen

- Eintragen von Kernzeit, Verfügungszeit, Fortbildung, Urlaub, Krank, Feiertag, Entlastungstag
  und Freizeitausgleich (baut Plusstunden ab). Mehrere Zeitabschnitte pro Tag möglich.
- Dienstplan je Person und Wochentag. Die festen Zeiten werden für jeden Arbeitstag bis heute
  einmal automatisch eingetragen (Markierung „Dienstplan“) und lassen sich korrigieren.
- Feiertage (Niedersachsen) werden automatisch mit dem Tagessoll gutgeschrieben.
- Wochenansicht mit Soll, Ist und Differenz, Monatsstand mit Übertrag und Gesamtstand.
- Druckansicht im Aufbau des Papierbogens (`druck.html`, DIN A4 quer).
- Änderungsprotokoll: Wer hat wann was geändert (vorher/nachher).
- Verwaltung durch die Leitung: Personen anlegen und ändern, Wochenstunden, Arbeitstage, Startsaldo.
- Konto: Passwort ändern. Hell/Dunkel über den Schalter oder die Systemeinstellung.
- Eingabe immer auf Deutsch, unabhängig von der Spracheinstellung des Geräts: Datum als `TT.MM.JJJJ`
  (unter dem Feld steht der Wochentag zur Kontrolle), Uhrzeit in der 24-Stunden-Uhr. Erlaubt sind auch
  Kurzformen wie `8`, `830`, `8.30` oder `13.30` (so steht es auf den Papierbögen), sie werden beim
  Verlassen des Feldes zu `08:30` ergänzt. Beim Tippen setzt eine Maske den Doppelpunkt selbst
  (`1330` wird Taste für Taste zu `13:30`, `830` zu `8:30`). Wer selbst einen Doppelpunkt tippt, behält seine Eingabe.
- Stunden (Wochenstunden, Startsaldo) werden beim Verlassen des Feldes formatiert: `25` wird `25:00`, `230` wird
  `2:30`, `2530` wird `25:30`. Der Startsaldo bekommt immer ein Vorzeichen (`130` wird `+1:30`, `-130` wird `-1:30`).
- Die Felder nehmen nur passende Zeichen an: Datum nur Ziffern und Punkt, Uhrzeit nur Ziffern, Doppelpunkt,
  Punkt und Komma, Stunden nur Ziffern und Doppelpunkt (bei Stunden bleiben Komma und Punkt erlaubt, damit
  die Meldung „bitte mit Doppelpunkt“ kommt, statt dass aus 25,5 still 255 wird). Buchstaben und Sonderzeichen
  werden beim Tippen und beim Einfügen verworfen. Nur die Bemerkung ist ein freies Textfeld.
- Deutsche Zeit: „Heute“ und die Zeiten im Änderungsprotokoll kommen aus Europe/Berlin (inklusive
  Sommer- und Winterzeit), egal wo der Rechner steht.

## Rechenregeln und Annahmen

- Tagessoll = (Kernzeit + Verfügungszeit pro Woche) / Zahl der Arbeitstage. Beispiel: (25 + 2) Std. / 5 = **5:24 Std.**
- Urlaub, Krank, Feiertag und Entlastungstag schreiben das Tagessoll gut, nur an Arbeitstagen.
  Freizeitausgleich schreibt nichts gut, das Soll bleibt (Plusstunden werden abgebaut).
- Pause genau einmal pro Tag: Bei mehr als 6:00 Std. Kernzeit werden 30 Min. abgezogen. Eine Lücke
  zwischen zwei Kernzeit-Abschnitten gilt als genommene Pause (7:30–13:30 plus 14:00–15:30 ergibt 7:30).
- Verfügungszeit und Fortbildung zählen als Arbeitszeit und lösen keine Pause aus (Annahme).
- Abwesenheit und Fortbildung ersetzen die vorausgefüllte Dienstplan-Kernzeit des Tages.
  Zeiten dürfen sich nicht überschneiden.
- Soll und Ist werden bis heute gerechnet. Heute zählt, sobald etwas eingetragen ist.
- Übertrag = Startsaldo + alle Monate davor, auch über den Jahreswechsel.
- Änderungen an Wochenstunden, Arbeitstagen und Startdatum gelten rückwirkend ab dem Startdatum.
  Der Dienstplan wirkt nur auf Tage, die noch nicht vorausgefüllt wurden.
- Nicht enthalten (offene Fragen an die Kita): Sommerferien-Regel (Schließzeiten), Hinweis bei 40 bis 50
  Plusstunden, Urlaubsübersicht mit Resturlaub, Aufbewahrungsfrist und Export, Zugriff von außerhalb der Kita.

## Technik

Node.js (nur Bordmittel: `http`, `crypto`, `node:sqlite`, `node:test`) mit SQLite im WAL-Modus,
lokal ohne Cloud, ohne Lizenzkosten und ohne Fremdpakete. Frontend in HTML/CSS/JS ohne Framework
und ohne externe Schriften. Eine Sprache im ganzen Projekt: JavaScript. Mobile first, Breakpoints
bei 600, 900 und 1200 px.

| Datei | Zuständigkeit |
|-------|---------------|
| `server/rechnen.js` | reine Rechenregeln: Tagessoll, Pause, Feiertage, Datum (ohne Datenbank) |
| `server/pruefen.js` | Eingaben prüfen, Fehlermeldungen mit Feldname |
| `server/dienste.js` | Salden, Monatsblatt, Dienstplan-Vorausfüllung, Konfliktprüfung |
| `server/schema.js` | Tabellen und Beispieldaten |
| `server/app.js` | HTTP-Server, REST-Endpunkte, Sitzungen, Rechte |
| `server/passwort.js` | Passwort-Hashing mit scrypt |
| `server/start.js` | Startskript (`npm start`) |
| `static/css/tokens.css` | nur Design-Tokens (Farben, Schrift, Abstände), Hell und Dunkel |
| `static/css/base.css` | Reset, Grundtypografie, Fokus |
| `static/css/layout.css` | Seitenstruktur und Breakpoints |
| `static/css/components.css` | Buttons, Felder, Flächen, Wochen, Verwaltung |
| `static/css/druck.css` | Druckansicht des Arbeitszeitbogens |
| `static/js/*.js` | `util` (Hilfen, API), `zeiten`, `verwaltung`, `app` (Start, Navigation), `druck`, `theme` |
| `tests/zeiterfassung.test.js` | automatische Tests (`npm test`) |

## REST-API (JSON)

| Methode | Pfad | Zweck | Erfolg |
|---------|------|-------|--------|
| POST / GET / DELETE | `/api/session` | Anmelden / Wer bin ich? / Abmelden | 201 / 200 / 204 |
| POST | `/api/passwort` | eigenes Passwort ändern | 204 |
| GET | `/api/users` | Personenliste (Leitung, Träger) | 200 |
| POST | `/api/users` | Person anlegen (Leitung) | 201 + `Location` |
| GET / PUT | `/api/users/{id\|me}` | Stammdaten und Dienstplan lesen / ändern (PUT nur Leitung) | 200 |
| GET | `/api/users/{id\|me}/entries?monat=JJJJ-MM` | Einträge | 200 |
| POST | `/api/users/{id\|me}/entries` | Eintrag anlegen | 201 + `Location` |
| PUT / DELETE | `/api/entries/{id}` | Eintrag ändern / löschen | 200 / 204 |
| GET | `/api/users/{id\|me}/blatt?monat=JJJJ-MM` | Wochen, Tage, Salden (Monatsbogen) | 200 |
| GET | `/api/users/{id\|me}/saldo?monat=JJJJ-MM` | Soll, Ist, Übertrag, Saldo | 200 |
| GET | `/api/users/{id\|me}/log` | Änderungsprotokoll | 200 |

Fehler: 400 ungültige Anfrage, 401 nicht angemeldet, 403 keine Berechtigung (z. B. Träger schreibt),
404 nicht gefunden (auch bei fremden IDs, damit deren Existenz verborgen bleibt), 415 kein JSON,
422 fachlich ungültig (mit Feldname), 429 zu viele Login-Fehlversuche.
Das Lesen von Blatt, Saldo und Einträgen trägt fehlende Dienstplan-Tage einmalig und idempotent nach.
Sitzungen liegen im Speicher des Servers (Cookie `kita_sitzung`, 12 Stunden). Nach einem Neustart
müssen sich alle neu anmelden. Ein Passwortwechsel meldet die anderen Geräte ab.

## Klassendiagramm

```mermaid
classDiagram
    class Benutzer {
        +int id
        +String benutzername
        +String passwortHash
        +String name
        +Rolle rolle
        +int kernWocheMin
        +int verfuegungWocheMin
        +String arbeitstage
        +int uebertragStartMin
        +Date startDatum
        +tagessoll() int
    }
    class Dienstplanzeit {
        +int wochentag
        +Time von
        +Time bis
    }
    class Zeiteintrag {
        +int id
        +Date datum
        +Time von
        +Time bis
        +Art art
        +Quelle quelle
        +String bemerkung
        +dauer() int
    }
    class Protokoll {
        +DateTime zeitpunkt
        +String vonName
        +String aktion
        +String alt
        +String neu
    }
    class Monatsblatt {
        +int uebertragMin
        +int sollMin
        +int istMin
        +int pauseMin
        +int saldoMin
        +int gesamtMin
    }
    class Rolle {
        <<enumeration>>
        MITARBEITER
        ADMIN
        TRAEGER
    }
    class Art {
        <<enumeration>>
        KERN
        VERFUEGUNG
        FORTBILDUNG
        URLAUB
        KRANK
        FEIERTAG
        ENTLASTUNG
        AUSGLEICH
    }
    class Quelle {
        <<enumeration>>
        MANUELL
        PLAN
    }
    Benutzer --> Rolle
    Benutzer "1" --> "*" Dienstplanzeit
    Benutzer "1" --> "*" Zeiteintrag
    Benutzer "1" --> "*" Protokoll
    Zeiteintrag --> Art
    Zeiteintrag --> Quelle
    Benutzer ..> Monatsblatt : berechnet
```

## Tests (von Hand gerechnet, im Programm bestätigt)

| Fall | Eingabe | Erwartet |
|------|---------|----------|
| Tagessoll | 27 Std./Woche, 5 Tage | 5:24 Std. |
| Pause einmal | Kernzeit 08:00–15:00 | 6:30 Std. |
| Keine Pause | Kernzeit 08:00–14:00 | 6:00 Std. |
| Lücke als Pause | 07:30–13:30 + 14:00–15:30 (Bogen Januar, 05.01.) | 7:30 Std., kein Abzug |
| Rechenfehler auf Papier | 26.01.: 6:15–6:45, 7:48–11:10, 14:30–17:30, 17:50–18:20 | 7:22 (auf dem Bogen 7:52) |
| Woche Januar | 26.–30.01., Soll 26:00 | Ist 30:34, Differenz +4:34 (Bogen: +5:04) |
| Monat Januar | Übertrag 44:31 | Saldo +2:36, Gesamt +47:07 (Bogen: +3:06) |
| Woche Mai | Kern 25:00 + Zusatz 4:45, Soll 27:00 | Ist 29:45, Differenz +2:45 |
| Monat Mai | Übertrag 18:35 | Saldo +5:00, Gesamt +23:35 |
| Feiertage | Mai 2026 | 1. Mai, Himmelfahrt 14.5., Pfingstmontag 25.5. |
| Freizeitausgleich | ein Tag mit Dienstplan 5:00, Soll 5:24 | Saldo sinkt um 5:00 |
| Abwesenheit | Urlaub auf Dienstplan-Tag | Dienstplanzeit ersetzt, Ist 5:24 |
| Rechte | Mitarbeiterin liest fremde Person / Träger schreibt | 404 / 403 |
| Login-Schutz | 5 falsche Versuche | 6. Versuch: 429 |
| Uhrzeit-Eingabe | `8`, `830`, `8.30`, `13 Uhr` / `24:00`, `8:5`, `1360` | `08:00`, `08:30`, `08:30`, `13:00` / abgelehnt |
| Datums-Eingabe | `8.12.26`, `08122026`, `8.12.` / `31.02.2026`, `12/08/2026` | 08.12.2026, aktuelles Jahr ergänzt / abgelehnt |
| Uhrzeit-Maske | getippt `830`, `1330`, `0615` | `8:30`, `13:30`, `06:15` |
| Stunden-Format | `25`, `230`, `2530` / Startsaldo `130`, `-130` | `25:00`, `2:30`, `25:30` / `+1:30`, `-1:30` |
| Zeichenprüfung | `8a:3 0x!` im Zeitfeld, `08.12.2026abc/-` im Datumsfeld | `8:30`, `08.12.2026` |
| Alte Datenbank | Datei mit Version 2 und 3 Konten | beim Start neu angelegt, 13 Konten |
| Beispieldaten | 13 Personen | Annas Zahlen unverändert, keine Überschneidungen, Plus und Minus kommen vor |
| Passwörter | 13 Beispielkonten | alle Hashes verschieden, `demo-<Benutzername>-2026` funktioniert, fremdes oder altes gemeinsames Passwort nicht |
| Teilzeit | 22:00 Std. / 4 Tage | Tagessoll 5:30 |
| 16 gleichzeitige Nutzer | je Nutzer Login und 5 Einträge | alle 201, 80 Einträge gespeichert |

## Barrierefreiheit und Usability

Orientiert an WCAG 2.1 AA (Grundlage von BFSG/BITV): Sprungmarke, Landmarken, beschriftete Felder,
sichtbarer Fokus, Kontraste in Hell und Dunkel nachgerechnet, 44 px große Bedienelemente,
Fehlermeldungen als Text mit Fokus auf das Feld, `role="status"` für Rückmeldungen, Plus/Minus mit
Vorzeichen und Wort statt nur Farbe, Tabelle mit Beschriftung, `prefers-reduced-motion`.
Nicht zertifiziert: bitte mit Lighthouse, axe, Tastatur- und Screenreader-Test prüfen.

Nielsen-Heuristiken: Systemstatus (Stand und Meldungen), Sprache der Nutzer (Std:Min, Komma wird
abgelehnt), Fehlerprävention (Bestätigung beim Löschen, Überschneidungsprüfung, Hinweis bei
Abwesenheit), Wiedererkennen (Dienstplan vorausgefüllt, Auswahl statt Eingabe), Hilfe bei Fehlern
(konkrete Meldungen), Transparenz (Änderungsprotokoll, sichtbarer Pausenabzug).
