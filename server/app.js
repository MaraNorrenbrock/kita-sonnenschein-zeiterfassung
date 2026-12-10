"use strict";

/* HTTP-Server (nur Node-Bordmittel): REST-API unter /api und statische Dateien aus static/. */

const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const R = require("./rechnen");
const { ApiFehler } = R;
const { pruefeEintrag, pruefePerson } = require("./pruefen");
const passwort = require("./passwort");
const { oeffneDb } = require("./schema");
const { erzeugeDienste } = require("./dienste");

const STATIC = path.join(__dirname, "..", "static");
const COOKIE = "kita_sitzung";
const MAX_FEHLVERSUCHE = 5;
const SPERRE_SEKUNDEN = 600;
const SITZUNG_SEKUNDEN = 12 * 3600;
const MAX_BODY = 1024 * 1024;
const TYPEN = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};

const antwort = (status, daten, kopfzeilen = {}) => ({ status, daten, kopfzeilen });

function erstelleServer({ dbPfad, mitBeispieldaten = true }) {
  const db = oeffneDb(dbPfad, mitBeispieldaten);
  const d = erzeugeDienste(db);
  const sitzungen = new Map();    // Token -> { userId, bis }
  const fehlversuche = new Map(); // "ip|benutzer" -> Zeitstempel (ms) der Fehlversuche
  const attrappe = passwort.hashSync("attrappe-gegen-zeitmessung"); // gleiche Rechenzeit bei unbekanntem Benutzer
  const routen = [];

  /* ---------- Routing ---------- */
  function route(methode, muster, handler, { auth = true } = {}) {
    const namen = [];
    const regex = new RegExp("^" + muster.replace(/:(\w+)/g, (_, n) => {
      namen.push(n);
      return n === "id" ? "(\\d+)" : "([^/]+)"; // :id nur Ziffern, :uid auch "me"
    }) + "$");
    routen.push({ methode, regex, namen, handler, auth });
  }

  function leseBody(req) {
    return new Promise((ok, fehler) => {
      const teile = [];
      let groesse = 0;
      req.on("data", (t) => {
        groesse += t.length;
        if (groesse > MAX_BODY) { fehler(new ApiFehler(413, "Die Anfrage ist zu groß.")); req.destroy(); return; }
        teile.push(t);
      });
      req.on("end", () => ok(Buffer.concat(teile).toString("utf8")));
      req.on("error", fehler);
    });
  }

  /* Wie Flask get_json(): falscher Typ -> 415, kaputtes JSON -> 400. Mit still=true gibt es {}. */
  function jsonBody(ctx, still = false) {
    if (!String(ctx.req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
      if (still) return {};
      throw new ApiFehler(415, "Bitte JSON senden (Content-Type: application/json).");
    }
    try {
      return JSON.parse(ctx.body);
    } catch {
      if (still) return {};
      throw new ApiFehler(400, "Ungültige Anfrage.");
    }
  }

  /* ---------- Sitzung und Rechte ---------- */
  function tokenAus(req) {
    for (const teil of String(req.headers.cookie || "").split(";")) {
      const [name, ...rest] = teil.trim().split("=");
      if (name === COOKIE) return rest.join("=");
    }
    return null;
  }

  const cookieSetzen = (token) => `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/`;
  const cookieLoeschen = () => `${COOKIE}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/`;

  function neueSitzung(userId) {
    const jetzt = Date.now();
    for (const [t, s] of sitzungen) if (s.bis < jetzt) sitzungen.delete(t); // Abgelaufene aufräumen
    const token = crypto.randomBytes(32).toString("base64url");
    sitzungen.set(token, { userId, bis: jetzt + SITZUNG_SEKUNDEN * 1000 });
    return token;
  }

  /* Login-Sperre: nach 5 Fehlversuchen müssen alle für 10 Minuten warten. */
  function aktuelleFehlversuche(schluessel) {
    const liste = (fehlversuche.get(schluessel) || []).filter((t) => Date.now() - t < SPERRE_SEKUNDEN * 1000);
    fehlversuche.set(schluessel, liste);
    return liste;
  }

  function merkeFehlversuch(schluessel) {
    if (fehlversuche.size > 10000) fehlversuche.clear(); // Speicher begrenzen
    fehlversuche.set(schluessel, [...aktuelleFehlversuche(schluessel), Date.now()]);
  }

  function aktuellerUser(req) {
    const token = tokenAus(req);
    const s = token && sitzungen.get(token);
    if (!s || s.bis < Date.now()) {
      if (token) sitzungen.delete(token);
      throw new ApiFehler(401, "Bitte melden Sie sich an.");
    }
    const user = d.eine("SELECT * FROM users WHERE id=?", s.userId);
    if (!user) {
      sitzungen.delete(token);
      throw new ApiFehler(401, "Bitte melden Sie sich erneut an.");
    }
    return user;
  }

  function nurAdmin(ich) {
    if (ich.rolle !== "admin") throw new ApiFehler(403, "Das darf nur die Leitung.");
  }

  /* 'me' oder eine ID. Lesen: man selbst, Leitung und Träger. Schreiben: man selbst (nicht der
     Träger) und die Leitung. Fremde IDs liefern 404, damit nicht sichtbar wird, ob es sie gibt. */
  function zielUser(ich, uid, schreiben = false) {
    if (uid !== "me" && !/^\d+$/.test(uid)) throw new ApiFehler(404, "Person nicht gefunden.");
    const zielId = uid === "me" ? ich.id : Number(uid);
    if (zielId !== ich.id && !["admin", "traeger"].includes(ich.rolle)) throw new ApiFehler(404, "Person nicht gefunden.");
    const user = d.eine("SELECT * FROM users WHERE id=?", zielId);
    if (!user) throw new ApiFehler(404, "Person nicht gefunden.");
    if (schreiben && (ich.rolle === "traeger" || (zielId !== ich.id && ich.rolle !== "admin"))) {
      throw new ApiFehler(403, "Der Träger darf nur lesen.");
    }
    return user;
  }

  function monatAusAnfrage(query) {
    const monat = query.get("monat") || R.uhr.heute().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new ApiFehler(400, "Monat bitte im Format JJJJ-MM angeben.", "monat");
    return monat;
  }

  function ladeEintrag(ich, id) {
    const z = d.eine("SELECT * FROM eintraege WHERE id=?", Number(id));
    if (!z) throw new ApiFehler(404, "Eintrag nicht gefunden.");
    return { z, user: zielUser(ich, String(z.user_id), true) };
  }

  const sitzungsInfo = (u) => ({ id: u.id, name: u.name, rolle: u.rolle });

  /* ---------- Endpunkte: Sitzung ---------- */
  route("GET", "/api/session", (ctx) => antwort(200, sitzungsInfo(ctx.ich)));

  route("POST", "/api/session", async (ctx) => {
    const daten = jsonBody(ctx, true) || {};
    const benutzername = String(daten.benutzername ?? "").trim().toLowerCase();
    const schluessel = `${ctx.req.socket.remoteAddress}|${benutzername}`;
    if (aktuelleFehlversuche(schluessel).length >= MAX_FEHLVERSUCHE) {
      throw new ApiFehler(429, "Zu viele Fehlversuche. Bitte warten Sie 10 Minuten und versuchen Sie es dann erneut.", "passwort");
    }
    const u = d.eine("SELECT * FROM users WHERE benutzername=?", benutzername);
    const stimmt = await passwort.pruefe(String(daten.passwort ?? ""), u ? u.passwort_hash : attrappe);
    if (!u || !stimmt) {
      merkeFehlversuch(schluessel);
      throw new ApiFehler(401, "Benutzername oder Passwort stimmt nicht.", "passwort");
    }
    fehlversuche.delete(schluessel);
    return antwort(201, sitzungsInfo(u), { "Set-Cookie": cookieSetzen(neueSitzung(u.id)) });
  }, { auth: false });

  route("DELETE", "/api/session", (ctx) => {
    const token = tokenAus(ctx.req);
    if (token) sitzungen.delete(token);
    return antwort(204, undefined, { "Set-Cookie": cookieLoeschen() });
  }, { auth: false });

  route("POST", "/api/passwort", async (ctx) => {
    const daten = jsonBody(ctx, true) || {};
    if (!(await passwort.pruefe(String(daten.alt ?? ""), ctx.ich.passwort_hash))) {
      throw new ApiFehler(422, "Das bisherige Passwort stimmt nicht.", "alt");
    }
    if (String(daten.neu ?? "").length < 10) throw new ApiFehler(422, "Das neue Passwort braucht mindestens 10 Zeichen.", "neu");
    const neuerHash = await passwort.hash(String(daten.neu));
    d.lauf("UPDATE users SET passwort_hash=? WHERE id=?", neuerHash, ctx.ich.id);
    for (const [t, s] of sitzungen) if (s.userId === ctx.ich.id && t !== ctx.token) sitzungen.delete(t); // andere Geräte abmelden
    return antwort(204);
  });

  /* ---------- Endpunkte: Personen ---------- */
  route("GET", "/api/users", (ctx) => {
    if (ctx.ich.rolle === "mitarbeiter") throw new ApiFehler(403, "Nur die Leitung und der Träger sehen alle Personen.");
    return antwort(200, d.alle("SELECT * FROM users ORDER BY name").map((z) => ({
      id: z.id, name: z.name, rolle: z.rolle,
      wochensoll_text: `${R.hm(z.kern_woche_min)} + ${R.hm(z.verfuegung_woche_min)}`,
    })));
  });

  route("POST", "/api/users", async (ctx) => {
    nurAdmin(ctx.ich);
    const w = pruefePerson(jsonBody(ctx), true);
    const hash = await passwort.hash(w.passwort);
    return d.transaktion(() => {
      if (d.eine("SELECT 1 AS x FROM users WHERE benutzername=?", w.benutzername)) {
        throw new ApiFehler(422, "Dieser Benutzername ist schon vergeben.", "benutzername");
      }
      const r = d.lauf("INSERT INTO users (benutzername,passwort_hash,name,rolle,kern_woche_min,verfuegung_woche_min,"
        + "arbeitstage,uebertrag_start_min,start_datum) VALUES (?,?,?,?,?,?,?,?,?)",
      w.benutzername, hash, w.name, w.rolle, w.kern, w.verf, w.tage, w.uebertrag, w.start);
      const id = Number(r.lastInsertRowid);
      d.schreibeDienstplan(id, w.plan);
      const neu = d.eine("SELECT * FROM users WHERE id=?", id);
      d.protokolliere(id, null, "Person angelegt", ctx.ich.name, null, d.beschreibePerson(neu));
      return antwort(201, d.profil(neu), { Location: `/api/users/${id}` });
    });
  });

  route("GET", "/api/users/:uid", (ctx) => antwort(200, d.profil(zielUser(ctx.ich, ctx.params.uid))));

  route("PUT", "/api/users/:id", async (ctx) => {
    nurAdmin(ctx.ich);
    const alt = zielUser(ctx.ich, ctx.params.id);
    const w = pruefePerson(jsonBody(ctx), false);
    if (alt.id === ctx.ich.id && w.rolle !== ctx.ich.rolle) {
      throw new ApiFehler(422, "Sie können Ihre eigene Rolle nicht ändern.", "rolle");
    }
    const hash = w.passwort ? await passwort.hash(w.passwort) : null;
    return d.transaktion(() => {
      const vorher = d.beschreibePerson(alt);
      d.lauf("UPDATE users SET name=?, rolle=?, kern_woche_min=?, verfuegung_woche_min=?, arbeitstage=?, "
        + "uebertrag_start_min=?, start_datum=? WHERE id=?",
      w.name, w.rolle, w.kern, w.verf, w.tage, w.uebertrag, w.start, alt.id);
      if (hash) d.lauf("UPDATE users SET passwort_hash=? WHERE id=?", hash, alt.id);
      d.schreibeDienstplan(alt.id, w.plan);
      const neu = d.eine("SELECT * FROM users WHERE id=?", alt.id);
      d.protokolliere(alt.id, null, "Person geändert", ctx.ich.name, vorher, d.beschreibePerson(neu));
      return antwort(200, d.profil(neu));
    });
  });

  /* ---------- Endpunkte: Einträge ---------- */
  route("GET", "/api/users/:uid/entries", (ctx) => {
    const user = zielUser(ctx.ich, ctx.params.uid);
    d.planNachtragen(user);
    const ts = R.tagessoll(user);
    const zeilen = d.alle("SELECT * FROM eintraege WHERE user_id=? AND datum LIKE ? ORDER BY datum, von",
      user.id, monatAusAnfrage(ctx.query) + "-%");
    return antwort(200, zeilen.map((z) => d.eintragAlsDict(z, ts)));
  });

  route("POST", "/api/users/:uid/entries", (ctx) => {
    const user = zielUser(ctx.ich, ctx.params.uid, true);
    const werte = pruefeEintrag(jsonBody(ctx), user); // 415, wenn kein JSON
    return d.transaktion(() => {
      d.ersetze(user, d.pruefeKonflikte(user, werte), ctx.ich.name);
      const r = d.lauf("INSERT INTO eintraege (user_id,datum,von,bis,art,bemerkung) VALUES (?,?,?,?,?,?)",
        user.id, werte.datum, werte.von, werte.bis, werte.art, werte.bemerkung);
      const id = Number(r.lastInsertRowid);
      d.protokolliere(user.id, id, "Eintrag angelegt", ctx.ich.name, null, d.beschreibe(werte));
      return antwort(201, { id, ...werte }, { Location: `/api/entries/${id}` });
    });
  });

  route("PUT", "/api/entries/:id", (ctx) => {
    const { z, user } = ladeEintrag(ctx.ich, ctx.params.id);
    const werte = pruefeEintrag(jsonBody(ctx), user);
    return d.transaktion(() => {
      d.ersetze(user, d.pruefeKonflikte(user, werte, z.id), ctx.ich.name);
      d.lauf("UPDATE eintraege SET datum=?, von=?, bis=?, art=?, bemerkung=?, quelle='manuell' WHERE id=?",
        werte.datum, werte.von, werte.bis, werte.art, werte.bemerkung, z.id);
      d.protokolliere(user.id, z.id, "Eintrag geändert", ctx.ich.name, d.beschreibe(z), d.beschreibe(werte));
      return antwort(200, { id: z.id, ...werte });
    });
  });

  route("DELETE", "/api/entries/:id", (ctx) => {
    const { z, user } = ladeEintrag(ctx.ich, ctx.params.id);
    return d.transaktion(() => {
      d.lauf("DELETE FROM eintraege WHERE id=?", z.id);
      d.protokolliere(user.id, z.id, "Eintrag gelöscht", ctx.ich.name, d.beschreibe(z));
      return antwort(204);
    });
  });

  route("GET", "/api/users/:uid/saldo", (ctx) =>
    antwort(200, d.monatssaldo(zielUser(ctx.ich, ctx.params.uid), monatAusAnfrage(ctx.query))));

  route("GET", "/api/users/:uid/blatt", (ctx) =>
    antwort(200, d.monatsblatt(zielUser(ctx.ich, ctx.params.uid), monatAusAnfrage(ctx.query))));

  route("GET", "/api/users/:uid/log", (ctx) => {
    const user = zielUser(ctx.ich, ctx.params.uid);
    return antwort(200, d.alle("SELECT zeitpunkt, von_name, aktion, alt, neu FROM log WHERE user_id=? ORDER BY id DESC LIMIT 50", user.id)
      .map((z) => ({ zeitpunkt: z.zeitpunkt, von_name: z.von_name, aktion: z.aktion, alt: z.alt, neu: z.neu })));
  });

  /* ---------- Anfragen bearbeiten ---------- */
  async function api(req, pfad, url) {
    const treffer = routen.filter((r) => r.regex.test(pfad));
    if (treffer.length === 0) throw new ApiFehler(404, "Nicht gefunden.");
    const r = treffer.find((x) => x.methode === req.method);
    if (!r) throw new ApiFehler(405, "Methode nicht erlaubt.");
    const m = r.regex.exec(pfad);
    const ctx = {
      req, query: url.searchParams, ich: null, token: tokenAus(req), body: "",
      params: Object.fromEntries(r.namen.map((n, i) => [n, decodeURIComponent(m[i + 1])])),
    };
    if (r.auth) ctx.ich = aktuellerUser(req);
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) ctx.body = await leseBody(req);
    return r.handler(ctx);
  }

  async function statisch(req, pfad) {
    if (req.method !== "GET" && req.method !== "HEAD") throw new ApiFehler(405, "Methode nicht erlaubt.");
    let rel;
    try { rel = pfad === "/" ? "index.html" : decodeURIComponent(pfad).replace(/^\/+/, ""); } catch { throw new ApiFehler(404, "Nicht gefunden."); }
    const voll = path.resolve(STATIC, rel);
    if (!voll.startsWith(STATIC + path.sep)) throw new ApiFehler(404, "Nicht gefunden.");
    let inhalt;
    try { inhalt = await fs.readFile(voll); } catch { throw new ApiFehler(404, "Nicht gefunden."); }
    return antwort(200, inhalt, { "Content-Type": TYPEN[path.extname(voll)] || "application/octet-stream" });
  }

  function senden(res, a) {
    const kopf = { ...a.kopfzeilen };
    let koerper;
    if (a.daten === undefined) {
      koerper = null;
    } else if (Buffer.isBuffer(a.daten)) {
      koerper = a.daten;
    } else {
      koerper = Buffer.from(JSON.stringify(a.daten), "utf8");
      kopf["Content-Type"] = "application/json; charset=utf-8";
    }
    if (koerper) kopf["Content-Length"] = koerper.length;
    res.writeHead(a.status, kopf);
    res.end(koerper);
  }

  async function bearbeite(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const url = new URL(req.url, "http://localhost");
      const istApi = url.pathname.startsWith("/api/");
      if (istApi) res.setHeader("Cache-Control", "no-store");
      senden(res, istApi ? await api(req, url.pathname, url) : await statisch(req, url.pathname));
    } catch (e) {
      if (e instanceof ApiFehler) {
        senden(res, antwort(e.status, { fehler: e.text, feld: e.feld }, e.status === 429 ? { "Retry-After": String(SPERRE_SEKUNDEN) } : {}));
      } else {
        console.error(e);
        senden(res, antwort(500, { fehler: "Interner Fehler." }));
      }
    }
  }

  const server = http.createServer(bearbeite);
  const schliesse = () => new Promise((ok) => {
    server.closeAllConnections();
    server.close(() => { db.close(); ok(); });
  });
  return { server, db, schliesse, fehlversuche, sitzungen };
}

module.exports = { erstelleServer, MAX_FEHLVERSUCHE };
