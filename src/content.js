// JP Font Fix — content script.
//
// How it works
//  1. Registers two alias font families ("JPFontFix Sans" / "JPFontFix Serif") with the
//     FontFace API. Their sources are local() Japanese fonts (Noto Sans JP, Hiragino,
//     Yu Gothic, Meiryo, ...) and their unicode-range only covers CJK characters.
//  2. Scans text nodes. When a text is judged to be Japanese and the element's font
//     stack would render Han characters with a Chinese/Korean font, the alias family is
//     prepended to the element's font-family (inline, !important). Latin characters fall
//     through to the site's original fonts because of the unicode-range.
//  3. A MutationObserver keeps doing this for dynamically added content.
(() => {
  'use strict';

  if (globalThis.__jpffLoaded) return;
  globalThis.__jpffLoaded = true;

  const S = globalThis.JPFF_SETTINGS;
  const F = globalThis.JPFF_FONTS;
  if (!S || !F) return;

  const MARK = 'data-jpff';
  const KANA_RE = /[぀-ゟ゠-ヺー-ヿㇰ-ㇿｦ-ﾟ]/;
  const KANA_G = /[぀-ゟ゠-ヺー-ヿㇰ-ㇿｦ-ﾟ]/g;
  const HAN_G = /[㐀-䶿一-鿿豈-﫿]|[\uD840-\uD87F][\uDC00-\uDFFF]/g;
  const CJK_RE = /[぀-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]|[\uD840-\uD87F][\uDC00-\uDFFF]/;
  // Han characters used in Chinese (simplified / traditional) but practically never in Japanese.
  const ZH_ONLY_RE = /[这们说时么为对过还发动问关头间话让认听东车长门见开亲爱给觉记该题错难习书买卖网页视频码吗呢吧哪谁请谢现进经样种实业从个气电处应产无這們說對發關讓聽樣從會氣處應產實經覺賣碼嗎麼]/;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'META', 'LINK',
    'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'BR', 'HR']);
  const BLOCK_SELECTOR = 'p,li,dd,dt,td,th,h1,h2,h3,h4,h5,h6,blockquote,figcaption,caption,label,summary';
  const PAGE_JA_MIN_KANA = 20;
  const PAGE_JA_RATIO = 0.2;
  const PENDING_LIMIT = 20000;
  const OBSERVE_OPTS = {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['type', 'autocomplete'], attributeOldValue: true
  };
  // Input types whose typed value may be checked for kana. Other types (email, tel,
  // url, number, ...) only have their placeholder checked.
  const TEXT_INPUT_TYPES = new Set(['text', 'search']);
  // autocomplete tokens of fields holding credentials, payment data or one-time codes.
  const SENSITIVE_AUTOCOMPLETE_RE = /(?:^|\s)(?:current-password|new-password|one-time-code|cc-[a-z-]+)(?:\s|$)/i;

  let settings = null;
  let mode = 'off';
  let active = false;
  let faces = [];
  let observer = null;
  let shadowRoots = new Set();
  let work = [];
  let scheduled = false;
  let pageJa = false;
  let kanaTotal = 0;
  let hanTotal = 0;
  let pending = new Set(); // elements with Han-only text, waiting for a page-level decision
  let targets = new Set(); // elements to fix in the current batch
  const originals = new WeakMap();
  // Fields once seen as sensitive stay excluded, e.g. after a "show password"
  // toggle switches type="password" to type="text".
  const sensitiveFields = new WeakSet();

  // ---- helpers ---------------------------------------------------------------

  function siteHost() {
    try {
      const anc = location.ancestorOrigins;
      if (anc && anc.length) return new URL(anc[anc.length - 1]).hostname;
    } catch (e) { /* ignore */ }
    return location.hostname;
  }

  function count(text, re) {
    const m = text.match(re);
    return m ? m.length : 0;
  }

  function langOf(el) {
    const l = el.closest && el.closest('[lang]');
    return l ? (l.getAttribute('lang') || '') : (document.documentElement.getAttribute('lang') || '');
  }

  // Chrome's built-in Google Translate marks the root element with this class.
  function isTranslated() {
    const root = document.documentElement;
    const c = root && root.getAttribute('class');
    return !!c && /\btranslated-(?:ltr|rtl)\b/.test(c);
  }

  function isJaLang(el) {
    return /^ja\b/i.test(langOf(el));
  }

  const blockTextFilter = {
    acceptNode(node) {
      if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
      return isSensitiveField(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    }
  };

  function blockHasKana(el) {
    const block = el.closest && el.closest(BLOCK_SELECTOR);
    if (!block || block === el) return false;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, blockTextFilter);
    let length = 0;
    let hasKana = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue;
      length += text.length;
      if (length >= 5000) return false;
      if (!hasKana) hasKana = KANA_RE.test(text);
    }
    return hasKana;
  }

  // ---- fonts -----------------------------------------------------------------

  function installFonts() {
    for (const kind of ['sans', 'serif']) {
      for (const weight of ['regular', 'bold']) {
        const names = F.sourceNames(kind, weight, settings);
        if (!names.length) continue;
        const face = new FontFace(F.ALIAS[kind], F.toSrc(names), {
          weight: weight === 'bold' ? '550 1000' : '1 549',
          unicodeRange: F.UNICODE_RANGE
        });
        try {
          document.fonts.add(face);
          faces.push(face);
          face.load().catch(() => {
            console.debug('[JP Font Fix] no local Japanese font found for', kind, weight);
          });
        } catch (e) { /* ignore */ }
      }
    }
  }

  function removeFonts() {
    for (const f of faces) {
      try { document.fonts.delete(f); } catch (e) { /* ignore */ }
    }
    faces = [];
  }

  // ---- apply / revert ----------------------------------------------------------

  function needsFix(fontFamily, el) {
    const cls = F.classifyStack(fontFamily);
    if (cls === 'alias') return false;
    if (settings.overrideJapaneseFonts) return true;
    if (cls === 'other') return true;
    if (cls === 'ja') return false;
    // generic: the browser picks a fallback font based on lang. On a page translated by
    // Chrome the site was never designed for Japanese, so fix it regardless of lang.
    return isTranslated() || !isJaLang(el);
  }

  function apply(el, fontFamily) {
    const kind = F.styleKind(fontFamily);
    const style = el.style;
    const hadStyle = el.hasAttribute('style');
    const orig = {
      hadStyle,
      value: style.getPropertyValue('font-family'),
      priority: style.getPropertyPriority('font-family'),
      langSet: false,
      lang: el.getAttribute('lang')
    };
    style.setProperty('font-family', `"${F.ALIAS[kind]}", ${fontFamily}`, 'important');
    if (settings.setLang && !isJaLang(el)) {
      el.setAttribute('lang', 'ja');
      orig.langSet = true;
    }
    originals.set(el, orig);
    el.setAttribute(MARK, kind);
  }

  function revert(el) {
    const o = originals.get(el);
    el.removeAttribute(MARK);
    if (!o) {
      el.style.removeProperty('font-family');
      return;
    }
    if (o.value) el.style.setProperty('font-family', o.value, o.priority);
    else el.style.removeProperty('font-family');
    if (!o.hadStyle && el.getAttribute('style') === '') el.removeAttribute('style');
    if (o.langSet) {
      if (o.lang === null) el.removeAttribute('lang');
      else el.setAttribute('lang', o.lang);
    }
    originals.delete(el);
  }

  function revertAll() {
    const roots = [document, ...shadowRoots];
    for (const root of roots) {
      root.querySelectorAll(`[${MARK}]`).forEach(revert);
    }
  }

  function countMarked() {
    let n = 0;
    for (const root of [document, ...shadowRoots]) n += root.querySelectorAll(`[${MARK}]`).length;
    return n;
  }

  // ---- scanning ----------------------------------------------------------------

  function considerText(text, el) {
    if (!text || !CJK_RE.test(text)) return;
    if (el.hasAttribute(MARK)) return;
    const sample = text.length > 4000 ? text.slice(0, 4000) : text;
    const kana = count(sample, KANA_G);
    const han = count(sample, HAN_G);
    kanaTotal += kana;
    hanTotal += han;
    if (mode === 'always' || kana > 0) {
      targets.add(el);
    } else if (han > 0 && !ZH_ONLY_RE.test(sample)) {
      if (pageJa) targets.add(el);
      else if (blockHasKana(el)) targets.add(el);
      else if (pending.size < PENDING_LIMIT) pending.add(el);
    }
  }

  function considerTextNode(node) {
    const el = node.parentElement;
    if (!el || SKIP_TAGS.has(el.tagName) || isField(el)) return;
    considerText(node.nodeValue, el);
  }

  function isField(el) {
    return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
  }

  function isSensitiveType(type) {
    return type === 'password' || type === 'hidden';
  }

  function isSensitiveField(el) {
    if (!isField(el)) return false;
    if (sensitiveFields.has(el)) return true;
    const sensitive = (el.tagName === 'INPUT' && isSensitiveType(el.type))
      || SENSITIVE_AUTOCOMPLETE_RE.test(el.getAttribute('autocomplete') || '');
    if (sensitive) sensitiveFields.add(el);
    return sensitive;
  }

  function onFieldAttributeChange(record) {
    const el = record.target;
    if (!isField(el)) return;
    const oldValue = record.oldValue || '';
    // A field may have changed back before the observer received the records.
    const wasSensitive = record.attributeName === 'type'
      ? el.tagName === 'INPUT' && isSensitiveType(oldValue.toLowerCase())
      : SENSITIVE_AUTOCOMPLETE_RE.test(oldValue);
    if (wasSensitive) sensitiveFields.add(el);
    if (!isSensitiveField(el)) return;
    pending.delete(el);
    targets.delete(el);
    if (originals.has(el)) revert(el);
  }

  // The value is only tested for kana / Han characters in memory, never stored or sent.
  function considerField(el) {
    // Password, payment and one-time-code fields are never read nor modified.
    if (isSensitiveField(el)) return;
    const readValue = el.tagName === 'TEXTAREA' || TEXT_INPUT_TYPES.has(el.type);
    const text = `${readValue ? el.value || '' : ''} ${el.placeholder || ''}`;
    considerText(text, el);
  }

  function considerElement(el, seenFields) {
    if (el.shadowRoot && !shadowRoots.has(el.shadowRoot)) {
      const sr = el.shadowRoot;
      shadowRoots.add(sr);
      try { observer && observer.observe(sr, OBSERVE_OPTS); } catch (e) { /* ignore */ }
      work.push(sr);
    }
    if (isField(el) && !seenFields.has(el)) {
      seenFields.add(el);
      considerField(el);
    }
  }

  const walkerFilter = {
    acceptNode(node) {
      if (node.nodeType === 1 && SKIP_TAGS.has(node.tagName)) return NodeFilter.FILTER_REJECT;
      if (node.parentElement && isField(node.parentElement)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  };

  function enqueue(node) {
    if (!node) return;
    work.push(node);
    schedule();
  }

  function schedule() {
    if (scheduled || !active) return;
    scheduled = true;
    setTimeout(run, 0);
  }

  function run() {
    scheduled = false;
    if (!active) return;
    const deadline = performance.now() + 12;
    const seenFields = new Set();
    let steps = 0;
    while (work.length) {
      const item = work[0];
      if (item instanceof TreeWalker) {
        const n = item.nextNode();
        if (!n) { work.shift(); continue; }
        if (n.nodeType === 3) considerTextNode(n);
        else considerElement(n, seenFields);
      } else {
        work.shift();
        const t = item.nodeType;
        if (t === 3) {
          considerTextNode(item);
        } else if (t === 1 || t === 9 || t === 11) {
          if (t === 1) {
            if (SKIP_TAGS.has(item.tagName)) continue;
            considerElement(item, seenFields);
          }
          work.unshift(document.createTreeWalker(item, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, walkerFilter));
        }
      }
      if ((++steps & 127) === 0 && performance.now() > deadline) break;
    }
    updatePageLanguage();
    flush();
    if (work.length) schedule();
  }

  function updatePageLanguage() {
    if (pageJa) return;
    if (kanaTotal >= PAGE_JA_MIN_KANA && kanaTotal >= PAGE_JA_RATIO * (kanaTotal + hanTotal)) {
      pageJa = true;
      for (const el of pending) targets.add(el);
      pending.clear();
    }
  }

  function flush() {
    if (!targets.size) return;
    const list = [];
    for (const el of targets) if (el.isConnected && !el.hasAttribute(MARK)) list.push(el);
    const batch = targets;
    targets = new Set();

    // Read phase (one style recalculation for the whole batch).
    const decisions = [];
    for (const el of list) {
      const fam = getComputedStyle(el).fontFamily;
      if (!fam || !needsFix(fam, el)) continue;
      // Skip if it simply inherits the font from another element of this batch.
      let p = el.parentElement;
      let inherits = false;
      for (let depth = 0; p && depth < 32; depth++, p = p.parentElement) {
        if (getComputedStyle(p).fontFamily !== fam) break;
        if (batch.has(p)) { inherits = true; break; }
      }
      if (!inherits) decisions.push([el, fam]);
    }
    // Write phase.
    for (const [el, fam] of decisions) apply(el, fam);
  }

  function onMutations(records) {
    if (!active) return;
    const updatedFields = new Set();
    for (const m of records) {
      if (m.type === 'attributes') {
        onFieldAttributeChange(m);
        continue;
      }
      const parent = m.type === 'characterData' ? m.target.parentElement : m.target;
      // A textarea's child text is its default value. Revisit the field as a whole.
      const field = parent?.closest?.('input,textarea');
      if (field) {
        if (field.tagName === 'TEXTAREA') updatedFields.add(field);
      } else if (m.type === 'characterData') {
        work.push(m.target);
      } else {
        for (const n of m.addedNodes) work.push(n);
      }
    }
    for (const field of updatedFields) work.push(field);
    if (work.length) schedule();
  }

  function onInput(e) {
    if (!active) return;
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (!el || !isField(el)) return;
    // A synchronous input event can arrive before the attribute observer callback.
    const records = observer.takeRecords();
    if (records.length) onMutations(records);
    if (el.hasAttribute(MARK)) return;
    considerField(el);
    flush();
  }

  // ---- lifecycle ---------------------------------------------------------------

  function start() {
    mode = S.effectiveMode(settings, siteHost());
    if (mode === 'off') return;
    active = true;
    pageJa = /^ja\b/i.test(document.documentElement ? document.documentElement.getAttribute('lang') || '' : '');
    installFonts();
    observer = new MutationObserver(onMutations);
    observer.observe(document, OBSERVE_OPTS);
    document.addEventListener('input', onInput, true);
    if (document.documentElement) {
      rootObserver = new MutationObserver(checkRoot);
      rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'lang'] });
    }
    enqueue(document.documentElement || document);
  }

  function stop() {
    active = false;
    if (observer) observer.disconnect();
    observer = null;
    if (rootObserver) rootObserver.disconnect();
    rootObserver = null;
    document.removeEventListener('input', onInput, true);
    work = [];
    targets = new Set();
    pending = new Set();
    kanaTotal = 0;
    hanTotal = 0;
    pageJa = false;
    revertAll();
    shadowRoots = new Set();
    removeFonts();
  }

  // Watch <html class/lang> so that a page translated into Japanese by Chrome is
  // treated as a Japanese page right away (short Kanji-only strings included).
  let rootObserver = null;
  function checkRoot() {
    if (!active || pageJa) return;
    const root = document.documentElement;
    if (root && /^ja\b/i.test(root.getAttribute('lang') || '') && (isTranslated() || !kanaTotal || kanaTotal >= hanTotal * PAGE_JA_RATIO)) {
      pageJa = true;
      for (const el of pending) targets.add(el);
      pending.clear();
      schedule();
    }
  }

  let restartTimer = 0;
  function restart() {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(async () => {
      settings = await S.load();
      stop();
      start();
    }, 50);
  }

  async function init() {
    settings = await S.load();
    start();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync') restart();
    });
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.type !== 'jpff:status') return;
      sendResponse({
        host: siteHost(),
        mode,
        active,
        pageJa,
        translated: isTranslated(),
        count: active ? countMarked() : 0,
        faces: faces.map((f) => ({ family: f.family, weight: f.weight, status: f.status }))
      });
    });
  }

  init();
})();
