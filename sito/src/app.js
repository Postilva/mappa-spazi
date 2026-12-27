/* Patrimonio comune – il censimento degli edifici del Comune di Taranto. JS vanilla, nessun framework.
   Dati: window.MAPPA_DATI (pagina unica claude.ai) oppure window.MAPPA_DATI_URL (versione normale).
   Navigazione: #inizio, #mappa, #esempio, #metodo, #edificio-<foglio>-<particella>. Su patrimonio.postilva.it gli stessi
   indirizzi sono senza «#»: /mappa, /come-lavoriamo, /tamburi/ex-istituto-fs-nitti (vedi «indirizzi leggibili»).
   Segno dello strumento: il quadratino (un immobile). Vuoto = da verificare; con il centro pieno = secondo le
   fonti online è chiuso o probabilmente abbandonato; pieno = verificato (sul posto o con una fonte ufficiale affidabile). */
(function () {
  "use strict";

  var STATI = [
    ["in_uso", "In uso"], ["chiuso", "Chiuso"], ["abbandonato", "Abbandonato"],
    ["rudere", "Rudere"], ["da_verificare", "Da verificare"]
  ];
  var TIPI = []; // da meta.tipi (scripts/tipi.py)
  var C = { // stessi valori di app.css (:root)
    acc: "#e0b56a", accSoft: "#2a2213", onAcc: "#111111", bg: "#0b0b0c", sup: "#151517", sup2: "#1f1f22", linea: "#27272a",
    ink: "#f4f4f5", ink2: "#a1a1aa", ink3: "#8b8b94", rosso: "#cc1417", bianco: "#ffffff",
    // usati dai disegni della scheda di esempio
    blu: "#3a4466", chiuso: "#7f8ab0", rudere: "#7a0c0e", verificare: "#8b8b94", terra: "#141416", mare: "#1d2a36",
    bordo: "#27272a", bordoForte: "#3a3a40", testo2: "#a1a1aa"
  };
  var DA_COMPLETARE = "da completare dopo il sopralluogo";
  var riduciMoto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var edifici = [], perId = {}, base = null, meta = {}, osm = null;
  var mappa = null, mappaPronta = false, selezionato = null, primaVista = true;
  var filtroT = "", filtroO = "", testo = "", dopo = null;
  // colori e filtri per «uso» o per «tipo» di locale, come «Tappa · Gruppo» nelle bonifiche (Antonio, 27/11/2026). Si ricorda la scelta.
  var modo = "uso";
  try { if (localStorage.getItem("patrimonio-colori") === "tipo") modo = "tipo"; } catch (e) {}
  function stretto() { return window.matchMedia("(max-width: 860px)").matches; }

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function etichetta(lista, k) { for (var i = 0; i < lista.length; i++) if (lista[i][0] === k) return lista[i][1]; return k; }
  function dataIt(s) {
    if (!s) return "";
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : s;
  }
  function numIt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  function vuoto(s) { return '<span class="da-completare">' + esc(s || DA_COMPLETARE) + "</span>"; }

  /* ---------- simboli: quadratini (SVG) ---------- */
  function segnalato(p) { var i = p && p.online && p.online.indicazione; return i === "chiuso" || i === "probabile_abbandono"; }
  /* uso conosciuto: un solo valore per edificio, in quest'ordine di priorità.
     Colore = uso; quadratino pieno = verificato, solo bordo = da fonti (atti, catasto, online). */
  var USI_DETT = [
    ["piano", "Nel piano delle alienazioni", "#e0b56a", "in vendita o da dare in affitto secondo il Comune"],
    ["rudere", "Rudere", "#b0846c", "locali in categoria catastale F/2"],
    ["chiuso", "Chiuso o inutilizzato", "#e36f5a", "secondo atti o notizie"],
    ["in_uso", "In uso", "#5fb3a1", "scuole, uffici, sedi, impianti: secondo le fonti"],
    ["da_capire", "Da capire", "#7ea6e0", "fonti incerte o in contrasto"],
    ["non_noto", "Uso non noto", "#6b6b74", "solo l'elenco del Comune e il catasto"]
  ];
  /* mappa a tre colori (Antonio, 19/12/2026, proposta C): rosso chiuso, verde in uso, grigio da verificare.
     L'uso di dettaglio (USI_DETT) resta nei testi delle schede e dell'elenco. */
  var USI = [
    ["chiuso", "Chiuso o rudere", "#e36f5a", "chiusi, inutilizzati o ruderi: verificati da noi o secondo atti e notizie"],
    ["in_uso", "In uso", "#5fb3a1", "scuole, uffici, sedi, impianti: verificati da noi o secondo le fonti"],
    ["da_verificare", "Da verificare", "#8b8b95", "uso non noto, incerto, o nel piano delle alienazioni: serve il sopralluogo"]
  ];
  function gruppo3(u) { return u === "chiuso" || u === "rudere" ? "chiuso" : u === "in_uso" ? "in_uso" : "da_verificare"; }
  function verificato(p) { return !!(p.data_sopralluogo || p.verifica); }
  /* pieno = in uso (da qualunque fonte) o già verificato; gli altri sono «spenti»: da verificare con il sopralluogo (Antonio, 7/12/2026) */
  function pieno(p) { return uso(p) === "in_uso" || verificato(p); }
  function uso(p) {
    if (p.uso_verificato) return p.uso_verificato;
    if (p.verifica && p.verifica.uso) return p.verifica.uso;
    var o = p.online || {}, i = o.indicazione;
    if (o.piano) return "piano";
    if ((p.locali || []).some(function (l) { return l.categoria === "F02"; })) return "rudere";
    if (i === "chiuso" || i === "probabile_abbandono") return "chiuso";
    if (i === "in_uso" || i === "riconvertito") return "in_uso";
    if (i === "da_capire" || i === "in_lavori") return "da_capire";
    return "non_noto";
  }
  /* colori per tipo di locale (Antonio, 27/11/2026: interruttore Uso · Tipo). Valgono solo per la mappa in modalità «Tipo». */
  var COLORI_TIPO = { negozi: "#e0b56a", laboratori: "#d68fb8", magazzini: "#b0846c", uffici: "#7ea6e0", scuole: "#5fb3a1",
    industriali: "#e36f5a", sport: "#a6c86b", ruderi: "#9a8fd0", altro: "#6b6b74" };
  /* sulla mappa i tipi si raggruppano in quattro famiglie (Antonio, 19/12/2026): nove colori non dicevano niente.
     I nove tipi restano nei testi (schede, elenco, pagina Metodo). */
  var FAMIGLIE = [
    ["negozi", "Negozi e botteghe", "#e0b56a", ["negozi", "laboratori"]],
    ["servizi", "Uffici e servizi", "#7ea6e0", ["uffici", "scuole", "sport"]],
    ["magazzini", "Magazzini", "#b0846c", ["magazzini", "industriali"]],
    ["altro", "Ruderi e altro", "#6b6b74", ["ruderi", "altro"]]
  ];
  function famiglia(t) { for (var i = 0; i < FAMIGLIE.length; i++) if (FAMIGLIE[i][3].indexOf(t) >= 0) return FAMIGLIE[i][0]; return "altro"; }
  function famigliaPrevalente(p) { // la famiglia con più locali; a parità vince la prima
    var c = {}, best = "altro", n = 0;
    (p.locali || []).forEach(function (l) { var f = famiglia(l.tipo); c[f] = (c[f] || 0) + 1; });
    FAMIGLIE.forEach(function (f) { if ((c[f[0]] || 0) > n) { n = c[f[0]]; best = f[0]; } });
    if (!n && p.tipi && p.tipi.length) best = famiglia(p.tipi[0]);
    return best;
  }
  function coloreTipo(t) { for (var i = 0; i < FAMIGLIE.length; i++) if (FAMIGLIE[i][0] === t) return FAMIGLIE[i][2]; return COLORI_TIPO[t] || C.ink3; }
  function tipoPrevalente(p) { // il tipo con più locali; a parità vince il primo nell'ordine dei tipi
    var c = {}, best = "altro", n = 0;
    (p.locali || []).forEach(function (l) { c[l.tipo] = (c[l.tipo] || 0) + 1; });
    TIPI.forEach(function (t) { if ((c[t[0]] || 0) > n) { n = c[t[0]]; best = t[0]; } });
    if (!n && p.tipi && p.tipi.length) best = p.tipi[0];
    return best;
  }
  function chiave(p) { return modo === "tipo" ? "t-" + famigliaPrevalente(p) : "u-" + gruppo3(uso(p)); }
  function coloreChiave(k) { return k.charAt(0) === "t" ? coloreTipo(k.slice(2)) : coloreUso(k.slice(2)); }
  function coloreDi(p) { return coloreChiave(chiave(p)); }
  function coloreUso(u) { var g = gruppo3(u); for (var i = 0; i < USI.length; i++) if (USI[i][0] === g) return USI[i][2]; return C.ink3; }
  function nomeUso(u) { return u === "da_verificare" ? "Da verificare" : etichetta(USI_DETT, u); }
  function simbolo(u, px, visto, colore) {
    var s = px || 18, c = colore || coloreUso(u), o = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 20 20" aria-hidden="true" focusable="false">';
    visto = true; // niente più quadratini «spenti»: tre colori pieni (19/12/2026)
    o += visto ? '<rect x="2" y="2" width="16" height="16" rx="3" fill="' + c + '"/>'
      : '<rect x="2.5" y="2.5" width="15" height="15" rx="3" fill="' + C.bg + '" stroke="' + c + '" stroke-width="2.8" stroke-opacity=".45"/>'; // spento
    return o + "</svg>";
  }
  function etichettaUso(p) {
    var u = uso(p), visto = !!p.data_sopralluogo;
    return '<span class="stato" style="color:' + coloreUso(u) + '">' + simbolo(u, 16, pieno(p)) + esc(nomeUso(u)) +
      '<span class="fonte-uso">' + (pieno(p) ? "" : " · da verificare") + "</span></span>";
  }

  /* ---------- testi delle schede ---------- */
  function via(p) { return p.via_vicina && p.via_vicina.nome ? p.via_vicina.nome : ""; }
  function zona(p) { return p.quartiere || (p.zona && p.zona.nome ? p.zona.nome : ""); } // il quartiere verificato prima della zona di OpenStreetMap (19/12/2026)
  var INDICAZIONI = { in_uso: "Probabilmente in uso", probabile_abbandono: "Probabile abbandono", chiuso: "Probabilmente chiuso",
    riconvertito: "Probabilmente usato per altro", in_lavori: "Probabilmente in lavori", da_capire: "Da capire", nessuna_info: "Nessuna notizia online" };
  function titolo(p) {
    if (p.nome) return p.nome;
    if (p.online && p.online.nome_probabile) return p.online.nome_probabile;
    var t = etichetta(TIPI, p.tipo_bene);
    if (via(p)) return t + " · " + via(p);
    return t + " · foglio " + p.foglio + ", particella " + p.particella;
  }
  function descrLocali(p) {
    if (p.porte) return p.porte.length + " porte del Comune lungo la via"; // una via intera, non un edificio (19/12/2026)
    if (p.fuori_elenco) return p.fuori_elenco.cosa; // luogo del Comune che non troviamo nell'elenco 2024
    var c = {}, out = [];
    (p.locali || []).forEach(function (l) { c[l.tipo] = (c[l.tipo] || 0) + 1; });
    TIPI.forEach(function (t) { if (c[t[0]]) out.push(c[t[0]] === 1 ? "1 " + (UNO[t[0]] || t[1].toLowerCase()) : c[t[0]] + " " + (t[0] === "altro" ? "altri locali" : t[1].toLowerCase())); });
    return out.join(", ");
  }
  var UNO = { negozi: "negozio o bottega", laboratori: "laboratorio", magazzini: "magazzino o deposito", uffici: "ufficio", scuole: "scuola",
    industriali: "opificio o capannone", sport: "impianto sportivo", ruderi: "rudere (unità collabente)", altro: "altro locale" };
  function nLocali(p) { return p.n_locali === 1 ? "1 locale" : p.n_locali + " locali"; }

  /* ---------- indirizzi leggibili (Antonio, 20/12/2026) ----------
     Su patrimonio.postilva.it (window.MAPPA_PERCORSI) le pagine hanno indirizzi veri, senza «#»: /mappa,
     /come-lavoriamo, /privacy, /scheda-di-esempio e per le schede /<quartiere>/<nome> (dati/indirizzi.csv, fissati:
     non cambiano più). Dentro il codice le pagine restano chiavi «#…» (#mappa?…, #edificio-<id>): chiaveIndirizzo() legge
     l'indirizzo della barra, percorso() lo scrive, naviga() cambia pagina. I vecchi link con il «#» (/#edificio-202-220,
     /#mappa?tipo=scuole) portano da soli all'indirizzo nuovo, e così i vecchi indirizzi di una scheda rinominata.
     Nella pagina claude.ai resta tutto con il «#». */
  var PERCORSI = !!window.MAPPA_PERCORSI;
  var PAGINE = { inizio: "/", mappa: "/mappa", metodo: "/come-lavoriamo", privacy: "/privacy", esempio: "/scheda-di-esempio" };
  var perIndirizzo = {}; // "tamburi/ex-istituto-fs-nitti" -> "202-220" (anche gli indirizzi vecchi)
  function eRotta(h) { return /^#(inizio|mappa|esempio|metodo|privacy|elenco|edificio-[0-9a-z]+-[0-9a-z]+)?(\?|$)/i.test(h || ""); }
  function percorso(h) { // chiave «#…» -> indirizzo da mostrare
    if (!PERCORSI || !h || h.charAt(0) !== "#" || !eRotta(h)) return h;
    var i = h.indexOf("?"), q = i >= 0 ? h.slice(i) : "", k = (i >= 0 ? h.slice(1, i) : h.slice(1)) || "inizio";
    var m = /^edificio-(.+)$/.exec(k);
    if (m) { var f = perId[m[1]]; return f && f.properties.indirizzo_web ? "/" + f.properties.indirizzo_web : location.pathname; }
    return (k === "elenco" ? "/mappa" : PAGINE[k] || "/") + q;
  }
  function chiaveIndirizzo() { // indirizzo della barra -> chiave «#…»
    if (!PERCORSI) return location.hash;
    var p = location.pathname.replace(/\/+$/, "") || "/", q = location.search;
    for (var k in PAGINE) if (PAGINE[k] === p) return "#" + k + q;
    var id = perIndirizzo[decodeURIComponent(p.slice(1)).toLowerCase()];
    return "#edificio-" + (id || "non-trovata");
  }
  function naviga(h) { // come location.hash = h
    if (!PERCORSI) { location.hash = h; return; }
    var u = percorso(h);
    if (u === location.pathname + location.search) return;
    try { history.pushState(null, "", u); } catch (e) { location.href = u; return; }
    vai();
  }
  function daVecchio() { // vecchio link con il «#» -> indirizzo nuovo, senza aggiungere un passo alla cronologia
    if (!PERCORSI || !location.hash || !eRotta(location.hash)) return false;
    try { history.replaceState(null, "", percorso(location.hash)); } catch (e) {}
    return true;
  }
  function sistemaLink(el) { // i link «#…» scritti nell'HTML diventano indirizzi veri (si vedono passando sopra e si copiano)
    if (el.nodeType !== 1) return;
    var l = el.matches && el.matches('a[href^="#"]') ? [el] : [];
    l = l.concat(Array.prototype.slice.call(el.querySelectorAll('a[href^="#"]')));
    l.forEach(function (a) { var h = a.getAttribute("href"); if (eRotta(h)) a.setAttribute("href", percorso(h)); });
  }
  function avviaPercorsi() {
    if (!PERCORSI) return;
    edifici.forEach(function (f) {
      var p = f.properties;
      if (p.indirizzo_web) perIndirizzo[p.indirizzo_web] = p.id;
      (p.indirizzi_vecchi || []).forEach(function (v) { perIndirizzo[v] = p.id; });
    });
    daVecchio();
    sistemaLink(document.body);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.type === "attributes") sistemaLink(m.target);
        else Array.prototype.forEach.call(m.addedNodes, sistemaLink);
      });
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    document.addEventListener("click", function (ev) { // i link interni cambiano pagina senza ricaricare
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var a = ev.target.closest && ev.target.closest("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      var h = a.getAttribute("href");
      if (h.charAt(0) === "#") { if (!eRotta(h)) return; h = percorso(h); }
      var u = new URL(h, location.href);
      if (u.origin !== location.origin || /\.[a-z0-9]+$/i.test(u.pathname)) return; // altro sito o un file
      ev.preventDefault();
      if (u.pathname + u.search === location.pathname + location.search) { if (dopo) vai(); return; }
      try { history.pushState(null, "", u.pathname + u.search); } catch (e) { location.href = u.href; return; }
      vai();
    });
    window.addEventListener("popstate", vai);
    window.addEventListener("hashchange", function () { if (daVecchio()) vai(); });
  }

  /* ---------- router ---------- */
  var VISTE = ["inizio", "mappa", "esempio", "metodo", "privacy"];
  function rotta(hash) {
    var h = (hash == null ? chiaveIndirizzo() : hash || "").replace(/^#/, "");
    var par = {}, i = h.indexOf("?");
    if (i >= 0) { // #mappa?tipo=scuole&uso=in_uso&q=tamburi&z=15.2&c=17.23,40.47
      h.slice(i + 1).split("&").forEach(function (kv) {
        var j = kv.indexOf("="); if (j > 0) { try { par[kv.slice(0, j)] = decodeURIComponent(kv.slice(j + 1)); } catch (e) {} }
      });
      h = h.slice(0, i);
    }
    var m = /^edificio-([0-9a-z]+-[0-9a-z]+)$/i.exec(h);
    if (m) return { vista: "scheda", id: m[1], par: par };
    if (VISTE.indexOf(h) >= 0) return { vista: h, par: par };
    if (h === "elenco") return { vista: "mappa", par: par };
    return { vista: "inizio", par: par };
  }

  /* ---------- torna indietro (Antonio, 25/11/2026) ----------
     Ogni passo nella cronologia del browser ricorda da dove si veniva (state.da) e dove si era
     nella pagina (state.y, e per la mappa: scorrimento dell'elenco, quanti ne erano aperti).
     Filtri e inquadratura della mappa stanno nell'indirizzo (#mappa?…), aggiornato con
     replaceState: ricaricare o condividere il link mostra la stessa mappa, e il tasto
     indietro non ripercorre i filtri uno per uno. «#mappa» senza parametri = mappa pulita. */
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  var correnteHash = null, timerSalva = null, mossa = false, vistaDaURL = null;
  function num(v, d) { return Math.round(v * Math.pow(10, d)) / Math.pow(10, d); }
  function hashMappa() {
    var q = [];
    if (modo === "tipo" && !filtroT) q.push("colori=tipo");
    if (filtroT) q.push("tipo=" + encodeURIComponent(filtroT));
    if (filtroO) q.push("uso=" + encodeURIComponent(filtroO));
    if (testo) q.push("q=" + encodeURIComponent(testo));
    if (mossa && mappa) { var c = mappa.getCenter(); q.push("z=" + num(mappa.getZoom(), 2), "c=" + num(c.lng, 5) + "," + num(c.lat, 5)); }
    return "#mappa" + (q.length ? "?" + q.join("&") : "");
  }
  function salvaStato(subito) {
    clearTimeout(timerSalva);
    if (!subito) { timerSalva = setTimeout(function () { salvaStato(true); }, 250); return; }
    if (correnteHash === null) return; // la pagina non è ancora partita
    if (chiaveIndirizzo().split("?")[0] !== correnteHash.split("?")[0]) return; // si è già cambiato pagina
    var s = {}, v = history.state || {};
    for (var k in v) s[k] = v[k];
    s.pc = 1; s.y = Math.round(window.scrollY || 0);
    var lato = $("#lista");
    var hash = chiaveIndirizzo();
    if (rotta().vista === "mappa") {
      s.lt = lato ? lato.scrollTop : 0; s.lim = limite;
      hash = hashMappa();
      var nav = $('[data-nav="mappa"]'); if (nav) nav.setAttribute("href", percorso(hash)); // «Mappa» nel menu torna alla mappa com'era
    }
    correnteHash = hash;
    try { history.replaceState(s, "", PERCORSI ? percorso(hash) : location.pathname + location.search + hash); } catch (e) {}
  }
  function applicaStatoMappa(par) {
    var nT = par.tipo || "", nO = par.uso || "", nQ = par.q || "";
    var nM = nT || par.colori === "tipo" ? "tipo" : nO ? "uso" : (par.colori === "uso" ? "uso" : modo);
    if (nM !== modo) setModo(nM, false);
    if (nT !== filtroT || nO !== filtroO || nQ !== testo) {
      filtroT = nT; filtroO = nO; testo = nQ; $("#cerca").value = testo;
      disegnaFiltri();
      applicaFiltri();
    }
    var c = (par.c || "").split(","), z = parseFloat(par.z), lng = parseFloat(c[0]), lat = parseFloat(c[1]);
    if (isFinite(z) && isFinite(lng) && isFinite(lat)) {
      var ora = mappa && mossa ? mappa.getCenter() : null;
      if (!ora || num(ora.lng, 5) !== lng || num(ora.lat, 5) !== lat || num(mappa.getZoom(), 2) !== z) vistaDaURL = { center: [lng, lat], zoom: z };
    } else if (mossa) { mossa = false; vistaFatta = false; deseleziona(); } // mappa pulita: torna a mostrare tutto
  }
  function applicaVista() {
    if (!mappa || !vistaDaURL) return;
    mappa.resize();
    if (!vistaFatta) inquadraTutti();
    var v = vistaDaURL; vistaDaURL = null;
    mappa.jumpTo(v, { utente: true });
    mossa = true;
  }
  var NOMI_VISTE = { inizio: "Inizio", mappa: "Mappa", metodo: "Come lavoriamo", privacy: "Privacy", esempio: "Scheda di esempio" };
  function etichettaIndietro() { // dove porta «← …» nella scheda
    var s = history.state;
    if (!s || s.da == null) return { href: "#mappa", testo: "Mappa", storia: false };
    var r = rotta(s.da);
    return { href: s.da, testo: r.vista === "scheda" ? "Scheda " + r.id : NOMI_VISTE[r.vista] || "Indietro", storia: true };
  }
  window.addEventListener("scroll", function () { salvaStato(); }, { passive: true });
  document.addEventListener("click", function () { salvaStato(true); }, true); // prima che un link cambi pagina
  window.addEventListener("pagehide", function () { salvaStato(true); });

  function vai() {
    clearTimeout(timerSalva);
    var r = rotta();
    var st = history.state, nuovo = !(st && st.pc);
    if (nuovo) { // un passo nuovo nella cronologia: ricorda da dove si arriva
      st = { pc: 1, da: correnteHash };
      try { history.replaceState(st, "", location.href); } catch (e) {}
    }
    if (r.vista === "mappa") applicaStatoMappa(r.par);
    if (r.vista === "scheda" && !perId[r.id]) r = { vista: "scheda", id: null };
    $$(".vista").forEach(function (s) { s.hidden = s.getAttribute("data-vista") !== r.vista; });
    document.body.classList.toggle("in-mappa", r.vista === "mappa"); // mappa a tutto schermo
    $$("details.hmenu").forEach(function (d) { d.open = false; }); // il menù del telefono si chiude a ogni cambio di pagina
    $$("[data-nav]").forEach(function (a) {
      var attivo = a.getAttribute("data-nav") === r.vista;
      if (attivo) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    var t = meta.titolo || "Patrimonio comune";
    if (r.vista === "scheda") {
      disegnaScheda(r.id ? perId[r.id].properties : null, $("#scheda"), false);
      if (r.id) { seleziona(r.id, false); t = titolo(perId[r.id].properties) + " – " + t; } else t = "Scheda non trovata – " + t;
    } else if (r.vista === "mappa") t = "Mappa – " + t;
    else if (r.vista === "metodo") t = "Come lavoriamo – " + t;
    else if (r.vista === "privacy") t = "Privacy e crediti – " + t;
    else if (r.vista === "esempio") {
      t = "Scheda di esempio – " + t;
      if (!$("#scheda-esempio").firstChild) { disegnaScheda(ESEMPIO, $("#scheda-esempio"), true); avvia3d(); }
      var ie = $("#scheda-esempio a.indietro"), ind = etichettaIndietro();
      if (ie) { ie.setAttribute("href", ind.href); ie.textContent = "← " + ind.testo; if (ind.storia) ie.setAttribute("data-indietro", ""); else ie.removeAttribute("data-indietro"); }
    }
    if (r.vista !== "esempio") ferma3d(); else riprendi3d();
    document.title = t;
    correnteHash = chiaveIndirizzo();
    if (PERCORSI) { var can = $('link[rel="canonical"]'); if (can) can.setAttribute("href", location.origin + location.pathname); }
    if (r.vista === "mappa") {
      var nav = $('[data-nav="mappa"]'); if (nav) nav.setAttribute("href", percorso(chiaveIndirizzo() || "#mappa"));
      if (mappa) setTimeout(function () { if (vistaDaURL) applicaVista(); else if (!vistaFatta && !selezionato) inquadraTutti(); else mappa.resize(); }, 0);
    }
    if (dopo) {
      var el = document.getElementById(dopo); dopo = null; primaVista = false;
      if (el) { setTimeout(function () { el.scrollIntoView({ block: "start" }); try { el.focus({ preventScroll: true }); } catch (e) {} }, 0); return; }
    }
    var h1 = $('.vista:not([hidden]) h1');
    if (!nuovo && st.y != null) { // si torna su una pagina già vista: dove si era
      if (r.vista === "mappa" && st.lim > limite) { limite = st.lim; disegnaLista(); disegnaSintesi(selezionato); }
      setTimeout(function () {
        window.scrollTo(0, st.y);
        var lato = $("#lista"); if (lato && r.vista === "mappa") lato.scrollTop = st.lt || 0;
        if (h1 && !primaVista) { try { h1.focus({ preventScroll: true }); } catch (e) {} }
      }, 0);
    } else if (!primaVista) {
      window.scrollTo(0, 0);
      if (h1) { try { h1.focus({ preventScroll: true }); } catch (e) { h1.focus(); } }
    }
    primaVista = false;
  }

  /* ---------- mappa ---------- */
  /* Base OpenStreetMap (tessere vettoriali OpenMapTiles scaricate da scripts/scarica_base_osm.py).
     Pagina unica: tessere e caratteri incorporati (gzip + base64), serviti con il protocollo "incorporato://".
     Versione normale: file in sito/dati/osm/. Le tessere z14 ci sono solo attorno agli spazi: dove mancano
     il protocollo risponde 404 e MapLibre ingrandisce la tessera z13. */
  var B = { // base scura, in tono con il portale
    terra: "#141416", mare: "#0e1820", verde: "#151c17", industria: "#19191c", costruito: "#1f1f23",
    costruitoBordo: "#2a2a30", bordoStrada: "#101012", strada: "#2c2c32", ferrovia: "#4b4f5c", etichetta: "#8b8b94"
  };
  function b64(s) {
    var bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  function gunzip(buf) {
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }
  function sorgentiOsm() {
    if (osm && typeof osm === "object") {
      maplibregl.addProtocol("incorporato", function (params) {
        var k = decodeURIComponent(params.url.replace("incorporato://", ""));
        var tessera = k.charAt(0) === "t", tab = tessera ? osm.tessere : osm.fonts, c = k.slice(2);
        if (!tab[c]) {
          if (!tessera) return Promise.resolve({ data: new ArrayBuffer(0) });
          var e = new Error("tessera non incorporata"); e.status = 404;
          return Promise.reject(e);
        }
        var buf = b64(tab[c]);
        return (osm.gzip ? gunzip(buf) : Promise.resolve(buf)).then(function (d) { return { data: d }; });
      });
      return { tiles: "incorporato://t/{z}/{x}/{y}", glyphs: "incorporato://f/{fontstack}/{range}", zoom: osm.zoom };
    }
    var dir = new URL(osm || "dati/osm/", location.href).href;
    return { tiles: dir + "{z}/{x}/{y}.pbf", glyphs: dir + "fonts/{fontstack}/{range}.pbf", zoom: (meta.osm || {}).zoom || [10, 14] };
  }
  function stileMappa() {
    var o = sorgentiOsm();
    function cls(v) { return ["match", ["get", "class"], v, true, false]; }
    var nome = ["coalesce", ["get", "name:it"], ["get", "name"]];
    var z = function (a) { return ["interpolate", ["exponential", 1.5], ["zoom"]].concat(a); };
    var STRADE = [
      ["minori", ["minor", "service"], [13, 0.8, 16, 6, 19, 22], 13],
      ["secondarie", ["secondary", "tertiary"], [11, 1, 14, 3.5, 16, 9, 19, 30], 10],
      ["principali", ["motorway", "trunk", "primary"], [10, 1.2, 14, 4.5, 16, 11, 19, 36], 10]
    ];
    var L = [
      { id: "fondo", type: "background", paint: { "background-color": B.terra } },
      { id: "uso-suolo", type: "fill", source: "osm", "source-layer": "landuse",
        filter: cls(["industrial", "railway", "commercial", "retail", "quarry"]), paint: { "fill-color": B.industria } },
      { id: "verde", type: "fill", source: "osm", "source-layer": "landcover",
        filter: cls(["grass", "wood", "farmland", "scrub"]), paint: { "fill-color": B.verde, "fill-opacity": 0.8 } },
      { id: "parchi", type: "fill", source: "osm", "source-layer": "park", paint: { "fill-color": B.verde } },
      { id: "acqua", type: "fill", source: "osm", "source-layer": "water", paint: { "fill-color": B.mare } },
      { id: "corsi-acqua", type: "line", source: "osm", "source-layer": "waterway", paint: { "line-color": B.mare, "line-width": 1.5 } },
      { id: "costruito", type: "fill", source: "osm", "source-layer": "building", minzoom: 13,
        paint: { "fill-color": B.costruito, "fill-outline-color": B.costruitoBordo } },
      { id: "pedonali", type: "line", source: "osm", "source-layer": "transportation", minzoom: 15,
        filter: cls(["path", "track"]), paint: { "line-color": B.bordoStrada, "line-width": 1, "line-dasharray": [2, 2] } }
    ];
    STRADE.forEach(function (s) {
      var bordo = s[2].slice();
      for (var i = 1; i < bordo.length; i += 2) bordo[i] = bordo[i] + (bordo[i] < 2 ? 0.8 : 2);
      L.push({ id: "strade-" + s[0] + "-bordo", type: "line", source: "osm", "source-layer": "transportation", minzoom: s[3],
        filter: ["all", cls(s[1]), ["!=", ["get", "brunnel"], "tunnel"]],
        layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": B.bordoStrada, "line-width": z(bordo) } });
    });
    STRADE.forEach(function (s) {
      L.push({ id: "strade-" + s[0], type: "line", source: "osm", "source-layer": "transportation", minzoom: s[3],
        filter: ["all", cls(s[1]), ["!=", ["get", "brunnel"], "tunnel"]],
        layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": B.strada, "line-width": z(s[2]) } });
    });
    L.push(
      { id: "ferrovia", type: "line", source: "osm", "source-layer": "transportation",
        filter: ["all", cls(["rail"]), ["!=", ["get", "brunnel"], "tunnel"]],
        paint: { "line-color": B.ferrovia, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 16, 2] } },
      { id: "ferrovia-traversine", type: "line", source: "osm", "source-layer": "transportation", minzoom: 14,
        filter: ["all", cls(["rail"]), ["!=", ["get", "brunnel"], "tunnel"], ["!", ["has", "service"]]],
        paint: { "line-color": B.ferrovia, "line-width": 5, "line-dasharray": [0.15, 2.5] } },
      // particelle degli spazi (catasto)
      // una via intera (via Cava): si illumina tutta quando la si seleziona o ci si passa sopra (19/12/2026)
      { id: "via-sel", type: "line", source: "base", filter: ["==", ["get", "id"], ""], layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.acc, "line-opacity": 0.9, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 5, 17, 14] } },
      { id: "edifici", type: "fill", source: "base", minzoom: 14, filter: ["!=", ["get", "livello"], "via"], paint: { "fill-color": C.acc, "fill-opacity": 0.14 } },
      { id: "edifici-bordo", type: "line", source: "base", minzoom: 14, filter: ["!=", ["get", "livello"], "via"], paint: { "line-color": C.acc, "line-width": 1, "line-opacity": 0.7 } },
      { id: "edificio-sel", type: "line", source: "base", filter: ["all", ["==", ["get", "id"], ""], ["!=", ["get", "livello"], "via"]], paint: { "line-color": C.ink, "line-width": 2.5 } },
      // etichette
      { id: "nomi-acqua", type: "symbol", source: "osm", "source-layer": "water_name",
        layout: { "text-field": nome, "text-font": ["Noto Sans Italic"], "text-size": 13, "symbol-placement": "point" },
        paint: { "text-color": B.etichetta, "text-halo-color": B.mare, "text-halo-width": 1.5 } },
      { id: "nomi-strade", type: "symbol", source: "osm", "source-layer": "transportation_name", minzoom: 14,
        filter: cls(["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]),
        layout: { "text-field": nome, "text-font": ["Noto Sans Regular"], "symbol-placement": "line",
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10.5, 17, 13], "text-max-angle": 30, "text-padding": 4 },
        paint: { "text-color": B.etichetta, "text-halo-color": B.terra, "text-halo-width": 1.5 } },
      { id: "nomi-luoghi", type: "symbol", source: "osm", "source-layer": "place",
        filter: cls(["suburb", "quarter", "neighbourhood", "village", "hamlet", "town", "city"]),
        layout: { "text-field": ["upcase", nome], "text-font": ["Noto Sans Bold"], "text-letter-spacing": 0.12,
          "text-size": ["match", ["get", "class"], ["city", "town"], 15, 12], "text-max-width": 8, "text-padding": 8 },
        paint: { "text-color": C.ink2, "text-halo-color": B.terra, "text-halo-width": 2 } }
    );
    return {
      version: 8,
      glyphs: o.glyphs,
      sources: {
        osm: { type: "vector", tiles: [o.tiles], minzoom: o.zoom[0], maxzoom: o.zoom[1],
          attribution: "© OpenStreetMap contributors (ODbL) · OpenMapTiles · OpenFreeMap" },
        base: { type: "geojson", data: base }
      },
      layers: L
    };
  }

  /* quadratini disegnati su canvas per il livello dei punti: stesse forme di simbolo() */
  function tela(S) { var k = 2, c = document.createElement("canvas"); c.width = c.height = S * k; var g = c.getContext("2d"); g.scale(k, k); return { g: g, S: S, k: k }; }
  function quadro(g, x, y, w, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + w, r); g.arcTo(x + w, y + w, x, y + w, r); g.arcTo(x, y + w, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function icona(u, visto) { // u = chiave «u-…» o «t-…»
    var t = tela(28), g = t.g, c = coloreChiave(u);
    if (visto) { quadro(g, 2.5, 2.5, 23, 4); g.fillStyle = c; g.fill(); g.lineWidth = 1.5; g.strokeStyle = C.bg; g.stroke(); }
    else { quadro(g, 3.5, 3.5, 15, 3); g.fillStyle = C.bg; g.fill(); g.lineWidth = 3.2; g.strokeStyle = c; g.globalAlpha = .45; g.stroke(); g.globalAlpha = 1; } // spento
    return g.getImageData(0, 0, t.S * t.k, t.S * t.k);
  }
  function iconaGruppo(S, u) { // bordo nel colore dell'uso più frequente nel gruppo
    var t = tela(S), g = t.g; quadro(g, 2, 2, S - 4, 6); g.fillStyle = C.ink; g.fill(); g.lineWidth = 1.5; g.strokeStyle = C.bg; g.stroke(); // da lontano colore neutro (19/12/2026)
    return g.getImageData(0, 0, t.S * t.k, t.S * t.k);
  }
  function iconaNeutra() { // da lontano: quadratino neutro, il colore compare avvicinandosi (19/12/2026)
    var t = tela(28), g = t.g; quadro(g, 4, 4, 20, 4); g.fillStyle = C.ink; g.fill(); g.lineWidth = 1.5; g.strokeStyle = C.bg; g.stroke(); // pieno e chiaro: non sembra «da verificare»
    return g.getImageData(0, 0, t.S * t.k, t.S * t.k);
  }
  function iconaSel() {
    var t = tela(42), g = t.g; quadro(g, 3, 3, 36, 7); g.lineWidth = 3; g.strokeStyle = C.ink; g.stroke();
    return g.getImageData(0, 0, t.S * t.k, t.S * t.k);
  }
  function gruppoOn(p, gr) { return !gr || gruppo3(uso(p)) === gr; }
  /* ricerca: senza maiuscole né accenti; ogni parola deve comparire; «scuola» trova anche «scuole» */
  function norma(t) {
    t = String(t || "").toLowerCase();
    if (t.normalize) t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return t;
  }
  function parole(t) {
    return norma(t).split(/[^a-z0-9°-]+/).filter(Boolean).map(function (w) { return w.length >= 4 ? w.replace(/[aeiou]$/, "") : w; });
  }
  var pagliai = {};
  function pagliaio(p) {
    if (pagliai[p.id] == null) pagliai[p.id] = norma(p.id + " " + titolo(p) + " " + via(p) + " " + zona(p) + " " + (p.quartiere || "") + " " +
      ((p.online && p.online.nome_probabile) || "") + " " + (p.tipi || []).map(function (t) { return etichetta(TIPI, t) + " " + (UNO[t] || ""); }).join(" ") +
      " " + nomeUso(uso(p)));
    return pagliai[p.id];
  }
  function visibile(p) {
    if (filtroT && famigliaPrevalente(p) !== filtroT && !(p.tipi || []).some(function (t) { return famiglia(t) === filtroT; })) return false;
    if (!gruppoOn(p, filtroO)) return false;
    if (!testo) return true;
    var pg = pagliaio(p);
    return parole(testo).every(function (w) { return pg.indexOf(w) >= 0; });
  }
  function puntiFiltrati() {
    return { type: "FeatureCollection", features: edifici.filter(function (f) { return visibile(f.properties); }).map(function (f) {
      var o = { type: "Feature", geometry: f.geometry, properties: { id: f.properties.id, u: uso(f.properties), t: tipoPrevalente(f.properties), k: chiave(f.properties), v: pieno(f.properties) ? 1 : 0 } };
      if (f.properties.porte) o.properties.n = f.properties.porte.length; // una via intera: quadratino chiaro col numero dei locali (19/12/2026)
      return o;
    }) };
  }
  function limitiCitta() { // il 76% centrale dei punti: la vista parte sulla città, non sui punti isolati
    var xs = edifici.map(function (f) { return f.geometry.coordinates[0]; }).sort(function (a, b) { return a - b; });
    var ys = edifici.map(function (f) { return f.geometry.coordinates[1]; }).sort(function (a, b) { return a - b; });
    var q = function (v, t) { return v[Math.min(v.length - 1, Math.max(0, Math.round(t * (v.length - 1))))]; };
    return [[q(xs, 0.12), q(ys, 0.12)], [q(xs, 0.88), q(ys, 0.88)]];
  }
  var vistaFatta = false;
  function larghezzaPannello() { var p = $("#panel"); return p && !stretto() && !document.body.classList.contains("panel-off") ? p.offsetWidth + 24 : 0; }
  function margini() { return stretto() ? { top: 70, bottom: 90, left: 24, right: 24 } : { top: 40, bottom: 40, left: 40 + larghezzaPannello(), right: 40 }; }
  function inquadraTutti() { // tutti gli immobili nello schermo; va fatto quando la mappa è visibile e ha le sue dimensioni
    if (!mappa) return;
    mappa.resize();
    var c = mappa.getContainer();
    if (!c.clientWidth || !c.clientHeight) return;
    // blocca l'allontanamento: non si può andare oltre la vista che mostra tutti gli immobili
    mappa.setMaxBounds(null);
    mappa.setMinZoom(8);
    var cam = mappa.cameraForBounds(limitiEdifici(), { padding: margini() });
    if (!cam) return;
    mappa.jumpTo(cam);
    // mai oltre la mappa di base: dove finiscono le tessere resterebbe un fondo nero (Antonio, 27/11/2026, come nelle bonifiche).
    // Se il riquadro è più alto o più largo della zona coperta, ci si avvicina quanto basta.
    var t = (meta.osm && (meta.osm.bbox_largo || meta.osm.bbox)) || base.bbox, W = c.clientWidth, H = c.clientHeight; // zona coperta dagli zoom 10–12
    var p1 = mappa.project([t[0], t[1]]), p2 = mappa.project([t[2], t[3]]);
    var dz = Math.log(Math.max(W / Math.abs(p2.x - p1.x), H / Math.abs(p1.y - p2.y), 1)) / Math.LN2;
    if (dz > 0) mappa.jumpTo({ zoom: mappa.getZoom() + dz + 0.02 });
    var bb = mappa.getBounds(), dx = (bb.getEast() - bb.getWest()) * 0.08, dy = (bb.getNorth() - bb.getSouth()) * 0.08;
    mappa.setMinZoom(mappa.getZoom());
    mappa.setMaxBounds([[Math.max(t[0], bb.getWest() - dx), Math.max(t[1], bb.getSouth() - dy)], [Math.min(t[2], bb.getEast() + dx), Math.min(t[3], bb.getNorth() + dy)]]);
    vistaFatta = true;
  }
  var attesaRidimensiona = null;
  window.addEventListener("resize", function () { // se cambia la finestra (o si gira il telefono) ricalcola il limite
    clearTimeout(attesaRidimensiona);
    attesaRidimensiona = setTimeout(function () { if (mappa && vistaFatta && !$('[data-vista="mappa"]').hidden) { var c = mappa.getCenter(), z = mappa.getZoom(); inquadraTutti(); if (z > mappa.getZoom()) mappa.jumpTo({ center: c, zoom: z }); } }, 250);
  });
  function limitiEdifici() {
    var x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    edifici.forEach(function (f) { var c = f.geometry.coordinates; x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); });
    return [[x0 - 0.002, y0 - 0.002], [x1 + 0.002, y1 + 0.002]];
  }
  function attendiLibreria(cb, n) {
    if (window.maplibregl) return cb(true);
    if ((n || 0) > 100) return cb(false);
    setTimeout(function () { attendiLibreria(cb, (n || 0) + 1); }, 100);
  }
  function erroreMappa() {
    var box = $("#mappa-box");
    box.innerHTML = '<p class="mappa-errore">La mappa interattiva non si è caricata in questo browser. Tutti gli edifici sono nell\'elenco.</p>';
  }
  function creaMappa() {
    attendiLibreria(function (ok) {
      if (!ok || (osm && osm.gzip && !window.DecompressionStream)) return erroreMappa();
      var box = $("#mappa-box");
      var b = (meta.osm && meta.osm.bbox) || base.bbox;
      try {
        mappa = new maplibregl.Map({
          container: box, style: stileMappa(),
          bounds: limitiEdifici(),
          fitBoundsOptions: { padding: margini() },
          maxBounds: [[b[0] - 0.25, b[1] - 0.12], [b[2] + 0.25, b[3] + 0.12]], // largo: su schermi larghi tutti gli immobili devono entrare
          minZoom: 10, maxZoom: 19, dragRotate: false, pitchWithRotate: false, touchPitch: false,
          // mappa a tutto schermo: si sposta con un dito anche dal telefono (Antonio, 7/12/2026); niente «usa due dita»
          cooperativeGestures: false, attributionControl: false, fadeDuration: 0,
          locale: {
            "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl + rotella per ingrandire la mappa",
            "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ + rotella per ingrandire la mappa",
            "CooperativeGesturesHandler.MobileHelpText": "Usa due dita per spostare la mappa",
            "NavigationControl.ZoomIn": "Ingrandisci", "NavigationControl.ZoomOut": "Riduci",
            "NavigationControl.ResetBearing": "Orienta a nord",
            "AttributionControl.ToggleAttribution": "Mostra o nascondi le attribuzioni",
            "Map.Title": "Mappa"
          }
        });
      } catch (e) { return erroreMappa(); }
      var att = $(".mappa-attesa"); if (att) att.remove();
      mappa.touchZoomRotate.disableRotation();
      mappa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      mappa.addControl(new maplibregl.AttributionControl({
        compact: true, customAttribution: "Particelle: © Agenzia delle Entrate, CC BY 4.0"
      }), "bottom-right");
      mappa.on("error", function (e) { if (window.console) console.warn("Mappa:", e && e.error && e.error.message); });
      mappa.on("load", function () {
        var contaGruppo = {};
        chiaviTutte().forEach(function (k) {
          mappa.addImage(k, icona(k, false), { pixelRatio: 2 });
          mappa.addImage(k + "-v", icona(k, true), { pixelRatio: 2 });
          contaGruppo["n_" + k] = ["+", ["case", ["==", ["get", "k"], k], 1, 0]];
          [28, 34, 42].forEach(function (S, i) { mappa.addImage("gr-" + i + "-" + k, iconaGruppo(S, k), { pixelRatio: 2 }); });
        });
        mappa.addImage("sel", iconaSel(), { pixelRatio: 2 });
        mappa.addImage("neutro", iconaNeutra(), { pixelRatio: 2 });
        mappa.addSource("punti", { type: "geojson", data: puntiFiltrati(), cluster: true, clusterRadius: 36, clusterMaxZoom: 15, clusterProperties: contaGruppo });
        mappa.addLayer({ id: "gruppi", type: "symbol", source: "punti", filter: ["has", "point_count"],
          layout: { "icon-image": immagineGruppo(), "icon-allow-overlap": true,
            "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true },
          paint: { "text-color": C.bg } });
        mappa.addLayer({ id: "punto-sel", type: "symbol", source: "punti", filter: ["==", ["get", "id"], ""],
          layout: { "icon-image": "sel", "icon-allow-overlap": true } });
        mappa.addLayer({ id: "punti", type: "symbol", source: "punti", filter: ["!", ["has", "point_count"]],
          layout: { "icon-image": ["case", ["has", "n"], ["concat", "gr-1-", ["get", "k"]], ["concat", ["get", "k"], "-v"]], "icon-allow-overlap": true,
            "text-field": ["case", ["has", "n"], ["to-string", ["get", "n"]], ""], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true,
            "symbol-sort-key": ["case", ["has", "n"], 2, ["match", ["get", "k"], ["u-da_verificare", "t-altro"], 0, 1]] },
          paint: { "text-color": C.bg } });
        mappaPronta = true;
        var att = document.querySelector(".maplibregl-ctrl-attrib"); // attribuzioni chiuse nel pulsante «i»
        if (att) att.classList.remove("maplibregl-compact-show");
        if (!$('[data-vista="mappa"]').hidden) { if (vistaDaURL) applicaVista(); else if (!vistaFatta && !selezionato) inquadraTutti(); }
        if (selezionato) evidenzia(selezionato);
      });
      function sotto(pt) {
        return mappa.queryRenderedFeatures([[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]], { layers: ["punti", "gruppi"] });
      }
      mappa.on("click", function (e) {
        if (!mappaPronta) return;
        var ff = sotto(e.point);
        if (!ff.length) return deseleziona();
        var singolo = ff.filter(function (f) { return !f.properties.cluster; })[0];
        if (singolo) return seleziona(singolo.properties.id, true);
        var g = ff[0];
        mappa.getSource("punti").getClusterExpansionZoom(g.properties.cluster_id).then(function (zz) {
          mappa.easeTo({ center: g.geometry.coordinates, zoom: Math.min(zz + 0.3, 18), duration: riduciMoto ? 0 : 400 }, { utente: true });
        });
      });
      mappa.on("moveend", function (e) {
        if (e.originalEvent || e.utente) mossa = true;
        if (mossa && rotta().vista === "mappa") salvaStato();
      });
      mappa.on("move", piazzaPv);
      // la mappa segue sempre le dimensioni del suo riquadro: se la pagina cambia altezza dopo la partenza
      // (anteprime, barra del browser che sparisce) non resta un fondo nero sotto la mappa (Antonio, 27/11/2026)
      if (window.ResizeObserver) new ResizeObserver(function () { if (!mappa) return; mappa.resize(); if (vistaFatta && !mossa && !selezionato && !$('[data-vista="mappa"]').hidden) inquadraTutti(); piazzaPv(); }).observe(box);
      mappa.on("mousemove", function (e) {
        if (!mappaPronta) return;
        var ff = sotto(e.point), uno = ff.filter(function (f) { return !f.properties.cluster; })[0];
        mappa.getCanvas().style.cursor = ff.length ? "pointer" : "";
        var id = uno ? uno.properties.id : "";
        if (id !== sopraId) { sopraId = id; viaAccesa(); }
      });
    });
  }
  function evidenzia(id) {
    if (!mappaPronta) return;
    mappa.setFilter("punto-sel", ["==", ["get", "id"], id]);
    mappa.setFilter("edificio-sel", ["all", ["==", ["get", "id"], id], ["!=", ["get", "livello"], "via"]]);
    viaAccesa();
  }
  var sopraId = "";
  function viaAccesa() {
    if (mappaPronta) mappa.setFilter("via-sel", ["all", ["==", ["get", "livello"], "via"], ["in", ["get", "id"], ["literal", [selezionato || "", sopraId]]]]);
  }
  /* anteprima di un punto, come nelle bonifiche (Antonio, 27/11/2026): in alto la fascia nel colore dell'uso (o del tipo),
     sotto codice, nome, una riga e «Apri la scheda». Telefono: cassetto in basso (tirato giù si chiude). Computer: riquadro accanto al punto. */
  var pvBox = null;
  function chiaroSuScuro(hex) { var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) < 140; }
  function pvHtml(p) {
    var k = chiave(p), col = coloreChiave(k), tipo = k.charAt(0) === "t";
    var on = p.online && p.online.indicazione && p.online.indicazione !== "nessuna_info";
    return '<div class="band" style="background:' + col + ";color:" + (chiaroSuScuro(col) ? "#ffffff" : "#111111") + '">' +
      '<span class="grip" aria-hidden="true"></span><button type="button" class="x" aria-label="Chiudi">✕</button>' +
      '<span class="k">' + (tipo ? "Tipo di locale" : pieno(p) ? "Uso" : "Secondo le fonti · da verificare") + "</span>" +
      '<span class="big">' + esc(tipo ? etichetta(FAMIGLIE, k.slice(2)) : nomeUso(uso(p))) + "</span></div>" +
      '<div class="body"><span class="grp"><b>' + esc(p.id) + "</b>" + (zona(p) ? "zona " + esc(zona(p)) : "") + "</span>" +
      '<span class="nm">' + esc(titolo(p)) + "</span>" +
      '<p class="vd">' + esc(descrLocali(p)) + (tipo ? " · " + esc(nomeUso(uso(p)).toLowerCase()) : "") + "</p>" +
      (on ? '<p class="vd">Online: <strong>' + esc(INDICAZIONI[p.online.indicazione] || "") + "</strong></p>" : "") +
      '<a class="go" href="#edificio-' + esc(p.id) + '">Apri la scheda →</a></div>';
  }
  function piazzaPv() { // computer: il riquadro sta accanto al punto, dal lato con più spazio
    if (!pvBox || pvBox.hidden || !selezionato || !mappa || stretto()) return;
    var box = $("#mappa-box"), W = box.clientWidth, H = box.clientHeight, pt = mappa.project(perId[selezionato].geometry.coordinates);
    var w = pvBox.offsetWidth, h = pvBox.offsetHeight, minL = 12 + larghezzaPannello();
    var left = pt.x + 24 + w <= W - 12 ? pt.x + 24 : pt.x - 24 - w;
    left = Math.max(minL, Math.min(left, W - w - 12));
    pvBox.style.left = left + "px"; pvBox.style.top = Math.max(12, Math.min(pt.y - h / 2, H - h - 12)) + "px";
  }
  function centraPv(c, avvicina) { // telefono: il punto al centro dello spazio sopra il cassetto; computer: nello spazio fuori dal pannello. Lo zoom non cambia
    if (!mappa) return;
    var box = $("#mappa-box"), W = box.clientWidth, H = box.clientHeight, pt = mappa.project(c), tx, ty, dentro;
    if (stretto()) { var libero = H - pvBox.offsetHeight; tx = W / 2; ty = libero / 2; dentro = pt.y > 40 && pt.y < libero - 40 && pt.x > 30 && pt.x < W - 30; }
    else { var L = 40 + larghezzaPannello(); tx = (L + W) / 2; ty = H / 2; dentro = pt.x > L && pt.x < W - 400 && pt.y > 40 && pt.y < H - 40; }
    // dentro un gruppo il quadratino non si vede: ci si avvicina finché si separa (i gruppi finiscono allo zoom 15)
    var z = mappa.getZoom(), zz = avvicina && z < 15.6 ? 16 : z;
    if (!dentro || zz !== z) mappa.easeTo({ center: c, zoom: zz, offset: [tx - W / 2, ty - H / 2], duration: riduciMoto ? 0 : 400 });
  }
  function seleziona(id, conAnteprima, avvicina) {
    selezionato = id;
    evidenzia(id);
    disegnaSintesi(id);
    if (conAnteprima && mappa) apriPv(id, avvicina);
  }
  function apriPv(id, avvicina) {
    var p = perId[id].properties;
    if (stretto()) setPanel(false); // la legenda resta sempre aperta (19/12/2026)
    pvBox.innerHTML = pvHtml(p); pvBox.hidden = false;
    document.body.classList.add("pv-on");
    centraPv(perId[id].geometry.coordinates, avvicina);
    piazzaPv();
  }
  function deseleziona() {
    var c = selezionato;
    selezionato = null; evidenzia("");
    if (pvBox) pvBox.hidden = true;
    document.body.classList.remove("pv-on");
    if (c) disegnaSintesi(null);
  }
  function chiudiPopup() { deseleziona(); }
  function mostraSullaMappa(id) {
    selezionato = id;
    var c = perId[id].geometry.coordinates;
    naviga("#mappa?z=16.5&c=" + num(c[0], 5) + "," + num(c[1], 5));
    setTimeout(function () { if (mappa) seleziona(id, true); }, 60);
  }

  function rigaVia(p) {
    if (!via(p)) return vuoto("via da completare dopo il sopralluogo");
    return "Vicino a " + esc(via(p)) + (zona(p) ? ", zona " + esc(zona(p)) : "") + ' <span class="nota">(da OpenStreetMap)</span>';
  }
  function disegnaSintesi(id) { // segna nell'elenco a fianco lo spazio scelto sulla mappa
    $$("#lista a[aria-current]").forEach(function (a) { a.removeAttribute("aria-current"); });
    if (id) { // se la voce è oltre il blocco mostrato, allunga l'elenco fino a lei
      for (var i = 0; i < visibili.length; i++) if (visibili[i].properties.id === id) { if (i >= limite) { limite = Math.ceil((i + 1) / PASSO) * PASSO; disegnaLista(); } break; }
    }
    var voce = id && $('#lista a[data-sel="' + id + '"]');
    if (voce) { voce.setAttribute("aria-current", "true"); if (window.innerWidth >= 860) voce.scrollIntoView({ block: "nearest" }); }
  }

  /* ---------- filtri, elenco a fianco della mappa ---------- */
  function chips(sel, voci, attivo, cb) {
    var box = $(sel);
    box.innerHTML = voci.map(function (v) {
      return '<button type="button" data-v="' + esc(v[0]) + '" aria-pressed="' + (v[0] === attivo) + '">' +
        (v[3] ? '<i class="pallino" style="border-color:' + v[3] + '"></i>' : "") + esc(v[1]) +
        (v[2] != null ? '<span class="n">' + v[2] + "</span>" : "") + "</button>";
    }).join("");
    box.onclick = function (e) {
      var b = e.target.closest("button"); if (!b) return;
      $$("button", box).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      cb(b.getAttribute("data-v"));
    };
  }
  function disegnaFiltri() { // i filtri seguono l'interruttore: gli usi o i tipi di locale, con quanti sono
    if (modo === "tipo") {
      var ct = {};
      edifici.forEach(function (f) { var t = famigliaPrevalente(f.properties); ct[t] = (ct[t] || 0) + 1; });
      chips("#filtri-chips", [["", "Tutti", null]].concat(FAMIGLIE.filter(function (t) { return ct[t[0]]; }).map(function (t) { return [t[0], t[1], ct[t[0]], coloreTipo(t[0])]; })),
        filtroT, function (v) { filtroT = v; applicaFiltri(); });
    } else {
      chips("#filtri-chips", [["", "Tutti", null]].concat(USI.map(function (u) { return [u[0], u[1], contaUso(u[0]), u[2]]; })),
        filtroO, function (v) { filtroO = v; applicaFiltri(); });
    }
  }
  function setModo(m, ricorda) {
    modo = m; filtroT = ""; filtroO = "";
    $$(".seg button").forEach(function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-c") === m)); });
    if (ricorda !== false) { try { localStorage.setItem("patrimonio-colori", m); } catch (e) {} }
    disegnaFiltri(); disegnaLegendaMappa();
    if (mappaPronta) mappa.setLayoutProperty("gruppi", "icon-image", immagineGruppo());
    if (selezionato && pvBox && !pvBox.hidden) pvBox.innerHTML = pvHtml(perId[selezionato].properties);
    if (edifici.length) applicaFiltri();
  }
  function chiaviTutte() { return USI.map(function (u) { return "u-" + u[0]; }).concat(FAMIGLIE.map(function (t) { return "t-" + t[0]; })); }
  function immagineGruppo() { // il gruppo prende il colore della chiave più frequente (a parità vince la prima nell'ordine)
    var ks = modo === "tipo" ? FAMIGLIE.map(function (t) { return "t-" + t[0]; }) : USI.map(function (u) { return "u-" + u[0]; });
    var prev = ["case"];
    ks.slice(0, -1).forEach(function (k) {
      prev.push(["all"].concat(ks.filter(function (v) { return v !== k; }).map(function (v) { return [">=", ["get", "n_" + k], ["get", "n_" + v]]; })), k);
    });
    prev.push(ks[ks.length - 1]);
    return ["concat", ["step", ["get", "point_count"], "gr-0-", 10, "gr-1-", 40, "gr-2-"], prev];
  }
  function disegnaLegendaMappa() { // legenda sulla mappa con i numeri, come «Tappa da fare» nelle bonifiche
    var voci;
    if (modo === "tipo") {
      var ct = {};
      edifici.forEach(function (f) { var t = famigliaPrevalente(f.properties); ct[t] = (ct[t] || 0) + 1; });
      voci = FAMIGLIE.filter(function (t) { return ct[t[0]]; }).map(function (t) { return [simbolo("", 15, true, coloreTipo(t[0])), t[1], ct[t[0]]]; });
      $("#lg-t").textContent = "Tipo di locale (il più presente)";
    } else {
      voci = USI.map(function (u) { return [simbolo(u[0], 15, true), u[1], contaUso(u[0])]; });
      $("#lg-t").textContent = "Uso conosciuto";
    }
    $("#lg-voci").innerHTML = voci.map(function (v) { return "<li>" + v[0] + "<span>" + esc(v[1]) + '</span><span class="n">' + v[2] + "</span></li>"; }).join("");
    $("#lg-x").innerHTML = "";
  }
  function applicaFiltri() {
    var vis = edifici.filter(function (f) { return visibile(f.properties); });
    if (mappaPronta) mappa.getSource("punti").setData(puntiFiltrati());
    $("#conteggio").textContent = edifici.length + " edifici";
    $("#lcount").textContent = vis.length + (vis.length === 1 ? " edificio mostrato" : " edifici mostrati");
    if (selezionato && !vis.some(function (f) { return f.properties.id === selezionato; })) deseleziona();
    limite = PASSO;
    disegnaLista(vis);
    segnaFiltri();
    disegnaSintesi(selezionato);
    if (rotta().vista === "mappa") salvaStato();
  }
  var PASSO = 30, limite = PASSO, visibili = [];
  function disegnaLista(vis) {
    if (vis) visibili = vis; else vis = visibili;
    $("#lista").innerHTML = vis.length ? vis.slice(0, limite).map(function (f) {
      var p = f.properties, on = p.online && p.online.indicazione && p.online.indicazione !== "nessuna_info";
      var u = uso(p), col = coloreDi(p);
      return '<li><a href="#edificio-' + esc(p.id) + '" data-sel="' + esc(p.id) + '"><span class="cod" style="border-color:' + col + ';color:' + col + '">' + esc(p.id) + "</span><span><b>" + esc(titolo(p)) +
        '</b><span class="meta">' + esc(nomeUso(u)) + " · " + esc(descrLocali(p)) + (zona(p) ? " · zona " + esc(zona(p)) : "") + "</span></span></a></li>";
    }).join("") + (vis.length > limite ? '<li class="altri"><button type="button" class="bottone secondario" data-altri>Mostra altri ' +
      Math.min(PASSO, vis.length - limite) + " (" + (vis.length - limite) + " rimasti)</button></li>" : "")
      : '<li class="altri nota">Nessun edificio con questi filtri. <button type="button" class="collegamento" data-azzera>Togli i filtri</button></li>';
  }
  function azzeraFiltri() {
    filtroT = ""; filtroO = ""; testo = ""; $("#cerca").value = "";
    disegnaFiltri();
    applicaFiltri();
  }
  function segnaFiltri() { // (il pulsante «Filtri» del telefono non c'è più: i filtri stanno nel pannello, 27/11/2026)
    var b = $("#apri-filtri"); if (!b) return;
    var n = (filtroT ? 1 : 0) + (filtroO ? 1 : 0);
    b.querySelector("span").textContent = n ? "Filtri · " + n + (n === 1 ? " attivo" : " attivi") : "Filtri";
    b.classList.toggle("attivo", n > 0);
  }
  function cimaElenco() { // l'elenco torna all'inizio
    limite = PASSO; disegnaLista();
    var l = $("#lista"); if (l) l.scrollTop = 0;
  }

  function contaUso(u) { return edifici.filter(function (f) { return gruppo3(uso(f.properties)) === u; }).length; }
  function disegnaLegenda() {
    if ($("#legenda") && !$("#lg-voci")) $("#legenda").innerHTML = USI.map(function (u) { return "<div>" + simbolo(u[0], 15, true) + "<span>" + esc(u[1]) + " · " + contaUso(u[0]) + "</span></div>"; }).join("") +
      '';
    $("#legenda-metodo").innerHTML = USI.map(function (u) {
      return "<li>" + simbolo(u[0], 20, true) + "<span><b>" + esc(u[1]) + "</b> (" + contaUso(u[0]) + "): " + esc(u[3]) + "</span></li>";
    }).join("");
  }
  /* ---------- notizie in primo piano (dati/notizie.json): fascia a scorrimento ---------- */
  function riempi(t) { // {chiave} = meta.numeri, {uso:chiave} = edifici con quell'uso
    return String(t || "").replace(/\{(uso:)?([a-z_]+)\}/g, function (m, u, k) {
      var v = u ? edifici.filter(function (f) { return uso(f.properties) === k; }).length : (meta.numeri || {})[k]; return v == null ? m : numIt(v);
    });
  }
  function disegnaNotizie() {
    var N = meta.notizie || [], box = $("#notizie");
    if (!box) return;
    if (!N.length) { $(".fascia").hidden = true; return; }
    box.innerHTML = N.map(function (n, i) {
      var p = n.pulsante || {}, attr = p.filtro_uso ? ' data-online="' + esc(p.filtro_uso) + '"' : p.zona ? ' data-zona="' + esc(p.zona) + '"' : "";
      return '<article class="notizia" id="notizia-' + i + '" aria-roledescription="notizia" aria-label="' + (i + 1) + " di " + N.length + '">' +
        '<p class="kicker">' + esc(n.etichetta || "") + (n.data ? " · " + esc(dataIt(n.data)) : "") + "</p>" +
        "<h2>" + riempi(n.titolo) + "</h2>" + (n.testo ? "<p>" + esc(riempi(n.testo)) + "</p>" : "") +
        '<div class="azioni-pp">' + (p.testo ? '<a class="bottone" href="' + esc(p.href || "#mappa") + '"' + attr + "><span>" + esc(riempi(p.testo)) + "</span></a>" : "") +
        (n.link ? '<a class="link-fonte" href="' + esc(n.link.url) + '" target="_blank" rel="noopener">' + esc(n.link.testo) + " ›</a>" : "") + "</div>" +
        (n.nota ? '<p class="nota">' + esc(riempi(n.nota)) + "</p>" : "") + "</article>";
    }).join("");
    var pt = $("#notizie-puntini");
    pt.innerHTML = N.map(function (n, i) { return '<button type="button" data-n="' + i + '" aria-label="Notizia ' + (i + 1) + '"></button>'; }).join("");
    var att = 0;
    function segna() { $$("button", pt).forEach(function (b, i) { b.setAttribute("aria-current", i === att ? "true" : "false"); }); $("#notizia-prima").disabled = att === 0; $("#notizia-dopo").disabled = att === N.length - 1; }
    function vaiA(i) { att = Math.max(0, Math.min(N.length - 1, i)); box.scrollTo({ left: box.clientWidth * att, behavior: riduciMoto ? "auto" : "smooth" }); segna(); }
    pt.onclick = function (e) { var b = e.target.closest("button"); if (b) vaiA(+b.getAttribute("data-n")); };
    $("#notizia-prima").onclick = function () { vaiA(att - 1); };
    $("#notizia-dopo").onclick = function () { vaiA(att + 1); };
    box.addEventListener("keydown", function (e) { if (e.key === "ArrowRight") { vaiA(att + 1); e.preventDefault(); } if (e.key === "ArrowLeft") { vaiA(att - 1); e.preventDefault(); } });
    var t0 = null;
    box.addEventListener("scroll", function () { clearTimeout(t0); t0 = setTimeout(function () { var i = Math.round(box.scrollLeft / Math.max(1, box.clientWidth)); if (i !== att) { att = i; segna(); } }, 80); });
    if (N.length < 2) $(".notizie-nav").hidden = true;
    segna();
  }

  function disegnaUsi() { // barra degli usi in home
    var tot = edifici.length, box = $("#usi");
    if (!box) return;
    box.innerHTML = '<div class="barra-usi" role="img" aria-label="Edifici per uso conosciuto">' + USI.map(function (u) {
      var n = contaUso(u[0]); return n ? '<i style="flex:' + n + ';background:' + u[2] + '" title="' + esc(u[1]) + ": " + n + '"></i>' : "";
    }).join("") + '</div><div class="usi-righe">' + USI.map(function (u) {
      return '<a href="#mappa" data-online="' + u[0] + '"><i style="background:' + u[2] + '"></i><b>' + contaUso(u[0]) + "</b><span>" + esc(u[1]) + '<small>' + esc(u[3]) + "</small></span></a>";
    }).join("") + "</div>";
  }

  /* ---------- pagina iniziale ---------- */
  var ICO = { negozi: '<path d="M4 9h16l-1-4H5zM5 9v10h14V9M10 19v-5h4v5"/>', scuole: '<path d="M3 9l9-5 9 5-9 5zM7 11v5c3 2 7 2 10 0v-5"/>',
    uffici: '<path d="M6 3h12v18H6zM9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>', ruderi: '<path d="M4 20h16M6 20V9l4-3v14M14 20v-7l4 2v5"/>',
    industriali: '<path d="M3 20V10l5 3V10l5 3V6h3v14zM3 20h18"/>', magazzini: '<path d="M3 9l9-5 9 5v11H3zM7 20v-7h10v7M7 16h10"/>',
    laboratori: '<path d="M9 3h6M10 3v6l-5 10h14l-5-10V3"/>', sport: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16"/>',
    altro: '<path d="M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z"/>' };
  function disegnaInizio() {
    // costellazione: gli immobili nella loro posizione (proiezione semplice, nord in alto)
    var lo0 = 180, lo1 = -180, la0 = 90, la1 = -90;
    edifici.forEach(function (f) { var c = f.geometry.coordinates; lo0 = Math.min(lo0, c[0]); lo1 = Math.max(lo1, c[0]); la0 = Math.min(la0, c[1]); la1 = Math.max(la1, c[1]); });
    var cs = Math.cos((la0 + la1) / 2 * Math.PI / 180), sc = Math.min(960 / ((lo1 - lo0) * cs), 1080 / (la1 - la0));
    if ($("#costellazione")) $("#costellazione").innerHTML = edifici.map(function (f, i) {
      var c = f.geometry.coordinates, x = 20 + (c[0] - lo0) * cs * sc, y = 20 + (la1 - c[1]) * sc, s = segnalato(f.properties);
      return '<rect x="' + (x - 7).toFixed(1) + '" y="' + (y - 7).toFixed(1) + '" width="14" height="14" rx="2.5" style="--k:' + i + '" fill="' +
        (s || f.properties.data_sopralluogo ? C.acc : C.bg) + '" stroke="' + C.acc + '" stroke-width="2.5"' + (s ? "" : ' opacity=".8"') + "/>";
    }).join("");
    $("#quadri").innerHTML = edifici.map(function (f) {
      var p = f.properties; return "<i" + (verificato(p) ? ' class="v"' : p.online ? ' class="c"' : "") + "></i>";
    }).join("");
    // tipi: le stesse quattro famiglie della mappa, contate per edificio (19/12/2026)
    var n = {}, icoF = { negozi: "negozi", servizi: "uffici", magazzini: "magazzini", altro: "altro" }, subF = {};
    edifici.forEach(function (f) { var k = famigliaPrevalente(f.properties); n[k] = (n[k] || 0) + 1; });
    FAMIGLIE.forEach(function (f) { subF[f[0]] = f[3].map(function (t) { return etichetta(TIPI, t).toLowerCase(); }).join(", "); });
    $("#tipi").innerHTML = FAMIGLIE.filter(function (t) { return n[t[0]]; }).map(function (t) {
      return '<a class="tipo" href="#mappa" data-tipo="' + t[0] + '"><span class="ic" style="color:' + t[2] + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
        (ICO[icoF[t[0]]] || ICO.altro) + '</svg></span><span><b>' + esc(t[1]) + '</b><span class="sub">' + esc(subF[t[0]]) + '</span></span><span class="num">' + numIt(n[t[0]]) + "</span></a>";
    }).join("");
    // le ultime schede: prima quelle con la notizia in cima, poi le ultime verificate (19/12/2026)
    var ult = edifici.map(function (f) { return f.properties; }).filter(function (p) { return p.data_sopralluogo; }).sort(function (x, y) {
      var nx = x.scheda && x.scheda.notizia ? 1 : 0, ny = y.scheda && y.scheda.notizia ? 1 : 0;
      return ny - nx || (y.data_sopralluogo > x.data_sopralluogo ? 1 : y.data_sopralluogo < x.data_sopralluogo ? -1 : 0);
    }).slice(0, 3);
    if ($("#ultime")) $("#ultime").innerHTML = ult.map(function (p) {
      var f = (p.foto || [])[0], u = uso(p);
      return '<a class="ultima" href="#edificio-' + esc(p.id) + '">' + (f ? '<img src="' + esc(srcFotoScheda(f)) + '" alt="">' : "") +
        '<span class="occ">' + esc(titolo(p)) + '</span><b>' + esc(p.scheda && p.scheda.notizia ? p.scheda.notizia : nomeUso(u)) + '</b>' +
        '<span class="meta"><i style="background:' + coloreUso(u) + '"></i>' + esc(nomeUso(u)) + " · verificato il " + esc(dataIt(p.data_sopralluogo)) + "</span></a>";
    }).join("");
    // quartieri: dove siamo stati, con quanti edifici visti (19/12/2026)
    var qz = {}, qv = {};
    edifici.forEach(function (f) { var q = f.properties.quartiere || ""; qz[q] = (qz[q] || 0) + 1; if (verificato(f.properties)) qv[q] = (qv[q] || 0) + 1; });
    var QUART = [["Città vecchia", "13 e 19/12/2026"], ["Paolo VI", "dicembre 2026"], ["Tamburi", "novembre 2026"]];
    if ($("#quartieri")) $("#quartieri").innerHTML = QUART.filter(function (q) { return qz[q[0]]; }).map(function (q) {
      return '<a class="grande pieno" href="#mappa" data-zona="' + esc(q[0]) + '"><div class="n">' + (qv[q[0]] || 0) + '<small> su ' + qz[q[0]] + '</small></div><div><b>' + esc(q[0]) + "</b><br><span>edifici verificati · sopralluoghi " + esc(q[1]) + "</span></div></a>";
    }).join("") + '<a class="grande contorno" href="#mappa"><div class="n">' + numIt(edifici.filter(function (f) { return !QUART.some(function (q) { return q[0] === f.properties.quartiere; }); }).length) +
      '</div><div><b>Il resto della città</b><br><span>Borgo, Salinella, Talsano e le altre zone: sopralluoghi da fare</span></div></a>';
    var ord = { alta: 0, media: 1, bassa: 2 };
    var seg = edifici.filter(function (f) { return segnalato(f.properties); }).sort(function (a, b) {
      var x = ord[a.properties.online.certezza], y = ord[b.properties.online.certezza]; return (x == null ? 3 : x) - (y == null ? 3 : y);
    });
    if ($("#segnalati")) $("#segnalati").innerHTML = seg.map(function (f) {
      var p = f.properties, o = p.online;
      return '<a href="#edificio-' + esc(p.id) + '"><span class="cod pieno">' + esc(p.id) + "</span><div><b>" + esc(titolo(p)) + "</b><span>" +
        esc(INDICAZIONI[o.indicazione]) + (o.certezza ? ", certezza " + esc(o.certezza) : "") + (zona(p) ? " · zona " + esc(zona(p)) : "") + '</span></div><span class="freccia">›</span></a>';
    }).join("");
  }

  /* ---------- scheda (vera o di esempio) ---------- */
  function riga(dt, dd) { return "<div><dt>" + esc(dt) + "</dt><dd>" + dd + "</dd></div>"; }
  function sezione(id, tit, corpo, cls) {
    return '<section class="sez ' + (cls || "") + '" aria-labelledby="h-' + id + '"><h2 id="h-' + id + '" tabindex="-1">' + esc(tit) + "</h2>" + corpo + "</section>";
  }
  function link(url, testo) {
    if (!url || !/^https?:\/\//.test(url)) return esc(testo || url || "");
    return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(testo || url) + "</a>";
  }

  /* ---------- contatti (dati/contatti.json): modulo se c'è, altrimenti email ---------- */
  function contatti() { return meta.contatti || {}; }
  function linkScrivici(id) {
    var c = contatti();
    if (c.modulo) {
      var u = c.modulo + (id && c.modulo_campo_scheda ? (c.modulo.indexOf("?") < 0 ? "?" : "&") + "usp=pp_url&" + c.modulo_campo_scheda + "=" + encodeURIComponent(id) : "");
      return 'href="' + esc(u) + '" target="_blank" rel="noopener"';
    }
    if (c.email) return 'href="mailto:' + esc(c.email) + (id ? "?subject=" + encodeURIComponent("Patrimonio comune, scheda " + id) : "") + '"';
    return 'href="#privacy"';
  }
  function disegnaContatti() {
    var c = contatti();
    $$('[data-contatto="testo"]').forEach(function (el) {
      el.innerHTML = (c.modulo ? 'con il <a href="' + esc(c.modulo) + '" target="_blank" rel="noopener">modulo «Scrivici»</a>, oppure ' : "") +
        (c.email ? 'a <a href="mailto:' + esc(c.email) + '">' + esc(c.email) + "</a>" : "") +
        (c.pec ? " (posta certificata: " + esc(c.pec) + ")" : "");
    });
    $$('[data-contatto="nota-modulo"]').forEach(function (el) {
      el.innerHTML = c.modulo ? 'Il modulo «Scrivici» è un modulo di Google (Google Moduli): quello che scrivi passa da Google e arriva all\'associazione. Nome ed email sono facoltativi e servono solo a risponderti. <a href="https://policies.google.com/privacy?hl=it" target="_blank" rel="noopener">Informativa di Google</a>.' : "";
    });
    $$('[data-contatto="scrivici"]').forEach(function (a) {
      if (c.modulo) { a.setAttribute("href", c.modulo); a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener"); a.removeAttribute("data-vai-dopo"); }
    });
  }

  function pianta(id, pe) { // pe: scheda con un contorno suo (la scheda di esempio)
    var f = null;
    if (pe && pe.contorno) f = { geometry: { type: "Polygon", coordinates: [pe.contorno] } };
    else (base && base.features || []).forEach(function (b) { if (b.properties.id === id && b.properties.livello !== "via") f = b; });
    if (!f) return "";
    var g = f.geometry, anelli = g.type === "Polygon" ? g.coordinates : [].concat.apply([], g.coordinates);
    var pts = [].concat.apply([], anelli), x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    pts.forEach(function (c) { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); });
    var cs = Math.cos((y0 + y1) / 2 * Math.PI / 180), w = Math.max((x1 - x0) * cs, 1e-6), hh = Math.max(y1 - y0, 1e-6), sc = Math.min(360 / w, 220 / hh);
    var ox = 200 - w * sc / 2, oy = 130 - hh * sc / 2;
    function P(c) { return (ox + (c[0] - x0) * cs * sc).toFixed(1) + "," + (oy + (y1 - c[1]) * sc).toFixed(1); }
    var c = pe && pe.contorno ? [pe.lon, pe.lat] : perId[id].geometry.coordinates, q = P(c).split(","), griglia = "";
    for (var i = 0; i <= 400; i += 40) griglia += '<line x1="' + i + '" y1="0" x2="' + i + '" y2="260" stroke="#1d1d20"/>';
    for (i = 0; i <= 260; i += 40) griglia += '<line x1="0" y1="' + i + '" x2="400" y2="' + i + '" stroke="#1d1d20"/>';
    var a = (pe && pe.contorno ? pe : perId[id].properties).area_particella_m2;
    return '<svg viewBox="0 0 400 260" role="img" aria-label="Contorno della particella ' + esc(id) + '">' + griglia +
      anelli.map(function (r) { return '<polygon points="' + r.map(P).join(" ") + '" fill="' + C.accSoft + '" stroke="' + C.acc + '" stroke-width="2.5"/>'; }).join("") +
      '<rect x="' + (q[0] - 7) + '" y="' + (q[1] - 7) + '" width="14" height="14" rx="2.5" fill="none" stroke="' + C.acc + '" stroke-width="2.5"/>' +
      '<text x="392" y="252" text-anchor="end" font-family="IBM Plex Mono,monospace" font-size="11" fill="' + C.ink3 + '">' + (a ? "≈ " + numIt(a) + " m² · " : "") + "N ↑</text></svg>";
  }

  /* ---------- foto della scheda: copertina + miniature, galleria a schermo intero (Antonio, 29/11/2026) ---------- */
  function srcFotoScheda(f) {
    var src = typeof f === "string" ? f : (f.file || f.url || "");
    if (window.MAPPA_DATI && src && !/^https?:/.test(src)) src = "https://patrimonio.postilva.it/" + src; // pagina unica: le foto stanno sul sito
    else if (PERCORSI && src && !/^(https?:|\/)/.test(src)) src = "/" + src; // indirizzi senza «#»: le foto dalla radice
    return src;
  }
  function creditiFoto(f) {
    return f.autore ? "Foto: " + (f.pagina ? link(f.pagina, f.autore) : esc(f.autore)) + (f.licenza ? ", " + esc(f.licenza) : "") +
      (f.origine === "online" ? " · trovata online, non è del sopralluogo" : "") : "";
  }
  function htmlGalleria(p) {
    var foto = p.foto || [];
    if (!foto.length) return "";
    galleriaFoto = foto.map(function (f) {
      return { src: srcFotoScheda(f), descrizione: f.descrizione || "", data: dataIt(f.data || p.data_sopralluogo), crediti: creditiFoto(f) };
    });
    // galleria compatta (scelta C, 19/12/2026): una barra con la prima foto scurita; si tocca e si apre la galleria
    var tutte = foto.every(function (f) { return f.origine !== "online"; });
    var n = foto.length, cosa = tutte && p.data_sopralluogo ? (n === 1 ? "la foto del sopralluogo" : "le " + n + " foto del sopralluogo") : (n === 1 ? "la foto" : "le " + n + " foto");
    return '<div class="foto-gal compatta"><button type="button" class="foto-bar" data-foto="0" aria-label="Guarda ' + esc(cosa) + '">' +
      '<img src="' + esc(galleriaFoto[0].src) + '" alt="" loading="eager"><span>Guarda ' + esc(cosa) + " ›</span></button>" +
      (tutte && p.data_sopralluogo ? '<p class="foto-nota">Dall\'esterno, ' + esc(dataIt(p.data_sopralluogo)) + ".</p>" : "") + "</div>";
  }

  // via Cava, porta per porta (19/12/2026): tutti i civici in ordine di strada, in evidenza i 12 del bando e il laboratorio
  var ESITI_PORTA = { chiusa: ["Chiusa", "chiuso"], murata: ["Murata", "chiuso"], aperta: ["Aperta", "in_uso"], nontrovata: ["Non trovata", "da_verificare"] };
  function htmlPorte(p, x) {
    var P = p.porte, nb = P.filter(function (q) { return q.bando; }).length, nl = P.filter(function (q) { return q.laboratorio; }).length;
    var euro = function (v) { return v == null ? "" : (Math.round(v) + " €/mese"); };
    var cella = function (q) {
      var e = ESITI_PORTA[q.esito] || ["Da vedere", null], col = e[1] ? coloreUso(e[1]) : C.ink3;
      var f = (q.foto || [])[0], img = f != null && galleriaFoto[f] ? '<img src="' + esc(galleriaFoto[f].src) + '" alt="" loading="lazy">' : '<span class="pt-vuota">senza foto</span>';
      var tag = (q.bando ? '<span class="pt-tag bando">bando</span>' : "") + (q.laboratorio ? '<span class="pt-tag lab">laboratorio</span>' : "");
      var dati = [q.mq ? Math.round(q.mq) + " m²" : "", euro(q.eur)].filter(Boolean).join(" · ");
      var corpo = '<div class="pt-foto">' + img + tag + '</div><div class="pt-txt"><b>' + esc(q.civ) + '</b><span class="pt-es" style="color:' + col + '"><i style="background:' + col + '"></i>' + esc(e[0]) + "</span>" +
        (dati ? '<span class="pt-dati">' + esc(dati) + "</span>" : "") + "</div>";
      var cls = "porta" + (q.bando ? " in-bando" : "") + (q.laboratorio ? " in-lab" : "");
      var tit = "Via Cava " + q.civ + (q.nota ? ": " + q.nota : "");
      return f != null ? '<li class="' + cls + '"><button type="button" data-foto="' + f + '" title="' + esc(tit) + '">' + corpo + "</button></li>" :
        '<li class="' + cls + '"><div title="' + esc(tit) + '">' + corpo + "</div></li>";
    };
    var filtri = '<div class="pt-filtri" role="group" aria-label="Quali porte">' +
      '<button type="button" class="on" data-porte="tutte">Tutte · ' + P.length + "</button>" +
      '<button type="button" data-porte="bando">I 12 del bando</button>' +
      (nl ? '<button type="button" data-porte="lab">Laboratorio del legno</button>' : "") + "</div>";
    var note = P.filter(function (q) { return (q.bando || q.laboratorio) && q.nota; }).map(function (q) {
      return "<li><b>" + esc(q.civ) + "</b>" + (q.bando ? " (bando)" : " (laboratorio)") + ": " + esc(q.nota) + "</li>";
    }).join("");
    return sezione(x + "porte", "Porta per porta",
      '<p class="sv-sotto">Le ' + P.length + " porte di via Cava nel piano degli affitti del Comune, in ordine di strada. In oro le " + nb +
      " scelte per il bando (delibera di Giunta 79/2026); tocca una porta per la foto. Foto dalla strada, 13 e 19/12/2026.</p>" +
      filtri + htmlSchemaVia(p) + '<div class="porte-griglia" data-vista-porte="tutte">' +
        '<h3 class="pt-titolo bando">I 12 locali del bando</h3><ul class="pt-lista">' + P.filter(function (q) { return q.bando; }).map(cella).join("") + "</ul>" +
        '<h3 class="pt-titolo altre">Le altre porte</h3><ul class="pt-lista">' + P.filter(function (q) { return !q.bando; }).map(cella).join("") + "</ul></div>" +
      (note ? '<details class="pt-note"><summary>Cosa abbiamo visto ai civici del bando e al laboratorio</summary><ul>' + note + "</ul></details>" : ""), "sv-porte");
  }

  // schema della via (19/12/2026): non una mappa ma un disegno; la fascia è via Cava (forma da OpenStreetMap,
  // girata in orizzontale), le porte sono pallini ai due lati in ordine di civico, a distanze uguali (non in scala)
  function curvaLiscia(L) {
    var d = "M" + L[0][0] + " " + L[0][1];
    for (var i = 0; i < L.length - 1; i++) {
      var p0 = L[Math.max(0, i - 1)], p1 = L[i], p2 = L[i + 1], p3 = L[Math.min(L.length - 1, i + 2)];
      d += " C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + " " +
        (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + " " + p2[0] + " " + p2[1];
    }
    return d;
  }
  function htmlSchemaVia(p) {
    if (!p.via_schema) return "";
    var P = p.porte.filter(function (q) { return q.schema; }), chiave = "schema";
    var porta = function (q) {
      var e = ESITI_PORTA[q.esito] || ["Da vedere", null], col = e[1] ? coloreUso(e[1]) : C.ink3, c = q[chiave];
      var m = q.civ.match(/\d+/g), et = m[0] + (m.length > 1 ? "+" : "");
      var cls = "vs-p" + (q.bando ? " in-bando" : "") + (q.laboratorio ? " in-lab" : ""), f = (q.foto || [])[0];
      var tit = "Via Cava " + q.civ + " · " + e[0].toLowerCase() + (q.bando ? " · uno dei 12 del bando" : "") + (q.laboratorio ? " · laboratorio del legno" : "");
      return '<g class="' + cls + '"' + (f != null ? ' data-foto="' + f + '" role="button" tabindex="0"' : "") + ' aria-label="' + esc(tit) + '"><title>' + esc(tit) + "</title>" +
        '<line x1="' + c.x + '" y1="' + c.y + '" x2="' + c.lx + '" y2="' + c.ly + '" class="vs-filo"/>' +
        (q.bando || q.laboratorio ? '<circle cx="' + c.x + '" cy="' + c.y + '" r="15" class="vs-anello' + (q.laboratorio ? " lab" : "") + '"/>' : "") +
        '<circle cx="' + c.x + '" cy="' + c.y + '" r="9" fill="' + col + '" class="vs-punto"/>' +
        '<text x="' + c.lx + '" y="' + c.ly + '" class="vs-num">' + esc(et) + "</text></g>";
    };
    var ordine = P.slice().sort(function (a, b) { return (a.bando || a.laboratorio ? 1 : 0) - (b.bando || b.laboratorio ? 1 : 0); }); // in evidenza sopra
    var senza = p.porte.filter(function (q) { return !q.schema; }).length;
    // due disegni: orizzontale per il computer, verticale per il telefono (19/12/2026); il CSS ne mostra uno
    var svg = function (v, k, cls) {
      if (!v) return "";
      chiave = k; var d = curvaLiscia(v.linea), id = "vs-via-" + cls;
      return '<svg class="' + cls + '" viewBox="0 0 ' + v.w + " " + v.h + '" role="group" aria-label="Schema di via Cava con le porte">' +
        '<path id="' + id + '" d="' + d + '" class="vs-bordo"/><path d="' + d + '" class="vs-fascia"/>' +
        '<text class="vs-nome"><textPath href="#' + id + '" startOffset="' + (cls === "vs-vert" ? "4%" : "9%") + '">VIA CAVA</textPath></text>' +
        ordine.filter(function (q) { return q[k]; }).map(porta).join("") + "</svg>";
    };
    return '<div class="via-schema" data-vista-porte="tutte">' + svg(p.via_schema, "schema", "vs-oriz") + svg(p.via_schema_v, "schema_v", "vs-vert") + "</div>" +
      '<p class="vs-legenda"><span><i style="background:' + coloreUso("chiuso") + '"></i>chiusa o murata</span><span><i style="background:' + coloreUso("in_uso") + '"></i>aperta</span>' +
      '<span><i style="background:' + C.ink3 + '"></i>da vedere</span><span><b class="vs-ann"></b>bando</span><span><b class="vs-ann lab"></b>laboratorio</span>' +
      '<span class="vs-nota">Disegno, non in scala: la forma è quella della via, le porte sono in ordine di civico (i dispari da un lato, i pari dall\'altro; «+» = più numeri)' +
      (senza ? "; " + senza + " senza numero è solo nell'elenco" : "") + ". Tocca una porta per la foto.</span></p>";
  }

  /* ---------- scheda: una sola struttura per tutte (Antonio, 29/11 e 7/12/2026) ----------
     Tipo (t):
       "chiuso"    scheda d'inchiesta (visto sul posto: chiuso, abbandonato, rudere)
       "in_uso"    scheda corta (visto sul posto e in uso)
       "da_capire" cosa sappiamo / cosa no, quando torniamo
       "fonte"     verificato con una fonte ufficiale affidabile (es. anagrafe delle scuole): si disegna come «in_uso».
                   Nessuna differenza in vista tra visto sul posto e fonte affidabile: se non siamo andati è perché la fonte bastava (Antonio, 7/12/2026)
       "da_vedere" non ancora visto: quello che sappiamo dal catasto e online, cosa manca, «Lo conosci?»
     I primi tre vengono da p.scheda.tipo (campi in dati/README.md); se manca, dall'uso verificato. Stessi blocchi, stesso ordine,
     stesso stile per tutti: testata, foto, riquadro in cima, sezioni, «Per chi vuole i dettagli». Anche la scheda di esempio (es). */
  var STATI_DOMANDA = { da_inviare: "da inviare", inviata: "inviata", risposta: "risposta arrivata", senza_risposta: "senza risposta" };
  function tipoScheda(p) {
    if (p.scheda && p.scheda.tipo) return p.scheda.tipo;
    if (p.data_sopralluogo) { var v = p.uso_verificato || p.stato; return v === "in_uso" ? "in_uso" : v === "chiuso" || v === "abbandonato" || v === "rudere" ? "chiuso" : "da_capire"; }
    if (p.verifica || uso(p) === "in_uso") return "fonte"; // in uso: stessa scheda, qualunque sia la fonte
    return "da_vedere";
  }
  function lista(r) { return "<ul>" + r.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>"; }
  function disegnaScheda(p, box, es) {
    if (!p) {
      box.innerHTML = '<div class="g"><div class="w testo"><h1 tabindex="-1">Scheda non trovata</h1><p>Non c\'è un edificio con questo codice: controlla l\'indirizzo, oppure cercalo sulla <a href="#mappa">mappa</a>.</p></div></div>';
      return;
    }
    var sc = p.scheda || {}, t = tipoScheda(p), on = p.online || null, h = [], u = uso(p), x = es ? "e-" : ""; // x: prefisso degli id nella scheda di esempio
    var chiuso = t === "chiuso", capire = t === "da_capire", fonte = t === "fonte", daVedere = t === "da_vedere", visto = !!p.data_sopralluogo;
    var etich = chiuso ? etichetta(STATI, p.stato === "da_verificare" ? "chiuso" : p.stato) : capire ? "Da capire" : t === "in_uso" || fonte ? "In uso" : "Non ancora verificato";
    var dataVer = p.data_sopralluogo || (p.verifica && p.verifica.data) || "";
    var ind = etichettaIndietro();
    h.push('<div class="g"><div class="w scheda-v">');
    h.push('<div class="sv-nav"><a class="indietro" href="' + esc(ind.href) + '"' + (ind.storia ? " data-indietro" : "") + ">← " + esc(ind.testo) + "</a>" +
      (es ? "" : '<button type="button" class="indietro" data-mostra="' + esc(p.id) + '">Vedi sulla mappa</button>') + "</div>");
    var v0 = via(p);
    h.push('<header class="sv-testa"><p class="meta-s"><b>' + esc(p.id) + "</b>" + (p.quartiere ? " · " + esc(p.quartiere) : zona(p) ? " · " + esc(zona(p)) : "") +
      (v0 ? " · " + esc(v0.charAt(0).toLowerCase() + v0.slice(1)) : "") + "</p>");
    // «La notizia in cima» (Antonio, 19/12/2026): se c'è scheda.notizia il titolo è il fatto, il nome dell'edificio va sopra, piccolo
    if (sc.notizia) h.push('<p class="sv-occhiello">' + esc(titolo(p)) + '</p><h1 tabindex="-1" class="sv-notizia">' + esc(sc.notizia) + "</h1>");
    else h.push('<h1 tabindex="-1">' + esc(titolo(p)) + "</h1>");
    var chip = '<span class="chip-s" style="color:' + (daVedere ? C.ink2 : coloreUso(u)) + '">' + simbolo(u, 14, !daVedere && !capire, daVedere ? C.ink3 : null) + esc(etich) + "</span>";
    if (dataVer && !daVedere) chip += '<span class="chip-s">verificato il ' + esc(dataIt(dataVer)) + "</span>";
    else if (daVedere && u !== "non_noto") chip += '<span class="chip-s" style="color:' + coloreUso(u) + '">' + simbolo(u, 14, false) + "secondo le fonti: " + esc(nomeUso(u).toLowerCase()) + "</span>";
    h.push('<p class="sv-chip">' + chip + "</p>");
    if (sc.numeri && sc.numeri.length) h.push('<div class="sv-numeri">' + sc.numeri.map(function (n) {
      return '<div><b>' + esc(n[0]) + "</b><span>" + esc(n[1]) + "</span></div>";
    }).join("") + "</div>");
    var rischio = chiuso || (daVedere && (u === "chiuso" || u === "rudere"));
    if (rischio) h.push('<p class="sv-pericolo"><strong>Non entrare.</strong> ' + (chiuso ? "Edificio " + esc(etich.toLowerCase()) : "Secondo le fonti è " + esc(u === "rudere" ? "un rudere" : "chiuso")) +
      ": può essere pericoloso. Questa scheda serve a conoscerlo, non a visitarlo.</p>");
    h.push("</header>");

    // foto: galleria (nella scheda di esempio sono disegni)
    var foto = p.foto || [];
    if (es && foto.length) h.push('<div class="foto-griglia foto-esempio">' + foto.map(function (f) {
      return "<figure>" + (f.svg || "") + "<figcaption>" + esc(f.descrizione ? f.descrizione + " · " : "") + esc(dataIt(f.data || p.data_sopralluogo)) + "</figcaption></figure>";
    }).join("") + "</div>");
    else h.push(htmlGalleria(p));

    // in cima: in breve (chiuso) · chi c'è oggi (in uso, fonte) · cosa sappiamo / cosa no (da capire, da vedere)
    if (chiuso && sc.in_breve) h.push('<section class="sv-breve" aria-labelledby="h-' + x + 'breve"><h2 id="h-' + x + 'breve">In breve</h2><ul>' +
      sc.in_breve.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul></section>");
    if (p.porte && p.porte.length) h.push(htmlPorte(p, x));
    if (t === "in_uso" && sc.chi_ce) h.push('<section class="sv-oggi" aria-labelledby="h-oggi"><h2 id="h-oggi">Chi c\'è oggi</h2><p>' + sc.chi_ce + "</p></section>");
    if (fonte) h.push('<section class="sv-oggi" aria-labelledby="h-oggi"><h2 id="h-oggi">Chi c\'è oggi</h2><p>' + (sc.chi_ce ||
      (p.verifica ? "In uso. Fonte: " + esc(p.verifica.come) + (p.verifica.codici ? " (codice " + esc(p.verifica.codici) + ")" : "") + (p.verifica.conferma ? "; confermato su " + esc(p.verifica.conferma) : "") + "." :
        "In uso" + (on && on.nome_probabile && !p.nome ? ": " + esc(on.nome_probabile) : "") + ". Le fonti sono qui sotto.")) +
      "</p></section>");
    var sap = sc.sappiamo, nonSap = sc.non_sappiamo;
    if (daVedere) {
      sap = ["È del Comune di Taranto: è nell'elenco dei beni immobili 2024.", "Sul catasto: " + descrLocali(p) + "."];
      if (v0) sap.push("È vicino a " + v0 + (zona(p) ? ", zona " + zona(p) : "") + " (da OpenStreetMap, non è l'indirizzo).");
      if (p.uso_originario) sap.push("Uso originario: " + p.uso_originario + ".");
      if (on && on.indicazione && on.indicazione !== "nessuna_info") sap.push("Online: " + (INDICAZIONI[on.indicazione] || on.indicazione).toLowerCase() + (on.certezza ? " (certezza " + on.certezza + ")" : "") + ". Le fonti sono qui sotto.");
      nonSap = ["Se oggi è aperto e chi lo usa.", "Com'è messo, visto dalla strada."];
      if (!p.nome && !(on && on.nome_probabile)) nonSap.push("Come si chiama.");
      if (!(p.storia || []).length) nonSap.push("La sua storia: quando è stato costruito, cosa c'era, se e quando ha chiuso.");
      if (!on) nonSap.push("Cosa dicono atti e notizie: non l'abbiamo ancora cercato online.");
    }
    if (capire || daVedere) {
      h.push('<div class="sv-due"><section class="sv-sap" aria-labelledby="h-sap"><h2 id="h-sap">Cosa sappiamo</h2><ul>' + (sap || []).map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul></section>" +
        '<section class="sv-nonsap" aria-labelledby="h-nonsap"><h2 id="h-nonsap">Cosa non sappiamo</h2><ul>' + (nonSap || []).map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul></section></div>");
      // «Quando torniamo» (scheda.torna) resta solo nei nostri appunti, non sul sito (Antonio, 7/12/2026)
    }

    var posDomande = h.length; // con la notizia, «Cosa chiediamo al Comune» va qui
    // cosa abbiamo visto
    if (sc.visto && sc.visto.length) h.push(sezione(x + "visto", "Cosa abbiamo visto",
      '<p class="sv-sotto">Sopralluogo del ' + esc(dataIt(p.data_sopralluogo)) + ", dall'esterno, dalla strada.</p>" +
      '<div class="sv-riq"><dl class="sv-visto">' + sc.visto.map(function (v) { return "<div><dt>" + esc(v[0]) + "</dt><dd>" + esc(v[1]) + "</dd></div>"; }).join("") + "</dl></div>"));

    // cercato online: in vista finché non si va sul posto; dopo, va in fondo tra i dettagli
    var noteOnline = on && on.note && on.note.length ? '<ul class="online-note">' + on.note.map(function (n) {
      return "<li>" + esc(n.testo) + ' <span class="fonte">Fonte: ' + (n.url ? link(n.url, n.fonte) : esc(n.fonte || "")) + (n.data ? ", " + esc(dataIt(n.data)) : "") + "</span></li>";
    }).join("") + "</ul>" : "";
    var onVista = daVedere || (fonte && !p.verifica);
    if (onVista && on) h.push(sezione(x + "online", "Cosa abbiamo trovato online",
      '<p class="sv-sotto">' + (daVedere ? "Indicazioni da atti, siti e notizie, prima del sopralluogo: non sono verifiche." : "Da atti, siti e notizie, ognuna con la sua fonte.") + "</p>" +
      (on.nome_probabile && !p.nome ? "<p>Nome probabile: <strong>" + esc(on.nome_probabile) + "</strong></p>" : "") +
      '<div class="sv-riq">' + (noteOnline || "<p>" + vuoto("Online non abbiamo trovato nulla su questo edificio.") + "</p>") + "</div>"));

    // catasto in vista (da capire): le unità, con in evidenza quelle che non tornano
    var strani = sc.catasto_strani || [];
    var righeCat = (p.locali || []).map(function (l) {
      var y = strani.indexOf(String(l.subalterno)) >= 0;
      return "<tr" + (y ? ' class="strano"' : "") + "><td>sub. " + esc(l.subalterno || "–") + "</td><td>" + esc(l.categoria.charAt(0) + "/" + String(+l.categoria.slice(1))) + " · " + esc(l.categoria_descrizione) + "</td></tr>";
    }).join("");
    if (capire && strani.length) h.push(sezione(x + "catasto", "Cosa dice il catasto",
      '<p class="sv-sotto">Le unità dell\'edificio nell\'elenco del Comune. In evidenza quello che non torna con l\'uso di oggi.</p><div class="sv-riq"><table class="sv-cat">' + righeCat + "</table></div>"));

    // storia: per le schede chiuse sempre; per le altre solo se c'è più del sopralluogo
    var st = (p.storia || []).filter(function (s) { return s && s.testo; });
    var oltre = st.some(function (s) { return !/^sopralluogo/i.test(s.fonte || ""); });
    if (st.length && (chiuso || oltre)) h.push(sezione(x + "storia", "La sua storia",
      '<p class="sv-sotto">Ogni passaggio con la sua fonte.' + (st.some(function (s) { return s.buco; }) ? " Tratteggiato quello che non sappiamo ancora." : "") + "</p>" +
      '<ol class="sv-tempo">' + st.map(function (s) {
        var ultimo = s === st[st.length - 1] && /^sopralluogo/i.test(s.fonte || "");
        return '<li class="' + (s.buco ? "buco" : ultimo ? "oggi" : "") + '"><span class="q">' + esc(dataIt(s.data)) + '</span><span class="t">' + esc(s.testo) +
          (s.fonte ? '<span class="fonte">Fonte: ' + esc(s.fonte) + "</span>" : "") + "</span></li>";
      }).join("") + "</ol>"));

    // domande al Comune
    var dom = sc.domande || [];
    if (dom.length) h.splice(sc.notizia ? posDomande : h.length, 0, sezione(x + "comune", chiuso || capire ? "Cosa chiediamo al Comune" : "Da sapere",
      '<p class="sv-sotto">' + (chiuso || capire ? "" : "L'edificio è del Comune. " + (dom.length === 1 ? "Resta una domanda. " : "Restano " + dom.length + " domande. ")) + (dom.some(function (d) { return d.stato === "inviata"; }) ? (dom.every(function (d) { return d.stato !== "da_inviare"; }) ? (dom.length === 1 ? "L'abbiamo mandata" : "Le abbiamo mandate") + " al Comune con una richiesta di accesso civico: ha 30 giorni per rispondere." : "Quelle segnate «inviata» le abbiamo mandate al Comune con una richiesta di accesso civico: ha 30 giorni per rispondere. Le altre non le abbiamo ancora mandate.") + " Quando arriva la risposta la scriviamo qui.</p>" : "Le domande vanno al Comune con una richiesta di accesso civico; quando arriva la risposta la scriviamo qui.</p>") +
      '<ol class="sv-domande">' + dom.map(function (d) {
        var st2 = d.stato || "da_inviare";
        return '<li><span class="d">' + esc(d.testo) + '</span><span class="st ' + esc(st2) + '">' + esc(STATI_DOMANDA[st2] || st2) + (d.data ? " · " + esc(dataIt(d.data)) : "") + "</span>" +
          (d.risposta ? '<span class="r">' + esc(d.risposta) + (d.url ? " " + link(d.url, "Il documento") : "") + "</span>" : "") + "</li>";
      }).join("") + "</ol>"));

    // lo conosci? (chiuse e non ancora viste)
    var conosci = sc.conosci || (daVedere ? "Ci sei passato davanti? Sai se è aperto, chi lo usa o com'era una volta? Raccontacelo: ci aiuta a preparare il sopralluogo." : "");
    if ((chiuso || daVedere) && conosci) h.push(sezione(x + "conosci", "Lo conosci?", '<div class="sv-conosci"><p>' + esc(conosci) + "</p>" +
      (es ? '<p class="nota">Nelle schede vere qui c\'è il pulsante «Racconta»: ci arriva il codice della scheda, non serve altro.</p>' :
        '<a class="bottone" ' + linkScrivici(p.id) + ">Racconta</a>" + '<p class="nota">Ci arriva il codice ' + esc(p.id) + ". I racconti servono a ricostruire la storia dell'edificio e non vengono pubblicati.</p>") + "</div>"));

    // costi (solo schede chiuse)
    var sm = p.stima || {};
    if (chiuso && sm.min_eur != null && sm.max_eur != null) { // senza stima la sezione non c'è (Antonio, 19/12/2026)
      h.push(sezione(x + "costi", "Quanto costerebbe riaprirlo", sm.min_eur != null && sm.max_eur != null ?
        '<p class="forchetta">Tra ' + esc(numIt(sm.min_eur)) + " € e " + esc(numIt(sm.max_eur)) + " €</p>" +
        (sm.voci ? '<div class="sv-riq"><table class="sv-tab">' + sm.voci.map(function (v) { return "<tr><td>" + esc(v[0]) + "</td><td>" + esc(v[1]) + "</td></tr>"; }).join("") + "</table></div>" : "") +
        (sm.prezzario ? '<p class="sv-sotto" style="margin-top:8px">Prezzario: ' + esc(sm.prezzario) + (sm.livello ? " · livello " + esc(String(sm.livello)) + " su 3" : "") + "</p>" : "") +
        '<p><strong>Stima parametrica di massima, non perizia.</strong> <a href="#metodo">Come si fanno le stime</a></p>' :
        '<p class="sv-sotto">Non ancora: serve un tecnico. Sarà una stima di massima, non una perizia. <a href="#metodo">Come si fanno le stime</a></p>'));
    }

    // idee di riuso e modello 3D: solo quando ci sono (e nell'esempio)
    var idee = p.idee_riuso || [];
    if (idee.length) h.push(sezione(x + "idee", "Idee di riuso dal quartiere",
      '<p class="sv-sotto">Pubblicate dopo una verifica.</p>' + lista(idee.map(function (i) { return esc(typeof i === "string" ? i : i.testo); })) +
      (es ? "" : '<a class="bottone secondario" ' + linkScrivici(p.id) + ">Proponi un'idea</a>")));
    if (es) h.push(sezione(x + "3d", "Modello 3D",
      '<div class="tre-d"><div class="tre-d-scelta" role="group" aria-label="Versione del modello">' +
      '<button type="button" class="bottone" id="tre-d-oggi" data-3d="oggi" aria-pressed="true">Com\'è oggi</button>' +
      '<button type="button" class="bottone secondario" id="tre-d-riuso" data-3d="riuso" aria-pressed="false">Come potrebbe essere</button></div>' +
      '<div class="tre-d-box" id="tre-d-box"><p class="tre-d-attesa">Caricamento del modello…</p><span class="tre-d-etichetta" id="tre-d-etichetta" hidden>Ipotesi di riuso</span></div>' +
      '<p class="nota">Trascina per girare il modello. È un volume schematico disegnato per questo esempio: nelle schede vere il modello nascerà dai rilievi del sopralluogo. «Come potrebbe essere» è sempre un\'ipotesi, non un progetto.</p></div>'));
    else if (p.modello_3d) h.push(sezione(x + "3d", "Modello 3D", "<p>" + link(p.modello_3d, "Apri il modello 3D") + "</p><p class=\"sv-sotto\">La parte «come potrebbe essere» è un'ipotesi, non un progetto.</p>"));

    // in fondo, chiusi
    var fonti = p.fonti || (meta.fonti || [])[p.fonti_rif] || [];
    var altro = [];
    if (p.n_abitazioni) altro.push(p.n_abitazioni + (p.n_abitazioni === 1 ? " abitazione" : " abitazioni"));
    if (p.n_pertinenze) altro.push(p.n_pertinenze + (p.n_pertinenze === 1 ? " pertinenza" : " pertinenze"));
    var pi = pianta(p.id, es ? p : null);
    h.push('<div class="sv-fondo"><h2>Per chi vuole i dettagli</h2>');
    if (p.fuori_elenco) h.push('<details class="sv-det"><summary>Dati del catasto</summary><table class="sv-tab">' +
      "<tr><td>Proprietà</td><td>" + esc(p.fuori_elenco.proprieta) + "</td></tr>" +
      "<tr><td>Elenco 2024</td><td>" + esc(p.fuori_elenco.elenco) + "</td></tr>" +
      "<tr><td>Foglio e particella</td><td>da trovare</td></tr>" +
      "<tr><td>Posizione</td><td>" + esc(p.lat.toFixed(5)) + " N, " + esc(p.lon.toFixed(5)) + " E (da OpenStreetMap)</td></tr></table></details>");
    else h.push('<details class="sv-det"><summary>Dati del catasto</summary><table class="sv-tab">' +
      "<tr><td>Proprietà</td><td>Comune di Taranto (elenco beni immobili 2024)</td></tr>" +
      "<tr><td>Foglio e particella</td><td>foglio " + esc(p.foglio) + ", particella " + esc(p.particella) + "</td></tr>" +
      "<tr><td>Unità</td><td>" + (p.locali || []).map(function (l) { return "sub. " + esc(l.subalterno || "–") + ": " + esc(l.categoria) + " – " + esc(l.categoria_descrizione) + (l.id ? ' <span class="fonte">(ID Comune ' + esc(l.id) + ")</span>" : ""); }).join("<br>") +
        (altro.length ? "<br>" + esc(altro.join(" e ")) + " (non mostrate)" : "") + "</td></tr>" +
      (p.uso_originario ? "<tr><td>Uso originario</td><td>" + esc(p.uso_originario) + "</td></tr>" : "") +
      (p.superficie_m2 ? "<tr><td>Superficie dei locali</td><td>circa " + esc(numIt(p.superficie_m2)) + " m² (misurata al sopralluogo)</td></tr>" : "") +
      (p.area_particella_m2 ? "<tr><td>Superficie della particella</td><td>circa " + esc(numIt(p.area_particella_m2)) + " m² (non è la superficie dei locali)</td></tr>" : "") +
      "<tr><td>Posizione</td><td>" + esc(p.lat.toFixed(5)) + " N, " + esc(p.lon.toFixed(5)) + " E (baricentro della particella" + (visto ? ")" : ", da confermare al sopralluogo)") + "</td></tr></table>" +
      (pi ? '<div class="sv-pianta">' + pi + '</div><p class="nota">' + (es ? "Contorno inventato per l'esempio." : "Contorno della particella (Agenzia delle Entrate, CC BY 4.0).") + "</p>" : "") + "</details>");
    if (on && !onVista) h.push('<details class="sv-det" id="' + x + 'online"><summary>' + "Prima della verifica: cosa avevamo trovato online" + "</summary>" +
      (on.indicazione ? "<p>Indicazione di allora: " + esc((INDICAZIONI[on.indicazione] || on.indicazione).toLowerCase()) + (on.certezza ? " (certezza " + esc(on.certezza) + ")" : "") + ".</p>" : "") +
      (noteOnline || "<p>" + vuoto("Online non avevamo trovato nulla.") + "</p>") +
      '<p class="nota">Superato dalla verifica: vale quello che è scritto in cima alla scheda.</p></details>');
    h.push('<details class="sv-det"><summary>Fonti</summary><ul class="fonti-lista">' + fonti.map(function (f) {
      return "<li><strong>" + esc(f.titolo) + "</strong> – " + esc(f.ente) + (f.data ? ", " + esc(dataIt(f.data)) : "") + (f.licenza ? ", licenza " + esc(f.licenza) : "") +
        (f.uso ? '. <span class="fonte">Uso: ' + esc(f.uso) + ".</span>" : "") + (f.url ? "<br>" + link(f.url, f.url) : "") + "</li>";
    }).join("") + (visto && !es ? "<li><strong>Sopralluogo Postilva</strong> – " + esc(dataIt(p.data_sopralluogo)) + ", dall'esterno</li>" : "") +
      (p.verifica && !es ? "<li><strong>Verifica Postilva</strong> – " + esc(p.verifica.come) + (p.verifica.codici ? " (codice " + esc(p.verifica.codici) + ")" : "") +
        (p.verifica.conferma ? ", confermato su " + esc(p.verifica.conferma) : "") + ", " + esc(dataIt(p.verifica.data)) + "</li>" : "") + "</ul></details>");
    h.push('<details class="sv-det"><summary>Segnala un errore</summary>' + (sc.segnala ? "<p>" + esc(sc.segnala) + "</p>" : "") +
      (es ? '<p class="nota">Nelle schede vere qui c\'è il pulsante «Scrivici»: ci arriva il codice della scheda.</p>' :
        '<a class="bottone secondario" ' + linkScrivici(p.id) + '>Scrivici</a><p class="nota">Ci arriva il codice ' + esc(p.id) + (p.ultima_modifica ? " · ultima modifica " + esc(dataIt(p.ultima_modifica)) : "") + ".</p>") + "</details>");
    h.push("</div></div></div>");
    box.innerHTML = h.join("");
  }

  /* ---------- scheda di esempio: edificio inventato ---------- */
  function disegnoFoto(tipo) { // illustrazioni schematiche al posto delle foto (nessuna foto vera)
    var muro = "#C9CDD9", scuro = C.testo2, cielo = C.mare, s = '<svg viewBox="0 0 320 200" role="img" aria-label="Disegno di esempio, non è una foto"><rect width="320" height="200" fill="' + cielo + '"/><rect y="150" width="320" height="50" fill="' + C.terra + '"/>';
    if (tipo === "fronte") {
      s += '<rect x="30" y="70" width="260" height="85" fill="' + muro + '" stroke="' + scuro + '"/><polygon points="30,70 95,40 160,70" fill="' + C.chiuso + '" stroke="' + scuro + '"/><polygon points="160,70 225,40 290,70" fill="' + C.chiuso + '" stroke="' + scuro + '"/>';
      for (var i = 0; i < 5; i++) s += '<rect x="' + (45 + i * 50) + '" y="100" width="32" height="55" fill="' + (i === 2 ? scuro : C.bordo) + '" stroke="' + scuro + '"/><line x1="' + (45 + i * 50) + '" y1="100" x2="' + (77 + i * 50) + '" y2="155" stroke="' + scuro + '"/>';
    } else if (tipo === "interno") {
      s = '<svg viewBox="0 0 320 200" role="img" aria-label="Disegno di esempio, non è una foto"><rect width="320" height="200" fill="' + C.bordo + '"/><polygon points="0,200 90,130 230,130 320,200" fill="' + C.terra + '" stroke="' + scuro + '"/><polygon points="0,0 90,50 230,50 320,0" fill="' + muro + '" stroke="' + scuro + '"/><rect x="90" y="50" width="140" height="80" fill="' + C.bianco + '" stroke="' + scuro + '"/>';
      for (var j = 0; j < 4; j++) s += '<line x1="' + (20 + j * 20) + '" y1="' + (12 + j * 11) + '" x2="' + (20 + j * 20) + '" y2="' + (185 - j * 16) + '" stroke="' + scuro + '"/><line x1="' + (300 - j * 20) + '" y1="' + (12 + j * 11) + '" x2="' + (300 - j * 20) + '" y2="' + (185 - j * 16) + '" stroke="' + scuro + '"/>';
      s += '<polygon points="120,50 150,50 135,95" fill="' + cielo + '"/>';
    } else {
      s += '<rect x="60" y="60" width="200" height="95" fill="' + muro + '" stroke="' + scuro + '"/><rect x="60" y="48" width="200" height="12" fill="' + C.chiuso + '" stroke="' + scuro + '"/><rect x="135" y="95" width="50" height="60" fill="' + scuro + '"/><path d="M80 80 l30 22 M250 70 l-40 30 l14 8" stroke="' + C.rosso + '" stroke-width="2" fill="none"/>';
    }
    return s + '<text x="160" y="192" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="11" fill="' + scuro + '">DISEGNO DI ESEMPIO</text></svg>';
  }
  var ESEMPIO = {
    id: "esempio", foglio: "000", particella: "000", nome: "Ex mercato coperto «di esempio»", indirizzo: "via dell'Esempio 12, Taranto",
    via_vicina: { nome: "via dell'Esempio", distanza_m: 4 }, zona: { nome: "Quartiere di esempio" },
    stato: "chiuso", tipo_bene: "negozi", tipi: ["negozi", "magazzini"], data_sopralluogo: "2027-01-16", autori: ["Maria", "Luca"],
    locali: [
      { subalterno: "1", categoria: "C01", categoria_descrizione: "Negozi e botteghe", id: "esempio-1", tipo: "negozi" },
      { subalterno: "2", categoria: "C01", categoria_descrizione: "Negozi e botteghe", id: "esempio-2", tipo: "negozi" },
      { subalterno: "3", categoria: "C01", categoria_descrizione: "Negozi e botteghe", id: "esempio-3", tipo: "negozi" },
      { subalterno: "4", categoria: "C02", categoria_descrizione: "Magazzini e locali di deposito", id: "esempio-4", tipo: "magazzini" }
    ],
    n_locali: 4, n_abitazioni: 0, n_pertinenze: 0, superficie_m2: 620, area_particella_m2: 910, lat: 40.4762, lon: 17.2297,
    uso_originario: "mercato rionale coperto, 14 banchi", uso_verificato: "chiuso",
    contorno: [[17.22948, 40.47606], [17.22996, 40.47612], [17.22992, 40.47634], [17.22944, 40.47628], [17.22948, 40.47606]],
    online: { indicazione: "chiuso", certezza: "media", note: [
      { testo: "Nell'anagrafe dei mercati comunali il mercato risulta «sospeso» dal 2009.", fonte: "elenco dei mercati del Comune (esempio)", data: "2026-10-02" },
      { testo: "Un articolo racconta la raccolta di firme del quartiere per riaprirlo.", fonte: "testata locale (esempio)", data: "2024-05-14" }
    ] },
    foto: [
      { svg: disegnoFoto("fronte"), descrizione: "Facciata sulla strada", data: "2027-01-16" },
      { svg: disegnoFoto("interno"), descrizione: "Navata centrale, vista dall'ingresso", data: "2027-01-16" },
      { svg: disegnoFoto("retro"), descrizione: "Retro, lesioni sull'intonaco", data: "2027-01-16" }
    ],
    storia: [
      { data: "1963", testo: "Costruzione del mercato rionale coperto.", fonte: "delibera del Consiglio comunale (esempio)" },
      { data: "1964–2009", testo: "In funzione come mercato di quartiere, fino a 14 banchi.", fonte: "registro delle concessioni (esempio)" },
      { data: "2009", testo: "Chiusura per lavori di adeguamento mai avviati.", fonte: "ordinanza dirigenziale (esempio)", chiusura: true },
      { data: "2009–2027", testo: "Chiuso. Nessun intervento registrato.", fonte: "sopralluogo Postilva del 16/01/2027 (esempio)", chiusura: true }
    ],
    stima: { min_eur: 380000, max_eur: 560000, livello: 1, livello_descr: "solo costi parametrici al metro quadro, dall'esterno",
      prezzario: "Prezzario regionale delle opere pubbliche (nell'esempio le cifre sono inventate)",
      voci: [["Copertura e impermeabilizzazione", "120.000 – 170.000 €"], ["Impianti elettrico e idrico", "90.000 – 130.000 €"],
        ["Infissi e serrande", "50.000 – 80.000 €"], ["Finiture, bagni, accessibilità", "120.000 – 180.000 €"]] },
    idee_riuso: ["Botteghe artigiane con un laboratorio condiviso al centro (incontro di quartiere, esempio)",
      "Mercato dei produttori due giorni a settimana e spazio eventi negli altri (segnalazione, esempio)"],
    scheda: { tipo: "chiuso",
      in_breve: ["Era il mercato coperto del quartiere, con 14 banchi, dal 1963 al 2009.", "Oggi è chiuso: serrande abbassate, intonaco lesionato sul retro.",
        "Non sappiamo perché i lavori del 2009 non sono mai partiti."],
      visto: [["Aperto?", "No: serrande abbassate e lucchetti sui due ingressi."], ["Com'è messo", "Facciata integra; sul retro lesioni nell'intonaco e una grondaia staccata."],
        ["Da rifare", "Copertura, impianti, infissi (vedi la stima qui sotto)."]],
      domande: [{ testo: "Perché i lavori di adeguamento del 2009 non sono mai partiti?", stato: "inviata", data: "2027-01-18" },
        { testo: "Il mercato è nel piano delle alienazioni o delle valorizzazioni?", stato: "risposta", data: "2027-02-10", risposta: "No: il Comune risponde che non è in nessuno dei due piani (esempio)." }],
      conosci: "Ci hai fatto la spesa? Ricordi quando ha chiuso e perché? Raccontacelo: ci aiuta a ricostruire la storia del mercato." },
    fonti: [{ titolo: "Tutte le fonti di questa scheda sono inventate", ente: "scheda di esempio", uso: "mostrare come saranno citate: titolo, ente, data, link" }],
    ultima_modifica: "2027-01-20"
  };

  /* modello 3D dell'esempio: volumi schematici con three.js (caricato solo quando serve) */
  var tre = null;
  function caricaThree(cb) {
    if (window.THREE) return cb(true);
    var sc = document.createElement("script");
    sc.src = window.THREE_URL || "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
    sc.onload = function () { cb(!!window.THREE); };
    sc.onerror = function () { cb(false); };
    document.head.appendChild(sc);
  }
  function avvia3d() {
    caricaThree(function (ok) {
      var box = $("#tre-d-box");
      if (!box) return;
      var att = $(".tre-d-attesa", box);
      if (!ok) { att.textContent = "Il modello 3D non si è caricato in questo browser."; return; }
      var T = window.THREE, r;
      try { r = new T.WebGLRenderer({ antialias: true }); } catch (e) { att.textContent = "Questo browser non può mostrare il modello 3D."; return; }
      att.remove();
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.setClearColor("#101012");
      box.insertBefore(r.domElement, box.firstChild);
      r.domElement.setAttribute("role", "img");
      r.domElement.setAttribute("aria-label", "Modello 3D schematico dell'edificio di esempio");
      var scena = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, 0.1, 500);
      scena.add(new T.HemisphereLight(0xffffff, 0x9a968c, 0.72));
      var sole = new T.DirectionalLight(0xffffff, 0.38); sole.position.set(30, 50, 20); scena.add(sole);
      function mat(col) { return new T.MeshLambertMaterial({ color: col }); }
      function cubo(g, w, hh, d, x, y, zz, col) {
        var m = new T.Mesh(new T.BoxGeometry(w, hh, d), mat(col)); m.position.set(x, y + hh / 2, zz); g.add(m); return m;
      }
      function tetto(g, x, col) { // falda a capanna lungo l'asse z
        var sh = new T.Shape(); sh.moveTo(-8, 0); sh.lineTo(0, 3.2); sh.lineTo(8, 0); sh.lineTo(-8, 0);
        var m = new T.Mesh(new T.ExtrudeGeometry(sh, { depth: 20, bevelEnabled: false }), mat(col));
        m.position.set(x, 6, -10); g.add(m); return m;
      }
      var suolo = new T.Mesh(new T.CircleGeometry(40, 48), mat(B.costruito)); suolo.rotation.x = -Math.PI / 2; scena.add(suolo);
      cubo(scena, 46, 0.06, 7, 0, 0, 15.5, B.ferrovia); // strada
      // com'è oggi: muri grigi, aperture murate, un tetto mancante
      var oggi = new T.Group();
      cubo(oggi, 32, 6, 20, 0, 0, 0, C.bordoForte);
      tetto(oggi, -8, C.chiuso);
      cubo(oggi, 15.6, 0.3, 19.6, 8, 6, 0, C.testo2); // falda crollata: resta il solaio scuro
      for (var i = 0; i < 5; i++) cubo(oggi, 3.6, 3.6, 0.3, -12 + i * 6, 0, 10.1, C.verificare);
      cubo(oggi, 1.2, 1.4, 0.35, 5, 3.9, 10.1, C.rosso); // cartello di chiusura
      // come potrebbe essere: tetti rifatti, botteghe aperte, pannelli, alberi, piazzetta
      var riuso = new T.Group();
      cubo(riuso, 32, 6, 20, 0, 0, 0, C.terra);
      tetto(riuso, -8, C.blu); tetto(riuso, 8, C.blu);
      for (var j = 0; j < 5; j++) {
        cubo(riuso, 3.6, 3.6, 0.3, -12 + j * 6, 0, 10.1, C.mare);
        cubo(riuso, 4.4, 0.25, 2.2, -12 + j * 6, 3.9, 11.2, j % 2 ? C.chiuso : C.blu); // tende delle botteghe
      }
      for (var k = 0; k < 4; k++) { var pn = cubo(riuso, 3, 0.15, 2.4, 4.6 + (k % 2) * 3.6, 7.6 - 0.0, -5 + Math.floor(k / 2) * 4, C.testo2); pn.rotation.z = -0.38; pn.position.y = 7.9 - (k % 2) * 1.35; }
      cubo(riuso, 30, 0.08, 6, 0, 0, 13.4, C.bordoForte); // piazzetta davanti
      [[-19, 6], [19, 6], [-19, -6], [19, -6]].forEach(function (a) {
        cubo(riuso, 0.5, 2.6, 0.5, a[0], 0, a[1], C.testo2);
        var ch = new T.Mesh(new T.SphereGeometry(2.1, 12, 10), mat(B.verde)); ch.position.set(a[0], 4.2, a[1]); riuso.add(ch);
      });
      riuso.visible = false;
      scena.add(oggi); scena.add(riuso);
      var ang = 0.6, alt = 0.42, dist = 62, attivo = true, trascina = null, fermoFino = 0;
      function misura() {
        var w = box.clientWidth, hh = box.clientHeight;
        r.setSize(w, hh, false); cam.aspect = w / hh; cam.updateProjectionMatrix();
      }
      function disegna() {
        cam.position.set(Math.sin(ang) * Math.cos(alt) * dist, Math.sin(alt) * dist, Math.cos(ang) * Math.cos(alt) * dist);
        cam.lookAt(0, 3, 0);
        r.render(scena, cam);
      }
      function giro(t) {
        if (!attivo) return;
        if (!riduciMoto && !trascina && t > fermoFino) ang += 0.0022;
        disegna();
        tre.raf = requestAnimationFrame(giro);
      }
      var el = r.domElement;
      el.style.touchAction = "pan-y";
      el.addEventListener("pointerdown", function (e) { trascina = { x: e.clientX, y: e.clientY }; try { el.setPointerCapture(e.pointerId); } catch (x) {} });
      el.addEventListener("pointermove", function (e) {
        if (!trascina) return;
        ang -= (e.clientX - trascina.x) * 0.008;
        alt = Math.max(0.12, Math.min(1.2, alt + (e.clientY - trascina.y) * 0.005));
        trascina = { x: e.clientX, y: e.clientY };
        if (riduciMoto) disegna();
      });
      function lascia() { trascina = null; fermoFino = performance.now() + 4000; }
      el.addEventListener("pointerup", lascia); el.addEventListener("pointercancel", lascia);
      window.addEventListener("resize", function () { misura(); disegna(); });
      tre = {
        scegli: function (quale) {
          oggi.visible = quale === "oggi"; riuso.visible = quale === "riuso";
          $("#tre-d-etichetta").hidden = quale !== "riuso";
          [["oggi", "#tre-d-oggi"], ["riuso", "#tre-d-riuso"]].forEach(function (b) {
            var bt = $(b[1]), on = b[0] === quale;
            bt.setAttribute("aria-pressed", String(on)); bt.classList.toggle("secondario", !on);
          });
          disegna();
        },
        ferma: function () { attivo = false; cancelAnimationFrame(tre.raf); },
        riprendi: function () { if (attivo) return; attivo = true; misura(); tre.raf = requestAnimationFrame(giro); }
      };
      misura();
      tre.raf = requestAnimationFrame(giro);
    });
  }
  function ferma3d() { if (tre) tre.ferma(); }
  function riprendi3d() { if (tre) tre.riprendi(); }

  /* ---------- galleria delle foto (dialog a schermo intero) ---------- */
  var galleriaFoto = [], galAtt = 0, galX = null;
  function galMostra(i) {
    var n = galleriaFoto.length; if (!n) return;
    galAtt = (i + n) % n;
    var g = galleriaFoto[galAtt], dlg = $("#galleria");
    var img = $("#gal-img"); img.src = g.src; img.alt = g.descrizione || "Foto " + (galAtt + 1);
    $("#gal-conta").textContent = (galAtt + 1) + " / " + n;
    $("#gal-did").innerHTML = (g.descrizione ? "<b>" + esc(g.descrizione) + "</b>" : "") + (g.data ? '<span class="nota"> · ' + esc(g.data) + "</span>" : "") +
      (g.crediti ? '<br><span class="nota">' + g.crediti + "</span>" : "");
    $("#gal-prec").hidden = $("#gal-succ").hidden = n < 2;
    $("#gal-mini").innerHTML = n < 2 ? "" : galleriaFoto.map(function (f, k) {
      return '<button type="button" data-gal="' + k + '"' + (k === galAtt ? ' aria-current="true"' : "") + ' aria-label="Foto ' + (k + 1) + '"><img src="' + esc(f.src) + '" alt=""></button>';
    }).join("");
    var c = $('#gal-mini [aria-current]'); if (c && c.scrollIntoView) c.scrollIntoView({ block: "nearest", inline: "center" });
    // precarica la successiva
    if (n > 1) { var pre = new Image(); pre.src = galleriaFoto[(galAtt + 1) % n].src; }
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
  }
  function galChiudi() { var d = $("#galleria"); if (d.close) d.close(); else d.removeAttribute("open"); }
  function galEventi() {
    var dlg = $("#galleria"); if (!dlg) return;
    $("#gal-chiudi").addEventListener("click", galChiudi);
    $("#gal-prec").addEventListener("click", function () { galMostra(galAtt - 1); });
    $("#gal-succ").addEventListener("click", function () { galMostra(galAtt + 1); });
    $("#gal-mini").addEventListener("click", function (e) { var b = e.target.closest("[data-gal]"); if (b) galMostra(+b.getAttribute("data-gal")); });
    dlg.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { galMostra(galAtt + 1); e.preventDefault(); }
      if (e.key === "ArrowLeft") { galMostra(galAtt - 1); e.preventDefault(); }
    });
    dlg.addEventListener("click", function (e) { if (e.target === dlg || e.target.classList.contains("gal-palco")) galChiudi(); });
    var palco = $(".gal-palco", dlg);
    palco.addEventListener("pointerdown", function (e) { galX = e.clientX; });
    palco.addEventListener("pointerup", function (e) {
      if (galX === null) return; var dx = e.clientX - galX; galX = null;
      if (Math.abs(dx) > 40) galMostra(galAtt + (dx < 0 ? 1 : -1));
    });
    document.addEventListener("click", function (e) {
      var fp = e.target.closest ? e.target.closest("[data-porte]") : null;
      if (fp) {
        var g = fp.closest(".sv-porte") && fp.closest(".sv-porte").querySelector(".porte-griglia");
        if (g) g.setAttribute("data-vista-porte", fp.getAttribute("data-porte"));
        var sv = fp.closest(".sv-porte") && fp.closest(".sv-porte").querySelector(".via-schema");
        if (sv) sv.setAttribute("data-vista-porte", fp.getAttribute("data-porte"));
        [].forEach.call(fp.parentNode.children, function (k) { k.classList.toggle("on", k === fp); });
        return;
      }
      var b = e.target.closest ? e.target.closest("[data-foto]") : null;
      if (b) { e.preventDefault(); galMostra(+b.getAttribute("data-foto")); }
    });
  }

  /* ---------- eventi delegati ---------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("[data-altri],[data-azzera],[data-filtri],[data-vai],[data-messaggio],[data-salta],[data-mostra],[data-3d],[data-vai-dopo],[data-tipo],[data-zona],[data-online],[data-indietro]") : null;
    if (!t) return;
    if (t.hasAttribute("data-altri")) {
      var primaNuova = limite; limite += PASSO; disegnaLista();
      var a = $$("#lista a")[primaNuova]; if (a) { try { a.focus({ preventScroll: true }); } catch (e) {} }
      return;
    }
    if (t.hasAttribute("data-azzera")) return azzeraFiltri();
    if (t.hasAttribute("data-filtri")) {
      var corpoF = $("#filtri"), aperto = corpoF.classList.toggle("aperto");
      t.setAttribute("aria-expanded", String(aperto));
      return;
    }
    if (t.hasAttribute("data-vai-dopo")) { dopo = t.getAttribute("data-vai-dopo"); return; }
    if (t.hasAttribute("data-tipo") || t.hasAttribute("data-zona") || t.hasAttribute("data-online")) {
      ev.preventDefault();
      var q = [];
      if (t.getAttribute("data-tipo")) q.push("tipo=" + encodeURIComponent(t.getAttribute("data-tipo")));
      if (t.getAttribute("data-online")) q.push("uso=" + encodeURIComponent(t.getAttribute("data-online")));
      if (t.hasAttribute("data-zona")) q.push("q=" + encodeURIComponent(t.getAttribute("data-zona").toLowerCase()));
      naviga("#mappa" + (q.length ? "?" + q.join("&") : ""));
      return;
    }
    if (t.hasAttribute("data-indietro")) { // «← …» nella scheda: come il tasto indietro del browser
      if (history.state && history.state.da != null) { ev.preventDefault(); history.back(); }
      return;
    }
    if (t.hasAttribute("data-salta")) {
      ev.preventDefault();
      var h1 = $('.vista:not([hidden]) h1') || $("#contenuto");
      h1.focus();
      return;
    }
    if (t.hasAttribute("data-vai")) {
      var el = document.getElementById(t.getAttribute("data-vai"));
      if (el) { el.scrollIntoView({ behavior: riduciMoto ? "auto" : "smooth", block: "start" }); try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
      return;
    }
    if (t.hasAttribute("data-mostra")) return mostraSullaMappa(t.getAttribute("data-mostra"));
    if (t.hasAttribute("data-3d")) { if (tre) tre.scegli(t.getAttribute("data-3d")); return; }
    var m = document.getElementById(t.getAttribute("data-messaggio"));
    if (m) { m.hidden = !m.hidden; t.setAttribute("aria-expanded", String(!m.hidden)); }
  });

  /* ---------- avvio ---------- */
  function tabellaTipi() {
    var cat = {}, n = (meta.numeri || {}).per_tipo || {};
    edifici.forEach(function (f) { f.properties.locali.forEach(function (l) { (cat[l.tipo] = cat[l.tipo] || {})[l.categoria] = 1; }); });
    $("#tab-tipi tbody").innerHTML = TIPI.filter(function (t) { return n[t[0]]; }).map(function (t) {
      return "<tr><td>" + esc(t[1]) + "</td><td>" + esc(Object.keys(cat[t[0]] || {}).sort().map(function (c) { return c.charAt(0) + "/" + parseInt(c.slice(1), 10); }).join(", ")) + "</td><td>" + numIt(n[t[0]]) + "</td></tr>";
    }).join("");
  }
  /* pannello dell'elenco come nelle bonifiche (Antonio, 27/11/2026): sul telefono si parte dalla mappa e l'elenco sale col bottone;
     «Allarga»: sul telefono sale fino in cima, sul computer si allarga su due colonne */
  function setPanel(on) {
    document.body.classList.toggle("panel-off", !on);
    setTimeout(function () { if (mappa) mappa.resize(); piazzaPv(); }, 220);
  }
  function avviaPannello() {
    $("#panel-close").addEventListener("click", function () { setPanel(false); });
    $("#panel-open").addEventListener("click", function () { setPanel(true); });
    $("#panel-big").addEventListener("click", function (e) {
      var on = document.body.classList.toggle("panel-big");
      e.currentTarget.textContent = on ? "Riduci" : "Allarga"; e.currentTarget.setAttribute("aria-pressed", String(on));
      setTimeout(function () { if (mappa) mappa.resize(); piazzaPv(); }, 220);
    });
    if (stretto()) setPanel(false);
    // telefono: il pannello si chiude anche tirandolo giù dalla testata (lontano da pulsanti, campi e filtri), come l'anteprima (Antonio, 7/12/2026)
    var pan = $("#panel"), py0 = null, pdy = 0;
    pan.addEventListener("pointerdown", function (e) {
      if (!stretto() || e.pointerType === "mouse" || !e.target.closest(".ph") || e.target.closest("button, input, a, .chips, .seg")) return;
      py0 = e.clientY; pdy = 0; pan.style.transition = "none";
    });
    pan.addEventListener("pointermove", function (e) { if (py0 === null) return; pdy = Math.max(0, e.clientY - py0); pan.style.transform = pdy ? "translateY(" + pdy + "px)" : ""; });
    var lasciaPan = function () { if (py0 === null) return; py0 = null; pan.style.transition = ""; pan.style.transform = ""; if (pdy > 70) setPanel(false); };
    pan.addEventListener("pointerup", lasciaPan); pan.addEventListener("pointercancel", lasciaPan);
    $$(".seg button").forEach(function (b) { b.addEventListener("click", function () { setModo(b.getAttribute("data-c")); salvaStato(); }); });
    var c = $("#cerca");
    c.addEventListener("input", function () { testo = c.value.trim(); applicaFiltri(); });
    // computer: legenda sempre aperta; telefono: chiusa, si apre col tocco
    var pc = window.matchMedia("(min-width: 861px)"), apriLg = function () { $("#legenda").open = true; };
    if (pc.addEventListener) pc.addEventListener("change", apriLg); apriLg();
    // anteprima del punto
    pvBox = $("#pv");
    pvBox.addEventListener("click", function (e) { if (e.target.closest(".x")) deseleziona(); });
    var y0 = null, dy = 0; // cassetto del telefono: segue il dito verso il basso e, tirato giù, si chiude
    pvBox.addEventListener("pointerdown", function (e) { if (stretto() && e.target.closest(".band") && !e.target.closest("button")) { y0 = e.clientY; dy = 0; pvBox.setPointerCapture(e.pointerId); } });
    pvBox.addEventListener("pointermove", function (e) { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); pvBox.style.transform = dy ? "translateY(" + dy + "px)" : ""; });
    var lascia = function () { if (y0 === null) return; y0 = null; pvBox.style.transform = ""; if (dy > 60) deseleziona(); };
    pvBox.addEventListener("pointerup", lascia); pvBox.addEventListener("pointercancel", lascia);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && selezionato && !pvBox.hidden) deseleziona(); });
    // un edificio dell'elenco: si apre sulla mappa (come nelle bonifiche); con Ctrl o ⌘ si apre la scheda
    $("#lista").addEventListener("click", function (e) {
      var a = e.target.closest("a[data-sel]"); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !mappa) return;
      e.preventDefault();
      var id = a.getAttribute("data-sel");
      if (stretto()) setPanel(false);
      setTimeout(function () { seleziona(id, true, true); }, stretto() ? 230 : 0);
    });
    // «Cosa non è sulla mappa?»
    var n = meta.numeri || {}, f = function (k) { return n[k] == null ? "–" : numIt(n[k]); };
    $("#fuori").innerHTML = "<p>La mappa mostra " + f("in_mappa") + " edifici del Comune di Taranto con " + f("locali") + " locali non residenziali (elenco dei beni immobili 2024)." + (n.fuori_elenco ? " Uno di questi, il Parco della musica, nell'elenco non lo troviamo: l'abbiamo aggiunto noi." : "") + " Non ci sono:</p><ul>" +
      "<li><b>" + f("solo_abitazioni") + " particelle con sole abitazioni</b> e loro pertinenze: il censimento riguarda gli spazi per attività, non gli alloggi;</li>" +
      "<li><b>" + f("da_localizzare") + " particelle dell'elenco non ancora trovate</b> sulla cartografia catastale: le chiederemo al Comune;</li>" +
      "<li><b>" + f("nascosti") + " particelle tolte</b> perché cabine, magazzini o scantinati: si rimettono se al sopralluogo risultano altro;</li>" +
      "<li>autorimesse, tettoie, aree urbane, lastrici solari e i magazzini negli edifici con abitazioni, quasi sempre cantine (regola di lavoro di Postilva, da rivedere);</li>" +
      "<li>i beni di altri enti (Stato, Regione, Provincia, ASL, Marina) e i beni confiscati alla criminalità.</li></ul>" +
      '<p><a href="#metodo" data-vai-dopo="m-fuori">Tutti i dettagli in «Come lavoriamo» →</a></p>';
    var dlg = $("#fuori-dlg");
    $("#fuori-open").addEventListener("click", function () { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); });
    $("#fuori-close").addEventListener("click", function () { dlg.close(); });
    galEventi();
    dlg.addEventListener("click", function (e) { if (e.target === dlg || e.target.closest("a")) dlg.close(); });
  }
  function avvia(dati) {
    edifici = dati.edifici.features;
    base = dati.base;
    meta = dati.meta || {};
    osm = dati.osm || null;
    TIPI = meta.tipi || [];
    edifici.forEach(function (f) { perId[f.properties.id] = f; });
    $$('[data-meta="generato"]').forEach(function (s) { s.textContent = dataIt(meta.generato) || "–"; });
    $$("[data-num]").forEach(function (s) { var v = (meta.numeri || {})[s.getAttribute("data-num")]; s.textContent = v == null ? "–" : numIt(v); });
    disegnaLegenda();
    avviaPannello();
    setModo(modo, false);
    disegnaInizio();
    disegnaUsi();
    disegnaNotizie();
    disegnaContatti();
    tabellaTipi();
    applicaFiltri();
    if (PERCORSI) avviaPercorsi(); else window.addEventListener("hashchange", vai);
    vai();
    creaMappa();
    var lato = $("#lista"); if (lato) lato.addEventListener("scroll", function () { salvaStato(); }, { passive: true });
  }

  function carica() {
    if (window.MAPPA_DATI) return avvia(window.MAPPA_DATI);
    var u = window.MAPPA_DATI_URL;
    if (!u || !window.fetch) return erroreMappa();
    Promise.all([fetch(u.edifici).then(function (r) { return r.json(); }), fetch(u.base).then(function (r) { return r.json(); })])
      .then(function (r) { avvia({ edifici: r[0], base: r[1], meta: u.meta, osm: u.osm }); })
      .catch(function () { erroreMappa(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", carica); else carica();
})();
