"use strict";

/* Ansicht "Verwaltung" (nur Leitung): Personen, Wochenstunden, Arbeitstage, Dienstplan. */

const verw = { bearbeiteId: null, gebaut: false };
const SEGMENTE = 2; // Abschnitte pro Tag, z. B. 08:00-13:00 und 14:00-17:00
const FELD_IDS = {
  name: "p-name", benutzername: "p-benutzername", passwort: "p-passwort", rolle: "p-rolle",
  kern_woche: "p-kern", verfuegung_woche: "p-verf", uebertrag_start: "p-uebertrag",
  start_datum: "p-start", arbeitstage: "tag-0",
};

function baueFormular() {
  if (verw.gebaut) return;
  verw.gebaut = true;
  const tage = $("tage-box");
  const plan = $("dienstplan-felder");
  for (let i = 0; i < 5; i++) {
    const label = neu("label", undefined, "check");
    const haken = document.createElement("input");
    haken.type = "checkbox";
    haken.id = `tag-${i}`;
    haken.addEventListener("change", dienstplanSichtbarkeit);
    label.append(haken, neu("span", TAGE[i]));
    tage.append(label);

    const gruppe = neu("fieldset", undefined, "dp-tag");
    gruppe.id = `dp-tag-${i}`;
    gruppe.append(neu("legend", TAGE[i]));
    const raster = neu("div", undefined, "dp-raster");
    for (let s = 1; s <= SEGMENTE; s++) {
      for (const art of ["von", "bis"]) {
        const feld = neu("div", undefined, "field");
        const id = `dp-${i}-${s}-${art}`;
        const l = neu("label", `${s}. ${art}`);
        l.htmlFor = id;
        const eingabe = document.createElement("input");
        eingabe.type = "text"; // deutsche 24-Stunden-Eingabe statt Browser-Zeitfeld
        eingabe.className = "zeit-feld";
        eingabe.inputMode = "numeric";
        eingabe.placeholder = "08:00";
        eingabe.maxLength = 5;
        eingabe.autocomplete = "off";
        eingabe.id = id;
        feld.append(l, eingabe);
        raster.append(feld);
      }
    }
    gruppe.append(raster);
    plan.append(gruppe);
  }
}

function dienstplanSichtbarkeit() {
  for (let i = 0; i < 5; i++) $(`dp-tag-${i}`).hidden = !$(`tag-${i}`).checked;
}

function leeresFormular(neuePerson) {
  verw.bearbeiteId = null;
  $("person-form").reset();
  $("p-benutzername").disabled = !neuePerson;
  $("p-start").value = datumAnzeige(heuteIso());
  $("p-uebertrag").value = "0:00";
  for (let i = 0; i < 5; i++) $(`tag-${i}`).checked = true;
  dienstplanSichtbarkeit();
  fehlerZuruecksetzen("person-form", "p-fehler");
}

function oeffnePerson(titel) {
  $("person-form-titel").textContent = titel;
  $("person-panel").hidden = false;
  $("person-panel").scrollIntoView({ block: "start" });
  $("p-name").focus();
}

function neuePerson() {
  leeresFormular(true);
  oeffnePerson("Neue Person anlegen");
  $("p-passwort").required = true;
  $("p-passwort-hinweis").textContent = "Mindestens 10 Zeichen. Geben Sie das Passwort der Person persönlich weiter.";
  meldung("Formular für eine neue Person geöffnet.");
}

async function bearbeitePerson(id) {
  try {
    const p = await api("GET", `/api/users/${id}`);
    leeresFormular(false);
    verw.bearbeiteId = p.id;
    $("p-name").value = p.name;
    $("p-benutzername").value = p.benutzername;
    $("p-rolle").value = p.rolle;
    $("p-kern").value = p.kern_woche;
    $("p-verf").value = p.verfuegung_woche;
    $("p-uebertrag").value = p.uebertrag_start;
    $("p-start").value = datumAnzeige(p.start_datum);
    for (let i = 0; i < 5; i++) $(`tag-${i}`).checked = p.arbeitstage.includes(i);
    const zaehler = {};
    for (const z of p.dienstplan) {
      zaehler[z.wochentag] = (zaehler[z.wochentag] || 0) + 1;
      const s = zaehler[z.wochentag];
      if (s > SEGMENTE) continue;
      $(`dp-${z.wochentag}-${s}-von`).value = z.von;
      $(`dp-${z.wochentag}-${s}-bis`).value = z.bis;
    }
    dienstplanSichtbarkeit();
    $("p-passwort").required = false;
    $("p-passwort-hinweis").textContent = "Leer lassen, wenn das Passwort bleiben soll.";
    oeffnePerson(`${p.name} bearbeiten`);
    meldung(`${p.name} zum Bearbeiten geladen.`);
  } catch (f) {
    meldung(f.fehler || "Die Person konnte nicht geladen werden.");
  }
}

async function ladeVerwaltung() {
  baueFormular();
  try {
    const personen = await api("GET", "/api/users");
    const liste = $("personen");
    liste.replaceChildren();
    for (const p of personen) {
      const li = neu("li", undefined, "person");
      const text = neu("div");
      text.append(neu("p", p.name, "person__name"),
        neu("p", p.rolle === "traeger" ? ROLLEN[p.rolle] : `${ROLLEN[p.rolle]}, ${p.wochensoll_text} Std./Woche`, "muted"));
      const knopf = neu("button", "Bearbeiten", "btn btn--secondary btn--small");
      knopf.type = "button";
      knopf.setAttribute("aria-label", `Bearbeiten: ${p.name}`);
      knopf.addEventListener("click", () => bearbeitePerson(p.id));
      li.append(text, knopf);
      liste.append(li);
    }
  } catch (f) {
    if (f.status === 401) return zeigeLogin("Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.");
    meldung(f.fehler || "Die Personen konnten nicht geladen werden.");
  }
}

/* Liest das Formular. Bei falscher Eingabe wird { fehler, feld } geworfen. */
function sammlePerson() {
  const start = normDatum($("p-start").value);
  if (!start) throw { fehler: "Bitte geben Sie das Startdatum so ein: 01.11.2026.", feld: "start_datum" };
  const arbeitstage = [];
  const dienstplan = [];
  for (let i = 0; i < 5; i++) {
    if (!$(`tag-${i}`).checked) continue;
    arbeitstage.push(i);
    for (let s = 1; s <= SEGMENTE; s++) {
      const vonId = `dp-${i}-${s}-von`, bisId = `dp-${i}-${s}-bis`;
      const roh = [$(vonId).value.trim(), $(bisId).value.trim()];
      if (!roh[0] && !roh[1]) continue;
      const [von, bis] = roh.map(normUhrzeit);
      const falsch = !von ? vonId : !bis ? bisId : null;
      if (falsch) throw { fehler: `Dienstplan ${TAGE[i]}: Bitte Von und Bis so eingeben: 08:00 (24-Stunden-Uhr).`, feld: falsch };
      dienstplan.push({ wochentag: i, von, bis });
    }
  }
  return {
    name: $("p-name").value, benutzername: $("p-benutzername").value, passwort: $("p-passwort").value,
    rolle: $("p-rolle").value, kern_woche: $("p-kern").value, verfuegung_woche: $("p-verf").value,
    uebertrag_start: $("p-uebertrag").value, start_datum: start, arbeitstage, dienstplan,
  };
}

async function speicherePerson(ereignis) {
  ereignis.preventDefault();
  fehlerZuruecksetzen("person-form", "p-fehler");
  try {
    const daten = sammlePerson();
    const neuAngelegt = !verw.bearbeiteId;
    const p = neuAngelegt ? await api("POST", "/api/users", daten) : await api("PUT", `/api/users/${verw.bearbeiteId}`, daten);
    $("person-panel").hidden = true;
    await ladeVerwaltung();
    if (p.id === sitzung.ich.id) $("benutzer-name").textContent = `${p.name} (${ROLLEN[p.rolle]})`;
    meldung(neuAngelegt ? `${p.name} wurde angelegt.` : `Änderungen an ${p.name} wurden gespeichert.`);
  } catch (f) {
    if (f.status === 401) return zeigeLogin("Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.");
    zeigeFormFehler("p-fehler", f, "Die Person konnte nicht gespeichert werden.", FELD_IDS);
  }
}

function bindeVerwaltung() {
  $("person-neu").addEventListener("click", () => { baueFormular(); neuePerson(); });
  $("person-form").addEventListener("submit", speicherePerson);
  $("p-abbrechen").addEventListener("click", () => {
    $("person-panel").hidden = true;
    meldung("Bearbeiten abgebrochen.");
    $("person-neu").focus();
  });
}
