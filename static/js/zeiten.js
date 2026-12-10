"use strict";

/* Ansicht "Zeiten": Stand, Wochen mit Einträgen, Eintragsformular, Protokoll. */

const zeiten = { person: "me", monat: heuteMonat(), tagessoll: null, bearbeiteId: null, schreiben: true };
const personPfad = () => `/api/users/${zeiten.person}`;

async function startZeiten(ich) {
  zeiten.schreiben = ich.rolle !== "traeger";
  $("eintrag-panel").hidden = !zeiten.schreiben;
  const mitAuswahl = ich.rolle !== "mitarbeiter";
  $("admin-auswahl").hidden = !mitAuswahl;
  zeiten.person = "me";
  if (mitAuswahl) {
    const personen = (await api("GET", "/api/users")).filter((p) => p.rolle !== "traeger");
    const auswahl = $("person");
    auswahl.replaceChildren();
    for (const p of personen) {
      const o = neu("option", p.name);
      o.value = p.id;
      auswahl.append(o);
    }
    const eigene = personen.find((p) => p.id === ich.id) || personen[0];
    if (!eigene) return meldung("Es gibt noch keine Personen mit Zeiterfassung.");
    auswahl.value = eigene.id;
    zeiten.person = String(eigene.id);
  }
  formularZuruecksetzen();
  await ladeZeiten();
}

async function ladeZeiten() {
  const monat = zeiten.monat;
  const [j, m] = monat.split("-").map(Number);
  $("monat-titel").textContent = new Date(j, m - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  $("druck-link").href = `druck.html?person=${zeiten.person}&monat=${monat}`;
  try {
    const [blatt, protokoll] = await Promise.all([
      api("GET", `${personPfad()}/blatt?monat=${monat}`),
      api("GET", `${personPfad()}/log`),
    ]);
    zeiten.tagessoll = blatt.saldo.tagessoll_min;
    zeigeSaldo(blatt);
    zeigeWochen(blatt);
    zeigeProtokoll(protokoll);
    abwesenheitHinweis();
  } catch (f) {
    if (f.status === 401) return zeigeLogin("Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.");
    meldung(f.fehler || "Die Daten konnten nicht geladen werden.");
  }
}

function zeigeSaldo(blatt) {
  const s = blatt.saldo;
  const fremd = zeiten.person !== "me" && zeiten.person !== String(sitzung.ich.id);
  $("saldo-titel").textContent = fremd ? `Stand von ${blatt.person.name}` : "Ihr Stand";

  const gross = $("saldo-gross");
  gross.textContent = `Gesamt: ${mitVorzeichen(s.gesamt_min)}`;
  gross.className = "saldo-big " + (s.gesamt_min > 0 ? "saldo-big--plus" : s.gesamt_min < 0 ? "saldo-big--minus" : "");

  const zeilen = [
    ["Übertrag aus Vormonaten", mitVorzeichen(s.uebertrag_min)],
    ["Soll in diesem Monat", `${hm(s.soll_min)} Std.`],
    ["Ist in diesem Monat", `${hm(s.ist_min)} Std.`],
  ];
  if (s.pause_min > 0) zeilen.push(["davon Pause abgezogen", `${hm(s.pause_min)} Std.`]);
  zeilen.push(["Saldo in diesem Monat", mitVorzeichen(s.saldo_min)],
    ["Wochensoll", blatt.person.wochensoll_text], ["Tagessoll", `${hm(s.tagessoll_min)} Std.`]);

  const liste = $("saldo-liste");
  liste.replaceChildren();
  for (const [name, wert] of zeilen) {
    const zeile = neu("div");
    zeile.append(neu("dt", name), neu("dd", wert));
    liste.append(zeile);
  }
  $("saldo-hinweis").textContent =
    `Gerechnet bis ${datumAnzeige(s.stichtag)}. Ein Tag zählt, sobald Sie etwas für ihn eintragen oder der Dienstplan ihn füllt.`;
}

function zeigeWochen(blatt) {
  const box = $("wochen");
  box.replaceChildren();
  $("leer").hidden = blatt.wochen.length > 0;
  for (const w of blatt.wochen) {
    const sektion = neu("section", undefined, "week");
    const titel = neu("h3", `KW ${w.kw}: ${datumTM(w.von)} bis ${datumTM(w.bis)}`);
    titel.id = `kw-${w.montag}`;
    sektion.setAttribute("aria-labelledby", titel.id);

    const summe = neu("p", undefined, "week__sum");
    const diff = neu("span", `Differenz ${kurzVorzeichen(w.saldo_min)}`, w.saldo_min > 0 ? "plus" : w.saldo_min < 0 ? "minus" : "");
    summe.append(neu("span", `Soll ${hm(w.soll_min)}`), neu("span", `Ist ${hm(w.ist_min)}`), diff);

    const tage = neu("ul", undefined, "days");
    for (const t of w.tage) tage.append(tagZeile(t));
    sektion.append(titel, summe, tage);
    box.append(sektion);
  }
}

function tagZeile(t) {
  const li = neu("li", undefined, "day");
  const kopf = neu("div", undefined, "day__head");
  const name = neu("h4", datumKurz(t.datum));
  if (t.feiertag) name.append(" ", neu("span", t.feiertag, "badge"));
  /* Die Tagessumme steht nur da, wo sie mehr sagt als der einzelne Eintrag */
  if (t.eintraege.length !== 1 || t.pause_min > 0) kopf.append(name, neu("span", `${hm(t.ist_min)} Std.`));
  else kopf.append(name);
  li.append(kopf);
  if (t.pause_min > 0) li.append(neu("p", `Pause ${hm(t.pause_min)} Std. abgezogen (nach mehr als 6 Std. Kernzeit).`, "muted"));
  if (t.eintraege.length === 0) {
    li.append(neu("p", "Kein Eintrag", "muted"));
    return li;
  }
  const liste = neu("ul", undefined, "entries");
  for (const e of t.eintraege) liste.append(eintragZeile(e, t));
  li.append(liste);
  return li;
}

function eintragZeile(e, tag) {
  const abwesend = ABWESEND.includes(e.art);
  const li = neu("li", undefined, "entry" + (abwesend ? " entry--abwesend" : ""));
  const kopf = neu("p", undefined, "entry__head");
  kopf.append(neu("span", ARTEN[e.art] + (e.quelle === "plan" ? " (Dienstplan)" : "")), neu("span", `${hm(e.minuten)} Std.`));

  const text = e.art === "ausgleich" ? "Plusstunden werden abgebaut, das Soll bleibt"
    : abwesend ? "Tagessoll wird gutgeschrieben" : `${e.von} bis ${e.bis} Uhr`;
  li.append(kopf, neu("p", e.bemerkung ? `${text}. ${e.bemerkung}` : `${text}.`, "entry__meta"));

  if (zeiten.schreiben) {
    const beschriftung = `${datumKurz(tag.datum)} ${ARTEN[e.art]}`;
    const aendern = neu("button", "Bearbeiten", "btn btn--secondary btn--small");
    aendern.type = "button";
    aendern.setAttribute("aria-label", `Bearbeiten: ${beschriftung}`);
    aendern.addEventListener("click", () => bearbeiten(e));
    const loeschen = neu("button", "Löschen", "btn btn--danger btn--small");
    loeschen.type = "button";
    loeschen.setAttribute("aria-label", `Löschen: ${beschriftung}`);
    loeschen.addEventListener("click", () => loescheEintrag(e));
    const aktionen = neu("div", undefined, "entry__actions");
    aktionen.append(aendern, loeschen);
    li.append(aktionen);
  }
  return li;
}

function zeigeProtokoll(zeilen) {
  const ul = $("protokoll");
  ul.replaceChildren();
  if (zeilen.length === 0) ul.append(neu("li", "Noch keine Änderungen."));
  for (const z of zeilen) {
    const [tag, uhrzeit] = z.zeitpunkt.split("T"); // deutsche Zeit, so gespeichert
    const li = neu("li");
    li.append(neu("p", `${datumAnzeige(tag)}, ${uhrzeit.slice(0, 5)} Uhr, ${z.von_name}: ${z.aktion}.`));
    if (z.alt) li.append(neu("p", `Vorher: ${z.alt}`, "muted"));
    if (z.neu) li.append(neu("p", `Nachher: ${z.neu}`, "muted"));
    ul.append(li);
  }
}

/* ---------- Formular ---------- */
function abwesenheitHinweis() {
  const art = $("art").value;
  const abwesend = ABWESEND.includes(art);
  $("zeit-felder").hidden = abwesend;
  const hinweis = $("abwesenheit-hinweis");
  hinweis.hidden = !abwesend;
  if (!abwesend) return;
  const soll = zeiten.tagessoll ? `${hm(zeiten.tagessoll)} Std.` : "das Tagessoll";
  hinweis.textContent = art === "ausgleich"
    ? `Freizeitausgleich baut Plusstunden ab: Es wird nichts gutgeschrieben, das Soll von ${soll} bleibt.`
    : `Es wird automatisch das Tagessoll von ${soll} gutgeschrieben. Die Dienstplanzeit des Tages wird ersetzt.`;
}

/* Zeigt unter dem Datum den Wochentag, damit man sofort sieht, ob es stimmt. */
function datumHilfe() {
  const text = $("datum").value.trim();
  const n = normDatum(text);
  $("datum-hilfe").textContent = !text ? ""
    : n ? iso(n).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })
      : "Bitte so schreiben: 08.12.2026";
}

function formularZuruecksetzen() {
  zeiten.bearbeiteId = null;
  $("eintrag-form").reset();
  $("datum").value = datumAnzeige(zeiten.monat === heuteMonat() ? heuteIso() : `${zeiten.monat}-01`);
  datumHilfe();
  $("form-titel").textContent = "Zeit eintragen";
  $("speichern").textContent = "Eintrag speichern";
  $("abbrechen").hidden = true;
  fehlerZuruecksetzen("eintrag-form", "form-fehler");
  abwesenheitHinweis();
}

function bearbeiten(e) {
  zeiten.bearbeiteId = e.id;
  $("datum").value = datumAnzeige(e.datum);
  datumHilfe();
  $("art").value = e.art;
  $("von").value = e.von || "";
  $("bis").value = e.bis || "";
  $("bemerkung").value = e.bemerkung;
  $("form-titel").textContent = "Eintrag bearbeiten";
  $("speichern").textContent = "Änderung speichern";
  $("abbrechen").hidden = false;
  fehlerZuruecksetzen("eintrag-form", "form-fehler");
  abwesenheitHinweis();
  meldung("Eintrag zum Bearbeiten geladen.");
  $("datum").scrollIntoView({ block: "center" });
  $("datum").focus();
}

async function speichern(ereignis) {
  ereignis.preventDefault();
  fehlerZuruecksetzen("eintrag-form", "form-fehler");
  const daten = { datum: normDatum($("datum").value), art: $("art").value, von: null, bis: null, bemerkung: $("bemerkung").value };
  if (!daten.datum) return zeigeFormFehler("form-fehler", { fehler: "Bitte geben Sie das Datum so ein: 08.12.2026.", feld: "datum" });
  if (!ABWESEND.includes(daten.art)) {
    daten.von = normUhrzeit($("von").value);
    daten.bis = normUhrzeit($("bis").value);
    if (!daten.von) return zeigeFormFehler("form-fehler", { fehler: "Bitte geben Sie die Startzeit so ein: 08:30 (24-Stunden-Uhr).", feld: "von" });
    if (!daten.bis) return zeigeFormFehler("form-fehler", { fehler: "Bitte geben Sie die Endzeit so ein: 13:00 (24-Stunden-Uhr).", feld: "bis" });
  }
  try {
    const bearbeitet = Boolean(zeiten.bearbeiteId);
    if (bearbeitet) await api("PUT", `/api/entries/${zeiten.bearbeiteId}`, daten);
    else await api("POST", `${personPfad()}/entries`, daten);
    zeiten.monat = daten.datum.slice(0, 7);
    formularZuruecksetzen();
    await ladeZeiten();
    meldung(bearbeitet ? "Änderung gespeichert." : "Eintrag gespeichert.");
  } catch (f) {
    if (f.status === 401) return zeigeLogin("Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.");
    zeigeFormFehler("form-fehler", f, "Der Eintrag konnte nicht gespeichert werden.");
  }
}

async function loescheEintrag(e) {
  const tag = datumAnzeige(e.datum);
  if (!confirm(`Eintrag vom ${tag} (${ARTEN[e.art]}) wirklich löschen? Die Löschung bleibt im Änderungsprotokoll sichtbar.`)) return;
  try {
    await api("DELETE", `/api/entries/${e.id}`);
    formularZuruecksetzen();
    await ladeZeiten();
    meldung("Eintrag gelöscht.");
  } catch (f) {
    meldung(f.fehler || "Der Eintrag konnte nicht gelöscht werden.");
  }
}

function monatWechseln(schritt) {
  const [j, m] = zeiten.monat.split("-").map(Number);
  const d = new Date(j, m - 1 + schritt, 1);
  zeiten.monat = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  if (!zeiten.bearbeiteId) formularZuruecksetzen();
  meldung("");
  ladeZeiten();
}

function bindeZeiten() {
  $("eintrag-form").addEventListener("submit", speichern);
  $("abbrechen").addEventListener("click", () => { formularZuruecksetzen(); meldung("Bearbeiten abgebrochen."); });
  $("art").addEventListener("change", abwesenheitHinweis);
  $("datum").addEventListener("input", datumHilfe);
  $("monat-zurueck").addEventListener("click", () => monatWechseln(-1));
  $("monat-vor").addEventListener("click", () => monatWechseln(1));
  $("person").addEventListener("change", (e) => { zeiten.person = e.target.value; formularZuruecksetzen(); ladeZeiten(); });
}
