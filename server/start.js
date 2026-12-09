"use strict";

const path = require("node:path");
const { erstelleServer } = require("./app");

const dbPfad = process.env.KITA_DB || path.join(__dirname, "..", "kita.db");
const host = process.env.HOST || "127.0.0.1"; // im WLAN der Kita: HOST=0.0.0.0
const port = Number(process.env.PORT || 5000);

const app = erstelleServer({ dbPfad });
app.server.listen(port, host, () => console.log(`Kita-Zeiterfassung läuft auf http://${host}:${port}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => app.schliesse().then(() => process.exit(0)));
}
