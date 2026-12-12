// Point d'entrée des tests sur PC : même démarrage que l'appli, modules natifs fournis par le test.
export { startBackend } from "../src/backend/boot";
export { flush } from "../src/shims/fs";
export { saveAllNow } from "../src/shims/sqlite";
export { default as initSqlJs } from "sql.js";
