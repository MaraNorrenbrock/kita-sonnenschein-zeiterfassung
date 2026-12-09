"use strict";

/* Druckansicht: Monatsbogen im Aufbau des Papier-Arbeitszeitbogens der Kita. */


function tagZelle(t, datum, monatsErster, monatsLetzter) {
  const td = neu("td");
  const innen = neu("div", undefined, "tag");
  const aussen = datum < monatsErster || datum > monatsLetzter;
  if (aussen) { td.className = "aus"; td.append(innen); return td; }
  innen.append(neu("span", String(datum.getDate()), "tag__nr"));
  if (t) {
    const liste = neu("ul", undefined, "tag__zeiten");
    for (const e of t.eintraege) {
      let text;
      if (e.art === "kern") text = `${e.von}–${e.bis}`;
      else if (ABWESEND.includes(e.art)) text = e.art === "feiertag" && e.bemerkung ? e.bemerkung : ARTEN[e.art];
      else text = `${e.von}–${e.bis} (${ARTEN[e.art]})`;
      liste.append(neu("li", text));
    }
    innen.append(liste);
    if (t.eintraege.length) innen.append(neu("span", hm(t.ist_min), "tag__summe"));
  }
  td.append(innen);
  return td;
}

function zeichne(blatt, profil) {
  const [j, m] = blatt.monat.split("-").map(Number);
  const erster = new Date(j, m - 1, 1);
  const letzter = new Date(j, m, 0);
  const monatName = erster.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  $("titel").textContent = `Arbeitszeitbogen ${monatName}`;
  document.title = `Arbeitszeitbogen ${monatName} – ${blatt.person.name}`;
  $("k-name").textContent = blatt.person.name;
  $("k-woche").textContent = `${profil.kern_woche} + ${profil.verfuegung_woche} Std.`;
  $("k-uebertrag").textContent = kurzVorzeichen(blatt.saldo.uebertrag_min);

  const mitWochenende = blatt.wochen.some((w) => w.tage.some((t) => t.wochentag >= 5));
  const spalten = mitWochenende ? 7 : 5;
  const kopf = neu("tr");
  for (let i = 0; i < spalten; i++) kopf.append(neu("th", TAGE[i]));
  for (const name of ["Soll", "Ist", "Differenz"]) kopf.append(neu("th", name, "zahl"));
  $("kopfzeile").replaceChildren(kopf);

  const zeilen = $("zeilen");
  zeilen.replaceChildren();
  for (const w of blatt.wochen) {
    const tr = neu("tr");
    const montag = iso(w.montag);
    for (let i = 0; i < spalten; i++) {
      const datum = new Date(montag.getFullYear(), montag.getMonth(), montag.getDate() + i);
      const t = w.tage.find((x) => x.wochentag === i);
      tr.append(tagZelle(t, datum, erster, letzter));
    }
    tr.append(neu("td", hm(w.soll_min), "zahl"), neu("td", hm(w.ist_min), "zahl"),
      neu("td", kurzVorzeichen(w.saldo_min), "zahl " + (w.saldo_min > 0 ? "plus" : w.saldo_min < 0 ? "minus" : "")));
    zeilen.append(tr);
  }

  const s = blatt.saldo;
  $("f-soll").textContent = `${hm(s.soll_min)} Std.`;
  $("f-ist").textContent = `${hm(s.ist_min)} Std.`;
  $("f-saldo").textContent = kurzVorzeichen(s.saldo_min);
  $("f-gesamt").textContent = kurzVorzeichen(s.gesamt_min);
  $("bogen").hidden = false;
}

document.addEventListener("DOMContentLoaded", async () => {
  $("drucken").addEventListener("click", () => window.print());
  const p = new URLSearchParams(location.search);
  const person = /^(me|\d+)$/.test(p.get("person") || "") ? p.get("person") : "me";
  const monat = /^\d{4}-(0[1-9]|1[0-2])$/.test(p.get("monat") || "") ? p.get("monat") : heuteMonat();
  try {
    const [blatt, profil] = await Promise.all([
      api("GET", `/api/users/${person}/blatt?monat=${monat}`), api("GET", `/api/users/${person}`),
    ]);
    zeichne(blatt, profil);
  } catch (f) {
    meldung(f.status === 401 ? "Bitte melden Sie sich zuerst in der App an." : (f.fehler || "Der Bogen konnte nicht geladen werden."));
  }
});
