/*
    kukifex.js - Startseite, die sich selbst aus GitHub fuellt.

    Eine App erscheint, wenn ihr Repository im Konto "kukifex"
        1. das Thema (Topic) "kukifex-app" traegt,
        2. GitHub Pages eingeschaltet hat und
        3. im Wurzelordner eine Datei kukifex.json hat:
           titel, text, bild (Pfad im Repo), farbe (#rrggbb), status (konzept | entwicklung | preview | release),
           ab (Alter), reihenfolge, version ("1.2.0" oder Pfad einer Skriptdatei, aus der VERSION gelesen wird).
    Thema entfernen = App verschwindet. Mehr ist nicht noetig, diese Seite muss dafuer nicht angefasst werden.

    Ablauf: sofort der mitgelieferte Stand (stand.js) oder der letzte Abruf dieses Browsers, dann live von GitHub.
    Die GitHub-Schnittstelle erlaubt ohne Anmeldung 60 Abfragen je Stunde und Anschluss; deshalb hoechstens eine
    Abfrage je zehn Minuten und Browser. Geht der Abruf schief, bleibt der letzte Stand stehen.
    Geplante Apps stehen in konzepte.json (dieses Repository): titel, text, ab und, sobald es sie gibt, repo, bild (Pfad auf dieser
    Seite), farbe, status (konzept | entwicklung). Ohne bild ein leerer Platzhalter. Ist das Repository als App da, verschwindet das Konzept.
*/
(function () {
    'use strict';

    var KONTO = 'kukifex', THEMA = 'kukifex-app', ZWEIG_ERSATZ = 'main';
    var LISTE = 'https://api.github.com/users/' + KONTO + '/repos?per_page=100&sort=pushed';
    var MERKER = 'kukifex-stand-1', FRISCH_MS = 10 * 60 * 1000;
    var STUFEN = [['konzept', 'Konzept'], ['entwicklung', 'Entwicklung'], ['preview', 'Preview'], ['release', 'Release']];
    // Auf der eigenen Domain bleiben: GitHub Pages liefert die Apps unter jeder Domain der Startseite mit aus
    var BASIS = /(^|\.)kukifex\.(de|github\.io)$/.test(location.hostname) ? '/' : 'https://' + KONTO + '.github.io/';

    var ul = document.getElementById('raster'), filter = document.getElementById('filter'), ansage = document.getElementById('ansage');
    var apps = [], konzepte = [], gezeigt = '';

    // ---------- Pruefen und Saeubern: alles, was von aussen kommt, geht hier durch ----------
    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function text(v, laenge) { return typeof v === 'string' ? v.trim().slice(0, laenge) : ''; }
    function zahl(v, ersatz) { return typeof v === 'number' && isFinite(v) ? v : ersatz; }
    function pfad(v) {   // nur Pfade innerhalb des Repositorys
        v = text(v, 200);
        return /^[\w\-.\/]+(\?[\w=.\-]*)?$/.test(v) && v.indexOf('..') < 0 && v.charAt(0) !== '/' ? v : '';
    }
    function stufe(status) {
        status = { idee: 'konzept', alpha: 'entwicklung', beta: 'preview', fertig: 'release' }[status] || status;      // alte Namen gelten weiter
        for (var i = 0; i < STUFEN.length; i++) { if (STUFEN[i][0] === status) { return i; } }
        return -1;
    }
    function saeubern(a) {
        if (!a || !/^[\w.\-]+$/.test(a.repo || '')) { return null; }
        return {
            repo: a.repo,
            titel: text(a.titel, 40) || a.repo,
            text: text(a.text, 90),
            bild: pfad(a.bild),
            farbe: /^#[0-9a-f]{6}$/i.test(a.farbe || '') ? a.farbe : '#56636f',
            status: stufe(a.status) < 0 ? 'konzept' : a.status,
            ab: Math.max(0, Math.min(99, Math.round(zahl(a.ab, 0)))),
            reihenfolge: zahl(a.reihenfolge, 1000),
            version: /^[\w.\-+]{1,20}$/.test(a.version || '') ? a.version : ''
        };
    }

    // ---------- Laden ----------
    function hole(url, art) {
        var stopp = typeof AbortController === 'function' ? new AbortController() : null;
        var uhr = setTimeout(function () { if (stopp) { stopp.abort(); } }, 8000);
        return fetch(url, stopp ? { signal: stopp.signal } : {}).then(function (r) {
            if (!r.ok) { throw new Error(r.status + ' ' + url); }
            return art === 'text' ? r.text() : r.json();
        }).then(function (d) { clearTimeout(uhr); return d; }, function (e) { clearTimeout(uhr); throw e; });
    }
    function eineApp(repo) {
        var roh = 'https://raw.githubusercontent.com/' + KONTO + '/' + repo.name + '/' + (repo.default_branch || ZWEIG_ERSATZ) + '/';
        return hole(roh + 'kukifex.json').then(function (d) {
            d.repo = repo.name;
            if (/\.js$/.test(d.version || '') && pfad(d.version)) {
                return hole(roh + pfad(d.version), 'text').then(function (t) {
                    var m = t.match(/VERSION['"]?\s*[:=]\s*['"]([\w.\-+]+)['"]/);
                    d.version = m ? m[1] : '';
                    return d;
                }, function () { d.version = ''; return d; });
            }
            return d;
        }).then(saeubern, function () {
            // Thema gesetzt, aber noch keine kukifex.json: letzten bekannten Stand behalten, sonst mit Name und Beschreibung zeigen
            var alt = apps.filter(function (a) { return a.repo === repo.name; })[0];
            return alt || saeubern({ repo: repo.name, text: repo.description || '' });
        });
    }
    function live() {
        return hole(LISTE).then(function (repos) {
            var dabei = repos.filter(function (r) { return r.has_pages && !r.fork && (r.topics || []).indexOf(THEMA) >= 0; });
            return Promise.all(dabei.map(eineApp));
        }).then(function (l) { return ordnen(l); });
    }
    function ordnen(l) {
        return (Array.isArray(l) ? l : []).map(saeubern).filter(Boolean).sort(function (a, b) {
            return a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel, 'de');
        });
    }
    function merken(l) { try { localStorage.setItem(MERKER, JSON.stringify({ zeit: Date.now(), apps: l })); } catch (e) { /* privater Modus */ } }
    function gemerkt() { try { return JSON.parse(localStorage.getItem(MERKER)); } catch (e) { return null; } }

    // ---------- Zeichnen ----------
    function leiste(status) {
        var s = stufe(status);
        return '<span class="reife" aria-hidden="true">' + STUFEN.map(function (x, i) { return '<i' + (i <= s ? ' class="ja"' : '') + '></i>'; }).join('') + '</span>';
    }
    /* Altersstufe neben dem Namen: dieselbe Figur wie im Filter, die Zahl nur fuer Vorleser und als Hinweis beim Zeigen (Symbole stehen in index.html) */
    function alter(ab) {
        return ab ? '<span class="ab" title="ab ' + ab + '"><svg viewBox="0 0 30 48" aria-hidden="true"><use href="#f-' + (ab < 6 ? 'klein' : ab < 18 ? 'mittel' : 'gross') + '"/></svg><span class="nurleser">ab ' + ab + '</span></span>' : '';
    }
    function kachelApp(a) {
        var adresse = BASIS + a.repo + '/';
        var bild = a.bild
            ? '<img src="' + esc(adresse + a.bild) + '" alt="" width="512" height="512" decoding="async">'
            : '<span class="buchstabe" aria-hidden="true">' + esc(a.titel.charAt(0)) + '</span>';
        return '<li class="app" style="--f:' + a.farbe + '"><a href="' + esc(adresse) + '">' +
            '<span class="kachel">' + bild + '</span>' +
            '<span class="titel"><b translate="no">' + esc(a.titel) + '</b> ' + alter(a.ab) + '</span> ' +
            (a.text ? '<span class="text">' + esc(a.text) + '</span> ' : '') + leiste(a.status) +
            '<span class="stand"><b>' + STUFEN[stufe(a.status)][1] + '</b> ' + (a.version ? '<span><span class="wort">Version </span>' + esc(a.version) + '</span>' : '') + '</span></a></li>';
    }
    function kachelPlatz(p) {
        var reife = leiste(p.status || 'konzept') + '<span class="stand"><b>' + STUFEN[stufe(p.status || 'konzept')][1] + '</b></span></li>';
        if (p.bild) {   // geplante App mit eigenem Symbol: sieht aus wie eine App, ist aber noch kein Link
            return '<li class="app platz geplant" style="--f:' + p.farbe + '"><span class="kachel"><img src="' + esc(p.bild) + '" alt="" width="512" height="512" decoding="async"></span>' +
                '<span class="titel"><b translate="no">' + esc(p.titel) + '</b> ' + alter(p.ab) + '</span> ' + (p.text ? '<span class="text">' + esc(p.text) + '</span> ' : '') + reife;
        }
        var zeichen = '<path d="M38 70 66 42l8 8-28 28-10 2zM62 46l8 8" stroke-width="4" stroke-linejoin="round"/>';
        return '<li class="app platz"><span class="kachel"><svg viewBox="0 0 120 120" fill="none" stroke="currentColor" aria-hidden="true">' +
            '<rect x="3" y="3" width="114" height="114" rx="33" stroke-width="3" stroke-dasharray="9 7"/>' + zeichen + '</svg></span>' +
            '<span class="titel"><b>' + esc(p.titel) + '</b> ' + alter(p.ab) + '</span>' +
            (p.text ? '<span class="text">' + esc(p.text) + '</span>' : '') + reife;
    }
    function passt(ab, f) {
        if (f === 'alle') { return true; }
        if (f === '3') { return ab > 0 && ab < 6; }
        if (f === '6') { return ab >= 6 && ab < 18; }
        return ab >= 18;
    }
    function wahl() { var r = filter.querySelector('input:checked'); return r ? r.value : 'alle'; }
    function zeichne(ansagen) {
        var f = wahl();
        var a = apps.filter(function (x) { return passt(x.ab, f); });
        var k = konzepte.filter(function (x) {
            return passt(x.ab, f) && !apps.some(function (y) { return x.repo && y.repo.toLowerCase() === x.repo.toLowerCase(); });
        });
        // letzte Reihe mit Konzept-Platzhaltern auffuellen (das Raster hat 2 oder 4 Spalten)
        if (f === 'alle' && apps.length) { while ((a.length + k.length) % 4) { k.push({ titel: 'Neue App', text: 'Name folgt', ab: 0 }); } }
        var html = a.map(kachelApp).join('') + k.map(kachelPlatz).join('');
        if (!html) { html = '<li class="leer">' + (apps.length ? 'Für dieses Alter gibt es noch keine App.' : 'Die Apps konnten nicht geladen werden. Bitte die Seite später neu laden.') + '</li>'; }
        if (html !== gezeigt) { ul.innerHTML = html; gezeigt = html; }
        if (ansagen) { ansage.textContent = a.length === 1 ? '1 App' : a.length + ' Apps'; }
    }
    function uebernimm(l) { if (l.length) { apps = l; zeichne(false); } }

    // ---------- Start ----------
    var start = (location.hash.match(/f=(\w+)/) || [])[1];
    var knopf = start && filter.querySelector('input[value="' + start + '"]');
    if (knopf) { knopf.checked = true; }
    filter.addEventListener('change', function () {
        zeichne(true);
        history.replaceState(null, '', wahl() === 'alle' ? location.pathname + location.search : '#f=' + wahl());
    });

    var mitgeliefert = window.KUKIFEX_STAND || { apps: [], konzepte: [] };
    function konzeptListe(l) {
        return (Array.isArray(l) ? l : []).map(function (p) {
            return {
                repo: /^[\w.\-]+$/.test(p.repo || '') ? p.repo : '',
                titel: text(p.titel, 40) || 'Neue App',
                text: text(p.text, 90),
                bild: pfad(p.bild),
                farbe: /^#[0-9a-f]{6}$/i.test(p.farbe || '') ? p.farbe : '#56636f',
                status: stufe(p.status) === 1 ? 'entwicklung' : 'konzept',      // mehr gibt es ohne spielbare App nicht
                ab: Math.max(0, Math.min(99, Math.round(zahl(p.ab, 0))))
            };
        });
    }
    konzepte = konzeptListe(mitgeliefert.konzepte);
    var alt = gemerkt(), frisch = alt && Date.now() - alt.zeit < FRISCH_MS && Array.isArray(alt.apps) && alt.apps.length;
    apps = ordnen(frisch ? alt.apps : mitgeliefert.apps);
    zeichne(false);

    if (location.protocol !== 'file:') {
        hole('konzepte.json').then(function (l) { konzepte = konzeptListe(l); zeichne(false); }, function () { /* mitgelieferte bleiben */ });
    }
    if (!frisch && !/[?&]ohnenetz/.test(location.search)) {
        live().then(function (l) { if (l.length) { merken(l); uebernimm(l); } }, function () { if (alt) { uebernimm(ordnen(alt.apps)); } });
    }
})();
