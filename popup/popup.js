(() => {
  'use strict';

  const S = globalThis.JPFF_SETTINGS;
  const F = globalThis.JPFF_FONTS;
  const $ = (id) => document.getElementById(id);

  const MODE_HINT = {
    auto: 'ひらがな・カタカナを含む文章と、日本語と判定されたページの漢字を置き換えます。中国語のページには影響しません。',
    always: 'すべての漢字を日本語フォントで表示します。中国語のページも日本語字形になります。'
  };

  let settings = null;
  let tab = null;
  let host = '';

  function radio(name, value) {
    const el = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (el) el.checked = true;
  }

  function onRadio(name, fn) {
    document.querySelectorAll(`input[name="${name}"]`).forEach((el) => {
      el.addEventListener('change', () => el.checked && fn(el.value));
    });
  }

  function render() {
    $('enabled').checked = settings.enabled;
    document.body.classList.toggle('disabled', !settings.enabled);
    radio('mode', settings.mode);
    radio('pref', settings.fontPreference);
    radio('site', settings.siteRules[host] || 'default');
    $('modeHint').textContent = MODE_HINT[settings.mode] || '';
    $('customSans').value = settings.customSans;
    $('customSerif').value = settings.customSerif;
    $('setLang').checked = settings.setLang;
    $('overrideJapaneseFonts').checked = settings.overrideJapaneseFonts;
  }

  async function save(patch) {
    Object.assign(settings, patch);
    render();
    await S.save(patch);
    detectFonts();
    setTimeout(refreshStatus, 400);
  }

  async function detectFonts() {
    const [sans, serif] = await Promise.all([F.detect('sans', settings), F.detect('serif', settings)]);
    setDetected($('detSans'), sans);
    setDetected($('detSerif'), serif || (sans ? `${sans}（代用）` : null));
  }

  function setDetected(el, label) {
    el.textContent = label || '日本語フォントが見つかりません';
    el.classList.toggle('missing', !label);
  }

  async function refreshStatus() {
    const st = $('status');
    st.classList.remove('on');
    if (!tab || !/^(https?|file):/.test(tab.url || '')) {
      st.textContent = 'このページでは動作しません';
      return;
    }
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'jpff:status' }, { frameId: 0 });
      if (!res) throw new Error('no response');
      if (!res.active) {
        st.textContent = '無効になっています';
      } else {
        st.classList.add('on');
        const modeText = res.mode === 'always' ? 'すべての漢字' : '自動判定';
        const page = res.translated ? '・翻訳ページ' : (res.pageJa ? '・日本語ページ' : '');
        st.textContent = `適用中（${modeText}${page}）: ${res.count} 要素を置き換え`;
      }
    } catch (e) {
      st.textContent = 'ページを再読み込みすると有効になります';
    }
  }

  async function init() {
    settings = await S.load();
    try {
      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      host = tab && /^https?:/.test(tab.url || '') ? new URL(tab.url).hostname : '';
    } catch (e) {
      host = '';
    }
    $('host').textContent = host || '—';
    if (!host) $('siteCard').querySelector('.seg').style.display = 'none';
    render();
    detectFonts();
    refreshStatus();

    $('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
    onRadio('mode', (v) => save({ mode: v }));
    onRadio('pref', (v) => save({ fontPreference: v }));
    onRadio('site', (v) => {
      const siteRules = { ...settings.siteRules };
      if (v === 'default') delete siteRules[host];
      else siteRules[host] = v;
      save({ siteRules });
    });
    $('setLang').addEventListener('change', (e) => save({ setLang: e.target.checked }));
    $('overrideJapaneseFonts').addEventListener('change', (e) => save({ overrideJapaneseFonts: e.target.checked }));
    for (const id of ['customSans', 'customSerif']) {
      $(id).addEventListener('change', (e) => save({ [id]: e.target.value.trim() }));
    }
  }

  init();
})();
