"use strict";

/* Datenbank: Tabellen anlegen und Beispieldaten (alles erfunden). */

const { DatabaseSync } = require("node:sqlite"); // in Node eingebaut, kein Zusatzpaket
const { hashSync } = require("./passwort");
const R = require("./rechnen");

/* Erhöhen, sobald sich Tabellen oder Beispieldaten ändern. Eine Datenbank mit älterer Version wird
   beim Start neu angelegt (nur für die Demo gedacht, es gibt noch keine Datenübernahme). */
const SCHEMA_VERSION = 4;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  benutzername TEXT UNIQUE NOT NULL,
  passwort_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  rolle TEXT NOT NULL CHECK (rolle IN ('mitarbeiter', 'admin', 'traeger')),
  kern_woche_min INTEGER NOT NULL DEFAULT 0,
  verfuegung_woche_min INTEGER NOT NULL DEFAULT 0,
  arbeitstage TEXT NOT NULL DEFAULT '01234',   -- 0 = Montag ... 4 = Freitag
  uebertrag_start_min INTEGER NOT NULL DEFAULT 0,
  start_datum TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dienstplan (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  wochentag INTEGER NOT NULL CHECK (wochentag BETWEEN 0 AND 4),
  von TEXT NOT NULL, bis TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS eintraege (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  datum TEXT NOT NULL,
  von TEXT, bis TEXT,
  art TEXT NOT NULL,
  bemerkung TEXT NOT NULL DEFAULT '',
  quelle TEXT NOT NULL DEFAULT 'manuell' CHECK (quelle IN ('manuell', 'plan'))
);
CREATE INDEX IF NOT EXISTS idx_eintraege ON eintraege(user_id, datum);
CREATE TABLE IF NOT EXISTS plan_tage (   -- Tage, für die der Dienstplan schon eingetragen wurde
  user_id INTEGER NOT NULL, datum TEXT NOT NULL,
  PRIMARY KEY (user_id, datum)
);
CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,   -- betroffene Person
  eintrag_id INTEGER,
  zeitpunkt TEXT NOT NULL,
  von_name TEXT NOT NULL,     -- wer hat geändert
  aktion TEXT NOT NULL,
  alt TEXT, neu TEXT
);
`;

/* Legt Tabellen an. Bei neuer Schema-Version werden die Demo-Daten neu erzeugt. */
function oeffneDb(pfad, mitBeispieldaten = true) {
  const db = new DatabaseSync(pfad);
  if (db.prepare("PRAGMA user_version").get().user_version !== SCHEMA_VERSION) {
    const alteDaten = db.prepare("SELECT name FROM sqlite_master WHERE name = 'users'").get();
    for (const t of ["log", "plan_tage", "eintraege", "dienstplan", "users"]) db.exec(`DROP TABLE IF EXISTS ${t}`);
    if (alteDaten) console.log("Alte Datenbank erkannt: Sie wurde neu angelegt (Beispieldaten sind aktuell).");
  }
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  db.exec("PRAGMA journal_mode = WAL");
  if (mitBeispieldaten && db.prepare("SELECT COUNT(*) AS n FROM users").get().n === 0) beispieldaten(db);
  return db;
}

/* ---------- Beispieldaten (alles erfunden) ----------
   Anna ist von Hand eingetragen. Das Team darunter ist datengetrieben: Der Dienstplan füllt
   die Kernzeit selbst, hier stehen nur Besonderheiten (extras) und der Rest der Verfügungszeit. */
/* Jede Beispielperson hat ihr eigenes Passwort: demo-<Benutzername>-2026 */
const demoPasswort = (benutzername) => `demo-${benutzername}-2026`;
const MO_FR = [0, 1, 2, 3, 4];
const BESPRECHUNGEN = ["2026-11-04", "2026-11-18", "2026-12-02"]; // Mittwoch, alle 2 Wochen, 18-19 Uhr
const LETZTER_TAG = "2026-12-04";                                   // bis hierhin Verfügungszeit
const WOCHEN_ABWEICHUNG = [0, -30, 30, -45];                        // damit Plus und Minus vorkommen
const BLOCK_TEXTE = ["Vorbereitung", "Dokumentation", "Elterngespräche", "Einkauf und Material"];

/* Abwesenheit für jeden Werktag von..bis: [Datum, Art, null, null, Bemerkung] */
function abwesend(von, bis, art, bemerkung) {
  const liste = [];
  for (let tag = R.datum(von); tag <= R.datum(bis); tag = R.plusTage(tag, 1)) {
    if (R.wochentag(tag) < 5) liste.push([R.iso(tag), art, null, null, bemerkung]);
  }
  return liste;
}

const TEAM = [
  { id: 2, bn: "leitung", name: "Leitung Muster", rolle: "admin", kern: 1500, verf: 120,
    tage: "01234", uebertrag: 0, besprechung: true, plan: [[MO_FR, "08:00", "13:00"]],
    extras: [
      ["2026-11-05", "verfuegung", "06:15", "06:30", "Telefon, Personal"],
      ["2026-11-12", "verfuegung", "06:15", "06:45", "Telefon, Personal"],
      ["2026-11-20", "entlastung", null, null, "Entlastungstag"],
      ["2026-11-26", "verfuegung", "15:00", "16:00", "Einkauf"],
      ...["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => [d, "kern", "08:00", "13:00", ""]),
    ] },
  { id: 4, bn: "clara", name: "Clara Muster", kern: 1800, verf: 240, tage: "01234", uebertrag: 730, besprechung: true,
    plan: [[MO_FR, "07:30", "13:30"]], // Gruppenleitung: 30 + 4 Std.
    extras: [
      ["2026-11-10", "fortbildung", "09:00", "15:30", "Fortbildung Sprachförderung"],
      ["2026-11-11", "verfuegung", "18:00", "20:00", "Elternabend"],
      ...abwesend("2026-11-23", "2026-11-27", "urlaub", "Urlaub"),
    ] },
  { id: 5, bn: "bernd", name: "Bernd Beispiel", kern: 1500, verf: 150, tage: "01234", uebertrag: 480, besprechung: true,
    plan: [[MO_FR, "07:00", "12:00"]], // Frühdienst, Zweitkraft mit 2,5 Std. Verfügung
    extras: [
      ...abwesend("2026-11-10", "2026-11-11", "krank", ""),
      ["2026-11-16", "verfuegung", "15:00", "16:00", "Einkauf"],
      ["2026-11-20", "ausgleich", null, null, "Plusstunden abbauen"],
    ] },
  { id: 6, bn: "dennis", name: "Dennis Test", kern: 1500, verf: 210, tage: "01234", uebertrag: -200, besprechung: true,
    plan: [[MO_FR, "12:00", "17:00"]], // Spätdienst, 3,5 Std. Verfügung, Minus aus dem Vormonat
    extras: [
      ["2026-11-09", "verfuegung", "08:00", "09:30", "Portfolio schreiben"],
      ...abwesend("2026-11-30", "2026-12-01", "urlaub", "Urlaub"),
    ] },
  { id: 7, bn: "emma", name: "Emma Probe", kern: 1200, verf: 120, tage: "0123", uebertrag: 75, besprechung: false,
    plan: [[[0, 1, 2, 3], "08:00", "13:00"]], // Teilzeit, 4 Arbeitstage: Tagessoll 5:30
    extras: [
      ["2026-11-12", "entlastung", null, null, "Entlastungstag"],
      ["2026-11-23", "verfuegung", "13:30", "15:00", "Mappe erstellen"],
    ] },
  { id: 8, bn: "fatma", name: "Fatma Demo", kern: 1320, verf: 120, tage: "0123", uebertrag: 0, besprechung: true,
    plan: [[[0, 2], "08:00", "12:00"], [[0, 2], "13:00", "17:00"], [[1, 3], "14:00", "17:00"]], // ungleiche Tage
    extras: [
      ["2026-11-16", "verfuegung", "17:00", "18:00", "Elterngespräch"],
      ...abwesend("2026-11-19", "2026-11-19", "krank", ""),
    ] },
  { id: 9, bn: "gerd", name: "Gerd Muster", kern: 2160, verf: 240, tage: "01234", uebertrag: 2535, besprechung: true,
    plan: [[[0, 1, 2, 3], "08:00", "13:00"], [[0, 1, 2, 3], "14:00", "17:00"], [[4], "08:00", "12:00"]], // Pause als Lücke
    extras: [                                                                                          // Plus nahe 40 Std.
      ["2026-11-11", "verfuegung", "17:30", "18:30", "Elterngespräch"],
      ["2026-11-13", "verfuegung", "13:00", "15:00", "Garten und Material"],
      ["2026-11-26", "fortbildung", "09:00", "16:00", "Brandschutz"],
    ] },
  { id: 10, bn: "hanna", name: "Hanna Beispiel", kern: 1500, verf: 150, tage: "01234", uebertrag: -45, besprechung: true,
    plan: [[MO_FR, "08:30", "13:30"]],
    extras: [
      ...abwesend("2026-11-09", "2026-11-13", "urlaub", "Urlaub"),
      ["2026-12-03", "verfuegung", "15:00", "16:30", "Portfolios"],
    ] },
  { id: 11, bn: "ines", name: "Ines Test", kern: 1500, verf: 120, tage: "01234", uebertrag: 0, besprechung: false,
    start: "2026-12-01", plan: [[MO_FR, "08:00", "13:00"]], // neue Kraft, startet im Dezember
    extras: [["2026-12-03", "verfuegung", "14:00", "15:00", "Einarbeitung"]] },
  { id: 12, bn: "jonas", name: "Jonas Probe", kern: 1500, verf: 120, tage: "01234", uebertrag: 1110, besprechung: true,
    plan: [[MO_FR, "08:00", "13:00"]], // viel Plus, baut mit freien Tagen ab
    extras: [
      ["2026-11-06", "ausgleich", null, null, "Plusstunden abbauen"],
      ["2026-11-13", "ausgleich", null, null, "Plusstunden abbauen"],
      ["2026-11-16", "verfuegung", "13:00", "14:30", "Angebot vorbereiten"],
    ] },
  { id: 13, bn: "katja", name: "Katja Demo", kern: 1500, verf: 120, tage: "01234", uebertrag: 400, besprechung: true,
    plan: [[MO_FR, "08:00", "13:00"]],
    extras: [
      ["2026-11-11", "verfuegung", "13:30", "15:00", "Mappe erstellen"],
      ...abwesend("2026-11-23", "2026-11-25", "krank", ""),
      ["2026-11-27", "entlastung", null, null, "Entlastungstag"],
    ] },
];

/* Rest der Verfügungszeit: je Woche zwei Blöcke am Dienstag und Donnerstag ab 17:30 Uhr. */
function verfuegungsBloecke(p, start, ohneTage) {
  const liste = [];
  let montag = R.plusTage(start, -R.wochentag(start));
  for (let woche = 0; R.iso(montag) <= LETZTER_TAG; woche++, montag = R.plusTage(montag, 7)) {
    const mitBesprechung = p.besprechung && BESPRECHUNGEN.includes(R.iso(R.plusTage(montag, 2)));
    const ziel = p.verf + WOCHEN_ABWEICHUNG[woche % 4] - (mitBesprechung ? 60 : 0);
    const erster = Math.round(ziel / 2 / 15) * 15;
    [[1, erster], [3, ziel - erster]].forEach(([wochentag, minuten], k) => {
      const tag = R.iso(R.plusTage(montag, wochentag));
      if (minuten <= 0 || tag < R.iso(start) || ohneTage.has(tag)) return;
      liste.push([tag, "verfuegung", "17:30", R.hm(17 * 60 + 30 + minuten).padStart(5, "0"), BLOCK_TEXTE[(woche + k) % 4]]);
    });
  }
  return liste;
}

function beispieldaten(db) {
  const person = (id, bn, pw, name, rolle, kern, verf, tage, uebertrag, start = "2026-11-01") =>
    db.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, bn, hashSync(pw), name, rolle, kern, verf, tage, uebertrag, start);
  const plan = db.prepare("INSERT INTO dienstplan (user_id,wochentag,von,bis) VALUES (?,?,?,?)");
  const eintrag = db.prepare("INSERT INTO eintraege (user_id,datum,von,bis,art,bemerkung) VALUES (?,?,?,?,?,?)");

  /* Anna: alles von Hand, die Zahlen stehen in den Tests und in der README */
  person(1, "anna", demoPasswort("anna"), "Anna Beispiel", "mitarbeiter", 1500, 120, "01234", 90);
  for (const tag of MO_FR) plan.run(1, tag, "08:00", "13:00");
  const ende = R.datum("2026-12-07");
  for (let tag = R.datum("2026-11-02"); tag <= ende; tag = R.plusTage(tag, 1)) {
    if (R.wochentag(tag) >= 5) continue;
    const d = R.iso(tag);
    let zeilen;
    if (d === "2026-11-16") zeilen = [["urlaub", null, null, "Urlaub"]];
    else if (d === "2026-11-24") zeilen = [["krank", null, null, ""]];
    else {
      zeilen = [["kern", "08:00", d === "2026-11-09" ? "15:00" : "13:00", ""]];
      if (R.wochentag(tag) === 2) zeilen.push(["verfuegung", "18:00", "19:00", "Dienstbesprechung"]);
      if (R.wochentag(tag) === 3) zeilen.push(["verfuegung", "14:00", "15:00", "Angebot vorbereiten"]);
    }
    for (const [art, von, bis, bem] of zeilen) eintrag.run(1, d, von, bis, art, bem);
  }

  /* Träger, Leitung und das übrige Team */
  person(3, "traeger", demoPasswort("traeger"), "Träger Beispiel", "traeger", 0, 0, "", 0);
  for (const p of TEAM) {
    const start = p.start || "2026-11-01";
    person(p.id, p.bn, demoPasswort(p.bn), p.name, p.rolle || "mitarbeiter", p.kern, p.verf, p.tage, p.uebertrag, start);
    for (const [tage, von, bis] of p.plan) for (const tag of tage) plan.run(p.id, tag, von, bis);
    const ohneTage = new Set(p.extras.filter((e) => e[1] !== "verfuegung" && e[1] !== "kern").map((e) => e[0]));
    const alle = [...p.extras, ...verfuegungsBloecke(p, R.datum(start), ohneTage)];
    if (p.besprechung) {
      for (const d of BESPRECHUNGEN) {
        if (d >= start && !ohneTage.has(d)) alle.push([d, "verfuegung", "18:00", "19:00", "Dienstbesprechung"]);
      }
    }
    for (const [d, art, von, bis, bem] of alle) eintrag.run(p.id, d, von, bis, art, bem);
  }
}

module.exports = { oeffneDb, SCHEMA_VERSION };
