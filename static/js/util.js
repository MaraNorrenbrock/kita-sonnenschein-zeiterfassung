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

/* "Heute" immer in deutscher Zeit, egal wie das Gerät eingestellt ist. */
const BERLIN_TAG = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }); // 2026-12-10
const heuteIso = () => BERLIN_TAG.format(new Date());
const heuteMonat = () => heuteIso().slice(0, 7);
const zwei = (n) => String(n).padStart(2, "0");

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

/* ---------- Eingabe in deutschem Format ----------
   Datum: TT.MM.JJJJ. Uhrzeit: 24-Stunden-Uhr. Die Felder sind Textfelder, weil die Anzeige von
   Datums- und Zeitfeldern sonst von der Spracheinstellung des Geräts abhängt (12/08/2026, AM/PM). */
const datumAnzeige = (isoText) => `${isoText.slice(8)}.${isoText.slice(5, 7)}.${isoText.slice(0, 4)}`;

/* Erlaubt 8, 8:30, 8.30, 8,30, 830, 0830 und gibt "08:30" zurück, sonst null.
   Punkt und Komma sind hier erlaubt, weil auf den Papierbögen "13.30" steht. */
function normUhrzeit(text) {
  const t = String(text).trim().replace(/\s*uhr$/i, "");
  const m = /^(\d{1,2})(?:[:.,](\d{2}))?$/.exec(t) || /^(\d{1,2})(\d{2})$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] || 0);
  return h > 23 || min > 59 ? null : `${zwei(h)}:${zwei(min)}`;
}

/* Stunden:Minuten (Wochenstunden, Startsaldo). 25 -> 25:00, 230 -> 2:30, 2530 -> 25:30.
   Mit Vorzeichen (Startsaldo) steht immer + oder -: 1:30 -> +1:30. Sonst null. */
function normDauer(text, mitVorzeichen = false) {
  const t = String(text).trim();
  const m = /^([+-]?)(\d{1,2})(?::(\d{2}))?$/.exec(t) || /^([+-]?)(\d{1,2})(\d{2})$/.exec(t);
  if (!m || (m[1] && !mitVorzeichen)) return null;
  const h = Number(m[2]), min = Number(m[3] || 0);
  if (min > 59) return null;
  const zeit = `${h}:${zwei(min)}`;
  if (!mitVorzeichen || (h === 0 && min === 0)) return zeit;
  return (m[1] === "-" ? "-" : "+") + zeit;
}

/* Maske beim Tippen: Aus reinen Ziffern wird die Uhrzeit mit Doppelpunkt (830 -> 8:30, 1330 -> 13:30).
   Ob die Stunde ein- oder zweistellig ist, ergibt sich aus der ersten Ziffer. */
function maskeUhrzeit(ziffern) {
  const zweistellig = ziffern.length >= 2 && (ziffern[0] <= "1" || (ziffern[0] === "2" && ziffern[1] <= "3"));
  const stunde = zweistellig ? 2 : 1;
  const d = ziffern.slice(0, stunde + 2);
  return d.length > stunde ? `${d.slice(0, stunde)}:${d.slice(stunde)}` : d;
}

/* Erlaubt 08.12.2026, 8.12.26, 8.12. (aktuelles Jahr) und nur Ziffern wie 08122026, 081226, 0812.
   Gibt JJJJ-MM-TT oder null zurück. Ziffern allein helfen auf Handys mit Zahlentastatur ohne Punkt. */
function normDatum(text) {
  const t = String(text).trim();
  const x = /^(\d{1,2})\.(\d{1,2})\.?(\d{4}|\d{2})?$/.exec(t) || /^(\d{2})(\d{2})(\d{4}|\d{2})?$/.exec(t);
  if (!x) return null;
  const d = Number(x[1]), m = Number(x[2]);
  const j = x[3] ? (x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3])) : Number(heuteIso().slice(0, 4));
  const probe = new Date(Date.UTC(j, m - 1, d));
  const echt = probe.getUTCFullYear() === j && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
  return echt ? `${j}-${zwei(m)}-${zwei(d)}` : null;
}

/* Welche Zeichen ein Feld überhaupt annimmt. Buchstaben und Sonderzeichen werden gar nicht erst
   eingetragen. Bei Stunden:Minuten bleiben Komma und Punkt erlaubt, damit die Meldung "bitte mit
   Doppelpunkt" erscheint, statt dass aus 25,5 stillschweigend 255 wird. */
const ERLAUBT = {
  "zeit-feld": /[0-9:.,]/,      // Uhrzeit
  "datum-feld": /[0-9.]/,       // Datum
  "dauer-feld": /[0-9:.,]/,     // Stunden:Minuten, z. B. Wochenstunden
  "saldo-feld": /[0-9:.,+-]/,   // Stunden:Minuten mit Vorzeichen, z. B. Startsaldo
};
const erlaubtFuer = (feld) => Object.keys(ERLAUBT).find((klasse) => feld.classList?.contains(klasse));

function bereinige(klasse, text) {
  return [...text].filter((zeichen) => ERLAUBT[klasse].test(zeichen)).join("");
}

/* Tippen und Einfügen: Es wird nur der gültige Teil eingetragen. Autofill: wird danach bereinigt. */
document.addEventListener("beforeinput", (e) => {
  const klasse = erlaubtFuer(e.target);
  if (!klasse || !e.data) return;
  const sauber = bereinige(klasse, e.data);
  if (sauber === e.data) return;
  e.preventDefault();
  if (sauber) {
    e.target.setRangeText(sauber, e.target.selectionStart, e.target.selectionEnd, "end");
    e.target.dispatchEvent(new Event("input", { bubbles: true }));
  }
});
document.addEventListener("input", (e) => {
  const klasse = erlaubtFuer(e.target);
  if (!klasse) return;
  let text = bereinige(klasse, e.target.value);
  // Reine Ziffern am Ende der Eingabe werden zur Uhrzeit. Wer selbst einen Doppelpunkt tippt, behält seine Eingabe.
  if (klasse === "zeit-feld" && /^\d+$/.test(text) && e.target.selectionStart === e.target.value.length) text = maskeUhrzeit(text);
  if (e.target.maxLength > 0) text = text.slice(0, e.target.maxLength);
  if (text !== e.target.value) e.target.value = text;
}, true);

/* Beim Verlassen eines Feldes wird die Eingabe ordentlich geschrieben (830 -> 08:30). */
document.addEventListener("focusout", (e) => {
  const feld = e.target;
  if (!(feld instanceof HTMLInputElement) || !feld.value.trim()) return;
  if (feld.classList.contains("zeit-feld")) {
    const n = normUhrzeit(feld.value);
    if (n) feld.value = n;
  } else if (feld.classList.contains("dauer-feld") || feld.classList.contains("saldo-feld")) {
    const n = normDauer(feld.value, feld.classList.contains("saldo-feld"));
    if (n) feld.value = n;
  } else if (feld.classList.contains("datum-feld")) {
    const n = normDatum(feld.value);
    if (n) { feld.value = datumAnzeige(n); feld.dispatchEvent(new Event("input", { bubbles: true })); }
  }
});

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

/* Button für Zeilenaktionen (Bearbeiten, Löschen). */
function knopf(text, klasse, beschriftung, beiKlick) {
  const k = neu("button", text, `btn ${klasse} btn--small`);
  k.type = "button";
  k.setAttribute("aria-label", beschriftung);
  k.addEventListener("click", beiKlick);
  return k;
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
