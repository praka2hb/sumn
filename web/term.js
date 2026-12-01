/* Site script: Greek-letter ASCII coins (with in-place swaps), the hero oracle,
   the scroll-lit life of a call, idea chips, a quiet starfield and the status-bar spinner.
   Everything settles to a static state when reduced motion is requested. */
(function () {
  "use strict";
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasIO = "IntersectionObserver" in window;

  /* ---------- idea chips fill the mission ---------- */
  var field = document.getElementById("hero-sentence");
  document.querySelectorAll("[data-fill]").forEach(function (chip) {
    chip.addEventListener("click", function () {
      if (!field) return;
      field.value = chip.dataset.fill;
      field.focus();
    });
  });

  /* ---------- Greek-letter ASCII coins ---------- */
  // Light to dense. Each glyph carries more ink than the one before it.
  var RAMP = " ·.:;ιτνυοσαεκδθφψΘΦΩ".split("");
  var NOISE = "αβγδεζηθικλμνξοπρστυφχψωΣΩΦΨΔΛΞΠ".split("");
  var images = {};
  function loadImage(src) {
    if (!images[src]) images[src] = new Promise(function (ok, fail) {
      var img = new Image();
      img.onload = function () { ok(img); };
      img.onerror = fail;
      img.src = src;
    });
    return images[src];
  }

  function Coin(canvas) {
    this.canvas = canvas;
        this.shimmer = !!canvas.closest(".coin-xl, .coin-hero");
    this.started = false;
  }
  Coin.prototype.build = function (img) {
    var size = this.canvas.clientWidth;
    if (!size) return false;
    var dpr = Math.min(2, devicePixelRatio || 1);
    // the face is made only of letters, so use as many as the coin can hold while each stays a glyph
    var cols = Math.max(18, Math.min(112, Math.round(size / 2.2)));
    var rows = Math.round(cols * 0.56);
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);
    var ctx = this.canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx = ctx; this.size = size; this.rows = rows; this.cols = cols;
    this.cw = size / cols; this.ch = size / rows;

    // sample in two steps so the downscale averages instead of skipping pixels
    var mid = document.createElement("canvas");
    mid.width = cols * 4; mid.height = rows * 4;
    var m = mid.getContext("2d");
    m.imageSmoothingQuality = "high";
    var s = Math.min(img.naturalWidth, img.naturalHeight);
    m.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, mid.width, mid.height);
    var off = document.createElement("canvas");
    off.width = cols; off.height = rows;
    var o = off.getContext("2d", { willReadFrequently: true });
    o.imageSmoothingQuality = "high";
    o.drawImage(mid, 0, 0, cols, rows);
    var data = o.getImageData(0, 0, cols, rows).data;

    var n = cols * rows, lums = new Float32Array(n);
    for (var p = 0; p < n; p++) lums[p] = (0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2]) / 255;
    // sharpen: push each cell away from its neighbourhood so features read at letter scale
    var sharp = new Float32Array(n);
    for (var yy = 0; yy < rows; yy++) for (var xx = 0; xx < cols; xx++) {
      var sum = 0, cnt = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var X = xx + dx, Y = yy + dy;
        if (X < 0 || Y < 0 || X >= cols || Y >= rows) continue;
        sum += lums[Y * cols + X]; cnt++;
      }
      var i0 = yy * cols + xx;
      sharp[i0] = lums[i0] + 0.45 * (lums[i0] - sum / cnt);
    }
    // auto-levels between the 3rd and 99th percentile
    var sorted = Array.from(sharp).sort(function (a, b) { return a - b; });
    var lo = sorted[Math.floor(n * 0.03)], hi = sorted[Math.floor(n * 0.99)];
    var span = Math.max(0.05, hi - lo);

    var cells = [];
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        var nx = (x + 0.5) / cols - 0.5, ny = (y + 0.5) / rows - 0.5;
        var d = Math.sqrt(nx * nx + ny * ny);
        if (d > 0.475) continue; // keep it a coin
        var idx = y * cols + x, k = idx * 4;
        var lum = Math.min(1, Math.max(0, (sharp[idx] - lo) / span));
        lum = Math.pow(lum, 0.9);
        lum *= 1 - Math.max(0, d - 0.42) * 6; // fall away at the rim
        if (lum < 0.05) continue;
        var ch = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round(lum * (RAMP.length - 1))))];
        // the letter carries the portrait's own colour: levelled, a touch more saturated, and lifted
        // because a glyph only inks part of its cell
        var lv = function (v) { return Math.min(1, Math.max(0, (v / 255 - lo) / span)); };
        var R = lv(data[k]), G = lv(data[k + 1]), B = lv(data[k + 2]);
        var Y = 0.299 * R + 0.587 * G + 0.114 * B;
        R = Y + (R - Y) * 1.08; G = Y + (G - Y) * 1.08; B = Y + (B - Y) * 1.08;
        var lift = 0.28 + lum * 1.05, scale = Y > 0.01 ? Math.min(2.2, lift / Y) : 1;
        var cr = Math.min(255, 255 * (R * scale * 0.88 + lum * 0.12));
        var cg = Math.min(255, 255 * (G * scale * 0.88 + lum * 0.11));
        var cb = Math.min(255, 255 * (B * scale * 0.88 + lum * 0.09));
        cells.push({ x: x, y: y, ch: ch, color: "rgb(" + (cr | 0) + "," + (cg | 0) + "," + (cb | 0) + ")", at: Math.random() * 0.7 + (1 - lum) * 0.3 });
      }
    }
    this.cells = cells;
    this.ring = "ΓΝΩΘΙ ΣΕΑΥΤΟΝ · ΜΗΔΕΝ ΑΓΑΝ · ";
    return true;
  };
  Coin.prototype.draw = function (progress, glitch) {
    var ctx = this.ctx, cw = this.cw, ch = this.ch;
    ctx.clearRect(0, 0, this.size, this.size);
    ctx.font = "700 " + (ch * 1.08).toFixed(2) + "px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (var i = 0; i < this.cells.length; i++) {
      var c = this.cells[i];
      var px = (c.x + 0.5) * cw, py = (c.y + 0.5) * ch;
      if (c.at > progress) {
        if (progress > 0 && c.at - progress < 0.25) {
          ctx.fillStyle = "rgba(212,112,58,.55)";
          ctx.fillText(NOISE[(Math.random() * NOISE.length) | 0], px, py);
        }
        continue;
      }
      if (glitch && glitch[i]) {
        ctx.fillStyle = "rgba(212,112,58,.9)";
        ctx.fillText(glitch[i], px, py);
      } else {
        ctx.fillStyle = c.color;
        ctx.fillText(c.ch, px, py);
      }
    }
    // the inscription around the rim
    if (this.size >= 100) {
      var R = this.size / 2 - Math.max(5, this.size * 0.035), cx = this.size / 2;
      var fs = Math.max(7, this.size * 0.045);
      ctx.font = "500 " + fs + "px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(217,167,74," + (0.55 * Math.min(1, progress)).toFixed(2) + ")";
      var letters = Math.floor((2 * Math.PI * R) / (fs * 0.95));
      for (var j = 0; j < letters; j++) {
        var a = (j / letters) * Math.PI * 2 - Math.PI / 2;
        ctx.save();
        ctx.translate(cx + R * Math.cos(a), cx + R * Math.sin(a));
        ctx.rotate(a + Math.PI / 2);
        ctx.fillText(this.ring[j % this.ring.length], 0, 0);
        ctx.restore();
      }
    }
  };
  Coin.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    var self = this, token = (this.token = (this.token || 0) + 1);
    loadImage(this.canvas.dataset.ascii).then(function (img) {
      if (token !== self.token || !self.build(img)) { if (token === self.token) self.started = false; return; }
      var face = self.canvas.parentElement;
      face.classList.add("ready");
      if (reduce) { self.draw(1); return; }
      self.settled = false;
      var t0 = performance.now(), dur = 900 + self.cells.length * 0.12;
      (function frame(now) {
        if (token !== self.token) return; // a newer portrait took over
        var p = Math.min(1.25, (now - t0) / dur);
        self.draw(p);
        if (p < 1.25) requestAnimationFrame(frame);
        else { self.settled = true; if (self.shimmer) self.idle(); }
      })(t0);
    }).catch(function (e) { self.started = false; console.warn("coin", e); });
  };
  /** Decode into a different portrait in place. */
  Coin.prototype.swap = function (src) {
    if (this.canvas.dataset.ascii === src) return;
    this.canvas.dataset.ascii = src;
    if (this.ctx) this.ctx.clearRect(0, 0, this.size, this.size);
    this.settled = false;
    this.started = false;
    this.start();
  };
  Coin.prototype.idle = function () {
    var self = this;
    if (this.idling) return;
    this.idling = true;
    setInterval(function () {
      if (document.hidden || !self.canvas.clientWidth || !self.settled) return;
      var glitch = {};
      for (var n = 0; n < 4; n++) glitch[(Math.random() * self.cells.length) | 0] = NOISE[(Math.random() * NOISE.length) | 0];
      self.draw(2, glitch);
    }, 140);
  };

  var coins = new Map();
  document.querySelectorAll("canvas[data-ascii]").forEach(function (c) { coins.set(c, new Coin(c)); });
  if (hasIO) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) coins.get(e.target).start(); });
    }, { rootMargin: "120px" });
    coins.forEach(function (_, c) { cio.observe(c); });
  } else coins.forEach(function (coin) { coin.start(); });
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
    coins.forEach(function (coin) { if (coin.started && coin.cells) coin.draw(2); });
  });

  /* ---------- summoning helpers: retrigger a class, glyph sparks rising from a stage ---------- */
  var GLYPHS = "ΑΒΓΔΘΛΞΠΣΦΨΩ";
  function retrigger(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function sparks(stage, n) {
    for (var k = 0; k < n; k++) {
      var sp = document.createElement("span");
      sp.className = "spark";
      sp.textContent = GLYPHS[(Math.random() * GLYPHS.length) | 0];
      stage.appendChild(sp);
      var x = (Math.random() - 0.5) * stage.clientWidth * 0.36;
      var rise = stage.clientHeight * (0.25 + Math.random() * 0.3);
      sp.animate([
        { transform: "translate(" + x * 0.3 + "px," + stage.clientHeight * 0.12 + "px) scale(.6)", opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: "translate(" + x + "px," + -rise + "px) scale(1)", opacity: 0 }
      ], { duration: 900 + Math.random() * 700, delay: Math.random() * 200, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = function () { this.effect.target.remove(); };
    }
  }

  /* ---------- the hero: an orbit of minds around one center coin ---------- */
  var stage = document.querySelector("[data-stage]");
  var mindsEl = document.getElementById("minds-data");
  if (stage && mindsEl) {
    var minds = JSON.parse(mindsEl.textContent);
    var heroCoin = coins.get(stage.querySelector(".coin-hero canvas"));
    var buttons = Array.from(stage.querySelectorAll("[data-mind]"));
    var nameEl = document.querySelector("[data-oracle-name]");
    var eraEl = document.querySelector("[data-oracle-era]");
    var ritualEl = document.querySelector("[data-oracle-ritual]");
    var summon = document.querySelector("[data-summon]");
    var summonName = document.querySelector("[data-summon-name]");
    var textBox = nameEl ? nameEl.closest(".oracle-text") : null;
    var current = 0, touched = false;
    function show(i) {
      var m = minds[i];
      if (!m || !m.src) return;
      current = i;
      if (heroCoin) heroCoin.swap(m.src);
      buttons.forEach(function (b, j) { b.setAttribute("aria-pressed", String(j === i)); });
      if (nameEl) nameEl.textContent = m.name.toLowerCase();
      if (eraEl) eraEl.textContent = (m.era || "").toLowerCase();
      if (ritualEl) ritualEl.textContent = m.ritual.toLowerCase() + ".";
      summonName.textContent = m.name.toLowerCase();
      if (m.hook) {
        var hw = document.querySelector("[data-hook-who]"), ha = document.querySelector("[data-hook-a]"), hb = document.querySelector("[data-hook-b]"), hr = document.querySelector("[data-hook-rest]");
        if (hw) hw.textContent = m.hook[0];
        if (ha) ha.textContent = m.hook[1];
        if (hb) hb.textContent = m.hook[2];
        if (hr) hr.textContent = " " + m.hook[1] + " " + m.hook[2];
        document.querySelectorAll("[data-hook]").forEach(function (h) { retrigger(h, "swap"); });
      }
      summon.href = "/launch?persona=" + encodeURIComponent(m.name);
      if (textBox) { textBox.classList.remove("swap"); void textBox.offsetWidth; textBox.classList.add("swap"); }
    }
    var center = stage.querySelector(".center");
    var beam = stage.querySelector(".beam");
    var busy = false;
    function arrive() {
      retrigger(beam, "fire");
      sparks(stage, 16);
    }
    // a summoning: the circle flares, a light runs from the picked coin to the center,
    // the old mind folds into a line of light and the new one opens out of it
    function teleport(i, btn) {
      if (reduce || busy || i === current) { show(i); return; }
      busy = true;
      retrigger(stage, "summoning");
      var delay = 120;
      if (btn) {
        retrigger(btn, "tp-src");
        var sr = stage.getBoundingClientRect(), br = btn.getBoundingClientRect();
        var w = document.createElement("span");
        w.className = "warp";
        w.style.left = (br.left + br.width / 2 - sr.left) + "px";
        w.style.top = (br.top + br.height / 2 - sr.top) + "px";
        stage.appendChild(w);
        var dx = sr.width / 2 - (br.left + br.width / 2 - sr.left), dy = sr.height / 2 - (br.top + br.height / 2 - sr.top);
        w.animate([
          { transform: "translate(0,0) scale(.4)", opacity: 0 },
          { transform: "translate(0,0) scale(1.2)", opacity: 1, offset: 0.15 },
          { transform: "translate(" + dx + "px," + dy + "px) scale(.5)", opacity: 1 }
        ], { duration: 420, easing: "cubic-bezier(.5,0,.2,1)" }).onfinish = function () { w.remove(); };
        delay = 260;
      }
      setTimeout(function () { center.classList.remove("tp-in"); center.classList.add("tp-out"); }, delay);
      setTimeout(function () {
        show(i);
        center.classList.remove("tp-out");
        retrigger(center, "tp-in");
        arrive();
      }, delay + 320);
      setTimeout(function () { busy = false; stage.classList.remove("summoning"); }, delay + 1100);
    }
    buttons.forEach(function (b) {
      b.addEventListener("click", function () { touched = true; teleport(+b.dataset.mind, b); });
    });
    if (!reduce) setTimeout(arrive, 750);
    // until the visitor picks one, the center steps through the orbit on its own
    if (!reduce) {
      setInterval(function () {
        if (touched || document.hidden || stage.matches(":hover") || stage.getBoundingClientRect().bottom < 0) return;
        var next = (current + 1) % minds.length;
        teleport(next, buttons[next]);
      }, 6000);
    }
  }


  /* ---------- the launch rite: pick a mind, it teleports onto the altar ---------- */
  var rite = document.querySelector("[data-rite]");
  var altarJson = document.getElementById("altar-data");
  if (rite && altarJson) {
    var MINDS = JSON.parse(altarJson.textContent);
    var altarStage = rite.querySelector("[data-altar]");
    var aCenter = altarStage.querySelector(".altar-center");
    var aBeam = altarStage.querySelector(".beam");
    var aCoin = coins.get(altarStage.querySelector(".coin-altar canvas"));
    var aText = rite.querySelector(".altar-text");
    var aName = rite.querySelector("[data-altar-name]");
    var aEra = rite.querySelector("[data-altar-era]");
    var aTwist = rite.querySelector("[data-altar-twist]");
    var aVow = rite.querySelector("[data-altar-vow]");
    var aStatus = rite.querySelector("[data-altar-status]");
    var aLine = rite.querySelector("[data-altar-line]");
    var who = document.getElementById("persona");
    var said = document.getElementById("sentence");
    var count = rite.querySelector("[data-count]");
    var label = rite.querySelector("[data-summon-label]");
    var btn = rite.querySelector("[data-summon-btn]");
    var steps = rite.querySelectorAll(".rite-step");
    var onAltar = who && who.value.trim() ? who.value.trim() : "";
    var aBusy = false;

    var render = function (name) {
      var m = MINDS[name];
      onAltar = name;
      if (m) {
        if (aCoin) { aCoin.swap(m.src); if (!aCoin.started) aCoin.start(); }
        altarStage.classList.remove("empty");
        aName.textContent = name.toLowerCase();
        aEra.textContent = m.era.toLowerCase();
        aTwist.textContent = m.twist + ".";
      } else {
        altarStage.classList.add("empty");
        aName.textContent = name ? name.toLowerCase() : "no mind yet";
        aEra.textContent = name ? "a mind of your own" : "pick one, or describe your own";
        aTwist.textContent = name ? "the model will shape this persona from your words." : "the circle is open.";
      }
      if (label) label.textContent = "summon " + (name ? (m ? name.toLowerCase() : "your mind") : "the mind");
      retrigger(aText, "swap");
      steps[0] && steps[0].classList.toggle("done", !!name);
    };
    var bring = function (name, from) {
      if (name === onAltar) return;
      if (reduce || aBusy) { render(name); return; }
      aBusy = true;
      retrigger(altarStage, "summoning");
      var delay = 120;
      if (from) {
        var sr = altarStage.getBoundingClientRect(), br = from.getBoundingClientRect();
        var sx = br.left + br.width / 2 - sr.left, sy = br.top + br.height / 2 - sr.top;
        var w = document.createElement("span");
        w.className = "warp";
        w.style.left = sx + "px";
        w.style.top = sy + "px";
        altarStage.appendChild(w);
        w.animate([
          { transform: "translate(0,0) scale(.4)", opacity: 0 },
          { transform: "translate(0,0) scale(1.2)", opacity: 1, offset: 0.12 },
          { transform: "translate(" + (sr.width / 2 - sx) + "px," + (sr.height / 2 - sy) + "px) scale(.5)", opacity: 1 }
        ], { duration: 520, easing: "cubic-bezier(.5,0,.2,1)" }).onfinish = function () { w.remove(); };
        delay = 360;
      }
      setTimeout(function () { aCenter.classList.remove("tp-in"); aCenter.classList.add("tp-out"); }, delay);
      setTimeout(function () {
        render(name);
        aCenter.classList.remove("tp-out");
        retrigger(aCenter, "tp-in");
        retrigger(aBeam, "fire");
        sparks(altarStage, 18);
      }, delay + 320);
      setTimeout(function () { aBusy = false; altarStage.classList.remove("summoning"); }, delay + 1100);
    };

    rite.querySelectorAll("[data-persona-choice]").forEach(function (b) {
      b.addEventListener("click", function () { bring(b.dataset.personaChoice, b); });
    });
    if (who) {
      var typing;
      who.addEventListener("input", function () {
        clearTimeout(typing);
        typing = setTimeout(function () { bring(who.value.trim(), null); }, 450);
      });
    }

    // the mission, echoed under the altar as its vow
    var echo = function () {
      var v = said.value.trim();
      count.textContent = said.value.length + " / 400";
      aVow.hidden = !v;
      aVow.textContent = v;
      steps[1] && steps[1].classList.toggle("done", v.length >= 10);
    };
    if (said) {
      said.addEventListener("input", echo);
      rite.querySelectorAll("[data-mission]").forEach(function (c) { c.addEventListener("click", function () { setTimeout(echo, 0); }); });
      echo();
    }
    steps[0] && steps[0].classList.toggle("done", !!onAltar);

    // search the roster
    var filter = rite.querySelector("[data-mind-filter]");
    var none = rite.querySelector("[data-roster-none]");
    if (filter) filter.addEventListener("input", function () {
      var q = filter.value.trim().toLowerCase(), shown = 0;
      rite.querySelectorAll("[data-filter-text]").forEach(function (li) {
        var hit = !q || li.dataset.filterText.indexOf(q) !== -1;
        li.hidden = !hit;
        if (hit) shown++;
      });
      none.hidden = shown > 0;
    });

    // summon: the circle spins up while the model drafts the plan
    var form = rite.querySelector("[data-rite-form]");
    var LINES = ["reading your mission", "drafting the plan", "choosing stocks and a benchmark", "writing its rules"];
    if (form && btn) form.addEventListener("submit", function () {
      rite.classList.add("drafting");
      steps[2] && steps[2].classList.add("done");
      label.textContent = "summoning…";
      setTimeout(function () { btn.disabled = true; }, 0);
      aStatus.hidden = false;
      var li = 0;
      aLine.textContent = LINES[0];
      form._lines = setInterval(function () { aLine.textContent = LINES[li = (li + 1) % LINES.length]; }, 2200);
      if (!reduce) { retrigger(aBeam, "fire"); sparks(altarStage, 24); }
      try { sessionStorage.setItem("summon-arrive", "1"); } catch (_) {}
    });
    addEventListener("pageshow", function (e) {
      if (!e.persisted) return;
      rite.classList.remove("drafting");
      if (btn) btn.disabled = false;
      aStatus.hidden = true;
      clearInterval(form && form._lines);
      render(who ? who.value.trim() : "");
    });
  }


  /* ---------- the pantheon: pick a mind in the hall, it teleports into the spotlight ---------- */
  var hallEl = document.querySelector("[data-hall]");
  var hallJson = document.getElementById("hall-data");
  if (hallEl && hallJson) {
    var HALL = JSON.parse(hallJson.textContent);
    var spotStage = hallEl.querySelector("[data-spot-stage]");
    var spotCenter = spotStage.querySelector(".spot-center");
    var spotBeam = spotStage.querySelector(".beam");
    var spotCoin = coins.get(spotStage.querySelector(".coin-spot canvas"));
    var spotText = hallEl.querySelector("[data-spot-text]");
    var picks = Array.from(hallEl.querySelectorAll("[data-hall-i]"));
    var q = function (k) { return hallEl.querySelector("[data-spot-" + k + "]"); };
    var at = 0, hBusy = false;
    var paintSpot = function (i) {
      var m = HALL[i];
      at = i;
      if (spotCoin) { spotCoin.swap(m.src); if (!spotCoin.started) spotCoin.start(); }
      q("era").textContent = m.era.toLowerCase();
      q("name").textContent = m.name.toLowerCase();
      q("twist").textContent = m.twist + ".";
      q("says").textContent = m.says;
      q("bias").textContent = m.bias;
      q("ritual").textContent = m.ritual.toLowerCase() + ".";
      q("arc").textContent = m.arc;
      q("first").textContent = m.name.toLowerCase().split(" ")[0];
      q("summon").href = "/launch?persona=" + encodeURIComponent(m.name);
      picks.forEach(function (b, j) { b.setAttribute("aria-pressed", String(j === i)); });
      retrigger(spotText, "swap");
    };
    var meet = function (i) {
      if (i === at) return;
      if (reduce || hBusy) { paintSpot(i); return; }
      hBusy = true;
      var from = picks[i];
      retrigger(spotStage, "summoning");
      retrigger(from, "tp");
      var sr = spotStage.getBoundingClientRect(), br = from.querySelector(".coin").getBoundingClientRect();
      var sx = br.left + br.width / 2 - sr.left, sy = br.top + br.height / 2 - sr.top;
      var w = document.createElement("span");
      w.className = "warp";
      w.style.left = sx + "px";
      w.style.top = sy + "px";
      spotStage.appendChild(w);
      w.animate([
        { transform: "translate(0,0) scale(.4)", opacity: 0 },
        { transform: "translate(0,0) scale(1.2)", opacity: 1, offset: 0.12 },
        { transform: "translate(" + (sr.width / 2 - sx) + "px," + (sr.height / 2 - sy) + "px) scale(.5)", opacity: 1 }
      ], { duration: 520, easing: "cubic-bezier(.5,0,.2,1)" }).onfinish = function () { w.remove(); };
      setTimeout(function () { spotCenter.classList.remove("tp-in"); spotCenter.classList.add("tp-out"); }, 360);
      setTimeout(function () {
        paintSpot(i);
        spotCenter.classList.remove("tp-out");
        retrigger(spotCenter, "tp-in");
        retrigger(spotBeam, "fire");
        sparks(spotStage, 16);
      }, 680);
      setTimeout(function () { hBusy = false; spotStage.classList.remove("summoning"); }, 1460);
    };
    picks.forEach(function (b, i) { b.addEventListener("click", function () { meet(i); }); });
    var rnd = q("random");
    if (rnd) rnd.addEventListener("click", function () {
      var i = at;
      while (i === at && HALL.length > 1) i = (Math.random() * HALL.length) | 0;
      picks[i].scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
      meet(i);
    });
  }


  /* ---------- the agents page: re-sort the cards ---------- */
  var court = document.querySelector("[data-court]");
  if (court) {
    var sorts = document.querySelectorAll("[data-sort]");
    sorts.forEach(function (b) {
      b.addEventListener("click", function () {
        var key = b.dataset.sort;
        sorts.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        Array.from(court.querySelectorAll("[data-agent-card]"))
          .sort(function (x, y) { return +y.dataset[key] - +x.dataset[key]; })
          .forEach(function (card) { court.appendChild(card); });
      });
    });
  }


  /* ---------- hero: headline lines hug the orbit's curve ---------- */
  var curveStage = document.querySelector(".hero [data-stage]");
  if (curveStage) {
    var curveItems = [];
    document.querySelectorAll(".hero > .side").forEach(function (side) {
      var left = side.classList.contains("side-left");
      Array.from(side.children).forEach(function (ch) {
        var els = ch.classList.contains("hook") ? Array.from(ch.querySelectorAll(":scope > span:not(.sr-only)")) : [ch];
        els.forEach(function (el) { curveItems.push({ el: el, left: left }); });
      });
    });
    var curve = function () {
      curveItems.forEach(function (it) { it.el.style.removeProperty("--in"); });
      var bigs = document.querySelectorAll(".hero > .side .hook > span");
      bigs.forEach(function (el) { el.style.fontSize = ""; });
      if (innerWidth <= 1000) return;
      // a long hook ("earnings season?") stays on one line: shrink it to fit its column
      bigs.forEach(function (el) {
        // ~40px is kept back for the outward lean the curve adds
        var room = Math.min(360, el.closest(".side").clientWidth - 40), w = el.scrollWidth;
        if (w > room) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * room / w).toFixed(1) + "px";
      });
      var s = curveStage.getBoundingClientRect();
      var cx = s.left + s.width / 2, cy = s.top + s.height / 2, R = s.width * 0.505 + 48; // outer edge of the orbit portraits, plus air
      var rects = curveItems.map(function (it) { return it.el.getBoundingClientRect(); });
      curveItems.forEach(function (it, i) {
        var r = rects[i];
        // nearest vertical distance from this line to the circle's centre
        var dy = r.top <= cy && r.bottom >= cy ? 0 : Math.min(Math.abs(r.top - cy), Math.abs(r.bottom - cy));
        var dx = dy >= R ? 0 : Math.sqrt(R * R - dy * dy);
        // how far the line can lean in before it touches the circle
        // use layout width, not the painted one: intro animations scale some lines
        var right = r.left + it.el.offsetWidth;
        var room = it.left ? (cx - dx) - right : r.left - (cx + dx);
        it.el.style.setProperty("--in", room.toFixed(1) + "px"); // negative pushes it out
      });
    };
    var curveQueued;
    addEventListener("resize", function () { cancelAnimationFrame(curveQueued); curveQueued = requestAnimationFrame(curve); });
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(curve);
    curve();
    setTimeout(curve, 1600); // after the intro animations settle
    // a new mind's hook can wrap differently: re-fit when a side changes size
    if ("ResizeObserver" in window) {
      var ro = new ResizeObserver(function () { cancelAnimationFrame(curveQueued); curveQueued = requestAnimationFrame(curve); });
      document.querySelectorAll(".hero > .side, .hero > .side .hook > span").forEach(function (el) { ro.observe(el); });
    }
  }

  /* ---------- the life of a call: a pinned story. scroll position picks the step and the scene ---------- */
  var life = document.querySelector("[data-life]");
  if (life) {
    var lifePin = life.querySelector(".life-pin");
    var lifeSteps = Array.from(life.querySelectorAll(".step"));
    var lifeScenes = Array.from(life.querySelectorAll(".scene"));
    var lifeCount = life.querySelector("[data-life-count]");
    var lifeMarks = lifeSteps.map(function (st) { return st.querySelector(".step-mark").textContent; });
    var lifeAt = -1;
    var lifeSpan = function () {
      var r = life.getBoundingClientRect();
      return { r: r, top: parseFloat(getComputedStyle(lifePin).top) || 0, travel: Math.max(1, r.height - lifePin.offsetHeight) };
    };
    var setStep = function (i) {
      if (i === lifeAt) return;
      lifeAt = i;
      lifeSteps.forEach(function (st, j) {
        st.classList.toggle("on", j === i);
        st.classList.toggle("done", j < i);
        var b = st.querySelector(".step-btn");
        if (j === i) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      lifeScenes.forEach(function (sc, j) { sc.classList.toggle("on", j === i); });
      if (lifeCount) lifeCount.textContent = lifeMarks[i];
    };
    var lifeScroll = function () {
      var m = lifeSpan();
      var p = Math.min(1, Math.max(0, (m.top - m.r.top) / m.travel));
      life.style.setProperty("--fill", p.toFixed(3));
      setStep(Math.min(lifeSteps.length - 1, Math.floor(p * lifeSteps.length)));
    };
    lifeSteps.forEach(function (st, i) {
      st.querySelector(".step-btn").addEventListener("click", function () {
        var m = lifeSpan();
        var y = scrollY + m.r.top - m.top + m.travel * (i + 0.5) / lifeSteps.length;
        scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
      });
    });
    addEventListener("scroll", lifeScroll, { passive: true });
    addEventListener("resize", lifeScroll);
    lifeScroll();
  }

  /* ---------- scroll-forming: titles decode from greek glyphs, components assemble.
     Scrubbed by scroll position, so scrolling back un-forms them. ---------- */
  if (!reduce && document.querySelector(".life-block")) {
    var GLYPHS = "αβγδεζηθικλμνξοπρστυφχψωΣΔΘΛΞΠΦΨΩ";
    var rnd = function () { return GLYPHS[(Math.random() * GLYPHS.length) | 0]; };
    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    var ease = function (t) { return 1 - Math.pow(1 - t, 3); };
    document.documentElement.classList.add("forming");

    // text that decodes, letter by letter, left to right
    var texts = Array.from(document.querySelectorAll(".block .q h2, .block .q p, .block .q-num")).map(function (el) {
      var txt = el.textContent;
      el.textContent = "";
      var sr = document.createElement("span"); sr.className = "form-sr"; sr.textContent = txt;
      var vis = document.createElement("span"); vis.setAttribute("aria-hidden", "true");
      el.appendChild(sr); el.appendChild(vis);
      return { el: el, txt: txt, vis: vis, last: -1, noise: txt.split("").map(rnd) };
    });

    // components that assemble; siblings in the same group arrive one after another
    var GROUPS = [".call-card", ".roster", ".roster-row", ".spot", ".hall-pick", ".ledger", ".feed li", ".faq details", ".footnote"];
    var parts = [];
    GROUPS.forEach(function (sel) {
      document.querySelectorAll(".block " + sel).forEach(function (el) {
        var idx = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.classList.add("form-part");
        parts.push({ el: el, delay: Math.min(idx, 12) * 0.05, last: -1 });
      });
    });

    // 0 when the top edge is at the bottom of the screen, 1 once it has risen ~40% of it
    var progress = function (el, delay) {
      var top = el.getBoundingClientRect().top, vh = innerHeight;
      return clamp(((vh - top) / (vh * 0.4)) - delay);
    };

    var paintText = function (t) {
      var p = progress(t.el, 0), q = Math.round(p * 60);
      if (q === t.last && (p === 0 || p === 1)) return;
      t.last = q;
      if (p >= 1) { t.vis.textContent = t.txt; return; }
      var n = t.txt.length, out = "";
      for (var i = 0; i < n; i++) {
        var c = t.txt[i], at = (i / n) * 0.7;          // when this letter starts to form
        if (c === " ") out += " ";
        else if (p >= at + 0.3) out += c;              // formed
        else if (p >= at) out += Math.random() < 0.5 ? rnd() : t.noise[i]; // flickering glyph
        else out += " ";                                // not yet
      }
      t.vis.textContent = out;
    };
    var paintPart = function (pt) {
      var p = ease(progress(pt.el, pt.delay)), q = Math.round(p * 100);
      if (q === pt.last) return;
      pt.last = q;
      pt.el.style.setProperty("--p", (q / 100).toFixed(2));
      pt.el.classList.toggle("formed", q === 100);
    };

    var queued = false;
    var frame = function () {
      queued = false;
      texts.forEach(paintText);
      parts.forEach(paintPart);
    };
    var request = function () { if (!queued) { queued = true; requestAnimationFrame(frame); } };
    addEventListener("scroll", request, { passive: true });
    addEventListener("resize", request);
    frame();
    // keep glyphs flickering while a title is mid-form, even when the page sits still
    setInterval(function () {
      texts.forEach(function (t) { var p = progress(t.el, 0); if (p > 0 && p < 1) { t.last = -1; paintText(t); } });
    }, 90);
  }

  /* ---------- status-bar spinner ---------- */
  var spinners = document.querySelectorAll("[data-spinner]");
  if (spinners.length && !reduce) {
    var frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏", f = 0;
    setInterval(function () { f = (f + 1) % frames.length; spinners.forEach(function (sp) { sp.textContent = frames[f]; }); }, 90);
  }

  /* ---------- starfield behind the hero ---------- */
  var sky = document.querySelector(".starfield");
  if (sky && sky.getContext) {
    var sctx = sky.getContext("2d"), stars = [], W = 0, H = 0;
    var sdpr = Math.min(2, devicePixelRatio || 1);
    function seed() {
      var r = sky.getBoundingClientRect();
      W = r.width; H = r.height;
      sky.width = Math.round(W * sdpr); sky.height = Math.round(H * sdpr);
      sctx.setTransform(sdpr, 0, 0, sdpr, 0, 0);
      stars = Array.from({ length: Math.round((W * H) / 9000) }, function () {
        return { x: Math.random() * W, y: Math.random() * H, a: Math.random() * 0.45 + 0.05, p: Math.random() * 6.3, s: Math.random() < 0.08 ? 1.6 : 1 };
      });
      paint(0);
    }
    function paint(t) {
      sctx.clearRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var a = reduce ? st.a : st.a * (0.6 + 0.4 * Math.sin(t / 1400 + st.p));
        sctx.fillStyle = "rgba(243,235,220," + a.toFixed(3) + ")";
        sctx.fillRect(st.x, st.y, st.s, st.s);
      }
    }
    seed();
    addEventListener("resize", function () { clearTimeout(seed.t); seed.t = setTimeout(seed, 150); });
    if (!reduce) {
      var visible = true;
      if (hasIO) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(sky);
      setInterval(function () { if (visible && !document.hidden) paint(performance.now()); }, 100);
    }
  }

  /* ---------- the header goes glassy once the page scrolls ---------- */
  var top = document.querySelector(".top");
  if (top) {
    var onScroll = function () { top.classList.toggle("scrolled", scrollY > 8); };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------- the summon circle on the launch roster ---------- */
  document.querySelectorAll(".mind-pick").forEach(function (b) {
    b.addEventListener("click", function () { b.classList.remove("tp"); void b.offsetWidth; b.classList.add("tp"); });
  });

  /* ---------- portal: summon links open a circle and flash through to the next page ---------- */
  var MARK = document.querySelector(".sigil-hero, .sigil-profile");
  document.querySelectorAll("a[data-portal]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (reduce || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      var r = a.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var p = document.createElement("div");
      p.className = "portal";
      p.style.setProperty("--x", x + "px");
      p.style.setProperty("--y", y + "px");
      if (MARK) {
        var svg = MARK.cloneNode(true);
        svg.setAttribute("class", "sigil");
        svg.style.left = x + "px";
        svg.style.top = y + "px";
        p.appendChild(svg);
      }
      document.body.appendChild(p);
      void p.offsetWidth;
      p.classList.add("open");
      try { sessionStorage.setItem("summon-arrive", "1"); } catch (_) {}
      setTimeout(function () { location.href = a.href; }, 700);
    });
  });
  try {
    if (sessionStorage.getItem("summon-arrive")) {
      sessionStorage.removeItem("summon-arrive");
      if (!reduce) {
        var arr = document.createElement("div");
        arr.className = "portal arrive";
        document.body.appendChild(arr);
        setTimeout(function () { arr.remove(); }, 800);
      }
    }
  } catch (_) {}
  // coming back with the back button: drop any portal left over from leaving
  addEventListener("pageshow", function (e) { if (e.persisted) document.querySelectorAll(".portal").forEach(function (n) { n.remove(); }); });
})();
