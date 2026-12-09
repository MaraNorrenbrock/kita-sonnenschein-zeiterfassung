"use strict";

/* Gemeinsame Hilfen für alle Seiten. Alle Texte werden mit textContent gesetzt
   (kein innerHTML), damit Eingaben nie als HTML laufen. */

const $ = (id) => document.getElementById(id);
const sitzung = { ich: null };

const TAGE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const ARTEN = {
  kern: "Kernzeit am Kind", verfuegung: "Verfügungszeit", fortbildung: "Fortbildung",
  urlaub: "Urlaub", krank: "Krank", feiertag: "Feiertag", entlastung: "Entlastungstag",
  ausgleich: "Freizeitausgleich",
};
const ABWESEND = ["urlaub", "krank", "feiertag", "entlastung", "ausgleich"];
const ROLLEN = { mitarbeiter: "Mitarbeiter/in", admin: "Leitung", traeger: "Träger" };

function heuteMonat() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function heuteIso() {
  return `${heuteMonat()}-${String(new Date().getDate()).padStart(2, "0")}`;
}

function iso(text) {
  const [j, m, t] = text.split("-").map(Number);
  return new Date(j, m - 1, t);
}

function datumKurz(text) {
  return iso(text).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
}

function datumTM(text) {
  return iso(text).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
}

/* Stunden:Minuten. Immer mit Doppelpunkt, nie als Dezimalzahl. */
function hm(min) {
  const a = Math.abs(min);
  return `${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

function mitVorzeichen(min) {
  if (min > 0) return `+${hm(min)} Std. (Plus)`;
  if (min < 0) return `−${hm(min)} Std. (Minus)`;
  return "0:00 Std. (ausgeglichen)";
}

function kurzVorzeichen(min) {
  return min > 0 ? `+${hm(min)}` : min < 0 ? `−${hm(min)}` : "0:00";
}

function neu(tag, text, klasse) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (klasse) e.className = klasse;
  return e;
}

function meldung(text) {
  $("status").textContent = text;
}

async function api(methode, url, daten) {
  const optionen = { method: methode, headers: {} };
  if (daten !== undefined) {
    optionen.headers["Content-Type"] = "application/json";
    optionen.body = JSON.stringify(daten);
  }
  let antwort;
  try {
    antwort = await fetch(url, optionen);
  } catch {
    throw { status: 0, fehler: "Keine Verbindung zum Server. Bitte prüfen Sie das WLAN und versuchen Sie es erneut." };
  }
  if (antwort.status === 204) return null;
  const inhalt = await antwort.json().catch(() => ({}));
  if (!antwort.ok) throw { status: antwort.status, ...inhalt };
  return inhalt;
}

/* Zeigt einen Fehler unter dem Formular und setzt den Fokus auf das betroffene Feld. */
function zeigeFormFehler(fehlerId, f, standardText, feldIds = {}) {
  const box = $(fehlerId);
  box.textContent = f.fehler || standardText;
  box.hidden = false;
  const feld = f.feld && $(feldIds[f.feld] || f.feld);
  if (feld) { feld.setAttribute("aria-invalid", "true"); feld.focus(); }
}

function fehlerZuruecksetzen(formId, fehlerId) {
  $(fehlerId).hidden = true;
  for (const feld of $(formId).elements) feld.removeAttribute("aria-invalid");
}
