'use strict';

/* ===========================================================================
   Service Worker — DCE DAHARI
   20261221085044 et ["./","./index.html","./style.css","./app.js","./manifest.webmanifest","./data/design.json","./data/questionnaire.json","./images/0hh.png","./images/2hh.png","./images/4hh.png","./images/6hh.png","./images/au_dela.png","./images/au_dela_sans_tampon.png","./images/comp_aucune.png","./images/crete.png","./images/crete_avec_tampon.png","./images/fournitures.png","./images/frigo.png","./images/hangar.png","./images/platier.png","./images/platier_avec_tampon.png","./images/platier_sans_tampon.png","./images/tampon_absence.png","./images/tampon_presence.png"] sont remplacés par build_pwa.R.
   Stratégie : cache d'abord. Tout est mis en cache à l'installation, donc
   l'application fonctionne entièrement hors ligne après un premier chargement
   avec connexion.
   =========================================================================== */

var VERSION = '20261221085044';
var CACHE = 'dahari-dce-' + VERSION;
var FICHIERS = ["./","./index.html","./style.css","./app.js","./manifest.webmanifest","./data/design.json","./data/questionnaire.json","./images/0hh.png","./images/2hh.png","./images/4hh.png","./images/6hh.png","./images/au_dela.png","./images/au_dela_sans_tampon.png","./images/comp_aucune.png","./images/crete.png","./images/crete_avec_tampon.png","./images/fournitures.png","./images/frigo.png","./images/hangar.png","./images/platier.png","./images/platier_avec_tampon.png","./images/platier_sans_tampon.png","./images/tampon_absence.png","./images/tampon_presence.png"];

self.addEventListener('install', function (ev) {
  ev.waitUntil(
    caches.open(CACHE).then(function (c) {
      // addAll échoue en bloc si un seul fichier manque : on ajoute un par un
      // pour qu'une image absente ne rende pas l'application inutilisable.
      return Promise.all(FICHIERS.map(function (f) {
        return c.add(new Request(f, { cache: 'reload' })).catch(function () {
          console.warn('Non mis en cache : ' + f);
        });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.map(function (n) {
        if (n !== CACHE) return caches.delete(n);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (ev) {
  if (ev.request.method !== 'GET') return;
  ev.respondWith(
    caches.match(ev.request).then(function (rep) {
      if (rep) return rep;
      return fetch(ev.request).then(function (reseau) {
        // Mettre en cache ce qui a été récupéré au vol (une image oubliée)
        if (reseau && reseau.status === 200 && reseau.type === 'basic') {
          var copie = reseau.clone();
          caches.open(CACHE).then(function (c) { c.put(ev.request, copie); });
        }
        return reseau;
      }).catch(function () {
        // Hors ligne et absent du cache : pour une navigation, rendre la page
        if (ev.request.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'Hors ligne' });
      });
    })
  );
});
