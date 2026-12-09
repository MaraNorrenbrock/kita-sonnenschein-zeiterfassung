"use strict";

/* Datenbank: Tabellen anlegen und Beispieldaten (alles erfunden). */

const { DatabaseSync } = require("node:sqlite"); // in Node eingebaut, kein Zusatzpaket
const { hashSync } = require("./passwort");
const R = require("./rechnen");

const SCHEMA_VERSION = 2;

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
    for (const t of ["log", "plan_tage", "eintraege", "dienstplan", "users"]) db.exec(`DROP TABLE IF EXISTS ${t}`);
  }
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  db.exec("PRAGMA journal_mode = WAL");
  if (mitBeispieldaten && db.prepare("SELECT COUNT(*) AS n FROM users").get().n === 0) beispieldaten(db);
  return db;
}

function beispieldaten(db) {
  const person = (id, bn, pw, name, rolle, kern, verf, tage, uebertrag) =>
    db.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?,?,?,'2026-11-01')")
      .run(id, bn, hashSync(pw), name, rolle, kern, verf, tage, uebertrag);

  person(1, "anna", "demo-anna-2026", "Anna Beispiel", "mitarbeiter", 1500, 120, "01234", 90);
  person(2, "leitung", "demo-leitung-2026", "Leitung Muster", "admin", 1500, 120, "01234", 0);
  person(3, "traeger", "demo-traeger-2026", "Träger Beispiel", "traeger", 0, 0, "", 0);

  for (const uid of [1, 2]) {
    for (let tag = 0; tag < 5; tag++) {
      db.prepare("INSERT INTO dienstplan (user_id,wochentag,von,bis) VALUES (?,?,'08:00','13:00')").run(uid, tag);
    }
  }
  const eintrag = db.prepare("INSERT INTO eintraege (user_id,datum,von,bis,art,bemerkung) VALUES (?,?,?,?,?,?)");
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
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) eintrag.run(2, d, "08:00", "13:00", "kern", "");
}

module.exports = { oeffneDb, SCHEMA_VERSION };
