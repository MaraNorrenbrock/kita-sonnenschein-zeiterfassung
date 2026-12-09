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
Funktionen
Eintragen von Kernzeit, Verfügungszeit, Fortbildung, Urlaub, Krank, Feiertag, Entlastungstag und Freizeitausgleich (baut Plusstunden ab). Mehrere Zeitabschnitte pro Tag möglich.
Dienstplan je Person und Wochentag. Die festen Zeiten werden für jeden Arbeitstag bis heute einmal automatisch eingetragen (Markierung „Dienstplan“) und lassen sich korrigieren.
Feiertage (Niedersachsen) werden automatisch mit dem Tagessoll gutgeschrieben.
Wochenansicht mit Soll, Ist und Differenz, Monatsstand mit Übertrag und Gesamtstand.
Druckansicht im Aufbau des Papierbogens (druck.html, DIN A4 quer).
Änderungsprotokoll: Wer hat wann was geändert (vorher/nachher).
Verwaltung durch die Leitung: Personen anlegen und ändern, Wochenstunden, Arbeitstage, Startsaldo.
Konto: Passwort ändern. Hell/Dunkel über den Schalter oder die Systemeinstellung.
Rechenregeln und Annahmen
Tagessoll = (Kernzeit + Verfügungszeit pro Woche) / Zahl der Arbeitstage. Beispiel: (25 + 2) Std. / 5 = 5:24 Std.
Urlaub, Krank, Feiertag und Entlastungstag schreiben das Tagessoll gut, nur an Arbeitstagen. Freizeitausgleich schreibt nichts gut, das Soll bleibt (Plusstunden werden abgebaut).
Pause genau einmal pro Tag: Bei mehr als 6:00 Std. Kernzeit werden 30 Min. abgezogen. Eine Lücke zwischen zwei Kernzeit-Abschnitten gilt als genommene Pause (7:30–13:30 plus 14:00–15:30 ergibt 7:30).
Verfügungszeit und Fortbildung zählen als Arbeitszeit und lösen keine Pause aus (Annahme).
Abwesenheit und Fortbildung ersetzen die vorausgefüllte Dienstplan-Kernzeit des Tages. Zeiten dürfen sich nicht überschneiden.
Soll und Ist werden bis heute gerechnet. Heute zählt, sobald etwas eingetragen ist.
Übertrag = Startsaldo + alle Monate davor, auch über den Jahreswechsel.
Änderungen an Wochenstunden, Arbeitstagen und Startdatum gelten rückwirkend ab dem Startdatum. Der Dienstplan wirkt nur auf Tage, die noch nicht vorausgefüllt wurden.
Nicht enthalten (offene Fragen an die Kita): Sommerferien-Regel (Schließzeiten), Hinweis bei 40 bis 50 Plusstunden, Urlaubsübersicht mit Resturlaub, Aufbewahrungsfrist und Export, Zugriff von außerhalb der Kita.
Technik

Node.js (nur Bordmittel: http, crypto, node:sqlite, node:test) mit SQLite im WAL-Modus, lokal ohne Cloud, ohne Lizenzkosten und ohne Fremdpakete. Frontend in HTML/CSS/JS ohne Framework und ohne externe Schriften. Eine Sprache im ganzen Projekt: JavaScript. Mobile first, Breakpoints bei 600, 900 und 1200 px.

Datei	Zuständigkeit
server/rechnen.js	reine Rechenregeln: Tagessoll, Pause, Feiertage, Datum (ohne Datenbank)
server/pruefen.js	Eingaben prüfen, Fehlermeldungen mit Feldname
server/dienste.js	Salden, Monatsblatt, Dienstplan-Vorausfüllung, Konfliktprüfung
server/schema.js	Tabellen und Beispieldaten
server/app.js	HTTP-Server, REST-Endpunkte, Sitzungen, Rechte
server/passwort.js	Passwort-Hashing mit scrypt
server/start.js	Startskript (npm start)
static/css/tokens.css	nur Design-Tokens (Farben, Schrift, Abstände), Hell und Dunkel
static/css/base.css	Reset, Grundtypografie, Fokus
static/css/layout.css	Seitenstruktur und Breakpoints
static/css/components.css	Buttons, Felder, Flächen, Wochen, Verwaltung
static/css/druck.css	Druckansicht des Arbeitszeitbogens
static/js/*.js	util (Hilfen, API), zeiten, verwaltung, app (Start, Navigation), druck, theme
tests/zeiterfassung.test.js	automatische Tests (npm test)
REST-API (JSON)
Methode	Pfad	Zweck	Erfolg
POST / GET / DELETE	/api/session	Anmelden / Wer bin ich? / Abmelden	201 / 200 / 204
POST	/api/passwort	eigenes Passwort ändern	204
GET	/api/users	Personenliste (Leitung, Träger)	200
POST	/api/users	Person anlegen (Leitung)	201 + Location
GET / PUT	/api/users/{id|me}	Stammdaten und Dienstplan lesen / ändern (PUT nur Leitung)	200
GET	/api/users/{id|me}/entries?monat=JJJJ-MM	Einträge	200
POST	/api/users/{id|me}/entries	Eintrag anlegen	201 + Location
PUT / DELETE	/api/entries/{id}	Eintrag ändern / löschen	200 / 204
GET	/api/users/{id|me}/blatt?monat=JJJJ-MM	Wochen, Tage, Salden (Monatsbogen)	200
GET	/api/users/{id|me}/saldo?monat=JJJJ-MM	Soll, Ist, Übertrag, Saldo	200
GET	/api/users/{id|me}/log	Änderungsprotokoll	200

Fehler: 400 ungültige Anfrage, 401 nicht angemeldet, 403 keine Berechtigung (z. B. Träger schreibt), 404 nicht gefunden (auch bei fremden IDs, damit deren Existenz verborgen bleibt), 415 kein JSON, 422 fachlich ungültig (mit Feldname), 429 zu viele Login-Fehlversuche. Das Lesen von Blatt, Saldo und Einträgen trägt fehlende Dienstplan-Tage einmalig und idempotent nach. Sitzungen liegen im Speicher des Servers (Cookie kita_sitzung, 12 Stunden). Nach einem Neustart müssen sich alle neu anmelden. Ein Passwortwechsel meldet die anderen Geräte ab.

Klassendiagramm
berechnet
1
1
1
*
*
*
Benutzer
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
+tagessoll() : int
Dienstplanzeit
+int wochentag
+Time von
+Time bis
Zeiteintrag
+int id
+Date datum
+Time von
+Time bis
+Art art
+Quelle quelle
+String bemerkung
+dauer() : int
Protokoll
+DateTime zeitpunkt
+String vonName
+String aktion
+String alt
+String neu
Monatsblatt
+int uebertragMin
+int sollMin
+int istMin
+int pauseMin
+int saldoMin
+int gesamtMin
«enumeration»
Rolle
MITARBEITER
ADMIN
TRAEGER
«enumeration»
Art
KERN
VERFUEGUNG
FORTBILDUNG
URLAUB
KRANK
FEIERTAG
ENTLASTUNG
AUSGLEICH
«enumeration»
Quelle
MANUELL
PLAN
Tests (von Hand gerechnet, im Programm bestätigt)
Fall	Eingabe	Erwartet
Tagessoll	27 Std./Woche, 5 Tage	5:24 Std.
Pause einmal	Kernzeit 08:00–15:00	6:30 Std.
Keine Pause	Kernzeit 08:00–14:00	6:00 Std.
Lücke als Pause	07:30–13:30 + 14:00–15:30 (Bogen Januar, 05.01.)	7:30 Std., kein Abzug
Rechenfehler auf Papier	26.01.: 6:15–6:45, 7:48–11:10, 14:30–17:30, 17:50–18:20	7:22 (auf dem Bogen 7:52)
Woche Januar	26.–30.01., Soll 26:00	Ist 30:34, Differenz +4:34 (Bogen: +5:04)
Monat Januar	Übertrag 44:31	Saldo +2:36, Gesamt +47:07 (Bogen: +3:06)
Woche Mai	Kern 25:00 + Zusatz 4:45, Soll 27:00	Ist 29:45, Differenz +2:45
Monat Mai	Übertrag 18:35	Saldo +5:00, Gesamt +23:35
Feiertage	Mai 2026	1. Mai, Himmelfahrt 14.5., Pfingstmontag 25.5.
Freizeitausgleich	ein Tag mit Dienstplan 5:00, Soll 5:24	Saldo sinkt um 5:00
Abwesenheit	Urlaub auf Dienstplan-Tag	Dienstplanzeit ersetzt, Ist 5:24
Rechte	Mitarbeiterin liest fremde Person / Träger schreibt	404 / 403
Login-Schutz	5 falsche Versuche	6. Versuch: 429
16 gleichzeitige Nutzer	je Nutzer Login und 5 Einträge	alle 201, 80 Einträge gespeichert
Barrierefreiheit und Usability

Orientiert an WCAG 2.1 AA (Grundlage von BFSG/BITV): Sprungmarke, Landmarken, beschriftete Felder, sichtbarer Fokus, Kontraste in Hell und Dunkel nachgerechnet, 44 px große Bedienelemente, Fehlermeldungen als Text mit Fokus auf das Feld, role="status" für Rückmeldungen, Plus/Minus mit Vorzeichen und Wort statt nur Farbe, Tabelle mit Beschriftung, prefers-reduced-motion. Nicht zertifiziert: bitte mit Lighthouse, axe, Tastatur- und Screenreader-Test prüfen.

Nielsen-Heuristiken: Systemstatus (Stand und Meldungen), Sprache der Nutzer (Std:Min, Komma wird abgelehnt), Fehlerprävention (Bestätigung beim Löschen, Überschneidungsprüfung, Hinweis bei Abwesenheit), Wiedererkennen (Dienstplan vorausgefüllt, Auswahl statt Eingabe), Hilfe bei Fehlern (konkrete Meldungen), Transparenz (Änderungsprotokoll, sichtbarer Pausenabzug).
