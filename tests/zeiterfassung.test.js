"use strict";

/* Automatische Tests. Start: npm test

   Die Zahlen stammen aus den Arbeitszeitbögen Januar und Mai 2026 der Kita (von Hand
   nachgerechnet) und aus dem Interview (27 Std. / 5 Tage = 5:24). */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const R = require("../server/rechnen");
const { erstelleServer, MAX_FEHLVERSUCHE } = require("../server/app");
const { hashSync } = require("../server/passwort");
const { oeffneDb } = require("../server/schema");

const PASSWORT = "passwort-12345";
const HASH = hashSync(PASSWORT); // einmal rechnen, alle Test-Personen teilen ihn
const ORIGINAL_HEUTE = R.uhr.heute;
const MO_FR = [0, 1, 2, 3, 4].map((t) => [t, "08:00", "13:00"]);

/* Kleiner HTTP-Client, der das Sitzungs-Cookie behält. */
class Client {
  constructor(basis) { this.basis = basis; this.cookie = ""; }

  async anfrage(methode, pfad, body, typ = "application/json") {
    const kopf = {};
    if (this.cookie) kopf.cookie = this.cookie;
    if (body !== undefined) kopf["content-type"] = typ;
    const res = await fetch(this.basis + pfad, {
      method: methode, headers: kopf,
      body: body === undefined ? undefined : (typ === "application/json" ? JSON.stringify(body) : body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [name, wert] = c.split(";")[0].split("=");
      this.cookie = wert ? `${name}=${wert}` : "";
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  get(pfad) { return this.anfrage("GET", pfad); }
  post(pfad, body) { return this.anfrage("POST", pfad, body); }
  put(pfad, body) { return this.anfrage("PUT", pfad, body); }
  delete(pfad) { return this.anfrage("DELETE", pfad); }
}

/* Frischer Server für jeden Test. Ohne Beispieldaten ist "heute" der 01.06.2026,
   mit Beispieldaten der 08.12.2026. */
async function umgebung(t, mitBeispieldaten = false) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kita-"));
  const app = erstelleServer({ dbPfad: path.join(ordner, "test.db"), mitBeispieldaten });
  await new Promise((ok) => app.server.listen(0, "127.0.0.1", ok));
  const basis = `http://127.0.0.1:${app.server.address().port}`;
  R.uhr.heute = () => (mitBeispieldaten ? "2026-12-08" : "2026-06-01");
  t.after(async () => {
    R.uhr.heute = ORIGINAL_HEUTE;
    await app.schliesse();
    fs.rmSync(ordner, { recursive: true, force: true });
  });

  const env = {
    app, basis,
    person(bn, { rolle = "mitarbeiter", kern = 1500, verf = 120, tage = "01234", start = "2026-05-01", uebertrag = 0, plan = [] } = {}) {
      const name = bn[0].toUpperCase() + bn.slice(1);
      const r = app.db.prepare("INSERT INTO users (benutzername,passwort_hash,name,rolle,kern_woche_min,verfuegung_woche_min,"
        + "arbeitstage,uebertrag_start_min,start_datum) VALUES (?,?,?,?,?,?,?,?,?)").run(bn, HASH, name, rolle, kern, verf, tage, uebertrag, start);
      const id = Number(r.lastInsertRowid);
      for (const [tag, von, bis] of plan) {
        app.db.prepare("INSERT INTO dienstplan (user_id,wochentag,von,bis) VALUES (?,?,?,?)").run(id, tag, von, bis);
      }
      return id;
    },
    client: () => new Client(basis),
    async login(bn, pw = PASSWORT) {
      const c = new Client(basis);
      assert.equal((await c.post("/api/session", { benutzername: bn, passwort: pw })).status, 201);
      return c;
    },
    async eintrag(c, datum, von, bis, art = "kern", erwartet = 201, extra = {}) {
      const r = await c.post("/api/users/me/entries", { datum, von, bis, art, ...extra });
      assert.equal(r.status, erwartet, r.text);
      return r;
    },
    async blatt(c, monat, uid = "me") {
      const r = await c.get(`/api/users/${uid}/blatt?monat=${monat}`);
      assert.equal(r.status, 200, r.text);
      return r.json;
    },
  };
  return env;
}

const tagIm = (b, datum) => b.wochen.flatMap((w) => w.tage).find((x) => x.datum === datum);
const nutzer = (extra = {}) => ({ kern_woche_min: 1500, verfuegung_woche_min: 120, arbeitstage: "01234", ...extra });

/* ---------- Regeln ohne Server ---------- */
test("Tagessoll: 27 Std. / 5 Tage = 5:24", () => {
  assert.equal(R.tagessoll(nutzer()), 324);
  assert.equal(R.tagessoll(nutzer({ arbeitstage: "0123" })), 405); // 27 Std. / 4
});

test("Pause wird einmal ab mehr als 6 Std. abgezogen", () => {
  assert.equal(R.pausenabzug([[480, 900]]), 30); // 08:00-15:00
  assert.equal(R.pausenabzug([[480, 840]]), 0);  // genau 6:00: keine Pause
});

test("Eine Lücke zwischen Abschnitten gilt als Pause", () => {
  assert.equal(R.pausenabzug([[450, 810], [840, 930]]), 0);   // 7:30-13:30 + 14:00-15:30
  assert.equal(R.pausenabzug([[480, 660], [675, 900]]), 15);  // nur 15 Min. Lücke
});

test("Feiertage Niedersachsen 2026", () => {
  const f = R.feiertage(2026);
  assert.equal(R.iso(R.ostern(2026)), "2026-04-05");
  assert.equal(f["2026-05-14"], "Christi Himmelfahrt");
  assert.equal(f["2026-05-25"], "Pfingstmontag");
  assert.ok(f["2026-10-31"]);
});

test("Kalenderwoche und Wochentag", () => {
  assert.equal(R.kalenderwoche(R.datum("2026-11-02")), 45);
  assert.equal(R.kalenderwoche(R.datum("2026-01-05")), 2);
  assert.equal(R.kalenderwoche(R.datum("2026-12-28")), 53);
  assert.equal(R.wochentag(R.datum("2026-05-04")), 0); // Montag
});

test("Zeitformat mit Komma wird abgelehnt", () => {
  assert.throws(() => R.parseDauer("29,45", "x", "Test"), (e) => e.text.includes("Doppelpunkt"));
  assert.equal(R.parseDauer("-1:30", "x", "Test", true), -90);
  assert.equal(R.parseDauer("25", "x", "Test"), 1500);
});

/* ---------- Bögen der Kita ---------- */
const JANUAR = {
  "2026-01-05": [["07:30", "13:30"], ["14:00", "15:30"]], "2026-01-06": [["07:48", "11:40"]],
  "2026-01-07": [["06:15", "06:30"], ["06:45", "07:15"], ["07:45", "12:30"], ["17:00", "17:30"]],
  "2026-01-08": [["07:48", "13:00"]], "2026-01-09": [["07:30", "10:00"]],
  "2026-01-12": [["07:48", "13:00"]], "2026-01-13": [["08:00", "13:12"]], "2026-01-14": [["07:48", "13:00"]],
  "2026-01-15": [["08:05", "12:10"]], "2026-01-16": [["06:15", "06:30"], ["08:00", "12:57"]],
  "2026-01-19": [["07:30", "13:30"], ["14:00", "15:00"]], "2026-01-20": [["08:45", "12:15"]],
  "2026-01-21": [["07:20", "12:45"]], "2026-01-22": [["07:30", "12:10"]], "2026-01-23": [["07:30", "13:00"]],
  "2026-01-26": [["06:15", "06:45"], ["07:48", "11:10"], ["14:30", "17:30"], ["17:50", "18:20"]],
  "2026-01-27": [["07:48", "13:00"]], "2026-01-28": [["07:40", "13:00"], ["13:30", "16:20"]],
  "2026-01-29": [["07:50", "12:15"]], "2026-01-30": [["06:15", "06:30"], ["07:50", "13:00"]],
};

test("Bogen Januar: Wochen, Monat und Rechenfehler auf dem Papier (26.01.: 7:22 statt 7:52)", async (t) => {
  const env = await umgebung(t);
  R.uhr.heute = () => "2026-02-02";
  env.person("jan", { kern: 1560, verf: 0, start: "2026-01-05", uebertrag: 44 * 60 + 31 });
  const c = await env.login("jan");
  for (const [datum, abschnitte] of Object.entries(JANUAR)) {
    for (const [von, bis] of abschnitte) await env.eintrag(c, datum, von, bis);
  }
  const b = await env.blatt(c, "2026-01");
  assert.deepEqual(b.wochen.map((w) => w.soll_min), [1560, 1560, 1560, 1560]);
  assert.deepEqual(b.wochen.map((w) => w.ist_min), [25 * 60 + 4, 24 * 60 + 53, 26 * 60 + 5, 30 * 60 + 34]);
  assert.deepEqual(b.wochen.map((w) => w.saldo_min), [-56, -67, 5, 4 * 60 + 34]);
  const tag26 = tagIm(b, "2026-01-26");
  assert.equal(tag26.ist_min, 7 * 60 + 22);
  assert.equal(tag26.pause_min, 0);
  assert.equal(b.saldo.saldo_min, 2 * 60 + 36);                    // Papier: +3:06
  assert.equal(b.saldo.gesamt_min, 44 * 60 + 31 + 2 * 60 + 36);    // 47:07
  assert.equal(b.wochen.reduce((s, w) => s + w.saldo_min, 0), b.saldo.saldo_min);
});

const MAI_ZUSATZ = [
  ["2026-05-05", "13:00", "13:45"], ["2026-05-06", "13:00", "13:30"], ["2026-05-06", "16:00", "19:00"],
  ["2026-05-07", "13:00", "13:30"], ["2026-05-12", "13:00", "13:36"], ["2026-05-15", "15:00", "15:36"],
  ["2026-05-18", "13:00", "13:30"], ["2026-05-18", "17:00", "17:30"], ["2026-05-20", "13:00", "14:00"],
  ["2026-05-21", "07:00", "07:15"], ["2026-05-21", "13:00", "13:20"], ["2026-05-22", "07:00", "07:15"],
  ["2026-05-22", "13:00", "13:10"], ["2026-05-26", "07:00", "07:15"], ["2026-05-26", "13:00", "13:15"],
  ["2026-05-27", "07:00", "07:15"], ["2026-05-27", "18:00", "19:15"], ["2026-05-28", "07:00", "07:15"],
  ["2026-05-28", "13:00", "13:06"], ["2026-05-29", "07:00", "07:15"], ["2026-05-29", "13:00", "13:15"],
];

test("Bogen Mai: 25+2 Std., Übertrag +18:35, Dienstplan 08:00-13:00 -> Gesamt +23:35", async (t) => {
  const env = await umgebung(t);
  env.person("mai", { uebertrag: 18 * 60 + 35, plan: MO_FR });
  const c = await env.login("mai");
  await env.blatt(c, "2026-05"); // trägt Dienstplan und Feiertage ein
  await env.eintrag(c, "2026-05-15", null, null, "entlastung"); // ersetzt die Dienstplan-Kernzeit
  for (const [datum, von, bis] of MAI_ZUSATZ) await env.eintrag(c, datum, von, bis, "verfuegung");
  const b = await env.blatt(c, "2026-05");
  const w = Object.fromEntries(b.wochen.map((x) => [x.montag, x]));
  assert.equal(w["2026-04-27"].saldo_min, 0);                       // nur der 1. Mai (Feiertag)
  assert.equal(w["2026-05-04"].ist_min, 29 * 60 + 45);
  assert.equal(w["2026-05-04"].saldo_min, 2 * 60 + 45);
  assert.equal(w["2026-05-11"].ist_min, 27 * 60);                   // Himmelfahrt + Entlastungstag
  assert.equal(w["2026-05-11"].saldo_min, 0);
  assert.equal(w["2026-05-18"].ist_min, 28 * 60);
  assert.equal(w["2026-05-25"].ist_min, 28 * 60 + 15);              // inkl. Pfingstmontag
  assert.equal(w["2026-05-25"].saldo_min, 60 + 15);
  assert.equal(b.saldo.saldo_min, 5 * 60);
  assert.equal(b.saldo.gesamt_min, 23 * 60 + 35);                   // Papier: +23,35
});

/* ---------- Verhalten ---------- */
async function eingerichtet(t) {
  const env = await umgebung(t);
  env.person("anna", { plan: MO_FR });
  const c = await env.login("anna");
  return { env, c, b: await env.blatt(c, "2026-05") };
}

test("Dienstplan wird einmal vorausgefüllt und kommt nach dem Löschen nicht zurück", async (t) => {
  const { c, b } = await eingerichtet(t);
  const tag = tagIm(b, "2026-05-04");
  assert.equal(tag.ist_min, 300);
  assert.equal(tag.eintraege[0].quelle, "plan");
  assert.equal((await c.delete(`/api/entries/${tag.eintraege[0].id}`)).status, 204);
  assert.deepEqual(tagIm(await c.get("/api/users/me/blatt?monat=2026-05").then((r) => r.json), "2026-05-04").eintraege, []);
});

test("Feiertag wird mit dem Tagessoll gutgeschrieben", async (t) => {
  const { b } = await eingerichtet(t);
  const x = tagIm(b, "2026-05-14");
  assert.deepEqual([x.feiertag, x.ist_min, x.soll_min], ["Christi Himmelfahrt", 324, 324]);
});

test("Abwesenheit ersetzt die Dienstplanzeit und steht im Protokoll", async (t) => {
  const { env, c } = await eingerichtet(t);
  await env.eintrag(c, "2026-05-06", null, null, "urlaub");
  const x = tagIm(await env.blatt(c, "2026-05"), "2026-05-06");
  assert.deepEqual(x.eintraege.map((e) => e.art), ["urlaub"]);
  assert.equal(x.ist_min, 324);
  const log = (await c.get("/api/users/me/log")).json;
  assert.ok(log.some((z) => z.aktion === "Dienstplanzeit ersetzt"));
});

test("Freizeitausgleich baut Plusstunden ab", async (t) => {
  const { env, c, b: vorher } = await eingerichtet(t);
  await env.eintrag(c, "2026-05-06", null, null, "ausgleich");
  const nachher = await env.blatt(c, "2026-05");
  assert.equal(tagIm(nachher, "2026-05-06").ist_min, 0);
  assert.equal(nachher.saldo.saldo_min - vorher.saldo.saldo_min, -300);
});

test("Überschneidung, Wochenende und Zeit vor dem Startdatum werden abgelehnt", async (t) => {
  const { env, c } = await eingerichtet(t);
  const r = await env.eintrag(c, "2026-05-06", "09:00", "10:00", "kern", 422);
  assert.equal(r.json.feld, "von");
  await env.eintrag(c, "2026-05-02", null, null, "urlaub", 422);      // Samstag
  await env.eintrag(c, "2026-04-30", "08:00", "09:00", "kern", 422);  // vor dem Startdatum
  await env.eintrag(c, "2026-05-06", "13:00", "12:00", "verfuegung", 422); // Ende vor Beginn
});

test("Pause wird genau einmal abgezogen", async (t) => {
  const env = await umgebung(t);
  env.person("pause", { start: "2026-05-04" });
  const c = await env.login("pause");
  await env.eintrag(c, "2026-05-04", "08:00", "15:00");
  const x = (await env.blatt(c, "2026-05")).wochen[0].tage[0];
  assert.deepEqual([x.ist_min, x.pause_min], [390, 30]);
});

/* ---------- Rechte und Sicherheit ---------- */
test("Rollen: Mitarbeiterin, Leitung und Träger", async (t) => {
  const env = await umgebung(t);
  const a = env.person("anna"), b = env.person("berta");
  env.person("chef", { rolle: "admin" });
  env.person("traeger", { rolle: "traeger", kern: 0, verf: 0, tage: "" });
  const anna = await env.login("anna"), chef = await env.login("chef"), traeger = await env.login("traeger");
  assert.equal((await anna.get(`/api/users/${b}/blatt?monat=2026-05`)).status, 404);
  assert.equal((await anna.get("/api/users/9999/blatt?monat=2026-05")).status, 404);
  assert.equal((await anna.get("/api/users")).status, 403);
  assert.equal((await anna.post(`/api/users/${b}/entries`, {})).status, 404);
  assert.equal((await traeger.get(`/api/users/${a}/blatt?monat=2026-05`)).status, 200);
  assert.equal((await traeger.post(`/api/users/${a}/entries`, { datum: "2026-05-04", art: "urlaub" })).status, 403);
  assert.equal((await chef.post(`/api/users/${a}/entries`, { datum: "2026-05-04", art: "urlaub" })).status, 201);
  assert.equal((await env.client().get("/api/users/me/blatt")).status, 401);
});

test("Die Leitung verwaltet Personen", async (t) => {
  const env = await umgebung(t);
  env.person("chef", { rolle: "admin" });
  env.person("anna");
  const chef = await env.login("chef"), anna = await env.login("anna");
  const neu = {
    benutzername: "Neu.Kraft", passwort: "geheim-12345", name: "Neue Kraft", rolle: "mitarbeiter",
    kern_woche: "20:00", verfuegung_woche: "2:30", uebertrag_start: "-1:30", start_datum: "2026-05-01",
    arbeitstage: [0, 1, 2, 3], dienstplan: [{ wochentag: 0, von: "08:00", bis: "13:00" }],
  };
  const r = await chef.post("/api/users", neu);
  assert.equal(r.status, 201, r.text);
  assert.ok(r.headers.get("location").startsWith("/api/users/"));
  const p = r.json;
  assert.deepEqual([p.tagessoll_min, p.uebertrag_start, p.benutzername], [338, "-1:30", "neu.kraft"]); // 22:30 / 4
  assert.equal((await chef.post("/api/users", neu)).status, 422);                                    // doppelt
  assert.equal((await chef.post("/api/users", { ...neu, benutzername: "x2", passwort: "kurz" })).status, 422);
  assert.equal((await chef.post("/api/users", { ...neu, benutzername: "x3", kern_woche: "20,5" })).status, 422);
  assert.equal((await anna.post("/api/users", neu)).status, 403);
  assert.equal((await env.client().post("/api/session", { benutzername: "neu.kraft", passwort: "geheim-12345" })).status, 201);
  assert.equal((await chef.put(`/api/users/${p.id}`, { ...neu, passwort: "", kern_woche: "21:00" })).status, 200);
  const eigene = (await chef.get("/api/session")).json.id;
  assert.equal((await chef.put(`/api/users/${eigene}`, { ...neu, rolle: "mitarbeiter", passwort: "" })).status, 422); // keine Selbst-Degradierung
});

test("Login wird nach Fehlversuchen gesperrt", async (t) => {
  const env = await umgebung(t);
  env.person("anna");
  const c = env.client();
  for (let i = 0; i < MAX_FEHLVERSUCHE; i++) {
    assert.equal((await c.post("/api/session", { benutzername: "anna", passwort: "falsch" })).status, 401);
  }
  const r = await c.post("/api/session", { benutzername: "anna", passwort: PASSWORT });
  assert.equal(r.status, 429);
  assert.ok(r.headers.get("retry-after"));
});

test("Abmelden beendet die Sitzung, Passwortwechsel meldet andere Geräte ab", async (t) => {
  const env = await umgebung(t);
  env.person("anna");
  const handy = await env.login("anna"), pc = await env.login("anna");
  assert.equal((await pc.post("/api/passwort", { alt: "falsch", neu: "neues-passwort-1" })).status, 422);
  assert.equal((await pc.post("/api/passwort", { alt: PASSWORT, neu: "neues-passwort-1" })).status, 204);
  assert.equal((await handy.get("/api/session")).status, 401);   // anderes Gerät abgemeldet
  assert.equal((await pc.get("/api/session")).status, 200);
  assert.equal((await pc.delete("/api/session")).status, 204);
  assert.equal((await pc.get("/api/session")).status, 401);
});

test("Änderungsprotokoll hält anlegen, ändern und löschen fest", async (t) => {
  const env = await umgebung(t);
  env.person("anna");
  const c = await env.login("anna");
  const id = (await env.eintrag(c, "2026-05-04", "08:00", "13:00")).json.id;
  assert.equal((await c.put(`/api/entries/${id}`, { datum: "2026-05-04", von: "08:00", bis: "12:00", art: "kern" })).status, 200);
  assert.equal((await c.delete(`/api/entries/${id}`)).status, 204);
  const log = (await c.get("/api/users/me/log")).json;
  assert.deepEqual(log.map((z) => z.aktion), ["Eintrag gelöscht", "Eintrag geändert", "Eintrag angelegt"]);
  assert.ok(log[1].alt && log[1].neu);
});

test("Fehlerantworten und statische Dateien", async (t) => {
  const env = await umgebung(t);
  env.person("anna");
  const c = await env.login("anna");
  assert.equal((await c.anfrage("POST", "/api/users/me/entries", "x", "text/plain")).status, 415);
  assert.equal((await c.anfrage("POST", "/api/users/me/entries", "{kaputt", "application/json")).status, 400);
  assert.equal((await c.get("/api/users/me/blatt?monat=2026-13")).status, 400);
  assert.equal((await c.get("/api/gibt-es-nicht")).status, 404);
  assert.equal((await c.anfrage("DELETE", "/api/users")).status, 405);
  const seite = await c.get("/");
  assert.equal(seite.status, 200);
  assert.match(seite.headers.get("content-type"), /text\/html/);
  assert.match(seite.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await c.get("/js/util.js")).status, 200);
  assert.equal((await c.get("/..%2fserver%2fapp.js")).status, 404); // kein Zugriff außerhalb von static/
});

test("16 gleichzeitige Nutzer (A15)", async (t) => {
  const env = await umgebung(t);
  for (let i = 0; i < 16; i++) env.person(`kraft${i}`);
  await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    const c = await env.login(`kraft${i}`);
    for (const tag of [4, 5, 6, 7, 8]) await env.eintrag(c, `2026-05-0${tag}`, "08:00", "13:00");
    await env.blatt(c, "2026-05");
  }));
  const n = env.app.db.prepare("SELECT COUNT(*) AS n FROM eintraege WHERE art='kern' AND quelle='manuell'").get().n;
  assert.equal(n, 16 * 5);
});

/* ---------- Deutsche Zeit und deutsche Eingabe ---------- */
test("Deutsche Zeit: Datum und Uhrzeit kommen aus Europe/Berlin", () => {
  assert.match(R.jetztBerlin(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(ORIGINAL_HEUTE(), R.jetztBerlin().slice(0, 10));
});

/* Die Eingabe-Hilfen der Oberfläche laufen im Browser, hier werden sie ohne Browser geprüft. */
function ladeUtil() {
  const code = fs.readFileSync(path.join(__dirname, "..", "static", "js", "util.js"), "utf8");
  const kontext = { document: { addEventListener() {} }, HTMLInputElement: class {}, Event: class {}, Intl, Date };
  return vm.runInNewContext(`${code}\n({ normUhrzeit, normDatum, datumAnzeige, heuteIso, bereinige, normDauer, maskeUhrzeit })`, kontext);
}

test("Uhrzeit-Eingabe: 24-Stunden-Uhr, kurze und handgeschriebene Formen", () => {
  const { normUhrzeit } = ladeUtil();
  for (const [eingabe, erwartet] of [["8", "08:00"], ["8:30", "08:30"], ["8.30", "08:30"], ["8,30", "08:30"],
    ["830", "08:30"], ["0830", "08:30"], ["13.30", "13:30"], ["13", "13:00"], ["13 Uhr", "13:00"], [" 17:05 ", "17:05"]]) {
    assert.equal(normUhrzeit(eingabe), erwartet, eingabe);
  }
  for (const falsch of ["", "abc", "24:00", "8:5", "1360", "8:75", "25"]) assert.equal(normUhrzeit(falsch), null, falsch);
});

test("Datums-Eingabe: TT.MM.JJJJ, Tag zuerst", () => {
  const { normDatum, datumAnzeige, heuteIso } = ladeUtil();
  assert.equal(normDatum("08.12.2026"), "2026-12-08");
  assert.equal(normDatum("8.12.26"), "2026-12-08");
  assert.equal(normDatum("08122026"), "2026-12-08");  // nur Ziffern, für Handys ohne Punkt auf der Tastatur
  assert.equal(normDatum("081226"), "2026-12-08");
  assert.equal(normDatum("8.12."), `${heuteIso().slice(0, 4)}-12-08`); // Jahr ergänzt
  assert.equal(normDatum("0812"), `${heuteIso().slice(0, 4)}-12-08`);
  for (const falsch of ["", "31.02.2026", "12/08/2026", "32.1.2026", "abc", "8-12-2026", "2026-12-08"]) assert.equal(normDatum(falsch), null, falsch);
  assert.equal(datumAnzeige("2026-12-08"), "08.12.2026");
});

/* ---------- Beispieldaten ---------- */
test("Beispieldaten: 13 Personen, Annas Zahlen, keine Überschneidungen, alle Konten laufen", async (t) => {
  const env = await umgebung(t, true);
  const chef = await env.login("leitung", "demo-leitung-2026");
  const personen = (await chef.get("/api/users")).json;
  assert.equal(personen.length, 13);
  assert.deepEqual(["admin", "mitarbeiter", "traeger"].map((r) => personen.filter((p) => p.rolle === r).length), [1, 11, 1]);

  const anna = (await env.blatt(chef, "2026-11", personen.find((p) => p.name === "Anna Beispiel").id)).saldo;
  assert.deepEqual([anna.soll_min, anna.ist_min, anna.saldo_min, anna.gesamt_min], [6804, 6918, 114, 204]); // 113:24, 115:18, +1:54, +3:24

  const gesamt = [];
  for (const p of personen.filter((x) => x.rolle !== "traeger")) {
    for (const monat of ["2026-11", "2026-12"]) {
      const b = await env.blatt(chef, monat, p.id);
      assert.equal(b.wochen.reduce((s, w) => s + w.saldo_min, 0), b.saldo.saldo_min, `${p.name} ${monat}`);
    }
    gesamt.push((await env.blatt(chef, "2026-12", p.id)).saldo.gesamt_min);
  }
  assert.ok(gesamt.some((x) => x > 0) && gesamt.some((x) => x < 0), "Plus und Minus kommen vor");
  assert.ok(gesamt.some((x) => x > 40 * 60), "ein Fall über 40 Plusstunden");

  const ueberschneidungen = env.app.db.prepare(`SELECT COUNT(*) AS n FROM eintraege a JOIN eintraege b
    ON a.user_id=b.user_id AND a.datum=b.datum AND a.id<b.id AND a.von IS NOT NULL AND b.von IS NOT NULL
    AND a.von<b.bis AND b.von<a.bis`).get().n;
  assert.equal(ueberschneidungen, 0);

  const abwesenheitOhneArbeitstag = env.app.db.prepare("SELECT e.datum, u.arbeitstage FROM eintraege e JOIN users u ON u.id=e.user_id "
    + "WHERE e.art IN ('urlaub','krank','feiertag','entlastung','ausgleich')").all()
    .filter((e) => !e.arbeitstage.includes(String(R.wochentag(R.datum(e.datum)))));
  assert.deepEqual(abwesenheitOhneArbeitstag, []);

});

test("Beispieldaten: jede Person hat ihr eigenes Passwort (demo-<Benutzername>-2026)", async (t) => {
  const env = await umgebung(t, true);
  const hashes = env.app.db.prepare("SELECT benutzername, passwort_hash FROM users").all();
  assert.equal(hashes.length, 13);
  assert.equal(new Set(hashes.map((h) => h.passwort_hash)).size, 13); // keine zwei gleich
  for (const { benutzername } of hashes) {
    const richtig = await env.client().post("/api/session", { benutzername, passwort: `demo-${benutzername}-2026` });
    assert.equal(richtig.status, 201, benutzername);
  }
  // Das Passwort einer anderen Person und das frühere gemeinsame Passwort funktionieren nicht mehr
  assert.equal((await env.client().post("/api/session", { benutzername: "clara", passwort: "demo-gerd-2026" })).status, 401);
  assert.equal((await env.client().post("/api/session", { benutzername: "clara", passwort: "demo-team-2026" })).status, 401);
});

test("Beispieldaten: Teilzeit mit 4 Tagen und ungleiche Tage rechnen richtig", async (t) => {
  const env = await umgebung(t, true);
  const chef = await env.login("leitung", "demo-leitung-2026");
  const id = async (name) => (await chef.get("/api/users")).json.find((p) => p.name === name).id;
  const emma = await env.blatt(chef, "2026-11", await id("Emma Probe"));
  assert.equal(emma.person.tagessoll_min, 330);   // (20:00 + 2:00) / 4 = 5:30
  const fatma = await env.blatt(chef, "2026-11", await id("Fatma Demo"));
  assert.equal(fatma.person.tagessoll_min, 360);  // (22:00 + 2:00) / 4 = 6:00
  const montag = fatma.wochen.flatMap((w) => w.tage).find((x) => x.datum === "2026-11-02");
  assert.equal(montag.ist_min, 480);               // 08:00-12:00 + 13:00-17:00, die Lücke ist die Pause
  assert.equal(montag.pause_min, 0);
  const gerd = await env.blatt(chef, "2026-11", await id("Gerd Muster"));
  assert.ok(gerd.saldo.uebertrag_min >= 42 * 60);
});

test("Eingabefelder lassen nur passende Zeichen zu", () => {
  const { bereinige } = ladeUtil();
  assert.equal(bereinige("zeit-feld", "8a:3 0x!"), "8:30");        // keine Buchstaben, Leer- oder Sonderzeichen
  assert.equal(bereinige("zeit-feld", "13.30"), "13.30");           // Punkt und Komma bleiben erlaubt
  assert.equal(bereinige("datum-feld", "08.12.2026abc/-"), "08.12.2026");
  assert.equal(bereinige("dauer-feld", "25:00 Std"), "25:00");
  assert.equal(bereinige("dauer-feld", "2,5"), "2,5");              // bleibt stehen, der Server erklärt dann "mit Doppelpunkt"
  assert.equal(bereinige("saldo-feld", "-1:30h"), "-1:30");
  assert.equal(bereinige("saldo-feld", "+0:45"), "+0:45");
});

test("Alte Datenbank wird erkannt und mit den aktuellen Beispieldaten neu angelegt", async (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kita-alt-"));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const pfad = path.join(ordner, "alt.db");
  const alt = oeffneDb(pfad, true);                    // so sah die Datenbank nach dem ersten Start aus:
  alt.exec("DELETE FROM eintraege WHERE user_id > 3; DELETE FROM dienstplan WHERE user_id > 3; "
    + "DELETE FROM users WHERE id > 3; PRAGMA user_version = 2"); // nur 3 Konten, ältere Version
  assert.equal(alt.prepare("SELECT COUNT(*) AS n FROM users").get().n, 3);
  alt.close();
  const neu = oeffneDb(pfad, true);
  assert.equal(neu.prepare("SELECT COUNT(*) AS n FROM users").get().n, 13);
  assert.ok(neu.prepare("SELECT 1 AS x FROM users WHERE benutzername = 'clara'").get());
  neu.close();
});

test("Uhrzeit-Maske: Ziffern werden beim Tippen zur Uhrzeit", () => {
  const { maskeUhrzeit } = ladeUtil();
  for (const [eingabe, erwartet] of [["8", "8"], ["83", "8:3"], ["830", "8:30"], ["14", "14"], ["145", "14:5"], ["1400", "14:00"],
    ["0830", "08:30"], ["083", "08:3"], ["23", "23"], ["235", "23:5"], ["24", "2:4"], ["615", "6:15"], ["173045", "17:30"]]) {
    assert.equal(maskeUhrzeit(eingabe), erwartet, eingabe);
  }
});

test("Stunden-Eingabe: 25 -> 25:00, Startsaldo mit Vorzeichen, Ergebnis passt zum Server", () => {
  const { normDauer } = ladeUtil();
  for (const [eingabe, erwartet] of [["25", "25:00"], ["2", "2:00"], ["230", "2:30"], ["2530", "25:30"], ["25:30", "25:30"],
    ["2:05", "2:05"], ["0", "0:00"], [" 20 ", "20:00"]]) {
    assert.equal(normDauer(eingabe), erwartet, eingabe);
  }
  for (const [eingabe, erwartet] of [["1:30", "+1:30"], ["-130", "-1:30"], ["+0:45", "+0:45"], ["-2:15", "-2:15"], ["0", "0:00"], ["90", "+90:00"]]) {
    assert.equal(normDauer(eingabe, true), erwartet, eingabe);
  }
  for (const falsch of ["", "abc", "2:5", "25:75", "-1:30", "12345", "2,5"]) assert.equal(normDauer(falsch), null, falsch);
  // Was die Oberfläche schreibt, versteht der Server genau so
  assert.equal(R.parseDauer(normDauer("2530"), "x", "T"), 25 * 60 + 30);
  assert.equal(R.parseDauer(normDauer("-130", true), "x", "T", true), -90);
  assert.equal(R.parseDauer(normDauer("1:30", true), "x", "T", true), 90);
});
