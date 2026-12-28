(function () {
  "use strict";

  const QUOTES = [
    { text: "KNOWLEDGE SPEAKS BUT WISDOM LISTENS.", by: "Traditional proverb" },
    { text: "SIMPLICITY IS ABOUT SUBTRACTING THE OBVIOUS.", by: "Design maxim" },
    { text: "A SHIP IN HARBOR IS SAFE, NOT BUILT TO STAY.", by: "Maritime adage" },
    { text: "WELL BEGUN IS HALF DONE.", by: "Aristotle" },
    { text: "PATIENCE AND TIME DO MORE THAN STRENGTH.", by: "Jean de La Fontaine" },
    { text: "QUIET MINDS HEAR WHAT NOISE HIDES.", by: "Studio aphorism" },
    { text: "STILL WATERS RUN DEEP.", by: "Latin proverb" },
    { text: "ACT AS IF WHAT YOU DO MAKES A DIFFERENCE.", by: "William James" },
    { text: "ENERGY AND PERSISTENCE CONQUER ALL THINGS.", by: "Benjamin Franklin" },
    { text: "LIGHT TRAVELS FASTER THAN SOUND.", by: "Physics adage" },
    { text: "DO SMALL THINGS WITH GREAT LOVE.", by: "Old saying" },
    { text: "LUCK FAVORS THE PREPARED MIND.", by: "Louis Pasteur" },
    { text: "THE BEST WAY OUT IS ALWAYS THROUGH.", by: "Robert Frost" },
    { text: "MAKE HASTE SLOWLY.", by: "Festina lente" },
    { text: "CURIOSITY IS THE WICK IN THE CANDLE.", by: "William Arthur Ward" },
    { text: "GOOD TOOLS OUTLIVE LOUD PROMISES.", by: "Workshop maxim" },
  ];

  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const KB_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
  const STORE_KEY = "cipher-loom-stats-v1";

  const loomEl = document.getElementById("loom");
  const statusEl = document.getElementById("status");
  const attrEl = document.getElementById("attribution");
  const freqEl = document.getElementById("freq-chart");
  const kbEl = document.getElementById("keyboard");
  const modePill = document.getElementById("mode-pill");
  const btnMode = document.getElementById("btn-mode");
  const btnNext = document.getElementById("btn-next");
  const btnSound = document.getElementById("btn-sound");

  let mode = "daily";
  let practiceIdx = 0;
  let quote = QUOTES[0];
  let cipherMap = {};      // plain -> cipher
  let reverseMap = {};     // cipher -> plain (answer key)
  let guesses = {};        // cipher -> guessed plain
  let hinted = new Set();
  let selectedCipher = "";
  let selectedTileKey = "";
  let moves = 0;
  let hintsLeft = 3;
  let history = [];
  let won = false;
  let soundOn = true;
  let audioCtx = null;

  function playTone(freq, dur = 0.055) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (_) {}
  }

  function loadStats() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY)) || { solved: 0, streak: 0, lastDaily: "" };
    } catch (_) {
      return { solved: 0, streak: 0, lastDaily: "" };
    }
  }
  function saveStats(st) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (_) {}
    document.getElementById("st-solved").textContent = String(st.solved);
    document.getElementById("st-streak").textContent = String(st.streak);
  }
  function dayKey() {
    const d = new Date();
    return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  }

  function makeDerangement(seed) {
    let s = (seed >>> 0) || 1;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const letters = ALPHABET.split("");
    for (let i = letters.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [letters[i], letters[j]] = [letters[j], letters[i]];
    }
    // Guarantee zero fixed points so no letter encodes to itself
    for (let i = 0; i < 26; i++) {
      if (letters[i] === ALPHABET[i]) {
        const swap = (i + 1) % 26;
        [letters[i], letters[swap]] = [letters[swap], letters[i]];
      }
    }
    const cMap = {};
    const rMap = {};
    for (let i = 0; i < 26; i++) {
      cMap[ALPHABET[i]] = letters[i];
      rMap[letters[i]] = ALPHABET[i];
    }
    return { cMap, rMap };
  }

  function encodeText(text) {
    return text.split("").map((ch) => (cipherMap[ch] ? cipherMap[ch] : ch)).join("");
  }

  function uniqueCipherLetters() {
    const set = new Set();
    for (const ch of encodeText(quote.text)) {
      if (/[A-Z]/.test(ch)) set.add(ch);
    }
    return Array.from(set);
  }

  function letterCounts() {
    const counts = {};
    for (const ch of encodeText(quote.text)) {
      if (/[A-Z]/.test(ch)) counts[ch] = (counts[ch] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  function selectCipher(ch, tileKey = "") {
    if (!/[A-Z]/.test(ch)) return;
    selectedCipher = ch;
    selectedTileKey = tileKey;
    playTone(280, 0.035);
    render();
  }

  function assignLetter(plain) {
    if (won || !selectedCipher) return;
    if (hinted.has(selectedCipher)) {
      setStatus("That thread is locked by a hint.", "warn");
      return;
    }
    const prev = guesses[selectedCipher] || "";
    if (prev === plain) return;
    // Remove duplicate assignment elsewhere if not hinted
    let swappedKey = null;
    if (plain) {
      for (const [ck, pv] of Object.entries(guesses)) {
        if (ck !== selectedCipher && pv === plain) {
          if (hinted.has(ck)) {
            setStatus(`${plain} is already locked to ${ck}.`, "warn");
            return;
          }
          swappedKey = ck;
        }
      }
    }
    history.push({ ck: selectedCipher, prev, swappedKey, swappedPrev: swappedKey ? guesses[swappedKey] : "" });
    if (swappedKey) delete guesses[swappedKey];
    if (plain) guesses[selectedCipher] = plain;
    else delete guesses[selectedCipher];
    moves += 1;
    playTone(plain ? 420 : 210, 0.05);
    advanceSelection();
    checkWin();
    render();
  }

  function advanceSelection() {
    const enc = encodeText(quote.text);
    const startIdx = Math.max(0, enc.indexOf(selectedCipher));
    for (let offset = 1; offset <= enc.length; offset++) {
      const ch = enc[(startIdx + offset) % enc.length];
      if (/[A-Z]/.test(ch) && !guesses[ch]) {
        selectedCipher = ch;
        return;
      }
    }
  }

  function useHint() {
    if (won) return;
    if (hintsLeft <= 0) {
      setStatus("No hints remaining for this puzzle.", "warn");
      return;
    }
    const uniq = uniqueCipherLetters();
    const target = (selectedCipher && guesses[selectedCipher] !== reverseMap[selectedCipher])
      ? selectedCipher
      : uniq.find((c) => guesses[c] !== reverseMap[c]);
    if (!target) return;
    const correctPlain = reverseMap[target];
    // Free any conflicting user guess on that plaintext letter
    for (const [ck, pv] of Object.entries(guesses)) {
      if (ck !== target && pv === correctPlain) delete guesses[ck];
    }
    guesses[target] = correctPlain;
    hinted.add(target);
    hintsLeft -= 1;
    selectedCipher = target;
    moves += 1;
    playTone(620, 0.09);
    setStatus(`Wove ${target} = ${correctPlain}.`, "");
    checkWin();
    render();
  }

  function checkWin() {
    const uniq = uniqueCipherLetters();
    const allCorrect = uniq.every((c) => guesses[c] === reverseMap[c]);
    if (allCorrect && !won) {
      won = true;
      playTone(523.25, 0.12);
      setTimeout(() => playTone(659.25, 0.14), 100);
      setTimeout(() => playTone(783.99, 0.22), 200);
      const st = loadStats();
      st.solved += 1;
      if (mode === "daily" && st.lastDaily !== dayKey()) {
        st.streak += 1;
        st.lastDaily = dayKey();
      } else if (mode === "practice") {
        st.streak += 1;
      }
      saveStats(st);
      setStatus(`Loom complete in ${moves} moves!`, "win");
      attrEl.textContent = `— ${quote.by}`;
      attrEl.classList.remove("hidden");
      btnNext.classList.remove("hidden");
    }
  }

  function setStatus(msg, cls) {
    statusEl.textContent = msg;
    statusEl.className = "status" + (cls ? " " + cls : "");
  }

  function renderLoom() {
    const enc = encodeText(quote.text);
    const words = enc.split(" ");
    const plainWords = quote.text.split(" ");
    loomEl.innerHTML = "";

    words.forEach((w, wIdx) => {
      const grp = document.createElement("div");
      grp.className = "word-group";
      const allMatched = plainWords[wIdx]
        .split("")
        .every((ch, i) => !/[A-Z]/.test(ch) || guesses[w[i]] === ch);
      if (allMatched && plainWords[wIdx].replace(/[^A-Z]/g, "").length > 0) {
        grp.classList.add("locked");
      }

      w.split("").forEach((ch, cIdx) => {
        if (!/[A-Z]/.test(ch)) {
          const p = document.createElement("span");
          p.className = "punct";
          p.textContent = ch;
          grp.appendChild(p);
          return;
        }
        const tileKey = `${wIdx}:${cIdx}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell";
        if (ch === selectedCipher) {
          btn.classList.add(selectedTileKey === tileKey || !selectedTileKey ? "selected" : "same");
        }
        if (hinted.has(ch)) btn.classList.add("hinted");
        const val = guesses[ch] || "";
        btn.setAttribute("aria-label", `Cipher letter ${ch}, currently ${val || "empty"}`);
        btn.innerHTML = `<span class="plain">${val || "&middot;"}</span><span class="thread" aria-hidden="true"></span><span class="cipher">${ch}</span>`;
        btn.addEventListener("click", () => selectCipher(ch, tileKey));
        grp.appendChild(btn);
      });
      loomEl.appendChild(grp);
    });
  }

  function renderFreqChart() {
    const entries = letterCounts();
    const maxCount = Math.max(1, ...entries.map((e) => e[1]));
    const W = 600;
    const H = 112;
    const padX = 16;
    const barGap = 6;
    const barW = Math.min(34, Math.max(14, (W - padX * 2 - barGap * (entries.length - 1)) / Math.max(1, entries.length)));
    const totalW = entries.length * barW + (entries.length - 1) * barGap;
    const startX = (W - totalW) / 2;

    freqEl.innerHTML = "";
    const ns = "http://www.w3.org/2000/svg";
    entries.forEach(([ch, cnt], idx) => {
      const x = startX + idx * (barW + barGap);
      const bh = Math.round((cnt / maxCount) * 62);
      const y = 78 - bh;
      const g = document.createElementNS(ns, "g");
      g.setAttribute("class", "bar-group");
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", `Cipher ${ch}: ${cnt} occurrences`);
      const active = ch === selectedCipher;
      const solved = Boolean(guesses[ch]);

      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(barW));
      rect.setAttribute("height", String(bh));
      rect.setAttribute("rx", "4");
      rect.setAttribute("fill", active ? "#a63a3a" : solved ? "#2c6e49" : "#1f2a44");
      g.appendChild(rect);

      // Full-height transparent hit target so every bar is comfortably tappable on mobile
      const hit = document.createElementNS(ns, "rect");
      hit.setAttribute("x", String(x - 2));
      hit.setAttribute("y", "0");
      hit.setAttribute("width", String(barW + 4));
      hit.setAttribute("height", String(H));
      hit.setAttribute("fill", "transparent");
      g.appendChild(hit);

      const cTxt = document.createElementNS(ns, "text");
      cTxt.setAttribute("x", String(x + barW / 2));
      cTxt.setAttribute("y", String(y - 4));
      cTxt.setAttribute("text-anchor", "middle");
      cTxt.setAttribute("font-size", "11");
      cTxt.setAttribute("font-family", "Consolas, monospace");
      cTxt.setAttribute("fill", "#4e5b73");
      cTxt.textContent = String(cnt);
      g.appendChild(cTxt);

      const lTxt = document.createElementNS(ns, "text");
      lTxt.setAttribute("x", String(x + barW / 2));
      lTxt.setAttribute("y", "96");
      lTxt.setAttribute("text-anchor", "middle");
      lTxt.setAttribute("font-size", "12");
      lTxt.setAttribute("font-weight", "700");
      lTxt.setAttribute("font-family", "Consolas, monospace");
      lTxt.setAttribute("fill", active ? "#a63a3a" : "#1f2a44");
      lTxt.textContent = ch;
      g.appendChild(lTxt);

      g.addEventListener("click", () => selectCipher(ch));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectCipher(ch); }
      });
      freqEl.appendChild(g);
    });
  }

  function renderKeyboard() {
    const used = new Set(Object.values(guesses));
    kbEl.innerHTML = "";
    KB_ROWS.forEach((letters, rIdx) => {
      const row = document.createElement("div");
      row.className = "kb-row";
      for (const ch of letters) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "key" + (used.has(ch) ? " used" : "");
        b.textContent = ch;
        b.setAttribute("aria-label", `Assign letter ${ch}${used.has(ch) ? " (already used)" : ""}`);
        b.addEventListener("click", () => assignLetter(ch));
        row.appendChild(b);
      }
      if (rIdx === 2) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "key wide";
        del.textContent = "DEL";
        del.setAttribute("aria-label", "Clear active cipher letter");
        del.addEventListener("click", () => assignLetter(""));
        row.appendChild(del);
      }
      kbEl.appendChild(row);
    });
  }

  function render() {
    const uniq = uniqueCipherLetters();
    const filled = uniq.filter((c) => Boolean(guesses[c])).length;
    document.getElementById("moves-val").textContent = String(moves);
    document.getElementById("hints-val").textContent = String(hintsLeft);
    document.getElementById("progress-val").textContent = `${filled}/${uniq.length}`;
    renderLoom();
    renderFreqChart();
    renderKeyboard();
  }

  function startPuzzle(newMode) {
    if (newMode) mode = newMode;
    const dayNum = Math.floor(Date.now() / 86400000);
    const qIdx = mode === "daily" ? dayNum % QUOTES.length : practiceIdx % QUOTES.length;
    const seed = mode === "daily" ? dayNum * 31 + 17 : (practiceIdx + 1) * 997;
    quote = QUOTES[qIdx];
    const { cMap, rMap } = makeDerangement(seed);
    cipherMap = cMap;
    reverseMap = rMap;
    guesses = {};
    hinted = new Set();
    history = [];
    moves = 0;
    hintsLeft = 3;
    won = false;

    // Seed 2 starter threads so first move feels immediate and fair
    const sorted = letterCounts();
    if (sorted.length >= 2) {
      const first = sorted[0][0];
      guesses[first] = reverseMap[first];
      hinted.add(first);
      selectedCipher = sorted[1][0];
    } else {
      selectedCipher = sorted[0]?.[0] || "";
    }

    modePill.textContent = mode === "daily" ? "Daily" : "Practice";
    btnMode.textContent = mode === "daily" ? "Practice" : "Daily";
    document.getElementById("st-puzzle").textContent = mode === "daily" ? `#${(dayNum % 999) + 1}` : `P${practiceIdx + 1}`;
    attrEl.classList.add("hidden");
    btnNext.classList.add("hidden");
    setStatus("Tap a cipher tile and type a letter to weave it across every matching thread.", "");
    render();
  }

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      assignLetter("");
      return;
    }
    const up = e.key.toUpperCase();
    if (/^[A-Z]$/.test(up)) {
      e.preventDefault();
      assignLetter(up);
    }
  });

  document.getElementById("btn-hint").addEventListener("click", useHint);
  document.getElementById("btn-undo").addEventListener("click", () => {
    if (won || !history.length) return;
    const step = history.pop();
    if (step.prev) guesses[step.ck] = step.prev;
    else delete guesses[step.ck];
    if (step.swappedKey) guesses[step.swappedKey] = step.swappedPrev;
    selectedCipher = step.ck;
    moves = Math.max(0, moves - 1);
    render();
  });
  document.getElementById("btn-clear").addEventListener("click", () => {
    if (won) return;
    const next = {};
    hinted.forEach((ck) => { next[ck] = guesses[ck]; });
    guesses = next;
    history = [];
    setStatus("Cleared unlocked threads.", "");
    render();
  });
  btnMode.addEventListener("click", () => startPuzzle(mode === "daily" ? "practice" : "daily"));
  btnNext.addEventListener("click", () => { practiceIdx += 1; startPuzzle("practice"); });
  btnSound.addEventListener("click", () => {
    soundOn = !soundOn;
    btnSound.textContent = soundOn ? "SFX On" : "Muted";
    btnSound.setAttribute("aria-pressed", String(!soundOn));
  });
  document.getElementById("btn-share").addEventListener("click", () => {
    const uniq = uniqueCipherLetters();
    const solved = uniq.filter((c) => guesses[c] === reverseMap[c]).length;
    const txt = `Cipher Loom (${mode === "daily" ? "Daily" : "Practice"}) — ${won ? `Solved in ${moves} moves` : `${solved}/${uniq.length} decoded`} · Hints left: ${hintsLeft}\nhttps://rabsum.github.io/cipher-loom/`;
    navigator.clipboard?.writeText(txt).then(
      () => setStatus("Share summary copied to clipboard!", won ? "win" : ""),
      () => setStatus("Ready to share — copy the page URL.", "")
    );
  });

  saveStats(loadStats());
  startPuzzle("daily");
})();
