(function () {
  if (window.__magnetsExpertChat) return;
  window.__magnetsExpertChat = true;

  var WA =
    "https://wa.me/60122112522?text=" +
    encodeURIComponent(
      "Hi Arrowmatics Magnets — I'd like to talk to a human about magnets / separators."
    );
  var WA_US =
    "https://wa.me/60122112522?text=" +
    encodeURIComponent(
      "Hi Arrowmatics, I'm contacting you from magnets.com.my about magnets."
    );
  var API = "/api/magnet-chat";
  var MAX_IMAGE_EDGE = 1280;
  var JPEG_QUALITY = 0.8;
  var REQUEST_TIMEOUT_MS = 70000;
  var FALLBACK_MSG =
    "I could not answer just now. Please tap WhatsApp us — +60 12-211 2522 and send your message or photo there; we will reply with availability.";
  var MAX_DATA_URL_CHARS = 900000; /* ~650KB binary — keep CF / OpenRouter payloads small */
  var history = [];
  var lead = null;
  var pendingFile = null; /* { name, mime, dataUrl, previewUrl, kind: 'image'|'pdf' } */
  try {
    lead = JSON.parse(localStorage.getItem("magnets_expert_lead") || "null");
  } catch (e) {
    lead = null;
  }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs)
      Object.keys(attrs).forEach(function (k) {
        if (k === "text") n.textContent = attrs[k];
        else if (k === "html") n.innerHTML = attrs[k];
        else if (k === "class") n.className = attrs[k];
        else n.setAttribute(k, attrs[k]);
      });
    (kids || []).forEach(function (c) {
      if (c) n.appendChild(c);
    });
    return n;
  }

  /* ---- WhatsApp / lead validation (shared logic; identical copy lives in main-app/js/magnet-expert-chat.js) ---- */
  var MEC_LEAD = (function () {
    var COUNTRY_CODES = ("1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 " +
      "81 82 84 86 90 91 92 93 94 95 98 211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 " +
      "240 241 242 243 244 245 246 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 " +
      "350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 379 380 381 382 383 385 386 387 389 " +
      "420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 " +
      "670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 " +
      "850 852 853 855 856 880 886 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 992 993 994 995 996 998").split(" ");
    var CC_SET = {};
    COUNTRY_CODES.forEach(function (c) { CC_SET[c] = true; });

    function findCC(digits) {
      for (var len = 1; len <= 3; len++) {
        var c = digits.slice(0, len);
        if (CC_SET[c]) return c;
      }
      return "";
    }

    /* National-number rules per country code: [min, max] digits after the country code. */
    function nsnOk(cc, nsn) {
      if (!/^\d+$/.test(nsn)) return false;
      if (cc === "60") {
        /* Malaysia: mobiles 1X-XXXXXXX / 11-XXXX XXXX (9-10 digits); fixed lines 8-9 digits. */
        if (nsn.charAt(0) === "1") return nsn.length === 9 || nsn.length === 10;
        if (nsn.charAt(0) === "0") return false;
        return nsn.length >= 8 && nsn.length <= 9;
      }
      if (cc === "65") return /^[3689]\d{7}$/.test(nsn);
      if (cc === "62") return nsn.length >= 8 && nsn.length <= 12 && nsn.charAt(0) !== "0";
      if (cc === "1") return /^[2-9]\d{9}$/.test(nsn);
      return nsn.length >= 7 && nsn.length <= 12 && nsn.charAt(0) !== "0";
    }

    function intl(digits) {
      var cc = findCC(digits);
      if (!cc) return null;
      var nsn = digits.slice(cc.length);
      if (cc !== "39" && nsn.charAt(0) === "0") nsn = nsn.replace(/^0+/, ""); /* trunk 0 written after the country code */
      if (!nsnOk(cc, nsn)) return null;
      var all = cc + nsn;
      if (all.length < 8 || all.length > 15) return null;
      return "+" + all;
    }

    function plausibleNational(nsn) {
      return /^\d{7,12}$/.test(nsn);
    }

    /* Normalise a WhatsApp number to E.164 (+<country><number>) or return null if invalid.
       dial = country code chosen in the selector (default "60"); "" means "Other" (visitor must type +code). */
    function normalizePhone(raw, dial) {
      var s = String(raw == null ? "" : raw).trim();
      if (!s) return null;
      if (/[^0-9\s\-().+\u00a0]/.test(s)) return null; /* letters, #, *, commas, slashes ... */
      if ((s.match(/\+/g) || []).length > 1) return null;
      if (s.indexOf("+") > 0) return null;
      var d = s.replace(/[^0-9+]/g, "");
      dial = dial == null ? "60" : String(dial).replace(/[^0-9]/g, "");
      if (d.charAt(0) === "+") return intl(d.slice(1));
      if (d.slice(0, 2) === "00") return intl(d.slice(2));
      if (!/^\d+$/.test(d)) return null;
      if (d.charAt(0) === "0") {
        /* National format with trunk 0, e.g. 012-345 6789 */
        if (!dial) return null;
        var nat = d.replace(/^0+/, "");
        return intl(dial + nat);
      }
      /* No + and no leading 0: could already carry a country code (e.g. 60123456789, 6282190692136). */
      if (dial && d.indexOf(dial) === 0) {
        var rest = d.slice(dial.length);
        if (nsnOk(dial, rest)) return "+" + dial + rest;
        if (rest.charAt(0) === "0") {
          var rest2 = rest.replace(/^0+/, "");
          if (nsnOk(dial, rest2)) return "+" + dial + rest2;
        }
      }
      var asIntl = intl(d);
      if (dial) {
        var asNational = nsnOk(dial, d) ? "+" + dial + d : null;
        if (asNational && asIntl && asIntl !== asNational) {
          /* Ambiguous: prefer the selected country unless the digits are too long to be one of its national numbers. */
          return d.length > 12 ? asIntl : asNational;
        }
        if (asNational) return asNational;
        /* Not a valid number for the selected country: accept it only if it is a valid international number with its own country code. */
        if (asIntl) return asIntl;
        return null;
      }
      return asIntl;
    }

    function nameOk(name) {
      var letters = String(name == null ? "" : name).match(/\p{L}/gu) || [];
      return letters.length >= 2;
    }

    function emailOk(email) {
      var e = String(email == null ? "" : email).trim();
      if (!e) return true; /* optional */
      return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
    }

    return { normalizePhone: normalizePhone, nameOk: nameOk, emailOk: emailOk };
  })();

  /* A stored lead is valid only if name and WhatsApp pass the same checks as the server. */
  function validLead(L) {
    if (!L || typeof L !== "object") return false;
    if (!MEC_LEAD.nameOk(L.name)) return false;
    if (!MEC_LEAD.normalizePhone(L.phone, L.countryCode)) return false;
    if (!MEC_LEAD.emailOk(L.email)) return false;
    return true;
  }

  function normaliseLead(L) {
    return {
      name: String(L.name || "").trim(),
      phone: MEC_LEAD.normalizePhone(L.phone, L.countryCode) || "",
      email: String(L.email || "").trim(),
    };
  }

  var root = el("div", { id: "magnets-expert-root" });
  var fab = el("button", {
    id: "magnets-expert-fab",
    type: "button",
    "aria-label": "Ask the Magnet Expert",
    html:
      '<span class="fab-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/></svg></span>' +
      '<span class="fab-text"><span class="fab-label">Ask the Magnet Expert</span><span class="fab-sub">Replies in 1–3 h · business hours</span></span>',
  });
  try {
    if (sessionStorage.getItem("magnets_expert_seen")) fab.className = "calm";
  } catch (e) {}
  var panel = el("div", {
    id: "magnets-expert-panel",
    role: "dialog",
    "aria-label": "Magnet Expert",
  });

  var header = el("header", null, [
    el("div", { class: "titles" }, [
      el("h2", { text: "Magnet Expert" }),
      el("p", {
        id: "magnets-expert-sub",
        text: "Get clear on the right magnetic separator type",
      }),
    ]),
    el("button", {
      id: "magnets-expert-close",
      type: "button",
      "aria-label": "Close",
      text: "×",
    }),
  ]);

  var WA_ICON =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/></svg>';
  var human = el("a", {
    id: "magnets-expert-human",
    href: WA_US,
    target: "_blank",
    rel: "noopener",
    "aria-label": "WhatsApp us on +60 12-211 2522 (opens in a new tab)",
    html: WA_ICON + '<span>WhatsApp us</span><span class="mec-wa-num">+60 12-211 2522</span>',
  });

  var trust = el("ul", {
    id: "magnets-expert-trust",
    "aria-label": "What to expect",
    html:
      "<li>Photo or sketch welcome</li><li>Plain-language guidance</li><li>Real people on WhatsApp</li><li>We reply within 1–3 hours <em>(Malaysia business hours)</em></li>",
  });

  /* ---- LEAD GATE ---- */
  var gate = el("div", { id: "magnets-expert-gate" });
  gate.appendChild(
    el("p", {
      class: "mec-gate-intro",
      text: "Stop searching — ask here. Tell us who we are helping (name + WhatsApp) and we will guide you to the right magnetic separator. You can send a machine photo or sketch anytime.",
    })
  );
  var nameIn = el("input", {
    id: "mec-name",
    type: "text",
    placeholder: "Your name *",
    autocomplete: "name",
  });
  var ccSel = el("select", {
    id: "mec-cc",
    "aria-label": "Country code",
    autocomplete: "tel-country-code",
  });
  [
    ["60", "Malaysia +60"],
    ["62", "Indonesia +62"],
    ["65", "Singapore +65"],
    ["673", "Brunei +673"],
    ["66", "Thailand +66"],
    ["63", "Philippines +63"],
    ["84", "Vietnam +84"],
    ["86", "China +86"],
    ["852", "Hong Kong +852"],
    ["886", "Taiwan +886"],
    ["91", "India +91"],
    ["880", "Bangladesh +880"],
    ["92", "Pakistan +92"],
    ["94", "Sri Lanka +94"],
    ["61", "Australia +61"],
    ["81", "Japan +81"],
    ["82", "South Korea +82"],
    ["971", "UAE +971"],
    ["966", "Saudi Arabia +966"],
    ["44", "United Kingdom +44"],
    ["1", "USA / Canada +1"],
    ["", "Other (type +code)"],
  ].forEach(function (c) {
    var o = el("option", { value: c[0], text: c[1] });
    if (c[0] === "60") o.setAttribute("selected", "selected");
    ccSel.appendChild(o);
  });
  ccSel.value = "60";
  var phoneIn = el("input", {
    id: "mec-phone",
    type: "tel",
    inputmode: "tel",
    placeholder: "WhatsApp no. *",
    autocomplete: "tel-national",
    required: "required",
    "aria-required": "true",
  });
  var phoneRow = el("div", { class: "mec-phone-row" }, [ccSel, phoneIn]);
  var emailIn = el("input", {
    id: "mec-email",
    type: "email",
    placeholder: "Email (optional)",
    autocomplete: "email",
  });
  var gateHint = el("p", {
    class: "mec-gate-hint",
    text: "Required: name + WhatsApp number. Email is optional. Used only to answer your enquiry. We reply within 1–3 hours (Malaysia business hours).",
  });
  var gateErr = el("p", { id: "mec-gate-err", class: "mec-gate-err", text: "" });
  var gateBtn = el("button", {
    id: "mec-gate-btn",
    type: "button",
    text: "Start — guide me to the right separator",
  });
  gate.appendChild(nameIn);
  gate.appendChild(phoneRow);
  gate.appendChild(emailIn);
  gate.appendChild(gateHint);
  gate.appendChild(gateErr);
  gate.appendChild(gateBtn);
  gate.appendChild(
    el("p", { class: "mec-gate-direct" }, [
      el("span", { text: "Prefer not to fill in this form? " }),
      el("a", {
        id: "mec-gate-whatsapp",
        href: WA_US,
        target: "_blank",
        rel: "noopener",
        text: "WhatsApp us",
        "aria-label": "Skip this form and WhatsApp us on +60 12-211 2522 (opens in a new tab)",
      }),
      el("span", { text: " directly." }),
    ])
  );

  /* ---- CHAT BODY: left messages + right upload ---- */
  var body = el("div", { id: "magnets-expert-body" });

  var leftCol = el("div", { id: "magnets-expert-left" });
  var msgs = el("div", { id: "magnets-expert-msgs" });
  var form = el("form", { id: "magnets-expert-form" });
  var input = el("input", {
    id: "magnets-expert-input",
    type: "text",
    placeholder: "Describe the duty, or send with your photo…",
    autocomplete: "off",
  });
  var send = el("button", {
    id: "magnets-expert-send",
    type: "submit",
    text: "Send",
  });
  form.appendChild(input);
  form.appendChild(send);
  leftCol.appendChild(msgs);
  leftCol.appendChild(form);

  var rightCol = el("aside", {
    id: "magnets-expert-right",
    "aria-label": "Photo or sketch upload",
  });
  var rightToggle = el("button", {
    id: "mec-upload-toggle",
    type: "button",
    "aria-expanded": "true",
    text: "Photo / sketch ▲",
  });
  var rightInner = el("div", { id: "mec-upload-inner" });
  rightInner.appendChild(
    el("h3", { class: "mec-upload-title", text: "Upload photo or sketch" })
  );
  rightInner.appendChild(
    el("p", {
      class: "mec-upload-tip",
      text: "Tip: circle or point at the problem area on the machine, hopper, pipe or drawing. Magnet Expert recommends separator (grate, suspension, drawer…) / NdFeB / SmCo from what it sees — then WhatsApp for a written quote.",
    })
  );

  var drop = el("label", {
    id: "mec-drop",
    for: "mec-file",
    html:
      '<span class="mec-drop-icon" aria-hidden="true">📷</span>' +
      "<strong>Snap or choose file</strong>" +
      "<span>JPG, PNG, WebP or PDF</span>",
  });
  var fileIn = el("input", {
    id: "mec-file",
    type: "file",
    accept: "image/jpeg,image/png,image/webp,image/jpg,application/pdf,.pdf",
  });
  drop.appendChild(fileIn);

  var previewWrap = el("div", { id: "mec-preview-wrap", hidden: "hidden" });
  var previewImg = el("img", {
    id: "mec-preview-img",
    alt: "Upload preview",
  });
  var previewMeta = el("p", { id: "mec-preview-meta", text: "" });
  var clearBtn = el("button", {
    id: "mec-clear-file",
    type: "button",
    text: "Remove",
  });
  previewWrap.appendChild(previewImg);
  previewWrap.appendChild(previewMeta);
  previewWrap.appendChild(clearBtn);

  var attachStatus = el("p", { id: "mec-attach-status", text: "" });

  rightInner.appendChild(drop);
  rightInner.appendChild(previewWrap);
  rightInner.appendChild(attachStatus);
  rightCol.appendChild(rightToggle);
  rightCol.appendChild(rightInner);

  body.appendChild(rightCol);
  body.appendChild(leftCol);

  panel.appendChild(header);
  panel.appendChild(trust);
  panel.appendChild(human);
  panel.appendChild(gate);
  panel.appendChild(body);
  root.appendChild(fab);
  root.appendChild(panel);
  document.body.appendChild(root);

  var PHOTO_NOTE = "Example photo — actual spec confirmed at quotation";
  var PHOTO_RE = /^https:\/\/(?:www\.)?magnets\.com\.my(\/images\/[A-Za-z0-9_\/.-]{1,80}\.(?:jpe?g|png|webp))$/i;

  /* Example photos from the server: same-site /images/ paths only, max 2 */
  function addPhotos(images) {
    if (!images || !images.length || !images.slice) return;
    var wrap = el("div", { class: "mec-photos" });
    var count = 0;
    images.slice(0, 2).forEach(function (im) {
      var m = im && typeof im.url === "string" ? PHOTO_RE.exec(im.url) : null;
      if (!m) return;
      var path = m[1];
      var caption = String((im && im.caption) || "Example photo").slice(0, 80);
      var a = el("a", {
        class: "mec-photo",
        href: path,
        target: "_blank",
        rel: "noopener",
        "aria-label": caption + " — open full size",
      });
      a.appendChild(el("img", { src: path, alt: caption, loading: "lazy" }));
      a.appendChild(el("span", { class: "mec-photo-cap", text: caption }));
      wrap.appendChild(a);
      count++;
    });
    if (!count) return;
    wrap.appendChild(el("div", { class: "mec-photo-note", text: PHOTO_NOTE }));
    msgs.appendChild(wrap);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function addMsg(role, text, isErr, thumbUrl) {
    var m = el("div", {
      class: "mec-msg " + (isErr ? "err" : role === "user" ? "user" : "bot"),
    });
    if (thumbUrl) {
      m.appendChild(
        el("img", { class: "mec-msg-thumb", src: thumbUrl, alt: "Attached" })
      );
    }
    var t = el("div", { class: "mec-msg-text", text: text });
    m.appendChild(t);
    msgs.appendChild(m);
    msgs.scrollTop = msgs.scrollHeight;
  }

  var QUICK = [
    { t: "Which separator for my powder?", q: "Which magnetic separator is right for my powder?" },
    { t: "Upload a photo of my problem", upload: true },
    { t: "Stainless 304/316 options", q: "What are my stainless steel options, 304, 316 or 316L, for a magnetic separator?" },
    { t: "Food / HACCP use", q: "I need a magnetic separator for a food line. What should I consider for HACCP / hygiene?" },
  ];
  var pendingQuestion = null;
  var pendingUpload = false;

  function removeChips() {
    var old = msgs.querySelectorAll(".mec-chips");
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
  }

  function addChips() {
    var wrap = el("div", { class: "mec-chips", role: "group", "aria-label": "Quick questions" });
    QUICK.forEach(function (c) {
      var b = el("button", { type: "button", class: "mec-chip", text: c.t });
      b.addEventListener("click", function () {
        runQuick(c);
      });
      wrap.appendChild(b);
    });
    msgs.appendChild(wrap);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function runQuick(c) {
    if (c.upload) {
      if (isSmall()) rightCol.classList.remove("collapsed");
      try {
        fileIn.click();
      } catch (e) {}
      return;
    }
    if (send.disabled) return;
    removeChips();
    input.value = c.q;
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }

  function isSmall() {
    return window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
  }

  /* Optional one-tap feedback. Sends only "up"/"down" (plus the visitor's own lead on file) to the existing alert channel. */
  function addFeedback(question) {
    var row = el("div", { class: "mec-fb" });
    row.appendChild(el("span", { text: "Did this help?" }));
    var yes = el("button", { type: "button", class: "mec-fb-btn", "aria-label": "Yes, this helped", text: "👍 Yes" });
    var no = el("button", { type: "button", class: "mec-fb-btn", "aria-label": "No, this did not help", text: "👎 No" });
    function done(v) {
      yes.disabled = true;
      no.disabled = true;
      row.innerHTML = "";
      row.appendChild(
        el("span", {
          text:
            v === "up"
              ? "Thanks — glad it helped. Send a photo or WhatsApp +60 12-211 2522 when you are ready for a quote."
              : "Sorry about that. Tap WhatsApp us and we will help directly — or rephrase your question here.",
        })
      );
      try {
        fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback: v, lead: lead, question: v === "down" ? String(question || "").slice(0, 160) : "" }),
        }).catch(function () {});
      } catch (e) {}
    }
    yes.addEventListener("click", function () {
      done("up");
    });
    no.addEventListener("click", function () {
      done("down");
    });
    row.appendChild(yes);
    row.appendChild(no);
    msgs.appendChild(row);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function showGate() {
    gate.style.display = "flex";
    body.style.display = "none";
    document.getElementById("magnets-expert-sub").textContent =
      "Get clear on the right magnetic separator type";
  }

  function showChat() {
    gate.style.display = "none";
    body.style.display = "flex";
    if (lead) {
      var bits = [lead.name];
      if (lead.phone) bits.push(lead.phone);
      if (lead.email) bits.push(lead.email);
      document.getElementById("magnets-expert-sub").textContent = bits.join(" · ");
    }
  }

  function startChat() {
    showChat();
    msgs.innerHTML = "";
    history = [];
    addMsg(
      "bot",
      "Hi " +
        (lead && lead.name ? lead.name : "there") +
        " — you are in the right place. I’m the Magnet Expert for Arrowmatics Magnets (Shah Alam), and we’ll guide you step by step.\n\n" +
        "Ask me anything about magnets — which separator type to choose (grate, drawer, plate, suspension / overband, liquid line, bar), NdFeB vs SmCo, stainless 304 / 316 / 316L, or food-line use. You can write in English, 中文 or Bahasa Malaysia.\n\n" +
        "Easiest start: tap a question below, or upload a photo / sketch in the Photo panel. Our team replies within 1–3 hours (Malaysia business hours) if you prefer WhatsApp +60 12-211 2522."
    );
    addChips();
    input.focus();
  }

  if (validLead(lead)) {
    lead = normaliseLead(lead);
    try {
      localStorage.setItem("magnets_expert_lead", JSON.stringify(lead));
    } catch (e) {}
    if (lead.name) nameIn.value = lead.name;
    if (lead.phone) phoneIn.value = lead.phone;
    if (lead.email) emailIn.value = lead.email;
    startChat();
  } else {
    lead = null;
    try {
      localStorage.removeItem("magnets_expert_lead");
    } catch (e) {}
    showGate();
  }

  function open(q) {
    panel.classList.add("open");
    fab.style.display = "none";
    fab.className = "calm";
    try {
      sessionStorage.setItem("magnets_expert_seen", "1");
    } catch (e) {}
    if (typeof q === "string" && q) pendingQuestion = q;
    if (validLead(lead)) {
      input.focus();
      runPending();
    } else {
      showGate();
      nameIn.focus();
    }
  }
  function runPending() {
    if (pendingQuestion && !send.disabled) {
      var q = pendingQuestion;
      pendingQuestion = null;
      removeChips();
      input.value = q;
      form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    }
    if (pendingUpload) {
      pendingUpload = false;
      if (isSmall()) rightCol.classList.remove("collapsed");
      try {
        fileIn.click();
      } catch (e) {}
    }
  }
  function close() {
    panel.classList.remove("open");
    fab.style.display = "";
  }

  window.openMagnetExpert = open;
  fab.addEventListener("click", function () {
    open();
  });
  document.getElementById("magnets-expert-close").addEventListener("click", close);

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t) return;
    var btn = t.closest && t.closest("[data-open-magnet-expert]");
    if (btn) {
      e.preventDefault();
      var q = btn.getAttribute("data-expert-q");
      if (btn.hasAttribute("data-expert-upload")) {
        pendingUpload = true;
        open();
      } else open(q || undefined);
    }
  });

  function showGateError(msg, field) {
    gateErr.textContent = msg;
    showGate();
    if (field) {
      try {
        field.focus();
      } catch (e) {}
    }
  }

  /* Check name, WhatsApp and optional email. Returns a normalised lead or null (and shows the error). */
  function checkGate() {
    var name = (nameIn.value || "").trim();
    var rawPhone = (phoneIn.value || "").trim();
    var email = (emailIn.value || "").trim();
    var dial = ccSel.value;
    if (!MEC_LEAD.nameOk(name)) {
      showGateError("Please enter your name (at least 2 letters).", nameIn);
      return null;
    }
    if (!rawPhone) {
      showGateError("Please enter your WhatsApp number so we can contact you.", phoneIn);
      return null;
    }
    var phone = MEC_LEAD.normalizePhone(rawPhone, dial);
    if (!phone) {
      showGateError(
        "Please enter a valid WhatsApp number, e.g. 012-345 6789 (Malaysia) or +62 812-3456-7890. Digits only, no letters or symbols like # or *.",
        phoneIn
      );
      return null;
    }
    if (!MEC_LEAD.emailOk(email)) {
      showGateError("Please check your email address, or leave it blank.", emailIn);
      return null;
    }
    gateErr.textContent = "";
    return { name: name, phone: phone, email: email, countryCode: dial || undefined };
  }

  gateBtn.addEventListener("click", function () {
    var next = checkGate();
    if (!next) return;
    lead = next;
    phoneIn.value = next.phone;
    try {
      localStorage.setItem("magnets_expert_lead", JSON.stringify(lead));
    } catch (e) {}
    startChat();
    runPending();
  });

  [nameIn, phoneIn, emailIn].forEach(function (inp) {
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        gateBtn.click();
      }
    });
    inp.addEventListener("input", function () {
      if (gateErr.textContent) gateErr.textContent = "";
    });
  });

  rightToggle.addEventListener("click", function () {
    var openNow = rightCol.classList.toggle("collapsed");
    rightToggle.setAttribute("aria-expanded", openNow ? "false" : "true");
    rightToggle.textContent = openNow ? "Photo / sketch ▼" : "Photo / sketch ▲";
  });

  function clearPending() {
    pendingFile = null;
    previewImg.removeAttribute("src");
    previewImg.style.display = "none";
    previewMeta.textContent = "";
    previewWrap.hidden = true;
    attachStatus.textContent = "";
    fileIn.value = "";
  }

  clearBtn.addEventListener("click", clearPending);

  function setPending(fileObj) {
    pendingFile = fileObj;
    previewWrap.hidden = false;
    if (fileObj.kind === "image") {
      previewImg.style.display = "block";
      previewImg.src = fileObj.previewUrl || fileObj.dataUrl;
      previewMeta.textContent = fileObj.name + " · ready to send with your next message";
    } else {
      previewImg.style.display = "none";
      previewMeta.textContent =
        "PDF: " + fileObj.name + " · will be noted with your next message";
    }
    attachStatus.textContent = "Attached — write a short description and tap Send.";
  }

  function readAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        resolve(fr.result);
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        var scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        var dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
        /* Still large: step quality down, then shrink the picture, until it fits */
        var q = JPEG_QUALITY;
        var tries = 0;
        while (dataUrl.length > MAX_DATA_URL_CHARS && tries < 6) {
          tries++;
          if (q > 0.5) {
            q -= 0.1;
          } else {
            cw = Math.max(1, Math.round(cw * 0.8));
            ch = Math.max(1, Math.round(ch * 0.8));
            canvas.width = cw;
            canvas.height = ch;
            ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, cw, ch);
          }
          dataUrl = canvas.toDataURL("image/jpeg", q);
        }
        if (dataUrl.length > MAX_DATA_URL_CHARS) {
          URL.revokeObjectURL(url);
          reject(new Error("Image still too large after compression. Try a smaller photo, or WhatsApp it to +60 12-211 2522."));
          return;
        }
        URL.revokeObjectURL(url);
        resolve({
          name: (file.name || "photo.jpg").replace(/\.[^.]+$/, "") + ".jpg",
          mime: "image/jpeg",
          dataUrl: dataUrl,
          previewUrl: dataUrl,
          kind: "image",
        });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read that image (HEIC or unusual format?). Please pick a JPG/PNG, or WhatsApp it to +60 12-211 2522."));
      };
      img.src = url;
    });
  }

  fileIn.addEventListener("change", function () {
    var file = fileIn.files && fileIn.files[0];
    if (!file) return;
    attachStatus.textContent = "Preparing…";
    var mime = (file.type || "").toLowerCase();
    var isPdf =
      mime === "application/pdf" || /\.pdf$/i.test(file.name || "");
    var isImage =
      /^image\/(jpeg|jpg|png|webp)$/i.test(mime) ||
      /\.(jpe?g|png|webp)$/i.test(file.name || "");

    if (!isPdf && !isImage) {
      attachStatus.textContent = "Please choose JPG, PNG, WebP or PDF.";
      fileIn.value = "";
      return;
    }

    if (isPdf) {
      if (file.size > 700000) {
        attachStatus.textContent =
          "PDF is over ~700KB. Please compress it, or snap a photo of the sketch instead.";
        fileIn.value = "";
        return;
      }
      readAsDataURL(file)
        .then(function (dataUrl) {
          if (String(dataUrl).length > MAX_DATA_URL_CHARS) {
            attachStatus.textContent =
              "PDF too large for chat. Snap a photo of the page instead.";
            return;
          }
          setPending({
            name: file.name || "sketch.pdf",
            mime: "application/pdf",
            dataUrl: dataUrl,
            previewUrl: null,
            kind: "pdf",
          });
        })
        .catch(function () {
          attachStatus.textContent = "Could not read that PDF.";
        });
      return;
    }

    compressImage(file)
      .then(setPending)
      .catch(function (err) {
        attachStatus.textContent =
          (err && err.message) || "Could not prepare that image.";
      });
  });

  function buildUserContent(text, fileObj) {
    var base =
      text ||
      (fileObj
        ? "Please review my attached photo/sketch and recommend an application-fit magnet solution from your range."
        : "");
    if (!fileObj) return base;

    if (fileObj.kind === "image") {
      return [
        { type: "text", text: base },
        { type: "image_url", image_url: { url: fileObj.dataUrl } },
      ];
    }
    /* PDF: text note + optional file part for models that accept it */
    return [
      {
        type: "text",
        text:
          base +
          "\n\n[Visitor attached PDF sketch/drawing: " +
          fileObj.name +
          ". If you cannot render the PDF, ask them to confirm what is circled and recommend from description.]",
      },
      {
        type: "file",
        file: { filename: fileObj.name, file_data: fileObj.dataUrl },
      },
    ];
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!validLead(lead)) {
      lead = null;
      try {
        localStorage.removeItem("magnets_expert_lead");
      } catch (e2) {}
      showGateError("Please enter your name and a valid WhatsApp number before chatting.", nameIn);
      return;
    }
    var text = (input.value || "").trim();
    var fileObj = pendingFile;
    if (!text && !fileObj) return;
    input.value = "";

    var display =
      text ||
      (fileObj
        ? fileObj.kind === "pdf"
          ? "[PDF] " + fileObj.name
          : "[Photo] " + fileObj.name
        : "");
    addMsg(
      "user",
      display,
      false,
      fileObj && fileObj.kind === "image" ? fileObj.previewUrl || fileObj.dataUrl : null
    );

    removeChips();
    var content = buildUserContent(text, fileObj);
    history.push({ role: "user", content: content });
    clearPending();
    send.disabled = true;
    attachStatus.textContent = "Magnet Expert is checking your question…";

    /* Only the newest image goes upstream; older ones are replaced by a text note (keeps payload small) */
    var lastImgIdx = -1;
    history.forEach(function (m, idx) {
      if (
        m.role === "user" &&
        Array.isArray(m.content) &&
        m.content.some(function (p) {
          return p && p.type === "image_url";
        })
      )
        lastImgIdx = idx;
    });
    var payloadMsgs = history.map(function (m, idx) {
      if (m.role === "user" && Array.isArray(m.content) && idx !== lastImgIdx) {
        var txt = m.content
          .map(function (p) {
            if (p && p.type === "text") return p.text;
            if (p && p.type === "image_url") return "[Earlier attached image]";
            if (p && p.type === "file") return "[Earlier attached file]";
            return "";
          })
          .filter(Boolean)
          .join("\n");
        return { role: "user", content: txt || "(attachment)" };
      }
      return m;
    });

    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl
      ? setTimeout(function () {
          ctrl.abort();
        }, REQUEST_TIMEOUT_MS)
      : null;

    function showFallback() {
      addMsg("bot", FALLBACK_MSG, true);
      attachStatus.textContent = "";
    }

    fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({
        messages: payloadMsgs,
        lead: lead,
        notify: history.filter(function (m) {
          return m.role === "user";
        }).length === 1,
      }),
    })
      .then(function (r) {
        return r
          .json()
          .catch(function () {
            return {};
          })
          .then(function (j) {
            return { ok: r.ok, j: j || {} };
          });
      })
      .then(function (res) {
        var reply = typeof res.j.reply === "string" ? res.j.reply.trim() : "";
        /* Safety-classifier text is never a real answer */
        if (/^\s*(user|response)\s+safety\s*:/i.test(reply)) reply = "";
        if (res.ok && reply) {
          history.push({ role: "assistant", content: reply });
          addMsg("bot", reply, !!res.j.degraded);
          if (!res.j.degraded) {
            addPhotos(res.j.images);
            addFeedback(text);
          }
          attachStatus.textContent = "";
          return;
        }
        var err = res.j && res.j.error;
        if (err && /name|whatsapp|email/i.test(err) && /required|valid/i.test(err)) {
          gateErr.textContent = err;
          lead = null;
          try {
            localStorage.removeItem("magnets_expert_lead");
          } catch (e2) {}
          showGate();
          return;
        }
        /* Any other failure or an empty reply: never show a blank/"(no reply)" bubble */
        showFallback();
      })
      .catch(function () {
        showFallback();
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
        send.disabled = false;
      });
  });
})();
