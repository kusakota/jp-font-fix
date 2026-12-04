// Shared settings helpers (content script + popup).
(() => {
  'use strict';

  const DEFAULTS = Object.freeze({
    // 拡張機能全体の ON/OFF
    enabled: true,
    // 'auto'   : かなを含む文章（と日本語ページ内の漢字）だけを日本語フォントにする
    // 'always' : すべての漢字を日本語フォントにする（中国語を読まない人向け）
    mode: 'auto',
    // 'noto'   : Noto Sans JP / Noto Serif JP 系を優先
    // 'system' : OS 標準フォント（ヒラギノ / 游ゴシック / メイリオ等）を優先
    fontPreference: 'noto',
    // ユーザー指定フォント（カンマ区切り、最優先）
    customSans: '',
    customSerif: '',
    // 置き換えた要素に lang="ja" を付ける
    setLang: true,
    // サイト側が日本語フォントを指定していても上書きする
    overrideJapaneseFonts: false,
    // { [hostname]: 'always' | 'off' }
    siteRules: {}
  });

  async function load() {
    try {
      const stored = await chrome.storage.sync.get(null);
      return { ...DEFAULTS, ...stored, siteRules: { ...(stored.siteRules || {}) } };
    } catch (e) {
      return { ...DEFAULTS, siteRules: {} };
    }
  }

  function save(patch) {
    return chrome.storage.sync.set(patch);
  }

  /** 'off' | 'auto' | 'always' */
  function effectiveMode(settings, host) {
    if (!settings.enabled) return 'off';
    const rule = host ? settings.siteRules[host] : undefined;
    if (rule === 'off') return 'off';
    if (rule === 'always') return 'always';
    return settings.mode === 'always' ? 'always' : 'auto';
  }

  globalThis.JPFF_SETTINGS = { DEFAULTS, load, save, effectiveMode };
})();
