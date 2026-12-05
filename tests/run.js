// Loads the unpacked extension in Chromium and checks which platform fonts actually
// render each test element (via DevTools CSS.getPlatformFontsForNode).
//
// Usage: node tests/run.js
// Needs Playwright with Chromium, and the fonts "IPAPGothic" (Japanese) and
// "WenQuanYi Zen Hei" (Chinese) installed (Debian/Ubuntu: fonts-ipafont-gothic fonts-wqy-zenhei).
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');

const JA = /IPA/;
const ZH = /WenQuanYi/;
const jaOnly = (f) => JA.test(f) && !ZH.test(f);

(async () => {
  const root = path.resolve(__dirname, '..');
  const server = http.createServer((req, res) => {
    const file = path.join(__dirname, path.basename(req.url.split('?')[0]) || 'fixture.html');
    if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(file));
  }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'jpff-')), {
    headless: true,
    channel: 'chromium', // full Chromium (the headless shell cannot load extensions)
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });

  let failed = 0;
  async function check(page, label, checks) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root: doc } = await cdp.send('DOM.getDocument', { depth: -1 });
    console.log(`\n== ${label}`);
    for (const [sel, ok, desc] of checks) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.nodeId, selector: sel });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      const f = fonts.map((x) => `${x.familyName}(${x.glyphCount})`).join(', ');
      const pass = ok(f);
      if (!pass) failed++;
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${sel.padEnd(24)} ${desc}\n      → ${f}`);
    }
    await cdp.detach();
  }

  // Markers exercise the content script without requiring specific platform fonts.
  async function checkMarks(page, label, checks) {
    const marks = await page.evaluate((ids) => Object.fromEntries(ids.map((id) =>
      [id, document.getElementById(id)?.hasAttribute('data-jpff')])), checks.map(([id]) => id));
    console.log(`\n== ${label}`);
    for (const [id, expected, desc] of checks) {
      const pass = marks[id] === expected;
      if (!pass) failed++;
      console.log(`${pass ? 'PASS' : 'FAIL'}  #${id.padEnd(23)} ${desc} (marked: ${marks[id]})`);
    }
  }

  // 1. Mixed page (auto mode)
  const p1 = await ctx.newPage();
  await p1.goto(`${base}/fixture.html`);
  await p1.waitForTimeout(1200);
  await check(p1, 'fixture.html (auto mode)', [
    ['#ja', jaOnly, 'kana text in lang=zh-CN → Japanese font'],
    ['#zh', (f) => ZH.test(f) && !JA.test(f), 'Chinese text is left alone'],
    ['#mixed', (f) => jaOnly(f) && /DejaVu/.test(f), 'Latin keeps the site font'],
    ['#boldInner', jaOnly, 'bold text'],
    ['#already', (f) => /IPAPGothic/.test(f), 'site-specified Japanese font is kept'],
    ['#dynItem', jaOnly, 'dynamically added element']
  ]);

  await checkMarks(p1, 'fixture.html form fields', [
    ['fieldText', true, 'text field with a Japanese value'],
    ['fieldTyped', true, 'Japanese typed into a text field'],
    ['fieldEmailPh', true, 'email field with a Japanese placeholder'],
    ['fieldEmail', false, 'email field value is not read'],
    ['fieldPassword', false, 'password field is excluded'],
    ['fieldPwTyped', false, 'typing into a password field is ignored'],
    ['fieldToggle', false, 'password field switched to type=text stays excluded'],
    ['fieldOtp', false, 'autocomplete=one-time-code is excluded'],
    ['fieldCard', false, 'autocomplete=cc-* is excluded'],
    ['fieldOtpArea', false, 'textarea with autocomplete=one-time-code is excluded']
  ]);

  // 2. Page "translated" into Japanese by Chrome
  const p2 = await ctx.newPage();
  await p2.goto(`${base}/translated.html`);
  await p2.waitForTimeout(500);
  await p2.evaluate(() => window.translate());
  await p2.waitForTimeout(800);
  await check(p2, 'translated.html (simulated Chrome translation)', [
    ['#title font font', jaOnly, 'kanji-only heading "概要"'],
    ['#body1 font font', (f) => jaOnly(f), 'translated paragraph'],
    ['#serifHead font font', jaOnly, 'serif heading'],
    ['#generic font font', jaOnly, 'generic sans-serif stack']
  ]);
  const marked = await p2.evaluate(() => [...document.querySelectorAll('[data-jpff]')]
    .map((e) => `${e.closest('[id]').id} ${e.tagName} [${e.getAttribute('data-jpff')}] ${e.style.fontFamily}`));
  console.log('\nmarked on translated page:\n  ' + marked.join('\n  '));

  // 3. Form privacy and language detection on a page with fewer than 20 kana.
  const p3 = await ctx.newPage();
  await p3.goto(`${base}/privacy.html`);
  await p3.locator('#ready[data-jpff]').waitFor();
  await p3.evaluate(() => document.body.append(document.getElementById('contextCases').content.cloneNode(true)));
  await p3.locator('#placeholder[data-jpff]').waitFor();
  await checkMarks(p3, 'privacy.html block and page language', [
    ['sensitiveDefault', false, 'sensitive textarea is excluded'],
    ['sensitiveNeighbor', false, 'sensitive default text does not contribute kana to the parent label'],
    ['publicNeighbor', true, 'ordinary text still contributes kana to the parent label'],
    ['independentHan', false, 'textarea placeholder does not count twice toward page language']
  ]);

  await p3.evaluate(() => document.body.append(document.getElementById('mutationCases').content.cloneNode(true)));
  await p3.locator('#becomesPassword[data-jpff]').waitFor();
  await p3.evaluate(() => {
    document.getElementById('becomesPassword').type = 'password';
    document.getElementById('pendingPassword').type = 'password';
    document.getElementById('revealedPassword').type = 'password';
  });
  await p3.evaluate(() => {
    const type = (field) => {
      field.value = 'かな';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const revealed = document.getElementById('revealedPassword');
    revealed.type = 'text';
    type(revealed);

    const transient = document.getElementById('temporaryPassword');
    transient.type = 'password';
    transient.type = 'text';
    type(transient);

    const otp = document.getElementById('temporaryOtp');
    otp.autocomplete = 'section-test one-time-code';
    otp.removeAttribute('autocomplete');
    type(otp);

    document.getElementById('updatedDefault').firstChild.data = 'かな';
    document.getElementById('updatedChild').textContent = 'かな';

    const japanese = document.createElement('p');
    japanese.textContent = 'あいうえおかきくけこさしすせそたちつてと';
    document.body.append(japanese);
  });
  await p3.locator('#updatedChild[data-jpff]').waitFor();
  await p3.locator('#independentHan[data-jpff]').waitFor();
  await checkMarks(p3, 'privacy.html field mutations', [
    ['becomesPassword', false, 'existing changes are removed when a field becomes sensitive'],
    ['pendingPassword', false, 'a sensitive field is removed from pending page-language checks'],
    ['revealedPassword', false, 'a field that became a password stays excluded after reveal'],
    ['temporaryPassword', false, 'a synchronous password toggle stays excluded'],
    ['temporaryOtp', false, 'synchronous autocomplete changes stay excluded'],
    ['updatedDefault', true, 'ordinary textarea character-data updates are checked'],
    ['updatedChild', true, 'ordinary textarea child-list updates are checked']
  ]);
  const fieldRestored = await p3.locator('#becomesPassword').evaluate((field) =>
    field.lang === 'en' && field.style.fontFamily === '"Microsoft YaHei"'
      && field.style.getPropertyPriority('font-family') === 'important');
  if (!fieldRestored) failed++;
  console.log(`${fieldRestored ? 'PASS' : 'FAIL'}  #becomesPassword        original font, priority and lang restored`);

  await ctx.close();
  server.close();
  process.exit(failed ? 1 : 0);
})();
