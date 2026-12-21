'use strict';

/* ===========================================================================
   DCE DAHARI — logique de l'application hors ligne
   Généré par build_pwa.R : ne pas modifier ici, modifier le script R.
   =========================================================================== */

var CLE_ETAT = 'dahari_dce_etat';
var CLE_FAITES = 'dahari_dce_terminees';
var CLE_EXPORT = 'dahari_dce_dernier_export';
var CLE_JOURNAL = 'dahari_dce_journal';

var DESIGN = null;
var Q = null;
var etat = null;

// Écran d'administration : un drapeau hors de `etat`, pour que fermer puis
// rouvrir l'application ne ramène jamais sur cet écran, et pour qu'un
// entretien en cours ne soit pas perturbé.
var ecranAdmin = false;
// Remis à faux à chaque ouverture de l'écran : il faut donc réexporter avant
// chaque suppression, et non une fois pour toutes.
var exportFaitSession = false;

/* ------------------------------ stockage ------------------------------ */

function lireFaites() {
  try { return JSON.parse(localStorage.getItem(CLE_FAITES) || '[]'); }
  catch (e) { return []; }
}
function ecrireFaites(f) {
  localStorage.setItem(CLE_FAITES, JSON.stringify(f));
}
function sauverEtat() {
  if (etat) { localStorage.setItem(CLE_ETAT, JSON.stringify(etat)); }
}
function lireEtat() {
  try {
    var s = localStorage.getItem(CLE_ETAT);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}
function effacerEtat() { localStorage.removeItem(CLE_ETAT); }

function lireJournal() {
  try { return JSON.parse(localStorage.getItem(CLE_JOURNAL) || '[]'); }
  catch (e) { return []; }
}
function ajouterJournal(entree) {
  var j = lireJournal();
  j.push(entree);
  localStorage.setItem(CLE_JOURNAL, JSON.stringify(j));
}

function majCompteur() {
  var info = document.getElementById('compteur');
  if (info) info.textContent = lireFaites().length + ' enquête(s) sur cette tablette';
}

/* ------------------------------ utilitaires ------------------------------ */

function melanger(a) {
  var b = a.slice();
  for (var i = b.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = b[i]; b[i] = b[j]; b[j] = t;
  }
  return b;
}

function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var reste = arr.slice(0, i).concat(arr.slice(i + 1));
    var sous = permutations(reste);
    for (var k = 0; k < sous.length; k++) out.push([arr[i]].concat(sous[k]));
  }
  return out;
}

function echapper(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* Horodatage. On exporte l'heure LOCALE de la tablette, qui est l'heure de
   terrain, et aussi l'instant ISO brut : si le fuseau d'une tablette est mal
   réglé, les colonnes locales sont fausses mais restent recalculables. */
function deuxChiffres(n) { return (n < 10 ? '0' : '') + n; }

function dateLocale(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + deuxChiffres(d.getMonth() + 1) + '-' +
         deuxChiffres(d.getDate());
}

function heureLocale(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return deuxChiffres(d.getHours()) + ':' + deuxChiffres(d.getMinutes()) + ':' +
         deuxChiffres(d.getSeconds());
}

function dureeMinutes(debut, fin) {
  if (!debut || !fin) return '';
  var a = new Date(debut).getTime(), b = new Date(fin).getTime();
  if (isNaN(a) || isNaN(b) || b < a) return '';
  return Math.round((b - a) / 60000 * 10) / 10;
}

/* Chronométrage par tâche de choix. `duree_s` s'accumule, donc un retour en
   arrière ajoute du temps à la tâche concernée au lieu de l'écraser. */
function entrerTache(i) {
  if (!etat.temps) etat.temps = {};
  var idSet = etat.ordre[i];
  if (!etat.temps[idSet]) etat.temps[idSet] = { duree_s: 0 };
  etat.temps[idSet].arrivee = Date.now();
}

function quitterTache(i) {
  if (!etat.temps) return;
  var idSet = etat.ordre[i];
  var t = etat.temps[idSet];
  if (t && t.arrivee) {
    t.duree_s += Math.round((Date.now() - t.arrivee) / 1000);
    delete t.arrivee;
  }
}

function uniques(a) {
  var vus = {}, out = [];
  for (var i = 0; i < a.length; i++) {
    var c = String(a[i]);
    if (!vus[c]) { vus[c] = 1; out.push(a[i]); }
  }
  return out;
}

/* ------------------------------ session ------------------------------ */

function nouvelleSession() {
  var faites = lireFaites();
  var blocs = uniques(DESIGN.cartes.map(function (c) { return c.bloc; }))
    .sort(function (a, b) { return a - b; });
  var bloc = blocs[faites.length % blocs.length];

  var sets = uniques(DESIGN.cartes
    .filter(function (c) { return c.bloc === bloc; })
    .map(function (c) { return c.ensemble_choix; }));

  var ordre = melanger(sets);

  // Les 6 permutations des 3 alternatives, une par tâche : chaque alternative
  // occupe chaque position exactement deux fois sur 6 tâches.
  var perms = melanger(permutations(DESIGN.alternatives));
  var positions = ordre.map(function (_, i) { return perms[i % perms.length]; });

  return {
    // `debut` = ouverture de l'application. `debut_entretien`, posé au moment
    // où l'enquêteur quitte l'écran d'introduction, est le vrai début : une
    // tablette laissée ouverte sur l'accueil fausserait sinon la durée.
    debut: new Date().toISOString(),
    debut_entretien: null,
    temps: {},
    ecran: 'intro',
    bloc: bloc,
    ordre: ordre,
    positions: positions,
    tache: 0,
    reponses: {},
    choix: {},
    raisons: {}
  };
}

/* ------------------------------ questions ------------------------------ */

function sectionParId(id) {
  for (var i = 0; i < Q.sections.length; i++) {
    if (Q.sections[i].id === id) return Q.sections[i];
  }
  return null;
}

function visible(q) {
  if (!q.condition) return true;
  var v = etat.reponses[q.condition.champ];
  if (v === undefined || v === null) return false;
  if (Array.isArray(v)) return v.indexOf(q.condition.valeur) > -1;
  return String(v) === String(q.condition.valeur);
}

function pilotesCondition(section) {
  var p = {};
  section.questions.forEach(function (q) {
    if (q.condition) p[q.condition.champ] = 1;
  });
  return p;
}

function rendreQuestion(q) {
  if (!visible(q)) return '';
  var h = '<div class="question" data-qid="' + echapper(q.id) + '">';
  if (q.num) {
    h += '<h4>' + echapper(q.num) + '. ' + echapper(q.texte) + '</h4>';
  } else {
    h += '<h4>' + echapper(q.texte) + '</h4>';
  }
  if (q.note) h += '<p class="note">' + echapper(q.note) + '</p>';

  var val = etat.reponses[q.id];

  if (q.type === 'radio' || q.type === 'likert') {
    q.options.forEach(function (o) {
      var coche = String(val) === String(o.value) ? ' checked' : '';
      h += '<label class="opt"><input type="radio" name="' + echapper(q.id) +
           '" value="' + echapper(o.value) + '"' + coche + '> ' +
           echapper(o.label) + '</label>';
    });
  } else if (q.type === 'checkbox') {
    var choisis = Array.isArray(val) ? val.map(String) : [];
    q.options.forEach(function (o) {
      var coche = choisis.indexOf(String(o.value)) > -1 ? ' checked' : '';
      h += '<label class="opt"><input type="checkbox" name="' + echapper(q.id) +
           '" value="' + echapper(o.value) + '"' + coche + '> ' +
           echapper(o.label) + '</label>';
    });
  } else if (q.type === 'number') {
    h += '<input type="number" inputmode="numeric" name="' + echapper(q.id) +
         '" value="' + echapper(val === undefined ? '' : val) + '"' +
         (q.min !== undefined ? ' min="' + q.min + '"' : '') +
         (q.max !== undefined ? ' max="' + q.max + '"' : '') + '>';
  } else if (q.type === 'textarea') {
    h += '<textarea name="' + echapper(q.id) + '" rows="3">' +
         echapper(val === undefined ? '' : val) + '</textarea>';
  } else {
    h += '<input type="text" name="' + echapper(q.id) + '" value="' +
         echapper(val === undefined ? '' : val) + '">';
  }

  // Champ « Précisez » lié à une modalité Autre
  if (q.autre) {
    var actif = false;
    if (Array.isArray(val)) actif = val.map(String).indexOf(String(q.autre)) > -1;
    else actif = String(val) === String(q.autre);
    if (actif) {
      var va = etat.reponses[q.id + '_autre'];
      h += '<div class="precisez"><label>Précisez :</label>' +
           '<input type="text" name="' + echapper(q.id) + '_autre" value="' +
           echapper(va === undefined ? '' : va) + '"></div>';
    }
  }

  h += '</div>';
  return h;
}

function manquantsSection(section) {
  var m = [];
  section.questions.forEach(function (q) {
    if (!visible(q)) return;
    if (q.requis === false) return;
    var v = etat.reponses[q.id];
    var vide = v === undefined || v === null || v === '' ||
               (Array.isArray(v) && v.length === 0);
    if (vide) { m.push(q.num ? 'Q' + q.num : q.texte.slice(0, 20)); return; }
    if (q.autre) {
      var actif = Array.isArray(v)
        ? v.map(String).indexOf(String(q.autre)) > -1
        : String(v) === String(q.autre);
      var va = etat.reponses[q.id + '_autre'];
      if (actif && (va === undefined || String(va).trim() === '')) {
        m.push('Q' + q.num + ' (préciser)');
      }
    }
  });
  return m;
}

/* ------------------------------ rendu ------------------------------ */

function el() { return document.getElementById('app'); }

function barre(pct) {
  return '<div class="progress"><div class="progress-bar" style="width:' +
         pct + '%">' + Math.round(pct) + '%</div></div>';
}

function rendre() {
  if (ecranAdmin) return rendreAdmin();
  var e = etat.ecran;
  if (e === 'intro') return rendreIntro();
  if (e === 'explication') return rendreExplication();
  if (e === 'dce') return rendreDCE();
  if (e === 'exclu') return rendreExclu();
  if (e === 'merci') return rendreMerci();
  return rendreSection(e);
}

function rendreIntro() {
  var h = '<div class="header"><h1>' + echapper(Q.titre) + '</h1></div>';
  h += '<div class="texte">' + Q.intro + '</div>';
  h += '<div class="consentement"><label class="opt"><input type="checkbox" id="consent"' +
       (etat.reponses.consent ? ' checked' : '') + '> ' +
       echapper(Q.consentement) + '</label></div>';
  h += '<button class="btn primaire" data-action="vers-section" data-cible="A"' +
       (etat.reponses.consent ? '' : ' disabled') + '>Commencer l\'enquête</button>';
  el().innerHTML = h;
}

function rendreSection(id) {
  var s = sectionParId(id);
  var h = '<div class="header"><h2>' + echapper(s.titre) + '</h2></div>';
  if (s.intro) h += '<div class="texte encadre">' + s.intro + '</div>';
  h += '<div class="questions">';
  s.questions.forEach(function (q) { h += rendreQuestion(q); });
  h += '</div><div class="nav">';
  if (s.precedent) {
    h += '<button class="btn" data-action="vers-section" data-cible="' +
         echapper(s.precedent) + '">← Retour</button>';
  }
  h += '<button class="btn succes" data-action="valider" data-cible="' +
       echapper(id) + '">' + echapper(s.bouton || 'Continuer →') + '</button>';
  h += '</div>';
  el().innerHTML = h;
}

function rendreExplication() {
  var h = '<div class="header"><h2>' + echapper(Q.explication.titre) + '</h2></div>';
  h += '<div class="texte encadre">' + Q.explication.intro + '</div>';
  h += '<h3 class="centre">Explication des attributs et des niveaux</h3>';

  Q.explication.attributs.forEach(function (a) {
    h += '<div class="attribut-bloc"><h3>' + echapper(a.titre) + '</h3>';
    h += '<p class="justifie">' + echapper(a.definition) + '</p>';
    h += '<p class="compte">Cet attribut comporte ' + a.niveaux.length + ' niveaux :</p>';
    h += '<div class="vignettes">';
    a.niveaux.forEach(function (n) {
      h += '<div class="vignette">';
      if (n.image) {
        h += '<img src="./images/' + echapper(n.image) + '" alt="' +
             echapper(n.libelle) + '" onerror="this.className=\'img-absente\'">';
      } else {
        h += '<div class="img-absente">image manquante</div>';
      }
      h += '<div class="vignette-titre">' + echapper(n.libelle) + '</div>';
      if (n.definition) {
        h += '<div class="vignette-texte">' + echapper(n.definition) + '</div>';
      }
      h += '</div>';
    });
    h += '</div></div>';
  });

  h += '<div class="nav">';
  h += '<button class="btn" data-action="vers-section" data-cible="B">← Retour</button>';
  h += '<button class="btn primaire" data-action="vers-dce">Commencer le choix des scénarios</button>';
  h += '</div>';
  el().innerHTML = h;
  window.scrollTo(0, 0);
}

function cartesTache(i) {
  var idSet = etat.ordre[i];
  var ordrePos = etat.positions[i];
  var cartes = DESIGN.cartes.filter(function (c) {
    return c.bloc === etat.bloc && c.ensemble_choix === idSet;
  });
  return ordrePos.map(function (alt) {
    for (var k = 0; k < cartes.length; k++) {
      if (cartes[k].alternative === alt) return cartes[k];
    }
    return null;
  }).filter(function (c) { return c !== null; });
}

function rendreDCE() {
  var i = etat.tache;
  var n = etat.ordre.length;
  var idSet = etat.ordre[i];
  var cartes = cartesTache(i);
  var choisi = etat.choix[idSet];

  var h = '<div class="header"><h2>Quel scénario préférez-vous ?</h2></div>';
  h += barre(i / n * 100);
  h += '<h3 class="centre">Scénario ' + (i + 1) + ' sur ' + n + '</h3>';
  h += '<p class="centre note">Touchez la carte de votre choix</p>';
  h += '<div class="cartes">';

  var numScenario = 0;
  cartes.forEach(function (c) {
    var estOO = c.alternative === 'OptOut';
    if (!estOO) numScenario++;
    var cls = 'carte' + (estOO ? ' carte-optout' : '') +
              (choisi === c.alternative ? ' selectionnee' : '');
    h += '<div class="' + cls + '" data-action="choisir" data-alt="' +
         echapper(c.alternative) + '">';
    if (estOO) {
      h += '<div class="optout-contenu"><div class="optout-icone">\ud83d\udeab</div>' +
           '<h4>' + echapper(Q.dce.libelle_optout) + '</h4>' +
           '<p class="note">' + echapper(Q.dce.sous_libelle_optout) + '</p></div>';
    } else {
      h += '<h4 class="centre">OPTION ' + numScenario + '</h4>';
      Q.dce.attributs.forEach(function (a) {
        var valeur = c[a.champ];
        var img = Q.images[a.champ] ? Q.images[a.champ][String(valeur)] : null;
        h += '<div class="attribut"><div class="attribut-nom">' +
             echapper(a.titre) + '</div>';
        if (img) {
          h += '<img class="attribut-image" src="./images/' + echapper(img) +
               '" alt="" onerror="this.style.display=\'none\'">';
        }
        h += '<div class="attribut-valeur">' +
             echapper(libelleNiveau(a.champ, valeur)) + '</div></div>';
      });
    }
    h += '</div>';
  });
  h += '</div>';

  if (choisi === 'OptOut') {
    var r = etat.raisons[idSet] || {};
    h += '<div class="optout-question"><h4>' + echapper(Q.dce.question_optout) + '</h4>';
    h += '<p class="note">Choisissez la raison principale.</p>';
    Q.dce.raisons_optout.forEach(function (o) {
      var coche = String(r.code) === String(o.value) ? ' checked' : '';
      h += '<label class="opt"><input type="radio" name="raison_optout" value="' +
           echapper(o.value) + '"' + coche + '> ' + echapper(o.label) + '</label>';
    });
    if (String(r.code) === String(Q.dce.code_autre_raison)) {
      h += '<div class="precisez"><label>Précisez :</label>' +
           '<input type="text" name="raison_optout_autre" value="' +
           echapper(r.autre || '') + '"></div>';
    }
    h += '</div>';
  }

  h += '<div class="nav">';
  h += '<button class="btn" data-action="dce-prec"' + (i === 0 ? ' disabled' : '') +
       '>← Précédent</button>';
  h += '<button class="btn succes" data-action="dce-suiv">' +
       (i === n - 1 ? 'Terminer ✓' : 'Suivant →') + '</button>';
  h += '</div>';
  el().innerHTML = h;
}

function libelleNiveau(champ, valeur) {
  if (champ === 'temps_volontaire') {
    return Number(valeur) === 0 ? 'Aucun ' + Q.dce.unite_temps
                                : valeur + ' ' + Q.dce.unite_temps;
  }
  if (Q.libelles && Q.libelles[String(valeur)]) return Q.libelles[String(valeur)];
  return String(valeur);
}

function rendreExclu() {
  el().innerHTML = '<div class="header"><h2>Fin de l\'entretien</h2></div>' +
    '<div class="texte centre"><p>' + echapper(Q.message_exclu) + '</p>' +
    '<p class="note">Merci de remettre la tablette à l\'enquêteur.</p></div>' +
    '<button class="btn" data-action="recommencer">Nouvelle enquête</button>';
}

function rendreMerci() {
  var faites = lireFaites();
  el().innerHTML = '<div class="header"><h2>✓ Merci pour votre participation</h2></div>' +
    '<div class="texte centre"><p>L\'enquête a été enregistrée sur la tablette.</p>' +
    '<p class="note">' + faites.length + ' enquête(s) enregistrée(s) au total.</p>' +
    '<p class="note">Vous pouvez maintenant remettre la tablette à l\'enquêteur.</p></div>' +
    '<button class="btn primaire" data-action="recommencer">Commencer une nouvelle enquête</button>' +
    '<button class="btn" data-action="exporter">Exporter toutes les enquêtes (CSV)</button>';
}

/* ------------------------------ administration ------------------------------ */

function ouvrirAdmin() {
  // Le code n'est pas un verrou : il est lisible dans le JavaScript de la page.
  // Il protège d'une manipulation accidentelle par un répondant, pas d'un tiers
  // décidé. Les données elles-mêmes ne sont protégées que par la tablette.
  if (Q && Q.code_admin) {
    var saisi = prompt('Code administrateur :');
    if (saisi === null) return;
    if (String(saisi).trim() !== String(Q.code_admin)) {
      alert('Code incorrect.');
      return;
    }
  }
  exportFaitSession = false;
  ecranAdmin = true;
  rendre();
  window.scrollTo(0, 0);
}

function rendreAdmin() {
  var faites = lireFaites();
  var n = faites.length;

  var parBloc = {}, parEnq = {}, dates = [], durees = [];
  faites.forEach(function (e) {
    parBloc[e.bloc] = (parBloc[e.bloc] || 0) + 1;
    var q = (e.reponses && e.reponses.enqueteur) ? String(e.reponses.enqueteur).trim() : '';
    if (!q) q = '(non renseigné)';
    parEnq[q] = (parEnq[q] || 0) + 1;
    if (e.fin) dates.push(e.fin);
    var d = dureeMinutes(e.debut_entretien || e.debut, e.fin);
    if (d !== '') durees.push(d);
  });
  dates.sort();
  durees.sort(function (a, b) { return a - b; });

  function listeComptes(obj, libelle) {
    var cles = Object.keys(obj).sort();
    if (cles.length === 0) return '';
    var h = '<table class="admin-table"><tr><th>' + echapper(libelle) +
            '</th><th>Enquêtes</th></tr>';
    cles.forEach(function (k) {
      h += '<tr><td>' + echapper(k) + '</td><td>' + obj[k] + '</td></tr>';
    });
    return h + '</table>';
  }

  var dernierExport = localStorage.getItem(CLE_EXPORT);
  var enCours = lireEtat();

  var h = '<div class="header"><h2>⚙ Administration</h2></div>';

  h += '<div class="admin-bloc"><h3>Enquêtes enregistrées</h3>';
  h += '<p class="admin-chiffre">' + n + '</p>';
  if (dates.length > 0) {
    h += '<p class="note">Première : ' + echapper(dates[0].slice(0, 16).replace('T', ' ')) +
         ' — dernière : ' + echapper(dates[dates.length - 1].slice(0, 16).replace('T', ' ')) +
         '</p>';
  }
  h += '<p class="note">Dernier export : ' +
       (dernierExport ? echapper(dernierExport.slice(0, 16).replace('T', ' '))
                      : '<strong>jamais</strong>') + '</p>';
  h += '<p class="note">Entretien en cours : ' +
       (enCours ? 'oui, il sera conservé' : 'non') + '</p>';
  if (durees.length > 0) {
    var somme = 0;
    durees.forEach(function (d) { somme += d; });
    var med = durees.length % 2
      ? durees[(durees.length - 1) / 2]
      : (durees[durees.length / 2 - 1] + durees[durees.length / 2]) / 2;
    h += '<p class="note">Durée : médiane ' + (Math.round(med * 10) / 10) +
         ' min, moyenne ' + (Math.round(somme / durees.length * 10) / 10) +
         ' min, étendue ' + durees[0] + '–' + durees[durees.length - 1] + ' min</p>';
  }
  h += '</div>';

  if (n > 0) {
    h += '<div class="admin-bloc"><h3>Répartition</h3>';
    h += listeComptes(parBloc, 'Bloc');
    h += listeComptes(parEnq, 'Enquêteur');
    h += '<p class="note">Les blocs doivent être équilibrés à une unité près ; ' +
         'un écart plus grand signale des enquêtes interrompues.</p>';
    h += '</div>';
  }

  h += '<div class="admin-bloc"><h3>Sauvegarde</h3>';
  h += '<p class="note">Exporter chaque soir. Le fichier contient toutes les ' +
       'enquêtes de la tablette, un export quotidien ne coûte donc rien.</p>';
  h += '<button class="btn primaire" data-action="admin-exporter"' +
       (n === 0 ? ' disabled' : '') + '>Exporter les ' + n + ' enquête(s) en CSV</button>';
  h += '</div>';

  h += '<div class="admin-bloc danger"><h3>Effacer la tablette</h3>';
  if (!exportFaitSession) {
    h += '<p class="note">Le bouton s\'activera après un export réussi, ' +
         'effectué maintenant. Un export plus ancien ne suffit pas.</p>';
  } else {
    h += '<p class="note"><strong>Export effectué.</strong> Vérifiez que le ' +
         'fichier CSV est bien copié hors de la tablette avant d\'effacer.</p>';
  }
  h += '<button class="btn danger" data-action="admin-supprimer"' +
       (exportFaitSession && n > 0 ? '' : ' disabled') +
       '>Effacer définitivement les enquêtes</button>';
  h += '</div>';

  var journal = lireJournal();
  if (journal.length > 0) {
    h += '<div class="admin-bloc"><h3>Historique des suppressions</h3>' +
         '<table class="admin-table"><tr><th>Date</th><th>Enquêtes effacées</th></tr>';
    journal.slice(-10).reverse().forEach(function (e) {
      h += '<tr><td>' + echapper(String(e.date).slice(0, 16).replace('T', ' ')) +
           '</td><td>' + echapper(e.n) + '</td></tr>';
    });
    h += '</table></div>';
  }

  h += '<div class="nav"><button class="btn" data-action="admin-fermer">' +
       '← Revenir à l\'enquête</button></div>';

  el().innerHTML = h;
}

/* ------------------------------ export CSV ------------------------------ */

function lignesEnquete(enq) {
  var lignes = [];
  var base = {};
  var debut = enq.debut_entretien || enq.debut;
  var fin = enq.fin;

  base.timestamp = fin || debut;
  base.id_repondant = enq.reponses.pecheur || '';
  base.enqueteur = enq.reponses.enqueteur || '';
  base.date_entretien = dateLocale(debut);
  base.heure_debut = heureLocale(debut);
  base.heure_fin = heureLocale(fin);
  base.duree_minutes = dureeMinutes(debut, fin);

  Object.keys(enq.reponses).forEach(function (k) {
    if (k === 'pecheur' || k === 'enqueteur' || k === 'consent') return;
    var v = enq.reponses[k];
    base[k] = Array.isArray(v) ? v.join(';') : (v === undefined ? '' : v);
  });

  var annee = parseInt(enq.reponses.annee_naissance, 10);
  if (!isNaN(annee)) {
    base.age_approx = new Date(fin || debut).getFullYear() - annee;
  }

  // Instants bruts, conservés pour pouvoir tout recalculer si le fuseau
  // horaire d'une tablette s'avérait mal réglé.
  base.debut_iso = debut || '';
  base.fin_iso = fin || '';
  base.ouverture_appli_iso = enq.debut || '';

  for (var i = 0; i < enq.ordre.length; i++) {
    var idSet = enq.ordre[i];
    var alts = enq.positions[i];
    var choisi = enq.choix[idSet];
    var rai = enq.raisons[idSet] || {};
    for (var p = 0; p < alts.length; p++) {
      var alt = alts[p];
      var carte = null;
      for (var k2 = 0; k2 < DESIGN.cartes.length; k2++) {
        var c = DESIGN.cartes[k2];
        if (c.bloc === enq.bloc && c.ensemble_choix === idSet &&
            c.alternative === alt) { carte = c; break; }
      }
      if (!carte) continue;
      var ligne = {};
      Object.keys(base).forEach(function (k3) { ligne[k3] = base[k3]; });
      ligne.bloc = enq.bloc;
      ligne.carte_id = carte.carte_id || '';
      ligne.tache = i + 1;
      ligne.duree_tache_s = (enq.temps && enq.temps[idSet] &&
                             enq.temps[idSet].duree_s !== undefined)
        ? enq.temps[idSet].duree_s : '';
      ligne.ensemble_choix = idSet;
      ligne.alternative = alt;
      ligne.position = p + 1;
      ligne.choix = (choisi === alt) ? 1 : 0;
      ligne.raison_optout = rai.code || '';
      ligne.raison_optout_autre = rai.autre || '';
      ligne.localisation = carte.localisation === null ? '' : carte.localisation;
      ligne.zone_tampon = carte.zone_tampon === null ? '' : carte.zone_tampon;
      ligne.temps_volontaire = carte.temps_volontaire === null ? '' : carte.temps_volontaire;
      ligne.compensation = carte.compensation === null ? '' : carte.compensation;
      lignes.push(ligne);
    }
  }
  return lignes;
}

function versCSV(enquetes) {
  var toutes = [];
  enquetes.forEach(function (e) {
    lignesEnquete(e).forEach(function (l) { toutes.push(l); });
  });
  if (toutes.length === 0) return '';

  var cols = [];
  var vus = {};
  toutes.forEach(function (l) {
    Object.keys(l).forEach(function (k) {
      if (!vus[k]) { vus[k] = 1; cols.push(k); }
    });
  });

  function cellule(v) {
    var s = (v === undefined || v === null) ? '' : String(v);
    if (s.indexOf('"') > -1 || s.indexOf(',') > -1 || s.indexOf('\n') > -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  var out = [cols.join(',')];
  toutes.forEach(function (l) {
    out.push(cols.map(function (k) { return cellule(l[k]); }).join(','));
  });
  return out.join('\n');
}

function exporter() {
  var faites = lireFaites();
  if (faites.length === 0) {
    alert('Aucune enquête enregistrée sur cette tablette.');
    return false;
  }
  // ﻿ : marque d'ordre des octets, pour qu'Excel ouvre l'UTF-8 correctement
  var blob = new Blob(['﻿' + versCSV(faites)],
                      { type: 'text/csv;charset=utf-8;' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'DCE_DAHARI_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
  localStorage.setItem(CLE_EXPORT, new Date().toISOString());
  return true;
}

/* ------------------------------ interactions ------------------------------ */

function valeurChamp(input) {
  if (input.type === 'checkbox' && input.name !== 'consent') {
    var boites = document.querySelectorAll('input[type=checkbox][name="' +
                                           input.name + '"]');
    var v = [];
    for (var i = 0; i < boites.length; i++) {
      if (boites[i].checked) v.push(boites[i].value);
    }
    return v;
  }
  return input.value;
}

function brancher() {
  var zone = el();

  zone.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t.name && t.id !== 'consent') return;

    if (t.id === 'consent') {
      etat.reponses.consent = t.checked;
      sauverEtat();
      rendre();
      return;
    }

    if (t.name === 'raison_optout') {
      var idSet = etat.ordre[etat.tache];
      var r = etat.raisons[idSet] || {};
      r.code = t.value;
      etat.raisons[idSet] = r;
      sauverEtat();
      rendre();
      return;
    }
    if (t.name === 'raison_optout_autre') {
      var idSet2 = etat.ordre[etat.tache];
      var r2 = etat.raisons[idSet2] || {};
      r2.autre = t.value;
      etat.raisons[idSet2] = r2;
      sauverEtat();
      return;
    }

    etat.reponses[t.name] = valeurChamp(t);
    sauverEtat();

    // Ne redessiner que si ce champ pilote une condition ou un « Précisez »,
    // sinon la saisie de texte perdrait le curseur à chaque frappe.
    var s = sectionParId(etat.ecran);
    var redessiner = false;
    if (s) {
      var pilotes = pilotesCondition(s);
      if (pilotes[t.name]) redessiner = true;
      s.questions.forEach(function (q) {
        if (q.id === t.name && q.autre) redessiner = true;
      });
    }
    if (redessiner) rendre();
  });

  zone.addEventListener('click', function (ev) {
    var cible = ev.target.closest('[data-action]');
    if (!cible) return;
    var action = cible.getAttribute('data-action');

    if (action === 'vers-section') {
      if (!etat.debut_entretien) etat.debut_entretien = new Date().toISOString();
      if (etat.ecran === 'dce') quitterTache(etat.tache);
      etat.ecran = cible.getAttribute('data-cible');
      sauverEtat(); rendre(); window.scrollTo(0, 0);

    } else if (action === 'valider') {
      var id = cible.getAttribute('data-cible');
      var s = sectionParId(id);
      var m = manquantsSection(s);
      if (m.length > 0) {
        alert('À compléter : ' + m.join(', '));
        return;
      }
      // Sortie du questionnaire si mineur
      if (s.sortie_si) {
        var v = parseInt(etat.reponses[s.sortie_si.champ], 10);
        if (!isNaN(v) && v > s.sortie_si.au_dela_de) {
          etat.ecran = 'exclu'; sauverEtat(); rendre(); return;
        }
      }
      etat.ecran = s.suivant;
      if (s.suivant === 'fin') { terminer(); return; }
      sauverEtat(); rendre(); window.scrollTo(0, 0);

    } else if (action === 'vers-dce') {
      etat.ecran = 'dce'; etat.tache = 0; entrerTache(0);
      sauverEtat(); rendre(); window.scrollTo(0, 0);

    } else if (action === 'choisir') {
      var idSet = etat.ordre[etat.tache];
      etat.choix[idSet] = cible.getAttribute('data-alt');
      if (etat.choix[idSet] !== 'OptOut') delete etat.raisons[idSet];
      sauverEtat(); rendre();

    } else if (action === 'dce-prec') {
      if (etat.tache > 0) {
        quitterTache(etat.tache); etat.tache--; entrerTache(etat.tache);
        sauverEtat(); rendre(); window.scrollTo(0, 0);
      }

    } else if (action === 'dce-suiv') {
      var idS = etat.ordre[etat.tache];
      if (!etat.choix[idS]) { alert('Merci de choisir une option avant de continuer.'); return; }
      if (etat.choix[idS] === 'OptOut') {
        var r = etat.raisons[idS];
        if (!r || !r.code) { alert('Merci d\'indiquer pourquoi vous n\'avez rien choisi.'); return; }
        if (String(r.code) === String(Q.dce.code_autre_raison) &&
            (!r.autre || r.autre.trim() === '')) {
          alert('Merci de préciser l\'autre raison.'); return;
        }
      }
      quitterTache(etat.tache);
      if (etat.tache < etat.ordre.length - 1) {
        etat.tache++; entrerTache(etat.tache);
        sauverEtat(); rendre(); window.scrollTo(0, 0);
      } else {
        etat.ecran = Q.dce.suivant; sauverEtat(); rendre(); window.scrollTo(0, 0);
      }

    } else if (action === 'recommencer') {
      effacerEtat();
      etat = nouvelleSession();
      sauverEtat(); rendre(); window.scrollTo(0, 0);

    } else if (action === 'exporter') {
      exporter();

    } else if (action === 'admin-exporter') {
      if (exporter()) {
        exportFaitSession = true;
        rendre();
      }

    } else if (action === 'admin-supprimer') {
      // Deux verrous : un export réussi dans cette session, et un mot à taper.
      if (!exportFaitSession) {
        alert('Exportez d\'abord les enquêtes.');
        return;
      }
      var nb = lireFaites().length;
      if (nb === 0) return;
      var mot = prompt('Cette action efface définitivement les ' + nb +
                       ' enquête(s) de cette tablette.\n' +
                       'Tapez SUPPRIMER pour confirmer :');
      if (mot === null) return;
      if (String(mot).trim().toUpperCase() !== 'SUPPRIMER') {
        alert('Suppression annulée.');
        return;
      }
      ajouterJournal({ date: new Date().toISOString(), n: nb });
      localStorage.removeItem(CLE_FAITES);
      exportFaitSession = false;
      majCompteur();
      rendre();
      alert(nb + ' enquête(s) effacée(s). L\'entretien en cours, s\'il y en a un, ' +
            'est conservé.');

    } else if (action === 'admin-fermer') {
      ecranAdmin = false;
      rendre();
      window.scrollTo(0, 0);
    }
  });
}

function terminer() {
  etat.fin = new Date().toISOString();
  var faites = lireFaites();
  faites.push(etat);
  ecrireFaites(faites);
  effacerEtat();
  etat.ecran = 'merci';
  majCompteur();
  rendre();
  window.scrollTo(0, 0);
}

/* ------------------------------ démarrage ------------------------------ */

function demarrer() {
  return Promise.all([
    fetch('./data/questionnaire.json').then(function (r) { return r.json(); }),
    fetch('./data/design.json').then(function (r) { return r.json(); })
  ]).then(function (res) {
    Q = res[0];
    DESIGN = res[1];
    etat = lireEtat() || nouvelleSession();

    // Si l'application a été fermée au milieu d'une tâche, `arrivee` pointe sur
    // un instant ancien : le compter inclurait toute la durée de fermeture. On
    // l'abandonne et on repart du moment présent.
    if (etat.temps) {
      Object.keys(etat.temps).forEach(function (k) { delete etat.temps[k].arrivee; });
    }
    if (etat.ecran === 'dce') entrerTache(etat.tache);

    brancher();
    rendre();
    majCompteur();
    var btn = document.getElementById('btn-admin');
    if (btn) btn.addEventListener('click', ouvrirAdmin);
  }).catch(function (e) {
    el().innerHTML = '<div class="erreur"><h3>Chargement impossible</h3><p>' +
      echapper(e.message) + '</p><p class="note">Ouvrir la page une première fois ' +
      'avec une connexion, puis la recharger.</p></div>';
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').catch(function () { /* hors ligne */ });
  });
}

document.addEventListener('DOMContentLoaded', demarrer);
