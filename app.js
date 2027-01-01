/* Cuentas del mes: logica y guardado en localStorage. */
(function () {
  var MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  var DEFAULTS = {
    gasto: ["Gasolina", "Comida", "Uni", "Ocio", "Transporte", "Otros"],
    ingreso: ["Paga", "Beca", "Familia", "Otros ingresos"]
  };
  var CAT_KEY = "cuentas-cats-v1";
  var cats = null; /* { gasto: [...], ingreso: [...] } */
  var eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
  var $ = function (id) { return document.getElementById(id); };

  var state = { items: [], month: monthKey(new Date()), type: "gasto", mode: "loading" };
  var store = null;

  function pad(n) { return String(n).padStart(2, "0"); }
  function monthKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function money(n) { return eur.format(n); }
  function mshort(n) { return eur.format(n).replace(/\s?€/, ""); }
  function shortMonth(key) { var p = key.split("-"); return MESES[+p[1] - 1].slice(0, 3) + " \u2019" + p[0].slice(2); }
  /* año que se ve en la tabla de meses: el que elijas; si no, el último año anterior con datos */
  var YEAR_KEY = "cuentas-anio-v1", yearPick = null;
  try { yearPick = localStorage.getItem(YEAR_KEY); } catch (e) {}
  function histYears() {
    var set = {}; set[String(new Date().getFullYear())] = 1;
    state.items.forEach(function (x) { set[x.date.slice(0, 4)] = 1; });
    return Object.keys(set).sort();
  }
  function histYear() {
    var ys = histYears();
    if (yearPick && ys.indexOf(yearPick) >= 0) return yearPick;
    var now = String(new Date().getFullYear());
    var past = ys.filter(function (y) { return y < now; });
    return past.length ? past[past.length - 1] : now;
  }
  function shiftMonth(key, delta) {
    var p = key.split("-"); var d = new Date(+p[0], +p[1] - 1 + delta, 1); return monthKey(d);
  }
  function monthName(key) { var p = key.split("-"); return MESES[+p[1] - 1] + " " + p[0]; }
  function fmtDate(s) { var p = s.split("-"); return p[2] + "/" + p[1]; }

  /* ---------- almacenamiento ---------- */
  var META_KEY = "cuentas-meta-v1";
  function metaGet() { try { return JSON.parse(localStorage.getItem(META_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function metaSet(m) { try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) {} }
  function bump() { var m = metaGet(); m.rev = (m.rev || 0) + 1; metaSet(m); }

  function localStore() {
    var KEY = "cuentas-del-mes-v1";
    var listeners = [];
    function read() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } }
    function write(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} }
    var mem = read();
    function emit() { listeners.forEach(function (f) { f(mem.slice()); }); }
    function changed() { write(mem); bump(); emit(); }
    return {
      mode: "local",
      subscribe: function (f) { listeners.push(f); f(mem.slice()); },
      add: function (item) { mem = mem.filter(function (x) { return x.id !== item.id; }); mem.push(item); changed(); return Promise.resolve(); },
      addMany: function (list) {
        var ids = {}; list.forEach(function (x) { ids[x.id] = 1; });
        mem = mem.filter(function (x) { return !ids[x.id]; }).concat(list); changed(); return Promise.resolve();
      },
      replaceAll: function (list) { mem = list.slice(); changed(); return Promise.resolve(); },
      remove: function (id) { mem = mem.filter(function (x) { return x.id !== id; }); changed(); return Promise.resolve(); }
    };
  }

  function init() {
    store = localStore();
    state.mode = "local";
    store.subscribe(function (items) { state.items = items; render(); });
    render();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }

  /* ---------- cálculos ---------- */
  function monthItems() { return state.items.filter(function (x) { return x.date.slice(0, 7) === state.month; }); }
  function sum(arr) { return arr.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0); }
  function groupByCat(arr) {
    var map = {};
    arr.forEach(function (x) {
      var k = String(x.cat || "Sin categoría").trim().toLowerCase();
      if (!map[k]) map[k] = { name: String(x.cat || "Sin categoría").trim(), total: 0, n: 0 };
      map[k].total += Number(x.amount) || 0; map[k].n += 1;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.total - a.total; });
  }

  /* ---------- render ---------- */
  function catTable(rows, kind, total) {
    if (!rows.length) return '<div class="empty">Aún no hay ' + (kind === "neg" ? "gastos" : "ingresos") + " este mes.</div>";
    var body = rows.map(function (r) {
      var pct = total > 0 ? (r.total / total) * 100 : 0;
      var label = pct > 0 && pct < 1 ? "<1%" : Math.round(pct) + "%";
      return "<tr><td><div class='mname'>" + esc(r.name) + "</div><div class='msub muted'>" + r.n + (r.n === 1 ? " mov." : " movs.") + "</div></td>" +
        "<td class='r num' style='white-space:nowrap'>" + mshort(r.total) + "</td>" +
        "<td class='pcell'><div class='pct " + kind + "' role='img' aria-label='" + label + " del total'><span class='fill' style='width:" + Math.max(pct, 2).toFixed(1) + "%'></span><b>" + label + "</b></div></td></tr>";
    }).join("");
    return "<table class='cat'><thead><tr><th>Categoría</th><th class='r'>Total €</th><th>% del total</th></tr></thead><tbody>" + body +
      "</tbody><tfoot><tr><td>Total</td><td class='r num'>" + mshort(total) + "</td><td></td></tr></tfoot></table>";
  }

  function render() {
    syncCats(); computeSuggestions();
    $("monthLabel").textContent = monthName(state.month);
    var items = monthItems();
    var gastos = items.filter(function (x) { return x.type === "gasto"; });
    var ingresos = items.filter(function (x) { return x.type === "ingreso"; });
    var tg = sum(gastos), ti = sum(ingresos), bal = ti - tg;

    $("tPos").textContent = money(ti);
    $("tNeg").textContent = money(tg);
    $("tSum").textContent = (bal > 0 ? "+" : "") + money(bal);
    var box = $("tSumBox");
    box.classList.toggle("pos", bal >= 0); box.classList.toggle("neg", bal < 0);
    $("tSumHint").textContent = bal > 0 ? "Este mes te sobra dinero" : bal < 0 ? "Este mes gastas más de lo que ingresas" : "Ingresos menos gastos";

    $("gTable").innerHTML = catTable(groupByCat(gastos), "neg", tg);
    $("iTable").innerHTML = catTable(groupByCat(ingresos), "pos", ti);

    var movs = items.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0); });
    $("movTable").innerHTML = movs.length
      ? "<table class='mov'><thead><tr><th>Movimiento</th><th class='r'>Importe €</th><th></th></tr></thead><tbody>" +
        movs.map(function (x) {
          var neg = x.type === "gasto";
          var subt = fmtDate(x.date) + (x.note ? " · " + esc(x.note) : "");
          if (sugById[x.id]) subt += "<button type='button' class='sugtag' data-sug='1'>Mejor en: " + esc(sugById[x.id].to) + "</button>";
          return "<tr><td><div class='mname'>" + esc(x.cat) + "</div><div class='msub muted'>" + subt + "</div></td>" +
            "<td class='r num " + (neg ? "amt-neg" : "amt-pos") + "' style='white-space:nowrap'>" + (neg ? "−" : "+") + mshort(Number(x.amount)) + "</td>" +
            "<td class='r' style='white-space:nowrap'><button class='edit' data-id='" + esc(x.id) + "' aria-label='Editar movimiento'>✎</button>" +
            "<button class='del' data-id='" + esc(x.id) + "' aria-label='Borrar movimiento'>✕</button></td></tr>";
        }).join("") + "</tbody></table>"
      : '<div class="empty">Todavía no has añadido nada en ' + esc(monthName(state.month)) + ". Usa el formulario para registrar tu primer gasto o ingreso.</div>";

    // historial: todos los meses desde el primero con datos hasta el último
    var rows = [], ti_ = 0, tg_ = 0;
    var keys = state.items.map(function (x) { return x.date.slice(0, 7); }).sort();
    var months = [], year = histYear();
    var inYear = keys.filter(function (k) { return k.slice(0, 4) === year; });
    if (inYear.length) {
      var from = keys[0] > year + "-01" ? keys[0] : year + "-01";
      for (var k0 = from; k0 <= inYear[inYear.length - 1]; k0 = shiftMonth(k0, 1)) months.push(k0);
    }
    $("histTitle").textContent = "Meses de " + year;
    for (var i = 0; i < months.length; i++) {
      var k = months[i];
      var its = state.items.filter(function (x) { return x.date.slice(0, 7) === k; });
      var pi = sum(its.filter(function (x) { return x.type === "ingreso"; }));
      var pg = sum(its.filter(function (x) { return x.type === "gasto"; }));
      ti_ += pi; tg_ += pg;
      rows.push("<tr class='mrow" + (k === state.month ? " cur" : "") + "' data-month='" + k + "'><td style='text-transform:capitalize;white-space:nowrap'>" + shortMonth(k) + "</td><td class='r num amt-pos'>" + mshort(pi) +
        "</td><td class='r num amt-neg'>" + mshort(pg) + "</td><td class='r num " + (pi - pg < 0 ? "amt-neg" : "amt-pos") + "'>" + mshort(pi - pg) + "</td></tr>");
    }
    $("histTable").innerHTML = rows.length
      ? "<table><thead><tr><th>Mes</th><th class='r'>Positivo €</th><th class='r'>Negativo €</th><th class='r'>Total €</th></tr></thead><tbody>" + rows.join("") +
        "</tbody><tfoot><tr><td>Total " + year + "</td><td class='r num amt-pos'>" + mshort(ti_) + "</td><td class='r num amt-neg'>" + mshort(tg_) + "</td><td class='r num " + (ti_ - tg_ < 0 ? "amt-neg" : "amt-pos") + "'>" + mshort(ti_ - tg_) + "</td></tr></tfoot></table>"
      : '<div class="empty">No hay movimientos en ' + year + ". Puedes cambiar de año en los tres puntos de arriba.</div>";

    renderCats();
    renderStatus();
    renderBackup();
    renderCharts();
    renderSugBadge(); if (!$("sugSheet").hidden) renderSug();
    if (!$("catSheet").hidden && catEdit === null && catDel === null) renderCatMgr();
  }

  var importDone = true;

  function ckey(s) { return String(s == null ? "" : s).trim().toLowerCase(); }
  function catLoad() {
    try {
      var c = JSON.parse(localStorage.getItem(CAT_KEY) || "null");
      if (c && Array.isArray(c.gasto) && Array.isArray(c.ingreso)) return c;
    } catch (e) {}
    return null;
  }
  function catSave(silent) {
    try { localStorage.setItem(CAT_KEY, JSON.stringify(cats)); } catch (e) {}
    if (!silent) bump();
  }
  function cleanList(arr) {
    var seen = {}, out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (c) {
      var s = String(c == null ? "" : c).trim().replace(/\s+/g, " ").slice(0, 30), k = ckey(s);
      if (s && !seen[k]) { seen[k] = 1; out.push(s); }
    });
    return out;
  }
  /* mantiene la lista de categorías al día: crea la primera vez, añade las que aparecen en los movimientos y las ancladas */
  function syncCats() {
    var changed = false;
    if (!cats) {
      cats = catLoad();
      if (!cats) {
        if (state.items.length) {
          var f = { gasto: {}, ingreso: {} };
          state.items.forEach(function (x) {
            if (!f[x.type]) return;
            var k = ckey(x.cat); if (!k) return;
            if (!f[x.type][k]) f[x.type][k] = { n: 0, name: String(x.cat).trim() };
            f[x.type][k].n++;
          });
          cats = { gasto: [], ingreso: [] };
          ["gasto", "ingreso"].forEach(function (t) {
            cats[t] = Object.keys(f[t]).map(function (k) { return f[t][k]; }).sort(function (p, q) { return q.n - p.n; }).map(function (o) { return o.name; });
          });
        } else cats = { gasto: DEFAULTS.gasto.slice(), ingreso: DEFAULTS.ingreso.slice() };
        changed = true;
      }
    }
    state.items.forEach(function (x) {
      var t = x.type, k = ckey(x.cat);
      if (!cats[t] || !k) return;
      if (!cats[t].some(function (c) { return ckey(c) === k; })) { cats[t].push(String(x.cat).trim()); changed = true; }
    });
    /* primera vez con estrellas: se anclan las 8 más usadas de cada tipo, igual que los atajos de antes */
    if (!cats.pins || !Array.isArray(cats.pins.gasto) || !Array.isArray(cats.pins.ingreso)) {
      var use = { gasto: {}, ingreso: {} };
      state.items.forEach(function (x) { if (use[x.type]) { var k = ckey(x.cat); use[x.type][k] = (use[x.type][k] || 0) + 1; } });
      cats.pins = { gasto: [], ingreso: [] };
      ["gasto", "ingreso"].forEach(function (t) {
        cats[t] = cats[t].slice().sort(function (p, q) { return (use[t][ckey(q)] || 0) - (use[t][ckey(p)] || 0); });
        cats.pins[t] = cats[t].slice(0, 8).map(ckey);
      });
      changed = true;
    }
    ["gasto", "ingreso"].forEach(function (t) {
      var keys = cats[t].map(ckey), before = cats.pins[t].length;
      cats.pins[t] = cats.pins[t].filter(function (k, i, arr) { return keys.indexOf(k) >= 0 && arr.indexOf(k) === i; });
      if (cats.pins[t].length !== before) changed = true;
    });
    if (changed) catSave(true);
  }
  function isPinned(t, name) { return cats.pins[t].indexOf(ckey(name)) >= 0; }

  function renderCats() {
    syncCats();
    var t = state.type;
    $("catList").innerHTML = cats[t].map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join("");
    var quick = cats[t].filter(function (c) { return isPinned(t, c); });
    $("chips").innerHTML = quick.length
      ? quick.map(function (c) { return '<button type="button" class="chip" data-cat="' + esc(c) + '">' + esc(c) + "</button>"; }).join("")
      : (cats[t].length ? '<span class="muted small">Toca ≡ y marca con ★ las categorías que quieras tener a mano.</span>' : "");
  }

  function pendingChanges() { var m = metaGet(); return (m.rev || 0) - (m.backupRev || 0); }
  function renderStatus() {
    var t = "Tus datos se guardan solo en este dispositivo.";
    if (state.items.length && pendingChanges() > 0) t += " Tienes cambios sin copia de seguridad.";
    $("status").textContent = t;
  }

  /* ---------- eventos ---------- */
  function setType(t) {
    state.type = t;
    $("typeGasto").setAttribute("aria-pressed", t === "gasto");
    $("typeIngreso").setAttribute("aria-pressed", t === "ingreso");
    $("cat").placeholder = t === "gasto" ? "Gasolina, Comida, Uni…" : "Paga, Beca…";
    renderCats();
  }
  $("typeGasto").addEventListener("click", function () { setType("gasto"); });
  $("typeIngreso").addEventListener("click", function () { setType("ingreso"); });
  $("prev").addEventListener("click", function () { state.month = shiftMonth(state.month, -1); render(); });
  $("next").addEventListener("click", function () { state.month = shiftMonth(state.month, 1); render(); });
  $("histTable").addEventListener("click", function (e) {
    var r = e.target.closest("tr[data-month]"); if (!r) return;
    state.month = r.getAttribute("data-month"); render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function startEdit(id) {
    var it = state.items.filter(function (x) { return x.id === id; })[0]; if (!it) return;
    state.editing = it;
    setType(it.type);
    $("amount").value = String(it.amount).replace(".", ",");
    $("date").value = it.date; $("cat").value = it.cat; $("note").value = it.note || "";
    $("addTitle").textContent = "Editar movimiento";
    $("saveBtn").textContent = "Guardar cambios";
    $("cancelEdit").hidden = false;
    $("msg").textContent = "";
    $("form").scrollIntoView({ behavior: "smooth", block: "center" });
    $("amount").focus();
  }
  function stopEdit() {
    state.editing = null;
    $("addTitle").textContent = "Añadir movimiento";
    $("saveBtn").textContent = "Guardar";
    $("cancelEdit").hidden = true;
    $("amount").value = ""; $("note").value = ""; $("cat").value = ""; $("date").value = todayStr();
    $("msg").textContent = "";
  }
  $("cancelEdit").addEventListener("click", stopEdit);
  $("chips").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-cat]"); if (!b) return;
    $("cat").value = b.getAttribute("data-cat"); $("amount").focus();
  });
  $("movTable").addEventListener("click", function (e) {
    if (e.target.closest("button.sugtag")) { openSug(); return; }
    var eb = e.target.closest("button.edit");
    if (eb) { startEdit(eb.getAttribute("data-id")); return; }
    var b = e.target.closest("button.del"); if (!b || !store) return;
    if (state.editing && state.editing.id === b.getAttribute("data-id")) stopEdit();
    store.remove(b.getAttribute("data-id")).catch(function () { $("msg").textContent = "No se pudo borrar. Inténtalo de nuevo."; });
  });
  $("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = $("msg"); msg.textContent = "";
    var amount = parseFloat($("amount").value.replace(/\s/g, "").replace(",", "."));
    var cat = $("cat").value.trim();
    var date = $("date").value;
    if (!(amount > 0)) { msg.textContent = "Escribe un importe mayor que 0."; return; }
    if (!cat) { msg.textContent = "Elige o escribe una categoría."; return; }
    if (!date) { msg.textContent = "Elige una fecha."; return; }
    if (!store) { msg.textContent = "Espera un segundo, todavía está cargando."; return; }
    var key = cat.toLowerCase();
    var existing = (cats ? cats[state.type] : []).concat(state.items.map(function (x) { return String(x.cat).trim(); }))
      .filter(function (c) { return c.toLowerCase() === key; })[0];
    if (!existing) existing = cat.charAt(0).toUpperCase() + cat.slice(1);
    var item = {
      id: state.editing ? state.editing.id : "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type: state.type, amount: Math.round(amount * 100) / 100, cat: existing,
      note: $("note").value.trim(), date: date, ts: state.editing ? (state.editing.ts || Date.now()) : Date.now()
    };
    if (state.editing && state.editing.imported) item.imported = true;
    if (state.editing && (state.editing.chk || ckey(state.editing.cat) !== ckey(existing))) item.chk = true;
    store.add(item).then(function () {
      state.month = date.slice(0, 7);
      if (state.editing) stopEdit();
      $("amount").value = ""; $("note").value = ""; $("amount").focus();
      render();
    }).catch(function () { msg.textContent = "No se pudo guardar. Inténtalo de nuevo."; });
  });

  /* ---------- gestor de categorías ---------- */
  var catTab = "gasto", catEdit = null, catDel = null, catOpen = null, catLimit = 30;
  function fallbackName(t) { return t === "gasto" ? "Otros" : "Otros ingresos"; }
  function catUsage(t, name) { var k = ckey(name); return state.items.filter(function (x) { return x.type === t && ckey(x.cat) === k; }).length; }
  function catFind(t, name) { var k = ckey(name); return cats[t].filter(function (c) { return ckey(c) === k; })[0]; }
  function catMsg(text, ok) { var m = $("catMsg"); m.textContent = text || ""; m.className = ok ? "msg ok" : "msg"; }
  function openCats() { syncCats(); catTab = state.type; catEdit = null; catDel = null; catOpen = null; catMsg(""); $("catSheet").hidden = false; renderCatMgr(); }
  function closeCats() { $("catSheet").hidden = true; catEdit = null; catDel = null; catOpen = null; renderCats(); try { $("catMenu").focus(); } catch (e) {} }
  var catQuery = "";
  function renderCatDetail() {
    var name = catFind(catTab, catOpen);
    $("catDetail").innerHTML = "<button type='button' class='ghost cdback' data-act='back'>‹ Volver a categorías</button>" +
      "<h3 class='cdtitle'>" + esc(name) + "</h3><p class='muted small' id='cdCount'></p>" +
      "<input type='text' id='cdFind' placeholder='Buscar por nota' aria-label='Buscar por nota' autocomplete='off'>" +
      "<ul class='cdlist' id='cdList'></ul><div id='cdMore'></div>";
    $("cdFind").value = catQuery; renderCdList();
  }
  function renderCdList() {
    var k = catOpen, q = nrm(catQuery);
    var all = state.items.filter(function (x) { return x.type === catTab && ckey(x.cat) === k; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var its = q ? all.filter(function (x) { return nrm(x.note).indexOf(q) >= 0; }) : all;
    $("cdCount").textContent = all.length + (all.length === 1 ? " movimiento" : " movimientos") + (q ? " · " + its.length + " coinciden" : "") + ". Si alguno no encaja aquí, cambia su categoría: la app aprende de lo que corriges.";
    $("cdList").innerHTML = its.length ? its.slice(0, catLimit).map(function (x) {
      var sg = sugById[x.id];
      return "<li class='cditem'><div class='cdtop'><span class='cdnote'>" + (x.note ? esc(x.note) : "<span class='muted'>Sin nota</span>") + "</span><span class='cdamt num'>" + mshort(Number(x.amount)) + " €</span></div>" +
        "<div class='cdmeta'><span class='muted'>" + fmtDate(x.date) + "</span>" + (sg ? "<button type='button' class='sugtag' data-act='sugmove' data-id='" + esc(x.id) + "'>Mejor en: " + esc(sg.to) + "</button>" : "") + "</div>" +
        "<label class='cdmove'><span class='muted small'>Categoría</span><select data-mv='" + esc(x.id) + "' aria-label='Categoría de este movimiento'>" + catOptions(catTab, x.cat) + "</select></label></li>";
    }).join("") : "<li class='muted'>No hay movimientos.</li>";
    $("cdMore").innerHTML = its.length > catLimit ? "<button type='button' class='ghost' data-act='more'>Ver más (" + (its.length - catLimit) + ")</button>" : "";
  }
  function renderCatMgr() {
    var inDetail = !!catOpen && !!catFind(catTab, catOpen);
    if (!inDetail) catOpen = null;
    $("catSeg").hidden = $("catAddForm").hidden = $("catList2").hidden = $("catHelp").hidden = inDetail; $("catDetail").hidden = !inDetail;
    if (inDetail) { renderCatDetail(); return; }
    $("catTabGasto").setAttribute("aria-pressed", catTab === "gasto");
    $("catTabIngreso").setAttribute("aria-pressed", catTab === "ingreso");
    $("catNew").placeholder = catTab === "gasto" ? "Nueva categoría de gasto" : "Nueva categoría de ingreso";
    var list = cats[catTab];
    if (!list.length) { $("catList2").innerHTML = '<li class="muted">No hay categorías. Añade la primera arriba.</li>'; return; }
    $("catList2").innerHTML = list.map(function (c, i) {
      var k = ckey(c), n = catUsage(catTab, c), ak = esc(k), pin = isPinned(catTab, c);
      if (catEdit === k) return "<li data-k='" + ak + "'><input type='text' class='cedit' maxlength='30' value='" + esc(c) + "' aria-label='Nuevo nombre'><button type='button' class='ib ok' data-act='save' aria-label='Guardar nombre'>✓</button><button type='button' class='ib' data-act='cancel' aria-label='Cancelar'>✕</button></li>";
      if (catDel === k) return "<li class='confirm' data-k='" + ak + "'><div class='cwarn'>«" + esc(c) + "» tiene " + n + (n === 1 ? " movimiento" : " movimientos") + ". Pasarán a «" + esc(fallbackName(catTab)) + "».</div><button type='button' class='ghost' data-act='cancel'>Cancelar</button><button type='button' class='primary' data-act='delok'>Borrar</button></li>";
      return "<li data-k='" + ak + "'>" +
        "<button type='button' class='ib star" + (pin ? " on" : "") + "' data-act='pin' aria-pressed='" + pin + "' aria-label='" + (pin ? "Quitar de las categorías a mano" : "Tener esta categoría a mano") + "'>" + (pin ? "★" : "☆") + "</button>" +
        "<div class='cinfo'><div class='cname'>" + esc(c) + "</div><div class='csub muted'>" + n + " mov.</div></div>" +
        "<button type='button' class='ib' data-act='up' aria-label='Subir'" + (i === 0 ? " disabled" : "") + ">▲</button>" +
        "<button type='button' class='ib' data-act='down' aria-label='Bajar'" + (i === list.length - 1 ? " disabled" : "") + ">▼</button>" +
        "<button type='button' class='ib' data-act='edit' aria-label='Cambiar nombre'>✎</button>" +
        "<button type='button' class='ib danger' data-act='del' aria-label='Borrar categoría'>✕</button>" +
        "<button type='button' class='ib dotsb' data-act='moves' aria-label='Ver los movimientos de " + esc(c) + "' title='Ver movimientos'>⋯</button></li>";
    }).join("");
  }
  function focusAct(k, acts) {
    var lis = $("catList2").querySelectorAll("li");
    for (var i = 0; i < lis.length; i++) {
      if (lis[i].getAttribute("data-k") !== k) continue;
      for (var j = 0; j < acts.length; j++) {
        var b = lis[i].querySelector("[data-act='" + acts[j] + "']");
        if (b && !b.disabled) { try { b.focus(); } catch (e) {} return; }
      }
    }
  }
  function togglePin(name) {
    var t = catTab, k = ckey(name), p = cats.pins[t], i = p.indexOf(k);
    if (i >= 0) p.splice(i, 1); else p.push(k);
    catSave(false); renderCatMgr(); renderCats(); focusAct(k, ["pin"]);
  }
  function moveCat(name, dir) {
    var t = catTab, i = cats[t].indexOf(name), j = i + dir;
    if (i < 0 || j < 0 || j >= cats[t].length) return;
    var tmp = cats[t][i]; cats[t][i] = cats[t][j]; cats[t][j] = tmp;
    catSave(false); renderCatMgr(); renderCats();
    focusAct(ckey(name), dir < 0 ? ["up", "down"] : ["down", "up"]);
  }
  function renameCat(oldName, raw) {
    var nn = String(raw || "").trim().replace(/\s+/g, " ");
    if (!nn) { catMsg("Escribe un nombre."); return; }
    var t = catTab, ok = ckey(oldName), canon = nn, merged = false;
    if (ckey(nn) !== ok) { var ex = catFind(t, nn); if (ex) { canon = ex; merged = true; } }
    var changed = state.items.filter(function (x) { return x.type === t && ckey(x.cat) === ok; }).map(function (x) { return Object.assign({}, x, { cat: canon }); });
    var idx = cats[t].findIndex(function (c) { return ckey(c) === ok; });
    var wasPinned = cats.pins[t].indexOf(ok) >= 0;
    if (merged) cats[t].splice(idx, 1); else cats[t][idx] = canon;
    cats.pins[t] = cats.pins[t].filter(function (k) { return k !== ok; });
    if (cats.colors && cats.colors[t] && cats.colors[t][ok]) { var oc = cats.colors[t][ok]; delete cats.colors[t][ok]; if (!cats.colors[t][ckey(canon)]) cats.colors[t][ckey(canon)] = oc; }
    if (wasPinned && cats.pins[t].indexOf(ckey(canon)) < 0) cats.pins[t].push(ckey(canon));
    catSave(false); catEdit = null; catOpen = null;
    if (changed.length) store.addMany(changed);
    catMsg(merged ? "Unidas en «" + canon + "»." : "Nombre cambiado.", true);
    renderCatMgr(); render();
  }
  function deleteCat(name, confirmed) {
    var t = catTab, k = ckey(name), n = catUsage(t, name), fb = fallbackName(t);
    if (k === ckey(fb) && n > 0) { catMsg("«" + fb + "» tiene movimientos y no se puede borrar. Puedes cambiarle el nombre."); return; }
    if (n > 0 && !confirmed) { catDel = k; renderCatMgr(); return; }
    var moved = [];
    if (n > 0) {
      var target = catFind(t, fb);
      if (!target) { target = fb; cats[t].push(fb); }
      moved = state.items.filter(function (x) { return x.type === t && ckey(x.cat) === k; }).map(function (x) { return Object.assign({}, x, { cat: target }); });
    }
    cats[t] = cats[t].filter(function (c) { return ckey(c) !== k; });
    cats.pins[t] = cats.pins[t].filter(function (x) { return x !== k; });
    if (cats.colors && cats.colors[t]) delete cats.colors[t][k];
    catSave(false); catDel = null; catOpen = null;
    if (moved.length) store.addMany(moved);
    catMsg("Categoría borrada" + (n ? ". " + n + (n === 1 ? " movimiento pasó" : " movimientos pasaron") + " a «" + fb + "»." : "."), true);
    renderCatMgr(); render();
  }
  $("catMenu").addEventListener("click", openCats);
  $("catClose").addEventListener("click", closeCats);
  $("catSheet").addEventListener("click", function (e) { if (e.target === $("catSheet")) closeCats(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("catSheet").hidden) closeCats(); });
  $("catTabGasto").addEventListener("click", function () { catTab = "gasto"; catEdit = null; catDel = null; catOpen = null; catMsg(""); renderCatMgr(); });
  $("catTabIngreso").addEventListener("click", function () { catTab = "ingreso"; catEdit = null; catDel = null; catOpen = null; catMsg(""); renderCatMgr(); });
  $("catAddForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = $("catNew").value.trim().replace(/\s+/g, " ");
    if (!v) { catMsg("Escribe un nombre."); return; }
    if (catFind(catTab, v)) { catMsg("Esa categoría ya existe."); return; }
    cats[catTab].push(v); catSave(false);
    $("catNew").value = ""; catMsg("«" + v + "» añadida.", true);
    renderCatMgr(); renderCats();
  });
  $("catList2").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]"); if (!b) return;
    var li = b.closest("li[data-k]"), k = li.getAttribute("data-k"), act = b.getAttribute("data-act"), name = catFind(catTab, k);
    if (!name) return;
    catMsg("");
    if (act === "moves") { catOpen = k; catLimit = 30; catQuery = ""; renderCatMgr(); try { $("catSheet").querySelector(".sheet-card").scrollTop = 0; } catch (e2) {} return; }
    if (act === "edit") { catEdit = k; catDel = null; renderCatMgr(); var inp = $("catList2").querySelector(".cedit"); if (inp) { inp.focus(); inp.select(); } }
    else if (act === "cancel") { catEdit = null; catDel = null; renderCatMgr(); }
    else if (act === "save") renameCat(name, li.querySelector(".cedit").value);
    else if (act === "pin") togglePin(name);
    else if (act === "up") moveCat(name, -1);
    else if (act === "down") moveCat(name, 1);
    else if (act === "del") deleteCat(name, false);
    else if (act === "delok") deleteCat(name, true);
  });
  $("catDetail").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]"); if (!b) return;
    var act = b.getAttribute("data-act");
    if (act === "back") { catOpen = null; catQuery = ""; catMsg(""); renderCatMgr(); try { $("catSheet").querySelector(".sheet-card").scrollTop = 0; } catch (e2) {} }
    else if (act === "more") { catLimit += 40; renderCdList(); }
    else if (act === "sugmove") {
      var sg = sugById[b.getAttribute("data-id")];
      if (sg) { catMsg("Movido a «" + sg.to + "».", true); moveItems(sg.items.filter(function (x) { return x.id === b.getAttribute("data-id"); }), catTab, sg.to); }
    }
  });
  $("catDetail").addEventListener("input", function (e) { if (e.target.id === "cdFind") { catQuery = e.target.value; catLimit = 30; renderCdList(); } });
  $("catDetail").addEventListener("change", function (e) {
    var s = e.target; if (s.tagName !== "SELECT" || !s.hasAttribute("data-mv") || !s.value) return;
    var id = s.getAttribute("data-mv"), it = state.items.filter(function (x) { return x.id === id; })[0];
    if (!it || ckey(it.cat) === ckey(s.value)) return;
    catMsg("Movido a «" + s.value + "».", true);
    moveItems([it], catTab, s.value);
  });
  $("catList2").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target.classList.contains("cedit")) { e.preventDefault(); var sv = e.target.parentNode.querySelector("[data-act='save']"); if (sv) sv.click(); }
  });

  /* ---------- copia de seguridad ---------- */
  function fmtStamp(ts) {
    var d = new Date(ts);
    return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function renderBackup() {
    var m = metaGet(), pend = pendingChanges(), t, warn = false;
    if (!state.items.length) t = "Todavía no hay datos que guardar. Si vienes de otro móvil, usa Restaurar copia.";
    else if (!m.backupAt) { t = "Aún no has hecho ninguna copia. Si borras la app, perderás tus datos."; warn = true; }
    else if (pend > 0) { t = "Última copia: " + fmtStamp(m.backupAt) + ". Has hecho " + pend + (pend === 1 ? " cambio" : " cambios") + " desde entonces."; warn = true; }
    else t = "Última copia: " + fmtStamp(m.backupAt) + ". Todo está al día.";
    var el = $("backupInfo"); el.textContent = t; el.classList.toggle("warn", warn);
  }
  function markBackup(ts) {
    var m = metaGet(); m.backupRev = m.rev || 0; m.backupAt = ts || Date.now(); m.backupCount = state.items.length; metaSet(m);
  }
  var pendingMode = null, awaitingShortcut = 0;
  function buildBackup(pretty) {
    return JSON.stringify({ app: "cuentas-del-mes", version: 1, exportedAt: new Date().toISOString(), items: state.items, categories: cats }, null, pretty ? 1 : 0);
  }
  function exportBackup(mode) {
    var msg = $("backupMsg"); msg.textContent = ""; msg.className = "msg";
    $("exportConfirm").hidden = true;
    if (!state.items.length) { msg.textContent = "No hay movimientos que guardar. Si estás en un móvil nuevo, usa Restaurar copia."; return; }
    var m = metaGet();
    if (m.backupCount && state.items.length < m.backupCount * 0.8) {
      $("exportConfirmText").textContent = "Ahora tienes " + state.items.length + " movimientos y la última copia tenía " + m.backupCount + ". Si exportas, el archivo nuevo sustituirá al anterior y esa diferencia se perderá. ¿Seguro?";
      pendingMode = mode === "shortcut" ? "shortcut" : "share";
      $("exportConfirm").hidden = false; return;
    }
    if (mode === "shortcut") runShortcut(); else doExport();
  }
  async function doExport() {
    var msg = $("backupMsg"); msg.textContent = ""; msg.className = "msg ok";
    var d0 = new Date(), name = "cuentas-" + todayStr() + "_" + pad(d0.getHours()) + "-" + pad(d0.getMinutes()) + ".json";
    var json = buildBackup(true);
    var done = false, file = null;
    try { file = new File([json], name, { type: "application/json" }); } catch (e) { file = null; }
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Copia de Cuentas del mes" });
        done = true;
      }
    } catch (e) { if (e && e.name === "AbortError") return; }
    if (!done) {
      var url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      var a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    markBackup();
    msg.textContent = "Copia lista: " + name + ". Guárdala en iCloud Drive.";
    renderBackup(); renderStatus();
  }
  var pendingRestore = null;
  function cleanItem(x) {
    if (!x || !x.id || (x.type !== "gasto" && x.type !== "ingreso")) return null;
    if (typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) return null;
    var amt = Number(x.amount); if (!(amt >= 0) || !x.cat) return null;
    var o = { id: String(x.id), type: x.type, amount: Math.round(amt * 100) / 100, cat: String(x.cat), note: x.note ? String(x.note) : "", date: x.date, ts: Number(x.ts) || Date.now() };
    if (x.imported) o.imported = true;
    if (x.chk) o.chk = true;
    return o;
  }
  $("exportBtn").addEventListener("click", exportBackup);
  $("exportGo").addEventListener("click", function () {
    $("exportConfirm").hidden = true;
    if (pendingMode === "shortcut") runShortcut(); else doExport();
  });
  async function runShortcut() {
    var msg = $("backupMsg"); msg.className = "msg"; msg.textContent = "";
    try { await navigator.clipboard.writeText(buildBackup(false)); }
    catch (e) { msg.textContent = "No se pudo copiar los datos. Usa Exportar copia."; return; }
    awaitingShortcut = Date.now();
    window.location.href = "shortcuts://run-shortcut?name=" + encodeURIComponent("Guardar cuentas") + "&input=clipboard";
  }
  $("shortcutBtn").addEventListener("click", function () { exportBackup("shortcut"); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || !awaitingShortcut) return;
    var recent = Date.now() - awaitingShortcut < 5 * 60 * 1000;
    awaitingShortcut = 0;
    if (recent) $("shortcutAsk").hidden = false;
  });
  $("shortcutYes").addEventListener("click", function () {
    $("shortcutAsk").hidden = true; markBackup();
    var msg = $("backupMsg"); msg.className = "msg ok"; msg.textContent = "Copia marcada como hecha.";
    renderBackup(); renderStatus();
  });
  $("shortcutNo").addEventListener("click", function () {
    $("shortcutAsk").hidden = true;
    var msg = $("backupMsg"); msg.className = "msg";
    msg.textContent = "No cuenta como copia. Revisa que el atajo se llame «Guardar cuentas» o usa Exportar copia.";
  });
  $("exportCancel").addEventListener("click", function () { $("exportConfirm").hidden = true; });
  $("restoreInput").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    var msg = $("backupMsg"); msg.className = "msg"; msg.textContent = "";
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        var list = (Array.isArray(data) ? data : data.items).map(cleanItem).filter(Boolean);
        if (!list.length) throw new Error("vacio");
        pendingRestore = { list: list, at: data.exportedAt ? Date.parse(data.exportedAt) : null, cats: (!Array.isArray(data) && data.categories) ? data.categories : null };
        var dates = list.map(function (x) { return x.date; }).sort();
        $("restoreText").textContent = "El archivo tiene " + list.length + " movimientos (de " + monthName(dates[0].slice(0, 7)) + " a " + monthName(dates[dates.length - 1].slice(0, 7)) + "). Combinar los añade a lo que ya tienes. Reemplazar todo borra lo actual y deja solo el archivo.";
        $("restoreChoice").hidden = false;
      } catch (err) {
        pendingRestore = null; $("restoreChoice").hidden = true;
        msg.textContent = "Ese archivo no es una copia válida de Cuentas del mes.";
      }
    };
    r.onerror = function () { msg.textContent = "No se pudo leer el archivo."; };
    r.readAsText(f);
    e.target.value = "";
  });
  async function doRestore(replace) {
    if (!pendingRestore || !store) return;
    var p = pendingRestore; pendingRestore = null; $("restoreChoice").hidden = true;
    syncCats();
    if (p.cats) {
      var inPins = (p.cats.pins && Array.isArray(p.cats.pins.gasto) && Array.isArray(p.cats.pins.ingreso)) ? p.cats.pins : null;
      var newPins = { gasto: [], ingreso: [] };
      ["gasto", "ingreso"].forEach(function (t) {
        var incoming = cleanList(p.cats[t]);
        cats[t] = replace ? incoming : cleanList(cats[t].concat(incoming));
        var ip = inPins ? inPins[t].map(ckey) : [];
        newPins[t] = replace ? ip : cats.pins[t].concat(ip).filter(function (k, i, arr) { return arr.indexOf(k) === i; });
      });
      cats.pins = (replace && !inPins) ? null : newPins;
      catSave(true);
    } else if (replace) { cats = null; try { localStorage.removeItem(CAT_KEY); } catch (e) {} }
    if (replace) await store.replaceAll(p.list); else await store.addMany(p.list);
    importDone = true;
    if (replace) markBackup(p.at);
    var latest = p.list.map(function (x) { return x.date; }).sort().pop();
    state.month = latest.slice(0, 7);
    var msg = $("backupMsg"); msg.className = "msg ok"; msg.textContent = "Copia restaurada: " + p.list.length + " movimientos.";
    render();
  }
  $("restoreMerge").addEventListener("click", function () { doRestore(false); });
  $("restoreReplace").addEventListener("click", function () { doRestore(true); });
  $("restoreCancel").addEventListener("click", function () { pendingRestore = null; $("restoreChoice").hidden = true; });

  /* ---------- gráficas ---------- */
  var cv = { type: "gasto", scope: "todo", sel: null, open: null, allHabs: false };
  var view = "resumen";
  var SLOTS = 7;
  var STOP = {};
  ("de la el los las un una unos unas y e o u a en con sin por para del al que se su sus mi mis tu lo le les es no si ya mas como pero este esta estos estas eso ese esa the and").split(" ").forEach(function (w) { STOP[w] = 1; });

  function nrm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zñ\s]/g, " ").replace(/\s+/g, " ").trim(); }
  function tokens(s) {
    var seen = {}, out = [];
    nrm(s).split(" ").forEach(function (w) { if (w.length >= 3 && !STOP[w] && !seen[w]) { seen[w] = 1; out.push(w); } });
    return out;
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function m3(key) { return cap(MESES[+key.split("-")[1] - 1].slice(0, 3)); }
  function axisNum(n) { return n >= 1000 ? (n / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + "k" : String(Math.round(n)); }
  function pctLabel(p) { return p > 0 && p < 1 ? "<1%" : Math.round(p) + "%"; }

  /* colores según lo que pesa cada categoría en la vista: las que tienen un % relevante (>=3 %, hasta 7) llevan color, el resto va en gris.
     Cada una intenta conservar el color que ya tenía. */
  function ensureColors(t, rows, total) {
    if (!cats || !rows.length || !(total > 0)) return {};
    if (!cats.colors || typeof cats.colors !== "object") cats.colors = {};
    var map = cats.colors[t];
    if (!map || typeof map !== "object") map = cats.colors[t] = {};
    var changed = false, valid = {};
    cats[t].forEach(function (c) { valid[ckey(c)] = 1; });
    Object.keys(map).forEach(function (k) { if (!valid[k] || !(map[k] >= 1 && map[k] <= SLOTS)) { delete map[k]; changed = true; } });
    var top = rows.filter(function (r) { return r.total / total >= 0.03; })
      .sort(function (a, b) { return b.total - a.total; }).slice(0, SLOTS);
    var res = {}, used = {};
    top.forEach(function (r) { var s = map[r.k]; if (s && !used[s]) { res[r.k] = s; used[s] = 1; } });
    top.forEach(function (r) {
      if (res[r.k]) return;
      for (var s = 1; s <= SLOTS; s++) if (!used[s]) { res[r.k] = s; used[s] = 1; break; }
    });
    Object.keys(res).forEach(function (k) { if (map[k] !== res[k]) { map[k] = res[k]; changed = true; } });
    if (changed) catSave(true);
    return res;
  }
  function colorOf(map, k) { return map[k] ? "var(--c" + map[k] + ")" : "var(--n1)"; }

  function polar(cx, cy, r, a) { var t = (a - 90) * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; }
  function donutPath(cx, cy, R, r, a0, a1) {
    var p0 = polar(cx, cy, R, a0), p1 = polar(cx, cy, R, a1), q1 = polar(cx, cy, r, a1), q0 = polar(cx, cy, r, a0);
    var big = a1 - a0 > 180 ? 1 : 0;
    function f(p) { return p[0].toFixed(2) + " " + p[1].toFixed(2); }
    return "M" + f(p0) + "A" + R + " " + R + " 0 " + big + " 1 " + f(p1) + "L" + f(q1) + "A" + r + " " + r + " 0 " + big + " 0 " + f(q0) + "Z";
  }
  function barPath(x, y, w, h, r) {
    if (h <= 0) return "";
    r = Math.min(r, w / 2, h);
    return "M" + x + " " + (y + h) + "V" + (y + r) + "Q" + x + " " + y + " " + (x + r) + " " + y + "H" + (x + w - r) + "Q" + (x + w) + " " + y + " " + (x + w) + " " + (y + r) + "V" + (y + h) + "Z";
  }
  function niceMax(v) {
    if (v <= 0) return 10;
    var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }
  function monthsRange(n) {
    if (!state.items.length) return [];
    var last = state.items.map(function (x) { return x.date.slice(0, 7); }).sort().pop();
    if (state.month > last) last = state.month;
    var out = []; for (var i = n - 1; i >= 0; i--) out.push(shiftMonth(last, -i));
    var first = state.items.map(function (x) { return x.date.slice(0, 7); }).sort()[0];
    while (out.length > 1 && out[0] < first && out[0] < shiftMonth(first, 0)) out.shift();
    return out;
  }
  function monthTotals(months, type, catKey) {
    var m = {}; months.forEach(function (k) { m[k] = 0; });
    state.items.forEach(function (x) {
      if (type && x.type !== type) return;
      if (catKey && ckey(x.cat) !== catKey) return;
      var k = x.date.slice(0, 7); if (k in m) m[k] += Number(x.amount) || 0;
    });
    return m;
  }

  /* columnas de un solo color, para una categoría: gasto mes a mes */
  function miniBars(months, vals, color, label) {
    var W = 300, H = 120, L = 30, T = 14, B = 20, pw = W - L - 4, ph = H - T - B;
    var max = niceMax(Math.max.apply(null, months.map(function (k) { return vals[k]; }).concat([0])));
    var slot = pw / months.length, bw = Math.min(24, slot - 6), s = "";
    [0, 0.5, 1].forEach(function (f) {
      var y = T + ph - ph * f;
      s += '<line class="' + (f === 0 ? "axis" : "grid") + '" x1="' + L + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '"/>' +
        '<text class="ax" x="' + (L - 4) + '" y="' + (y + 3.5) + '" text-anchor="end">' + axisNum(max * f) + "</text>";
    });
    var peak = months.reduce(function (a, k) { return vals[k] > vals[a] ? k : a; }, months[0]);
    months.forEach(function (k, i) {
      var x = L + slot * i + (slot - bw) / 2, h = vals[k] / max * ph, sel = k === state.month;
      if (sel) s += '<rect class="hl" x="' + (L + slot * i) + '" y="' + T + '" width="' + slot + '" height="' + ph + '"/>';
      s += '<path d="' + barPath(x, T + ph - h, bw, h, 4) + '" fill="' + color + '"/>';
      if (k === peak && vals[k] > 0) s += '<text class="vl" x="' + (x + bw / 2) + '" y="' + (T + ph - h - 4) + '" text-anchor="middle">' + axisNum(vals[k]) + "</text>";
      s += '<text class="ax' + (sel ? " sel" : "") + '" x="' + (x + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + m3(k) + "</text>";
      s += '<rect class="hit" x="' + (L + slot * i) + '" y="0" width="' + slot + '" height="' + H + '" data-m="' + k + '" tabindex="0" role="button" aria-label="' + esc(label + ", " + monthName(k) + ": " + money(vals[k])) + '"/>';
    });
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="' + esc(label) + '">' + s + "</svg>";
  }

  /* hábitos: agrupa las notas parecidas y suma lo que sueles gastar en cada cosa */
  function habits(items) {
    var groups = {};
    items.forEach(function (x) {
      var key = tokens(x.note).join(" ");
      var g = groups[key] || (groups[key] = { key: key, total: 0, n: 0, last: "", names: {}, items: [] });
      var amt = Number(x.amount) || 0;
      g.total += amt; g.n++; g.items.push(x);
      if (x.date > g.last) g.last = x.date;
      var nm = String(x.note || "").trim();
      if (nm) g.names[nm] = (g.names[nm] || 0) + 1;
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k], nms = Object.keys(g.names).sort(function (a, b) { return g.names[b] - g.names[a] || a.length - b.length; });
      g.name = k ? nms[0] : "Sin nota"; g.more = k ? nms.slice(1, 3) : [];
      g.avg = g.total / g.n; return g;
    }).sort(function (a, b) { return (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.total - a.total; });
  }
  var lastHabs = {};
  function catOptions(t, cur) {
    return cats[t].map(function (c) { return '<option value="' + esc(c) + '"' + (ckey(c) === ckey(cur) ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("");
  }
  function moveItems(list, t, to) {
    var canon = catFind(t, to); if (!canon || !list.length) return;
    store.addMany(list.map(function (x) { return Object.assign({}, x, { cat: canon, chk: true }); }));
  }

  function renderCharts() {
    if (view !== "graficas") return;
    syncCats();
    var t = cv.type, isG = t === "gasto";
    $("chGasto").setAttribute("aria-pressed", isG); $("chIngreso").setAttribute("aria-pressed", !isG);
    $("chMes").setAttribute("aria-pressed", cv.scope === "mes"); $("chTodo").setAttribute("aria-pressed", cv.scope === "todo");
    $("pieTitle").textContent = (isG ? "Gastos" : "Ingresos") + " por categoría";
    $("pieScope").textContent = cv.scope === "mes" ? monthName(state.month) : "Todo el historial";

    var all = state.items.filter(function (x) { return x.type === t; });
    var scoped = cv.scope === "mes" ? all.filter(function (x) { return x.date.slice(0, 7) === state.month; }) : all;
    var rows = groupByCat(scoped).filter(function (r) { return r.total > 0; });
    var total = rows.reduce(function (a, r) { return a + r.total; }, 0);
    rows.forEach(function (r) { r.k = ckey(r.name); });
    var cmap = ensureColors(t, rows, total);

    if (!rows.length) {
      $("pie").innerHTML = '<div class="empty">' + (cv.scope === "mes" ? "Sin " + (isG ? "gastos" : "ingresos") + " en " + esc(monthName(state.month)) + "." : "Aún no hay datos.") + "</div>";
      $("rank").innerHTML = ""; $("detail").innerHTML = ""; $("detailPanel").hidden = true;
    } else {
      $("detailPanel").hidden = false;
      if (!cv.sel || !rows.some(function (r) { return r.k === cv.sel; })) cv.sel = rows[0].k;
      var sel = rows.filter(function (r) { return r.k === cv.sel; })[0];
      /* tarta: categorías con color + «Otras» en gris */
      var slices = rows.filter(function (r) { return cmap[r.k]; });
      var restTotal = rows.reduce(function (a, r) { return a + (cmap[r.k] ? 0 : r.total); }, 0);
      var parts = slices.map(function (r) { return { k: r.k, name: r.name, total: r.total, color: colorOf(cmap, r.k) }; });
      if (restTotal > 0) parts.push({ k: "", name: "Otras", total: restTotal, color: "var(--n1)" });
      var s = "", a = 0, gap = parts.length > 1 ? 1.4 : 0;
      parts.forEach(function (p) {
        var span = p.total / total * 360, a0 = a + gap / 2, a1 = a + span - gap / 2, isSel = p.k === cv.sel;
        var R = isSel ? 98 : 92;
        var lbl = esc(p.name + ": " + money(p.total) + ", " + pctLabel(p.total / total * 100));
        var attrs = p.k ? ' class="slice" data-k="' + esc(p.k) + '" tabindex="0" role="button"' : ' class="slice"';
        if (span >= 359.9) s += '<circle ' + attrs + ' cx="100" cy="100" r="' + ((R + 58) / 2) + '" fill="none" stroke="' + p.color + '" stroke-width="' + (R - 58) + '" aria-label="' + lbl + '"/>';
        else s += '<path' + attrs + ' d="' + donutPath(100, 100, R, 58, a0, Math.max(a1, a0 + 0.3)) + '" fill="' + p.color + '" aria-label="' + lbl + '"/>';
        a += span;
      });
      $("pie").innerHTML = '<div class="pie"><svg class="pie-svg" viewBox="0 0 200 200" role="group" aria-label="Reparto por categoría">' + s + "</svg>" +
        '<div class="pie-center"><span class="pc-name">' + esc(sel.name) + '</span><span class="pc-amt">' + mshort(sel.total) + ' €</span><span class="pc-pct muted">' + pctLabel(sel.total / total * 100) + " del total</span></div></div>";

      var sugN = {};
      sugList.forEach(function (g) { if (g.type === t) { var a1 = ckey(g.from), a2 = ckey(g.to); sugN[a1] = (sugN[a1] || 0) + g.items.length; sugN[a2] = (sugN[a2] || 0) + g.items.length; } });
      $("rank").innerHTML = rows.map(function (r) {
        var p = r.total / total * 100;
        return '<li><button type="button" class="rrow' + (r.k === cv.sel ? " sel" : "") + '" data-k="' + esc(r.k) + '" aria-pressed="' + (r.k === cv.sel) + '">' +
          '<i class="sw" style="background:' + colorOf(cmap, r.k) + '"></i><span class="rname"><span class="mname">' + esc(r.name) + '</span><span class="msub muted">' + r.n + (r.n === 1 ? " mov." : " movs.") + (sugN[r.k] ? ' · <span class="sugnote">' + sugN[r.k] + " por revisar</span>" : "") + '</span></span>' +
          '<span class="ramt num">' + mshort(r.total) + ' €</span><span class="rpct num muted">' + pctLabel(p) + "</span></button></li>";
      }).join("");

      /* detalle de la categoría elegida */
      var catAll = all.filter(function (x) { return ckey(x.cat) === cv.sel; });
      var catScope = scoped.filter(function (x) { return ckey(x.cat) === cv.sel; });
      var months = monthsRange(12), vals = monthTotals(months, t, cv.sel);
      var hbAll = habits(cv.scope === "mes" ? catScope : catAll), hb = cv.allHabs ? hbAll : hbAll.slice(0, 8);
      var swc = colorOf(cmap, cv.sel);
      var mine = [];
      sugList.forEach(function (g, gi) { if (g.type === t && (ckey(g.from) === cv.sel || ckey(g.to) === cv.sel)) mine.push(sugCardHtml(g, gi)); });
      var sugHtml = mine.length ? '<div class="sugblock"><h3 class="sub">Sugerencias para «' + esc(sel.name) + '»</h3><p class="muted small">Según lo que tienes guardado en las demás categorías, estos movimientos encajarían mejor en otro sitio.</p><ul class="suglist">' + mine.join("") + "</ul></div>" : "";
      var html = '<div class="dhead"><i class="sw" style="background:' + swc + '"></i><h2>' + esc(sel.name) + "</h2></div>" +
        '<div class="stats"><div class="stat"><span class="eyebrow">Total</span><span class="sv num">' + mshort(sel.total) + ' €</span></div>' +
        '<div class="stat"><span class="eyebrow">Movs.</span><span class="sv num">' + catScope.length + '</span></div>' +
        '<div class="stat"><span class="eyebrow">Media</span><span class="sv num">' + mshort(sel.total / Math.max(catScope.length, 1)) + ' €</span></div></div>' +
        sugHtml +
        '<h3 class="sub">' + (isG ? "Gasto" : "Ingreso") + " mes a mes</h3>" + miniBars(months, vals, swc, sel.name) +
        '<p class="muted small dcap">Toca un mes para verlo.</p>' +
        '<h3 class="sub">' + (cv.scope === "mes" ? (isG ? "Lo gastado aquí en " : "Lo recibido aquí en ") + esc(monthName(state.month)) : (isG ? "Lo que sueles gastar aquí" : "Lo que sueles recibir aquí")) + "</h3>" +
        '<ul class="habs">' + hb.map(function (g) {
          var open = cv.open === g.key;
          lastHabs[g.key] = g;
          var head = "<button type='button' class='hrow' data-hk='" + esc(g.key) + "' aria-expanded='" + open + "'><span class='hname'>" + esc(g.name) + "</span><span class='hsum'>" + mshort(g.total) + " €</span>" +
            "<span class='hsub'>" + (g.more.length ? "también: " + esc(g.more.join(", ")) : "&nbsp;") + "</span>" +
            "<span class='hmeta'>" + g.n + (g.n === 1 ? " vez" : " veces") + " · media " + mshort(g.avg) + " € " + (open ? "▴" : "▾") + "</span></button>";
          var panel = "";
          if (open) {
            var its = g.items.slice().sort(function (p, q) { return p.date < q.date ? 1 : -1; });
            panel = "<div class='hpanel'><label class='mvall'>Mover todo a otra categoría<select data-all='" + esc(g.key) + "'><option value=''>Elegir categoría…</option>" + catOptions(t, "") + "</select></label>" +
              "<ul class='mvs'>" + its.map(function (x) {
                return "<li><span class='mvd'>" + fmtDate(x.date) + (x.note ? " · " + esc(x.note) : "") + "</span><span class='num mva'>" + mshort(Number(x.amount)) + " €</span>" +
                  "<select data-id='" + esc(x.id) + "' aria-label='Categoría de este movimiento'>" + catOptions(t, x.cat) + "</select></li>";
              }).join("") + "</ul></div>";
          }
          return "<li class='hab'>" + head + panel + "</li>";
        }).join("") + "</ul>" +
        (hbAll.length > 8 ? '<button type="button" class="ghost hmore" data-more="1">' + (cv.allHabs ? "Ver menos" : "Ver todos (" + hbAll.length + ")") + "</button>" : "");
      $("detail").innerHTML = html;
    }

    /* barras ingresos vs gastos por mes */
    var ms = monthsRange(12);
    if (!ms.length) { $("bars").innerHTML = '<div class="empty">Aún no hay datos.</div>'; $("barsInfo").innerHTML = ""; $("barsTable").innerHTML = ""; return; }
    var inc = monthTotals(ms, "ingreso"), exp = monthTotals(ms, "gasto");
    var W = 300, H = 190, L = 32, T = 14, B = 20, pw = W - L - 4, ph = H - T - B;
    var max = niceMax(Math.max.apply(null, ms.map(function (k) { return Math.max(inc[k], exp[k]); })));
    var slot = pw / ms.length, bw = Math.min(10, (slot - 5) / 2), g = "";
    [0, 0.5, 1].forEach(function (f) {
      var y = T + ph - ph * f;
      g += '<line class="' + (f === 0 ? "axis" : "grid") + '" x1="' + L + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '"/><text class="ax" x="' + (L - 4) + '" y="' + (y + 3.5) + '" text-anchor="end">' + axisNum(max * f) + "</text>";
    });
    ms.forEach(function (k, i) {
      var cx = L + slot * i + slot / 2, sel = k === state.month;
      if (sel) g += '<rect class="hl" x="' + (L + slot * i) + '" y="' + T + '" width="' + slot + '" height="' + ph + '"/>';
      var hi = inc[k] / max * ph, he = exp[k] / max * ph;
      g += '<path class="b-pos" d="' + barPath(cx - bw - 1, T + ph - hi, bw, hi, 3) + '"/><path class="b-neg" d="' + barPath(cx + 1, T + ph - he, bw, he, 3) + '"/>';
      g += '<text class="ax' + (sel ? " sel" : "") + '" x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle">' + m3(k) + "</text>";
      g += '<rect class="hit" x="' + (L + slot * i) + '" y="0" width="' + slot + '" height="' + H + '" data-m="' + k + '" tabindex="0" role="button" aria-label="' + esc(monthName(k) + ": ingresos " + money(inc[k]) + ", gastos " + money(exp[k])) + '"/>';
    });
    $("bars").innerHTML = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Ingresos y gastos por mes">' + g + "</svg>";
    var si = state.month in inc ? inc[state.month] : sum(state.items.filter(function (x) { return x.type === "ingreso" && x.date.slice(0, 7) === state.month; }));
    var se = state.month in exp ? exp[state.month] : sum(state.items.filter(function (x) { return x.type === "gasto" && x.date.slice(0, 7) === state.month; }));
    $("barsInfo").innerHTML = '<div class="binfo"><b>' + esc(cap(monthName(state.month))) + "</b><br>Ingresos <b class='num'>" + money(si) + "</b> · Gastos <b class='num'>" + money(se) + "</b> · Balance <b class='num'>" + (si - se > 0 ? "+" : "") + money(si - se) + "</b></div>";
    $("barsTable").innerHTML = "<table><thead><tr><th>Mes</th><th class='r'>Ingresos €</th><th class='r'>Gastos €</th><th class='r'>Balance €</th></tr></thead><tbody>" +
      ms.map(function (k) { var d = inc[k] - exp[k]; return "<tr><td style='white-space:nowrap'>" + m3(k) + " ’" + k.slice(2, 4) + "</td><td class='r num amt-pos'>" + mshort(inc[k]) + "</td><td class='r num amt-neg'>" + mshort(exp[k]) + "</td><td class='r num " + (d < 0 ? "amt-neg" : "amt-pos") + "'>" + mshort(d) + "</td></tr>"; }).join("") + "</tbody></table>";
  }

  function setView(v) {
    view = v;
    $("viewResumen").hidden = v !== "resumen"; $("viewGraficas").hidden = v !== "graficas";
    $("tabResumen").setAttribute("aria-selected", v === "resumen"); $("tabGraficas").setAttribute("aria-selected", v === "graficas");
    if (v === "graficas") renderCharts();
    window.scrollTo(0, 0);
  }
  $("tabResumen").addEventListener("click", function () { setView("resumen"); });
  $("tabGraficas").addEventListener("click", function () { setView("graficas"); });
  $("chGasto").addEventListener("click", function () { cv.type = "gasto"; cv.sel = null; renderCharts(); });
  $("chIngreso").addEventListener("click", function () { cv.type = "ingreso"; cv.sel = null; renderCharts(); });
  $("chMes").addEventListener("click", function () { cv.scope = "mes"; renderCharts(); });
  $("chTodo").addEventListener("click", function () { cv.scope = "todo"; renderCharts(); });
  function pickCat(e) { var el = e.target.closest("[data-k]"); if (!el || !el.getAttribute("data-k")) return; cv.sel = el.getAttribute("data-k"); renderCharts(); }
  $("pie").addEventListener("click", pickCat);
  $("pie").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickCat(e); } });
  $("rank").addEventListener("click", pickCat);
  function pickMonth(e, scope) {
    var el = e.target.closest("[data-m]"); if (!el) return;
    state.month = el.getAttribute("data-m"); if (scope) cv.scope = "mes";
    render();
  }
  $("bars").addEventListener("click", function (e) { pickMonth(e, true); });
  $("detail").addEventListener("click", function (e) {
    var sb = e.target.closest("button[data-act]");
    if (sb && sb.closest(".sug")) { sugAction(sb); return; }
    if (e.target.closest("[data-more]")) { cv.allHabs = !cv.allHabs; renderCharts(); return; }
    var hr = e.target.closest(".hrow");
    if (hr) { var k = hr.getAttribute("data-hk"); cv.open = cv.open === k ? null : k; renderCharts(); return; }
    pickMonth(e, false);
  });
  $("detail").addEventListener("change", function (e) {
    var s = e.target; if (s.tagName !== "SELECT" || !s.value) return;
    if (s.hasAttribute("data-sugsel")) { sugSelect(s); return; }
    var t = cv.type;
    if (s.hasAttribute("data-id")) {
      var it = state.items.filter(function (x) { return x.id === s.getAttribute("data-id"); })[0];
      if (it) moveItems([it], t, s.value);
    } else if (s.hasAttribute("data-all")) {
      var g = lastHabs[s.getAttribute("data-all")];
      if (g) { cv.open = null; moveItems(g.items, t, s.value); }
    }
  });
  ["bars", "detail"].forEach(function (id) {
    $(id).addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickMonth(e, id === "bars"); } });
  });

  /* ---------- sugerencias de categoría (aprende de tus propios movimientos, sin internet) ---------- */
  var SUG_KEY = "cuentas-sug-ignoradas-v1";
  var sugList = [], sugById = {};
  function sugIgnored() { try { return JSON.parse(localStorage.getItem(SUG_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function sugIgnore(k) { var m = sugIgnored(); m[k] = 1; try { localStorage.setItem(SUG_KEY, JSON.stringify(m)); } catch (e) {} }

  function computeSuggestions() {
    var out = {}, ign = sugIgnored();
    ["gasto", "ingreso"].forEach(function (t) {
      var its = state.items.filter(function (x) { return x.type === t; });
      var cnt = {}, raw = {}; /* palabra -> categoría -> peso (x3 si lo confirmaste tú) / veces */
      its.forEach(function (x) {
        var c = ckey(x.cat), wgt = x.chk ? 3 : 1; x._tk = tokens(x.note);
        x._tk.forEach(function (w) {
          var m = cnt[w] || (cnt[w] = {}); m[c] = (m[c] || 0) + wgt;
          var r = raw[w] || (raw[w] = {}); r[c] = (r[c] || 0) + 1;
        });
      });
      its.forEach(function (x) {
        if (!x._tk.length || x.chk) return;
        var own = ckey(x.cat), votes = {}, why = {};
        x._tk.forEach(function (w) {
          var m = cnt[w], r = raw[w], n = 0, rn = -1, mine = {};
          Object.keys(m).forEach(function (c) { mine[c] = m[c] - (c === own ? 1 : 0); n += mine[c]; rn += r[c]; });
          if (n < 2) return;
          var wt = Math.log(1 + n);
          Object.keys(mine).forEach(function (c) {
            if (!mine[c]) return;
            var v = mine[c] / n * wt; votes[c] = (votes[c] || 0) + v;
            var wl = why[c] || (why[c] = []); wl.push({ w: w, k: r[c] - (c === own ? 1 : 0), n: rn, v: v });
          });
        });
        var tot = 0, best = "", bv = 0;
        Object.keys(votes).forEach(function (c) { tot += votes[c]; if (votes[c] > bv) { bv = votes[c]; best = c; } });
        if (!best || best === own) return;
        var conf = bv / tot, ownV = votes[own] || 0;
        if (conf < 0.75 || bv - ownV < 1) return;
        var key = t + "|" + own + "|" + best + "|" + x._tk.join(" ");
        if (ign[key]) return;
        var g = out[key] || (out[key] = { key: key, type: t, from: String(x.cat).trim(), to: best, items: [], total: 0, conf: 0, why: why[best], names: {} });
        g.items.push(x); g.total += Number(x.amount) || 0; g.conf = Math.max(g.conf, conf); g.ev = Math.max(g.ev || 0, bv);
        var nm = String(x.note || "").trim(); g.names[nm] = (g.names[nm] || 0) + 1;
      });
    });
    sugList = Object.keys(out).map(function (k) {
      var g = out[k]; g.to = catFind(g.type, g.to) || g.to;
      g.name = Object.keys(g.names).sort(function (a, b) { return g.names[b] - g.names[a]; })[0];
      g.why = g.why.sort(function (a, b) { return b.v - a.v; }).slice(0, 2);
      return g;
    }).sort(function (a, b) { return b.conf * b.items.length - a.conf * a.items.length; });
    sugById = {};
    sugList.forEach(function (g) { g.items.forEach(function (x) { sugById[x.id] = g; }); });
    state.items.forEach(function (x) { delete x._tk; });
  }

  function renderSugBadge() {
    var b = $("sugBadge"); b.textContent = sugList.length > 99 ? "99+" : String(sugList.length); b.hidden = !sugList.length;
    $("sugBtn").setAttribute("aria-label", "Menú" + (sugList.length ? ", " + sugList.length + " sugerencias pendientes" : ""));
    $("menuSug").textContent = "Sugerencias" + (sugList.length ? " (" + sugList.length + ")" : "");
  }
  function sugCardHtml(g, i) {
    var why = g.why.map(function (w) { return "«" + esc(w.w) + "» va en " + esc(g.to) + " " + w.k + " de " + w.n + " veces"; }).join("; ");
    return '<li class="sug"><div class="sugtop"><b class="sugname">' + esc(g.name) + '</b><span class="num">' + mshort(g.total) + ' €</span></div>' +
      '<div class="msub muted">' + (g.type === "gasto" ? "Gasto" : "Ingreso") + " · " + g.items.length + (g.items.length === 1 ? " movimiento" : " movimientos") + '</div>' +
      '<div class="sugmove"><span class="pill">' + esc(g.from) + '</span><span aria-hidden="true">→</span><span class="pill ok">' + esc(g.to) + '</span><span class="muted small">' + (g.conf >= 0.9 && g.ev >= 3 ? "Muy probable" : "Probable") + '</span></div>' +
      '<div class="muted small">' + why + '.</div>' +
      '<label class="sugother"><span class="muted small">O elige tú la categoría</span><select data-sugsel="' + i + '"><option value="">Elegir categoría…</option>' +
        cats[g.type].filter(function (c) { return ckey(c) !== ckey(g.from); }).map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") + "</select></label>" +
      '<div class="actions"><button type="button" class="ghost" data-act="no" data-i="' + i + '">Dejar así</button><button type="button" class="primary" data-act="yes" data-i="' + i + '">Mover a ' + esc(g.to) + "</button></div></li>";
  }
  function renderSug() {
    var withNote = state.items.filter(function (x) { return String(x.note || "").trim(); }).length;
    $("sugSummary").textContent = sugList.length
      ? "He revisado " + withNote + " movimientos con nota. " + sugList.length + (sugList.length === 1 ? " parece estar" : " parecen estar") + " en otra categoría."
      : (withNote ? "He revisado " + withNote + " movimientos con nota y todo parece estar en su sitio. Cuantos más añadas, mejor aprendo." : "Aún no hay movimientos con nota que revisar. Aprendo de las notas que escribes.");
    $("sugAll").hidden = sugList.length < 2;
    $("sugList").innerHTML = sugList.map(sugCardHtml).join("");
  }
  function applySug(list) {
    var changed = [];
    list.forEach(function (g) { g.items.forEach(function (x) { var o = {}; Object.keys(x).forEach(function (k) { if (k.charAt(0) !== "_") o[k] = x[k]; }); o.cat = g.to; o.chk = true; changed.push(o); }); });
    if (changed.length) store.addMany(changed);
  }
  function openSug() { $("sugSheet").hidden = false; $("sugMsg").textContent = ""; renderSug(); }
  function closeSug() { $("sugSheet").hidden = true; try { $("sugBtn").focus(); } catch (e) {} }
  function openMenu() { renderYears(); $("menuSheet").hidden = false; }
  function closeMenu() { $("menuSheet").hidden = true; try { $("sugBtn").focus(); } catch (e) {} }
  function renderYears() {
    var cur = histYear();
    $("yearList").innerHTML = histYears().map(function (y) {
      return '<button type="button" class="' + (y === cur ? "primary" : "ghost") + '" data-year="' + y + '" aria-pressed="' + (y === cur) + '">' + y + "</button>";
    }).join("");
  }
  $("sugBtn").addEventListener("click", openMenu);
  $("menuClose").addEventListener("click", closeMenu);
  $("menuSheet").addEventListener("click", function (e) { if (e.target === $("menuSheet")) closeMenu(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("menuSheet").hidden) closeMenu(); });
  $("menuSug").addEventListener("click", function () { $("menuSheet").hidden = true; openSug(); });
  $("yearList").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-year]"); if (!b) return;
    try { localStorage.setItem(YEAR_KEY, b.getAttribute("data-year")); } catch (e2) {}
    yearPick = b.getAttribute("data-year");
    closeMenu(); setView("resumen"); render();
    $("histTitle").scrollIntoView({ block: "start" });
  });
  $("sugClose").addEventListener("click", closeSug);
  $("sugSheet").addEventListener("click", function (e) { if (e.target === $("sugSheet")) closeSug(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("sugSheet").hidden) closeSug(); });
  function sugAction(b) {
    var g = sugList[+b.getAttribute("data-i")]; if (!g) return;
    if (b.getAttribute("data-act") === "no") {
      sugIgnore(g.key);
      store.addMany(g.items.map(function (x) { var o = {}; Object.keys(x).forEach(function (k) { if (k.charAt(0) !== "_") o[k] = x[k]; }); o.chk = true; return o; }));
      return;
    }
    $("sugMsg").textContent = "Movido a «" + g.to + "».";
    applySug([g]);
  }
  $("sugList").addEventListener("click", function (e) { var b = e.target.closest("button[data-act]"); if (b) sugAction(b); });
  function sugSelect(s) {
    var g = sugList[+s.getAttribute("data-sugsel")]; if (!g || !s.value) return;
    $("sugMsg").textContent = "Movido a «" + s.value + "».";
    moveItems(g.items, g.type, s.value);
  }
  $("sugList").addEventListener("change", function (e) { if (e.target.tagName === "SELECT" && e.target.hasAttribute("data-sugsel")) sugSelect(e.target); });
  $("sugAll").addEventListener("click", function () {
    if ($("sugAllAsk").hidden) { $("sugAllAsk").hidden = false; $("sugAllText").textContent = "Se moverán " + sugList.reduce(function (a, g) { return a + g.items.length; }, 0) + " movimientos a la categoría sugerida. ¿Seguro?"; return; }
  });
  $("sugAllNo").addEventListener("click", function () { $("sugAllAsk").hidden = true; });
  $("sugAllYes").addEventListener("click", function () {
    var n = sugList.reduce(function (a, g) { return a + g.items.length; }, 0);
    $("sugAllAsk").hidden = true; $("sugMsg").textContent = n + " movimientos movidos.";
    applySug(sugList.slice());
  });

  $("date").value = todayStr();
  setType("gasto");
  init();
})();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
}

