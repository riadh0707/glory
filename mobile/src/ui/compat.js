/*
 * Contrôle de compatibilité, chargé avant tout le reste (écrit en JavaScript
 * ancien pour fonctionner partout). MedaCash a besoin du moteur web d'Android
 * (« Android System WebView » ou Chrome) en version 105 ou plus récente.
 * Sinon : message clair au lieu d'un écran blanc.
 */
(function () {
  var MIN = 105;
  var m = /Chrome\/(\d+)/.exec(navigator.userAgent);
  var v = m ? parseInt(m[1], 10) : 0;
  if (v >= MIN) return;
  window.__medacashTooOld = true;
  function show() {
    document.body.innerHTML =
      '<div style="font:16px/1.5 sans-serif;padding:32px;max-width:560px;margin:auto;color:#1b1c1a">' +
      '<h1 style="font-size:22px;color:#0b6e55">MedaCash ne peut pas démarrer</h1>' +
      "<p>Le moteur web de cet appareil est trop ancien (version " + (v || "inconnue") + ", il faut " + MIN + " ou plus).</p>" +
      "<p>Ouvrez le <b>Play Store</b>, cherchez <b>Android System WebView</b> (et <b>Chrome</b>) et mettez-les à jour, puis relancez MedaCash.</p>" +
      "</div>";
  }
  if (document.body) show();
  else document.addEventListener("DOMContentLoaded", show);
})();
