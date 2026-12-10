"use strict";

/* Eingaben prüfen (ohne Datenbank). Fehler als ApiFehler mit Status 422 und Feldname,
   damit die Oberfläche den Fokus auf das richtige Feld setzen kann. */

const R = require("./rechnen");
const { ApiFehler } = R;

const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

function pruefeEintrag(daten, user) {
  if (!istObjekt(daten)) throw new ApiFehler(400, "Ungültige Anfrage.");
  const art = daten.art;
  if (!R.ARTEN.has(art)) throw new ApiFehler(422, "Bitte wählen Sie eine Art aus.", "art");
  const tag = R.gueltigesDatum(daten.datum);
  if (!tag) throw new ApiFehler(422, "Bitte geben Sie ein gültiges Datum ein.", "datum");
  const start = R.datum(user.start_datum);
  if (tag < start) {
    throw new ApiFehler(422, `Vor dem Startdatum (${R.datumDe(start)}) können keine Zeiten erfasst werden.`, "datum");
  }
  const bemerkung = String(daten.bemerkung ?? "").trim();
  if (bemerkung.length > 200) throw new ApiFehler(422, "Die Bemerkung darf höchstens 200 Zeichen lang sein.", "bemerkung");

  let von = null, bis = null;
  if (R.ABWESEND.has(art)) {
    if (!R.istArbeitstag(user, tag)) {
      const tage = [...user.arbeitstage].map((x) => R.TAGE_KURZ[Number(x)]).join(", ") || "keine";
      throw new ApiFehler(422, `An diesem Tag arbeiten Sie laut Arbeitstagen nicht (Arbeitstage: ${tage}).`, "datum");
    }
  } else {
    ({ von, bis } = daten);
    if (typeof von !== "string" || !ZEIT.test(von)) throw new ApiFehler(422, "Bitte geben Sie eine Startzeit ein, z. B. 08:00.", "von");
    if (typeof bis !== "string" || !ZEIT.test(bis)) throw new ApiFehler(422, "Bitte geben Sie eine Endzeit ein, z. B. 13:00.", "bis");
    if (R.minuten(bis) <= R.minuten(von)) throw new ApiFehler(422, "Die Endzeit muss nach der Startzeit liegen.", "bis");
  }
  return { datum: R.iso(tag), von, bis, art, bemerkung };
}

/* Dienstplan: Liste von { wochentag, von, bis } -> [[Wochentag, von, bis], ...], nach Zeit sortiert. */
function pruefeDienstplan(plan, tage) {
  if (!Array.isArray(plan)) throw new ApiFehler(400, "Ungültige Anfrage.");
  const jeTag = new Map();
  for (const p of plan) {
    if (!istObjekt(p) || !tage.includes(p.wochentag)) throw new ApiFehler(422, "Dienstplanzeiten gibt es nur für Arbeitstage.", "dienstplan");
    const name = R.TAGE_KURZ[p.wochentag];
    if (typeof p.von !== "string" || typeof p.bis !== "string" || !ZEIT.test(p.von) || !ZEIT.test(p.bis)) {
      throw new ApiFehler(422, `Dienstplan ${name}: Bitte Von und Bis angeben.`, "dienstplan");
    }
    if (R.minuten(p.bis) <= R.minuten(p.von)) throw new ApiFehler(422, `Dienstplan ${name}: Das Ende muss nach dem Beginn liegen.`, "dienstplan");
    jeTag.set(p.wochentag, [...(jeTag.get(p.wochentag) || []), p]);
  }
  const ergebnis = [];
  for (const [tag, liste] of jeTag) {
    liste.sort((x, y) => R.minuten(x.von) - R.minuten(y.von));
    const ueberschneidung = liste.some((z, i) => i > 0 && R.minuten(liste[i - 1].bis) > R.minuten(z.von));
    if (liste.length > 3 || ueberschneidung) {
      throw new ApiFehler(422, `Dienstplan ${R.TAGE_KURZ[tag]}: höchstens 3 Abschnitte, ohne Überschneidung.`, "dienstplan");
    }
    for (const z of liste) ergebnis.push([tag, z.von, z.bis]);
  }
  return ergebnis;
}

function pruefePerson(d, neu) {
  if (!istObjekt(d)) throw new ApiFehler(400, "Ungültige Anfrage.");
  const w = { name: String(d.name ?? "").trim(), rolle: d.rolle };
  if (w.name.length < 1 || w.name.length > 80) throw new ApiFehler(422, "Bitte geben Sie einen Namen ein (höchstens 80 Zeichen).", "name");
  if (!R.ROLLEN.includes(w.rolle)) throw new ApiFehler(422, "Bitte wählen Sie eine Rolle.", "rolle");

  const kern = R.parseDauer(d.kern_woche ?? "0", "kern_woche", "Kernzeit pro Woche");
  const verf = R.parseDauer(d.verfuegung_woche ?? "0", "verfuegung_woche", "Verfügungszeit pro Woche");
  if (kern + verf > 60 * 60) throw new ApiFehler(422, "Die Wochenstunden dürfen höchstens 60:00 betragen.", "kern_woche");

  let tage = d.arbeitstage ?? [];
  if (!Array.isArray(tage) || !tage.every((t) => Number.isInteger(t) && t >= 0 && t <= 4)) {
    throw new ApiFehler(422, "Arbeitstage bitte von Montag bis Freitag auswählen.", "arbeitstage");
  }
  tage = [...new Set(tage)].sort();
  if (w.rolle !== "traeger" && (tage.length === 0 || kern + verf === 0)) {
    throw new ApiFehler(422, "Bitte mindestens einen Arbeitstag und Wochenstunden angeben.", "kern_woche");
  }
  const start = R.gueltigesDatum(d.start_datum);
  if (!start) throw new ApiFehler(422, "Bitte geben Sie ein gültiges Startdatum ein.", "start_datum");
  Object.assign(w, {
    kern, verf, tage: tage.join(""), start: R.iso(start),
    uebertrag: R.parseDauer(d.uebertrag_start ?? "0:00", "uebertrag_start", "Startsaldo", true),
  });

  w.plan = pruefeDienstplan(d.dienstplan ?? [], tage);

  if (neu) {
    w.benutzername = String(d.benutzername ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(w.benutzername)) {
      throw new ApiFehler(422, "Der Benutzername braucht 3 bis 30 Zeichen (Buchstaben, Ziffern, . _ -).", "benutzername");
    }
  }
  w.passwort = String(d.passwort || "");
  if ((neu || w.passwort) && w.passwort.length < 10) throw new ApiFehler(422, "Das Passwort braucht mindestens 10 Zeichen.", "passwort");
  return w;
}

module.exports = { pruefeEintrag, pruefePerson };
