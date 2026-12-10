"use strict";

/* Start, Anmeldung, Navigation zwischen den Ansichten. */

const ANSICHTEN = { zeiten: "ansicht-zeiten", verwaltung: "ansicht-verwaltung", konto: "ansicht-konto" };
let aktuelleAnsicht = "zeiten";
let zeitenGestartet = false;

function zeigeLogin(text) {
  sitzung.ich = null;
  zeitenGestartet = false;
  for (const id of Object.values(ANSICHTEN)) $(id).hidden = true;
  $("hauptnav").hidden = true;
  $("benutzer-bereich").hidden = true;
  $("login-ansicht").hidden = false;
  meldung(text || "");
}

async function zeigeAnsicht(name) {
  aktuelleAnsicht = name;
  for (const [n, id] of Object.entries(ANSICHTEN)) $(id).hidden = n !== name;
  for (const schalter of document.querySelectorAll(".nav__btn")) {
    if (schalter.dataset.ansicht === name) schalter.setAttribute("aria-current", "page");
    else schalter.removeAttribute("aria-current");
  }
  meldung("");
  if (name === "zeiten") {
    if (!zeitenGestartet) { zeitenGestartet = true; await startZeiten(sitzung.ich); }
    else await ladeZeiten();
  }
  if (name === "verwaltung") await ladeVerwaltung();
  $("inhalt").focus({ preventScroll: true });
}

async function nachLogin(ich) {
  sitzung.ich = ich;
  $("login-ansicht").hidden = true;
  $("hauptnav").hidden = false;
  $("nav-verwaltung").hidden = ich.rolle !== "admin";
  $("benutzer-bereich").hidden = false;
  $("benutzer-name").textContent = `${ich.name} (${ROLLEN[ich.rolle]})`;
  await zeigeAnsicht("zeiten");
}

async function anmelden(ereignis) {
  ereignis.preventDefault();
  const fehler = $("login-fehler");
  fehler.hidden = true;
  $("passwort").removeAttribute("aria-invalid");
  try {
    const ich = await api("POST", "/api/session", { benutzername: $("benutzername").value, passwort: $("passwort").value });
    $("login-form").reset();
    await nachLogin(ich);
  } catch (f) {
    fehler.textContent = f.fehler || "Die Anmeldung hat nicht geklappt.";
    fehler.hidden = false;
    $("passwort").setAttribute("aria-invalid", "true");
    $("passwort").focus();
  }
}

async function abmelden() {
  await api("DELETE", "/api/session").catch(() => {});
  zeigeLogin("Sie sind abgemeldet.");
  $("benutzername").focus();
}

async function passwortAendern(ereignis) {
  ereignis.preventDefault();
  fehlerZuruecksetzen("passwort-form", "pw-fehler");
  try {
    await api("POST", "/api/passwort", { alt: $("pw-alt").value, neu: $("pw-neu").value });
    $("passwort-form").reset();
    meldung("Ihr Passwort wurde geändert.");
  } catch (f) {
    zeigeFormFehler("pw-fehler", f, "Das Passwort konnte nicht geändert werden.", { alt: "pw-alt", neu: "pw-neu" });
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  $("login-form").addEventListener("submit", anmelden);
  $("abmelden").addEventListener("click", abmelden);
  $("passwort-form").addEventListener("submit", passwortAendern);
  for (const schalter of document.querySelectorAll(".nav__btn")) {
    schalter.addEventListener("click", () => zeigeAnsicht(schalter.dataset.ansicht));
  }
  bindeZeiten();
  bindeVerwaltung();
  try {
    await nachLogin(await api("GET", "/api/session"));
  } catch {
    zeigeLogin();
  }
});
