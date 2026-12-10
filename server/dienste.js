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
    const nach = eintraegeNachTag(user.id, erster, letzter);
    const feier = R.feiertage(erster.getUTCFullYear());

    /* Gezeigt wird jeder Tag mit Einträgen und jeder Arbeitstag bis heute, auch ohne Eintrag. */
    const zeigen = (tag, zeilen) => tag >= erster && tag <= letzter
      && (zeilen.length > 0 || (R.istArbeitstag(user, tag) && start <= tag && tag <= heute()));

    const wochen = [];
    for (let montag = R.plusTage(erster, -R.wochentag(erster)); montag <= letzter; montag = R.plusTage(montag, 7)) {
      const tage = [];
      const gezaehlt = []; // nur diese Tage gehen in die Wochensumme ein
      for (let i = 0; i < 7; i++) {
        const tag = R.plusTage(montag, i);
        const zeilen = nach.get(R.iso(tag)) || [];
        if (!zeigen(tag, zeilen)) continue;
        const arbeit = R.istArbeitstag(user, tag);
        const zaehlt = start <= tag && tag <= grenze;
        const werte = R.tageswerte(user, zeilen);
        const t = {
          datum: R.iso(tag), wochentag: i, arbeitstag: arbeit, feiertag: feier[R.iso(tag)] || null,
          soll_min: arbeit && zaehlt ? ts : 0, ist_min: werte.ist, pause_min: werte.pause,
          eintraege: zeilen.map((z) => eintragAlsDict(z, ts)),
        };
        tage.push(t);
        if (zaehlt) gezaehlt.push(t);
      }
      if (tage.length === 0) continue;
      const summe = (feld) => gezaehlt.reduce((s, t) => s + t[feld], 0);
      const von = R.maxD(montag, erster);
      wochen.push({
        kw: R.kalenderwoche(montag), montag: R.iso(montag), von: R.iso(von),
        bis: R.iso(R.maxD(von, R.minD(R.plusTage(montag, 4), letzter))),
        soll_min: summe("soll_min"), ist_min: summe("ist_min"), pause_min: summe("pause_min"),
        saldo_min: summe("ist_min") - summe("soll_min"), tage,
      });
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
    const start = R.datum(user.start_datum);
    const h = heute();
    if (user.rolle === "traeger" || !user.arbeitstage || h < start) return 0;

    /* Tage mit Kernzeit, Fortbildung oder Abwesenheit bleiben unberührt. */
    const sperrend = ["kern", "fortbildung", ...R.ABWESEND];
    const belegt = new Set(alle(
      `SELECT DISTINCT datum FROM eintraege WHERE user_id=? AND datum BETWEEN ? AND ?
       AND art IN (${sperrend.map(() => "?").join(",")})`, user.id, R.iso(start), R.iso(h), ...sperrend,
    ).map((z) => z.datum));

    const plan = {}; // Wochentag -> [[von, bis], ...]
    for (const z of alle("SELECT wochentag, von, bis FROM dienstplan WHERE user_id=? ORDER BY von", user.id)) {
      (plan[z.wochentag] ||= []).push([z.von, z.bis]);
    }

    return transaktion(() => {
      let angelegt = 0;
      for (let tag = start; tag <= h; tag = R.plusTage(tag, 1)) {
        const datum = R.iso(tag);
        const neu = lauf("INSERT OR IGNORE INTO plan_tage VALUES (?,?)", user.id, datum).changes === 1;
        if (!neu || belegt.has(datum) || !R.istArbeitstag(user, tag)) continue;

        const feiertag = R.feiertage(tag.getUTCFullYear())[datum];
        const zeilen = feiertag
          ? [["feiertag", null, null, feiertag]]
          : (plan[R.wochentag(tag)] || []).map(([von, bis]) => ["kern", von, bis, ""]);
        for (const [art, von, bis, bemerkung] of zeilen) {
          lauf("INSERT INTO eintraege (user_id,datum,von,bis,art,bemerkung,quelle) VALUES (?,?,?,?,?,?,'plan')",
            user.id, datum, von, bis, art, bemerkung);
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
      userId, eintragId, R.jetztBerlin(), vonName, aktion, alt, neu);
  }

  function pruefeUeberschneidung(w, andere) {
    if (!w.von) return;
    const a = R.minuten(w.von), b = R.minuten(w.bis);
    const z = andere.find((x) => x.von && R.minuten(x.von) < b && a < R.minuten(x.bis));
    if (z) {
      throw new ApiFehler(422, `Die Zeit überschneidet sich mit ${z.von}–${z.bis} (${R.ART_TEXT[z.art]}). `
        + "Bitte den vorhandenen Eintrag korrigieren.", "von");
    }
  }

  /* An einem Tag mit Abwesenheit gibt es keine Kernzeit, und umgekehrt. */
  function pruefeAbwesenheit(w, andere) {
    const abwesenheit = andere.find((x) => R.ABWESEND.has(x.art));
    if (R.ABWESEND.has(w.art)) {
      if (abwesenheit) throw new ApiFehler(422, `An diesem Tag ist bereits ${R.ART_TEXT[abwesenheit.art]} eingetragen.`, "art");
      if (andere.some((x) => x.art === "kern")) {
        throw new ApiFehler(422, "Für diesen Tag gibt es schon Kernzeit. Bitte zuerst diesen Eintrag löschen.", "art");
      }
    } else if (w.art === "kern" && abwesenheit) {
      throw new ApiFehler(422, "An diesem Tag ist schon eine Abwesenheit eingetragen.", "art");
    }
  }

  /* Prüft einen neuen Eintrag gegen die Einträge desselben Tages. Gibt die Dienstplan-Kernzeit
     zurück, die er ersetzt (Abwesenheit, Fortbildung). */
  function pruefeKonflikte(user, w, ausserId = 0) {
    const gleiche = alle("SELECT * FROM eintraege WHERE user_id=? AND datum=? AND id!=?", user.id, w.datum, ausserId);
    const ersetzbar = R.ERSETZEND.has(w.art) ? gleiche.filter((z) => z.quelle === "plan" && z.art === "kern") : [];
    const andere = gleiche.filter((z) => !ersetzbar.includes(z));
    pruefeUeberschneidung(w, andere);
    pruefeAbwesenheit(w, andere);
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
