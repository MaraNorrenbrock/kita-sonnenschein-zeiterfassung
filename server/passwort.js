"use strict";

/* Passwörter mit scrypt (in Node eingebaut, kein Zusatzpaket). Format: scrypt$salt$hash (hex). */

const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const LAENGE = 64;

function hashSync(passwort) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${crypto.scryptSync(passwort, salt, LAENGE).toString("hex")}`;
}

async function hash(passwort) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(passwort, salt, LAENGE)).toString("hex")}`;
}

async function pruefe(passwort, gespeichert) {
  const [art, salt, erwartet] = String(gespeichert).split("$");
  if (art !== "scrypt" || !salt || !erwartet) return false;
  const ist = await scrypt(String(passwort), Buffer.from(salt, "hex"), LAENGE);
  const soll = Buffer.from(erwartet, "hex");
  return soll.length === ist.length && crypto.timingSafeEqual(ist, soll);
}

module.exports = { hash, hashSync, pruefe };
