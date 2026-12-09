"use strict";

/* Darstellung: "auto" folgt dem System, "light"/"dark" überschreibt es.
   Wird im <head> ohne defer geladen, damit die Seite nicht kurz in der
   falschen Farbe aufblitzt. localStorage ist nur eine Komfortfunktion. */
(function () {
  const SCHLUESSEL = "kita-darstellung";
  const root = document.documentElement;

  function lesen() {
    try { return localStorage.getItem(SCHLUESSEL) || "auto"; } catch { return "auto"; }
  }

  function anwenden(wert) {
    if (wert === "light" || wert === "dark") root.setAttribute("data-theme", wert);
    else root.removeAttribute("data-theme");
  }

  anwenden(lesen());

  document.addEventListener("DOMContentLoaded", function () {
    const auswahl = document.getElementById("darstellung");
    if (!auswahl) return;
    auswahl.value = lesen();
    auswahl.addEventListener("change", function () {
      anwenden(auswahl.value);
      try { localStorage.setItem(SCHLUESSEL, auswahl.value); } catch { /* Speichern nicht möglich, ok */ }
    });
  });
})();
