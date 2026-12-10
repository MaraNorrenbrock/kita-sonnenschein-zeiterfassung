Kita Sonnenschein – Arbeitszeiterfassung

Schulprojekt (LF10a/LF11a, WIT3, BBS2 Leer). Beschäftigte erfassen Kernzeit, Verfügungszeit und Abwesenheiten. Die festen Zeiten (Dienstplan) werden automatisch eingetragen. Soll, Pause, Wochen- und Monatssaldo und Übertrag rechnet die App selbst. Es gibt nur erfundene Beispieldaten.

Start
Voraussetzung: Node.js ab Version 22.13 (LTS). Es gibt keine weiteren Pakete, also auch kein npm install.

bash
npm start

Dann http://127.0.0.1:5000 öffnen. Beim ersten Start wird kita.db mit Beispieldaten angelegt (zum Zurücksetzen Datei löschen). Einstellungen über Umgebungsvariablen: PORT (Standard 5000), HOST (Standard 127.0.0.1, im WLAN der Kita 0.0.0.0) und KITA_DB (Pfad der Datenbankdatei). Wo der Server in der Kita läuft (Büro-PC, Mini-Rechner, gemieteter Server), ist noch offen.

Tests: npm test

Demo-Zugänge (erfunden)
Rolle	Benutzer	Passwort	Kann
Mitarbeiterin	anna	demo-anna-2026	eigene Zeiten sehen und eintragen
Leitung (Admin)	leitung	demo-leitung-2026	alle sehen, für andere eintragen, Personen und Dienstpläne verwalten
Träger	traeger	demo-traeger-2026	alle Zeiten nur lesen

Node.js (nur Bordmittel: http, crypto, node:sqlite, node:test) mit SQLite im WAL-Modus, lokal ohne Cloud, ohne Lizenzkosten und ohne Fremdpakete. Frontend in HTML/CSS/JS ohne Framework und ohne externe Schriften. Eine Sprache im ganzen Projekt: JavaScript. Mobile first, Breakpoints bei 600, 900 und 1200 px.


Datei	Zuständigkeit
- server/rechnen.js	reine Rechenregeln: Tagessoll, Pause, Feiertage, Datum (ohne Datenbank)
- server/pruefen.js	Eingaben prüfen, Fehlermeldungen mit Feldname
- server/dienste.js	Salden, Monatsblatt, Dienstplan-Vorausfüllung, Konfliktprüfung
- server/schema.js	Tabellen und Beispieldaten
- server/app.js	HTTP-Server, REST-Endpunkte, Sitzungen, Rechte
- server/passwort.js	Passwort-Hashing mit scrypt
- server/start.js	Startskript (npm start)
- static/css/tokens.css	nur Design-Tokens (Farben, Schrift, Abstände), Hell und Dunkel
- static/css/base.css	Reset, Grundtypografie, Fokus
- static/css/layout.css	Seitenstruktur und Breakpoints
- static/css/components.css	Buttons, Felder, Flächen, Wochen, Verwaltung
- static/css/druck.css	Druckansicht des Arbeitszeitbogens
- static/js/*.js	util (Hilfen, API), zeiten, verwaltung, app (Start, Navigation), druck, theme
- tests/zeiterfassung.test.js	automatische Tests (npm test)
- REST-API (JSON)
- Methode	Pfad	Zweck	Erfolg
- POST / GET / DELETE	/api/session	Anmelden / Wer bin ich? / Abmelden	201 / 200 / 204
- POST	/api/passwort	eigenes Passwort ändern	204
- GET	/api/users	Personenliste (Leitung, Träger)	200
- POST	/api/users	Person anlegen (Leitung)	201 + Location
- GET / PUT	/api/users/{id|me}	Stammdaten und Dienstplan lesen / ändern (PUT nur Leitung)	200
- GET	/api/users/{id|me}/entries?monat=JJJJ-MM	Einträge	200
- POST	/api/users/{id|me}/entries	Eintrag anlegen	201 + Location
- PUT / DELETE	/api/entries/{id}	Eintrag ändern / löschen	200 / 204
- GET	/api/users/{id|me}/blatt?monat=JJJJ-MM	Wochen, Tage, Salden (Monatsbogen)	200
- GET	/api/users/{id|me}/saldo?monat=JJJJ-MM	Soll, Ist, Übertrag, Saldo	200
- GET	/api/users/{id|me}/log	Änderungsprotokoll	200

Barrierefreiheit und Usability  
Orientiert an WCAG 2.1 AA (Grundlage von BFSG/BITV): Sprungmarke, Landmarken, beschriftete Felder, sichtbarer Fokus, Kontraste in Hell und Dunkel nachgerechnet, 44 px große Bedienelemente, Fehlermeldungen als Text mit Fokus auf das Feld, role="status" für Rückmeldungen, Plus/Minus mit Vorzeichen und Wort statt nur Farbe, Tabelle mit Beschriftung, prefers-reduced-motion. Nicht zertifiziert: bitte mit Lighthouse, axe, Tastatur- und Screenreader-Test prüfen.

Nielsen-Heuristiken  
Systemstatus (Stand und Meldungen), Sprache der Nutzer (Std:Min, Komma wird abgelehnt), Fehlerprävention (Bestätigung beim Löschen, Überschneidungsprüfung, Hinweis bei Abwesenheit), Wiedererkennen (Dienstplan vorausgefüllt, Auswahl statt Eingabe), Hilfe bei Fehlern (konkrete Meldungen), Transparenz (Änderungsprotokoll, sichtbarer Pausenabzug).
