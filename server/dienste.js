"use strict";

/* Fachlogik mit Datenbankzugriff: Salden, Monatsblatt, Dienstplan-Vorausfüllung, Konfliktprüfung. */

const R = require("./rechnen");
const { ApiFehler } = R;

function erzeugeDienste(db) {
  const alle = (sql, ...p) => db.prepare(sql).all(...p);
  const eine = (sql, ...p) => db.prepare(sql).get(...p);
  const lauf = (sql, ...p) => db.prepare(sql).run(...p);

  /* Alles oder nichts. Der Code zwischen BEGIN und COMMIT ist synchron, es kann also
     nichts dazwischenfunken. */
  function transaktion(fn) {
    db.exec("BEGIN");
    try {
      const ergebnis = fn();
      db.exec("COMMIT");
      return ergebnis;
    } catch (fehler) {
      db.exec("ROLLBACK");
      throw fehler;
    }
  }

  const heute = () => R.datum(R.uhr.heute());

  /* Zeitpunkt in Ortszeit ohne Zeitzone, so zeigt ihn die Oberfläche richtig an. */
  function jetztLokal() {
    const n = new Date();
    const z = (x) => String(x).padStart(2, "0");
    return `${R.lokalIso(n)}T${z(n.getHours())}:${z(n.getMinutes())}:${z(n.getSeconds())}`;
  }

  /* ---------- Rechnen ---------- */
  function eintraegeNachTag(userId, von, bis) {
    const nach = new Map();
    const zeilen = alle("SELECT * FROM eintraege WHERE user_id=? AND datum BETWEEN ? AND ? ORDER BY datum, von",
      userId, R.iso(von), R.iso(bis));
    for (const z of zeilen) {
      if (!nach.has(z.datum)) nach.set(z.datum, []);
      nach.get(z.datum).push(z);
    }
    return nach;
  }

  /* Ist, Soll und Pausenabzug für von..bis (einschließlich), erst ab dem Startdatum. */
  function berechne(user, von, bis) {
    von = R.maxD(von, R.datum(user.start_datum));
    if (bis < von) return { ist: 0, soll: 0, pause: 0 };
    const nach = eintraegeNachTag(user.id, von, bis);
    const ts = R.tagessoll(user);
    let soll = 0, ist = 0, pause = 0;
    for (let tag = von; tag <= bis; tag = R.plusTage(tag, 1)) {
      if (R.istArbeitstag(user, tag)) soll += ts;
      const t = R.tageswerte(user, nach.get(R.iso(tag)) || []);
      ist += t.ist;
      pause += t.pause;
    }
    return { ist, soll, pause };
  }

  /* Heute zählt erst, wenn für heute etwas eingetragen ist (Eintrag am Tagesende). */
  function stichtag(userId) {
    const h = heute();
    const vorhanden = eine("SELECT 1 AS x FROM eintraege WHERE user_id=? AND datum=?", userId, R.iso(h));
    return vorhanden ? h : R.plusTage(h, -1);
  }

  function monatssaldo(user, monat) {
    planNachtragen(user);
    const [erster, letzter] = R.monatGrenzen(monat);
    const grenze = stichtag(user.id);
    const start = R.datum(user.start_datum);
    const vorher = berechne(user, start, R.minD(R.plusTage(erster, -1), grenze));
    const uebertrag = user.uebertrag_start_min + vorher.ist - vorher.soll;
    const w = berechne(user, erster, R.minD(letzter, grenze));
    const saldo = w.ist - w.soll;
    return {
      monat, stichtag: R.iso(grenze), tagessoll_min: R.tagessoll(user), uebertrag_min: uebertrag,
      soll_min: w.soll, ist_min: w.ist, pause_min: w.pause, saldo_min: saldo, gesamt_min: uebertrag + saldo,
    };
  }

  const eintragAlsDict = (z, ts) => ({
    id: z.id, datum: z.datum, von: z.von, bis: z.bis, art: z.art, bemerkung: z.bemerkung,
    quelle: z.quelle, minuten: R.dauerEintrag(z, ts),
  });

  /* Alles für die Monatsansicht und den Ausdruck: Wochen, Tage, Salden. */
  function monatsblatt(user, monat) {
    planNachtragen(user);
    const [erster, letzter] = R.monatGrenzen(monat);
    const grenze = stichtag(user.id);
    const start = R.datum(user.start_datum);
    const ts = R.tagessoll(user);
    const heuteD = heute();
    const nach = eintraegeNachTag(user.id, erster, letzter);
    const feier = R.feiertage(erster.getUTCFullYear());
    const wochen = [];
    for (let montag = R.plusTage(erster, -R.wochentag(erster)); montag <= letzter; montag = R.plusTage(montag, 7)) {
      const tage = [];
      let soll = 0, ist = 0, pause = 0;
      for (let i = 0; i < 7; i++) {
        const tag = R.plusTage(montag, i);
        if (tag < erster || tag > letzter) continue;
        const zeilen = nach.get(R.iso(tag)) || [];
        const arbeit = R.istArbeitstag(user, tag);
        if (zeilen.length === 0 && !(arbeit && start <= tag && tag <= heuteD)) continue;
        const zaehlt = start <= tag && tag <= grenze;
        const t = R.tageswerte(user, zeilen);
        const tSoll = arbeit && zaehlt ? ts : 0;
        if (zaehlt) { soll += tSoll; ist += t.ist; pause += t.pause; }
        tage.push({
          datum: R.iso(tag), wochentag: i, arbeitstag: arbeit, feiertag: feier[R.iso(tag)] || null,
          soll_min: tSoll, ist_min: t.ist, pause_min: t.pause, eintraege: zeilen.map((z) => eintragAlsDict(z, ts)),
        });
      }
      if (tage.length) {
        const von = R.maxD(montag, erster);
        wochen.push({
          kw: R.kalenderwoche(montag), montag: R.iso(montag), von: R.iso(von),
          bis: R.iso(R.maxD(von, R.minD(R.plusTage(montag, 4), letzter))),
          soll_min: soll, ist_min: ist, pause_min: pause, saldo_min: ist - soll, tage,
        });
      }
    }
    return {
      person: {
        id: user.id, name: user.name, tagessoll_min: ts,
        wochensoll_text: `${R.hm(user.kern_woche_min)} + ${R.hm(user.verfuegung_woche_min)}`,
      },
      monat, wochen, saldo: monatssaldo(user, monat),
    };
  }

  /* Trägt die festen Zeiten (Dienstplan) und Feiertage für alle Arbeitstage bis heute einmalig
     ein. Idempotent: Jeder Tag wird nur einmal bearbeitet (Tabelle plan_tage), später gelöschte
     oder geänderte Einträge kommen nicht zurück. */
  function planNachtragen(user) {
    if (user.rolle === "traeger" || !user.arbeitstage) return 0;
    const start = R.datum(user.start_datum);
    const h = heute();
    if (h < start) return 0;
    const belegt = new Map();
    for (const z of alle("SELECT datum, art FROM eintraege WHERE user_id=? AND datum BETWEEN ? AND ?",
      user.id, R.iso(start), R.iso(h))) {
      if (!belegt.has(z.datum)) belegt.set(z.datum, new Set());
      belegt.get(z.datum).add(z.art);
    }
    const plan = new Map();
    for (const z of alle("SELECT wochentag, von, bis FROM dienstplan WHERE user_id=? ORDER BY von", user.id)) {
      if (!plan.has(z.wochentag)) plan.set(z.wochentag, []);
      plan.get(z.wochentag).push([z.von, z.bis]);
    }
    const sperrend = new Set([...R.ABWESEND, "kern", "fortbildung"]);
    return transaktion(() => {
      let angelegt = 0;
      for (let tag = start; tag <= h; tag = R.plusTage(tag, 1)) {
        const d = R.iso(tag);
        const neu = lauf("INSERT OR IGNORE INTO plan_tage VALUES (?,?)", user.id, d).changes === 1;
        const frei = ![...(belegt.get(d) || [])].some((art) => sperrend.has(art));
        if (!neu || !R.istArbeitstag(user, tag) || !frei) continue;
        const name = R.feiertage(tag.getUTCFullYear())[d];
        if (name) {
          lauf("INSERT INTO eintraege (user_id,datum,art,bemerkung,quelle) VALUES (?,?,?,?,'plan')", user.id, d, "feiertag", name);
          angelegt++;
          continue;
        }
        for (const [von, bis] of plan.get(R.wochentag(tag)) || []) {
          lauf("INSERT INTO eintraege (user_id,datum,von,bis,art,quelle) VALUES (?,?,?,?,'kern','plan')", user.id, d, von, bis);
          angelegt++;
        }
      }
      return angelegt;
    });
  }

  /* ---------- Einträge: Konflikte, Protokoll ---------- */
  function beschreibe(z) {
    const zeit = z.von ? ` ${z.von}–${z.bis}` : "";
    const text = `${R.datumDe(R.datum(z.datum))} ${R.ART_TEXT[z.art]}${zeit}`;
    return z.bemerkung ? `${text} (${z.bemerkung})` : text;
  }

  function protokolliere(userId, eintragId, aktion, vonName, alt = null, neu = null) {
    lauf("INSERT INTO log (user_id, eintrag_id, zeitpunkt, von_name, aktion, alt, neu) VALUES (?,?,?,?,?,?,?)",
      userId, eintragId, jetztLokal(), vonName, aktion, alt, neu);
  }

  /* Überschneidungen und Abwesenheiten prüfen. Gibt die Dienstplan-Einträge zurück, die der
     neue Eintrag ersetzt (Abwesenheit, Fortbildung). */
  function pruefeKonflikte(user, w, ausserId = 0) {
    const gleiche = alle("SELECT * FROM eintraege WHERE user_id=? AND datum=? AND id!=?", user.id, w.datum, ausserId);
    const ersetzbar = R.ERSETZEND.has(w.art) ? gleiche.filter((z) => z.quelle === "plan" && z.art === "kern") : [];
    const ids = new Set(ersetzbar.map((z) => z.id));
    const uebrige = gleiche.filter((z) => !ids.has(z.id));
    if (w.von) {
      const a = R.minuten(w.von), b = R.minuten(w.bis);
      for (const z of uebrige) {
        if (z.von && R.minuten(z.von) < b && a < R.minuten(z.bis)) {
          throw new ApiFehler(422, `Die Zeit überschneidet sich mit ${z.von}–${z.bis} (${R.ART_TEXT[z.art]}). `
            + "Bitte den vorhandenen Eintrag korrigieren.", "von");
        }
      }
    }
    if (R.ABWESEND.has(w.art)) {
      for (const z of uebrige) {
        if (R.ABWESEND.has(z.art)) throw new ApiFehler(422, `An diesem Tag ist bereits ${R.ART_TEXT[z.art]} eingetragen.`, "art");
        if (z.art === "kern") throw new ApiFehler(422, "Für diesen Tag gibt es schon Kernzeit. Bitte zuerst diesen Eintrag löschen.", "art");
      }
    }
    if (w.art === "kern" && uebrige.some((z) => R.ABWESEND.has(z.art))) {
      throw new ApiFehler(422, "An diesem Tag ist schon eine Abwesenheit eingetragen.", "art");
    }
    return ersetzbar;
  }

  function ersetze(user, zeilen, vonName) {
    for (const z of zeilen) {
      lauf("DELETE FROM eintraege WHERE id=?", z.id);
      protokolliere(user.id, z.id, "Dienstplanzeit ersetzt", vonName, beschreibe(z));
    }
  }

  /* ---------- Personen ---------- */
  function profil(u) {
    const plan = alle("SELECT wochentag, von, bis FROM dienstplan WHERE user_id=? ORDER BY wochentag, von", u.id)
      .map((p) => ({ wochentag: p.wochentag, von: p.von, bis: p.bis }));
    return {
      id: u.id, benutzername: u.benutzername, name: u.name, rolle: u.rolle,
      kern_woche: R.hm(u.kern_woche_min), verfuegung_woche: R.hm(u.verfuegung_woche_min),
      arbeitstage: [...u.arbeitstage].map(Number), start_datum: u.start_datum,
      uebertrag_start: R.hm(u.uebertrag_start_min, true), tagessoll_min: R.tagessoll(u), dienstplan: plan,
    };
  }

  function beschreibePerson(u) {
    const plan = eine("SELECT COUNT(*) AS n FROM dienstplan WHERE user_id=?", u.id).n;
    const tage = [...u.arbeitstage].map((x) => R.TAGE_KURZ[Number(x)]).join(", ") || "-";
    return `${u.name}, ${R.ROLLEN_TEXT[u.rolle]}, Kernzeit ${R.hm(u.kern_woche_min)}, Verfügungszeit `
      + `${R.hm(u.verfuegung_woche_min)}, Arbeitstage ${tage}, Start ${u.start_datum}, `
      + `Startsaldo ${R.hm(u.uebertrag_start_min, true)}, ${plan} Dienstplanzeiten`;
  }

  function schreibeDienstplan(userId, plan) {
    lauf("DELETE FROM dienstplan WHERE user_id=?", userId);
    for (const [tag, von, bis] of plan) {
      lauf("INSERT INTO dienstplan (user_id,wochentag,von,bis) VALUES (?,?,?,?)", userId, tag, von, bis);
    }
  }

  return {
    alle, eine, lauf, transaktion, heute, berechne, stichtag, monatssaldo, monatsblatt, planNachtragen,
    eintragAlsDict, beschreibe, protokolliere, pruefeKonflikte, ersetze, profil, beschreibePerson, schreibeDienstplan,
  };
}

module.exports = { erzeugeDienste };
