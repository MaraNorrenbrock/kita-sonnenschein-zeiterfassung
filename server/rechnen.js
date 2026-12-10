"use strict";

/* Reine Rechenregeln ohne Datenbank und ohne HTTP.
   Alle Zeiten werden in Minuten gerechnet, damit es keine Rundungsfehler gibt
   (5:24 Std. = 324 Min.). Daten sind ISO-Texte (JJJJ-MM-TT), gerechnet wird in UTC,
   damit die Sommerzeit nichts verschiebt. */

const ARBEIT = new Set(["kern", "verfuegung", "fortbildung"]);        // mit von/bis
const GUTSCHRIFT = new Set(["urlaub", "krank", "feiertag", "entlastung"]); // Tagessoll wird gutgeschrieben
const FREI = new Set(["ausgleich"]);                                  // Freizeitausgleich: Ist 0, Soll bleibt
const ABWESEND = new Set([...GUTSCHRIFT, ...FREI]);
const ARTEN = new Set([...ARBEIT, ...ABWESEND]);
const ERSETZEND = new Set([...ABWESEND, "fortbildung"]); // ersetzen die vorausgefüllte Dienstplan-Kernzeit
const ART_TEXT = {
  kern: "Kernzeit", verfuegung: "Verfügungszeit", fortbildung: "Fortbildung", urlaub: "Urlaub",
  krank: "Krank", feiertag: "Feiertag", entlastung: "Entlastungstag", ausgleich: "Freizeitausgleich",
};
const ROLLEN = ["mitarbeiter", "admin", "traeger"];
const ROLLEN_TEXT = { mitarbeiter: "Mitarbeiter/in", admin: "Leitung", traeger: "Träger" };
const TAGE_KURZ = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const PAUSENGRENZE_MIN = 360; // mehr als 6 Std. Kernzeit am Tag ...
const PAUSE_MIN = 30;         // ... bedeutet 30 Min. Pause

class ApiFehler extends Error {
  constructor(status, text, feld = null) {
    super(text);
    this.status = status;
    this.text = text;
    this.feld = feld;
  }
}

/* Deutsche Zeit (mit Sommer- und Winterzeit), egal in welcher Zeitzone der Rechner steht.
   Ergebnis: "2026-12-10 08:11:17" */
const BERLIN = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const jetztBerlin = () => BERLIN.format(new Date()).replace(" ", "T"); // "2026-12-10T08:11:17"

/* Die Uhr ist austauschbar, damit Tests ein festes "heute" setzen können. */
const uhr = { heute: () => jetztBerlin().slice(0, 10) };

/* ---------- Datum ---------- */
function datum(isoText) {
  const [j, m, t] = isoText.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1, t));
}
const iso = (d) => d.toISOString().slice(0, 10);
const plusTage = (d, n) => new Date(d.getTime() + n * 86400000);
const wochentag = (d) => (d.getUTCDay() + 6) % 7; // 0 = Montag
const datumDe = (d) => { const s = iso(d); return `${s.slice(8)}.${s.slice(5, 7)}.${s.slice(0, 4)}`; };
const maxD = (a, b) => (a > b ? a : b);
const minD = (a, b) => (a < b ? a : b);

function gueltigesDatum(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const d = datum(text);
  return Number.isNaN(d.getTime()) || iso(d) !== text ? null : d;
}

function kalenderwoche(montag) {
  const donnerstag = plusTage(montag, 3);
  const jan1 = new Date(Date.UTC(donnerstag.getUTCFullYear(), 0, 1));
  return Math.floor((donnerstag - jan1) / 86400000 / 7) + 1;
}

function monatGrenzen(monat) {
  const [j, m] = monat.split("-").map(Number);
  return [new Date(Date.UTC(j, m - 1, 1)), new Date(Date.UTC(j, m, 0))];
}

/* ---------- Zeit und Format ---------- */
function minuten(uhrzeit) {
  const [h, m] = uhrzeit.split(":");
  return Number(h) * 60 + Number(m);
}

function hm(min, mitVorzeichen = false) {
  const a = Math.abs(min);
  const text = `${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
  return mitVorzeichen && min !== 0 ? (min > 0 ? "+" : "-") + text : text;
}

/* '25:00' oder '25' -> Minuten. Komma und Punkt werden abgelehnt (Verwechslungsgefahr). */
function parseDauer(text, feld, name, mitVorzeichen = false) {
  const t = String(text ?? "").trim().replace(/ /g, "");
  if (t.includes(",") || t.includes(".")) {
    throw new ApiFehler(422, `${name}: Bitte mit Doppelpunkt schreiben, z. B. 25:30 (kein Komma).`, feld);
  }
  const m = /^([+-]?)(\d{1,4})(?::([0-5]\d))?$/.exec(t);
  if (!m || (m[1] && !mitVorzeichen)) {
    throw new ApiFehler(422, `${name}: Bitte als Stunden:Minuten eingeben, z. B. 25:00.`, feld);
  }
  const wert = Number(m[2]) * 60 + Number(m[3] || 0);
  return m[1] === "-" ? -wert : wert;
}

/* ---------- Feiertage Niedersachsen ---------- */
function ostern(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(jahr, monat - 1, tag));
}

/* Gibt { 'JJJJ-MM-TT': 'Name' } zurück. */
function feiertage(jahr) {
  const o = ostern(jahr);
  const fest = (m, t) => iso(new Date(Date.UTC(jahr, m - 1, t)));
  return {
    [fest(1, 1)]: "Neujahr", [iso(plusTage(o, -2))]: "Karfreitag", [iso(plusTage(o, 1))]: "Ostermontag",
    [fest(5, 1)]: "Tag der Arbeit", [iso(plusTage(o, 39))]: "Christi Himmelfahrt",
    [iso(plusTage(o, 50))]: "Pfingstmontag", [fest(10, 3)]: "Tag der Deutschen Einheit",
    [fest(10, 31)]: "Reformationstag", [fest(12, 25)]: "1. Weihnachtstag", [fest(12, 26)]: "2. Weihnachtstag",
  };
}

/* ---------- Rechnen ---------- */
const sollWoche = (user) => user.kern_woche_min + user.verfuegung_woche_min;

/* (Kernzeit + Verfügungszeit) / Zahl der regulären Arbeitstage, z. B. 27 Std. / 5 = 5:24 */
function tagessoll(user) {
  const n = user.arbeitstage.length;
  return n ? Math.round(sollWoche(user) / n) : 0;
}

const istArbeitstag = (user, tag) => user.arbeitstage.includes(String(wochentag(tag)));

/* Pause genau einmal pro Tag: ab mehr als 6 Std. Kernzeit 30 Min.; eine Lücke zwischen
   zwei Kernzeit-Abschnitten gilt als bereits genommene Pause. kern = [[von, bis], ...] in Minuten. */
function pausenabzug(kern) {
  const k = [...kern].sort((x, y) => x[0] - y[0]);
  if (k.reduce((s, [a, b]) => s + (b - a), 0) <= PAUSENGRENZE_MIN) return 0;
  let luecken = 0;
  for (let i = 0; i < k.length - 1; i++) luecken += Math.max(0, k[i + 1][0] - k[i][1]);
  return Math.max(0, PAUSE_MIN - Math.min(luecken, PAUSE_MIN));
}

function dauerEintrag(z, ts) {
  if (GUTSCHRIFT.has(z.art)) return ts;
  if (FREI.has(z.art)) return 0;
  return minuten(z.bis) - minuten(z.von);
}

/* { ist, pause } für die Einträge eines Tages (Ist nach Pausenabzug) */
function tageswerte(user, zeilen) {
  const ts = tagessoll(user);
  const ist = zeilen.reduce((s, z) => s + dauerEintrag(z, ts), 0);
  const pause = pausenabzug(zeilen.filter((z) => z.art === "kern").map((z) => [minuten(z.von), minuten(z.bis)]));
  return { ist: ist - pause, pause };
}

module.exports = {
  ARBEIT, GUTSCHRIFT, FREI, ABWESEND, ARTEN, ERSETZEND, ART_TEXT, ROLLEN, ROLLEN_TEXT, TAGE_KURZ,
  ApiFehler, uhr, jetztBerlin, datum, iso, plusTage, wochentag, datumDe, maxD, minD, gueltigesDatum,
  kalenderwoche, monatGrenzen, minuten, hm, parseDauer, ostern, feiertage, sollWoche, tagessoll,
  istArbeitstag, pausenabzug, dauerEintrag, tageswerte,
};
