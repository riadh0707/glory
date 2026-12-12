/**
 * Options communes pour regrouper la partie « logiciel » de MedaCash mobile
 * (appli : tools/build-www.js ; tests sur PC : test/test-backend.js).
 * Les briques Node et Electron utilisées par le code commun sont remplacées
 * par leurs équivalents mobiles (src/shims).
 */
const path = require("path");
const M = path.join(__dirname, "..");
const S = (f) => path.join(M, "src", "shims", f);

module.exports = function backendOptions({ version }) {
  return {
    bundle: true,
    platform: "browser",
    target: ["chrome90"],
    logLevel: "warning",
    inject: [S("globals.ts")],
    define: { __dirname: '"/app/main"', __APP_VERSION__: JSON.stringify(version), global: "globalThis" },
    alias: {
      electron: S("electron.ts"),
      "electron-updater": S("electron-updater.ts"),
      fs: S("fs.ts"),
      path: require.resolve("path-browserify", { paths: [M] }),
      crypto: S("crypto.ts"),
      os: S("os.ts"),
      child_process: S("child_process.ts"),
      zlib: S("zlib.ts"),
      url: S("url.ts"),
      net: S("net.ts"),
      https: S("https.ts"),
      axios: S("axios.ts"),
      soap: S("soap.ts"),
      "node:sqlite": S("sqlite.ts"),
      // buffer (web) + encodage base64url : voir src/shims/buffer.ts.
      buffer: S("buffer.ts"),
    },
    nodePaths: [path.join(M, "node_modules")],
  };
};
