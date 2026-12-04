// Japanese font candidates, @font-face alias building and font-stack classification.
// Shared by the content script and the popup.
(() => {
  'use strict';

  // Alias families registered with the FontFace API. They are prepended to an
  // element's font-family, and their unicode-range only covers CJK, so Latin
  // text keeps rendering with the site's own font.
  const ALIAS = Object.freeze({
    sans: 'JPFontFix Sans',
    serif: 'JPFontFix Serif'
  });
  const ALIAS_TOKEN = 'JPFontFix';

  const UNICODE_RANGE = [
    'U+2E80-2FDF', // CJK radicals, Kangxi radicals
    'U+3000-303F', // CJK symbols & punctuation (、。「」 etc.)
    'U+3040-309F', // Hiragana
    'U+30A0-30FF', // Katakana
    'U+3190-319F', // Kanbun
    'U+31C0-31FF', // CJK strokes, Katakana phonetic extensions
    'U+3200-33FF', // Enclosed CJK, CJK compatibility
    'U+3400-4DBF', // CJK Ext. A
    'U+4E00-9FFF', // CJK Unified Ideographs
    'U+F900-FAFF', // CJK compatibility ideographs
    'U+FE30-FE4F', // CJK compatibility forms
    'U+FF00-FFEF', // Half-width / full-width forms
    'U+20000-2FA1F', // CJK Ext. B–F, compatibility supplement
    'U+30000-3134F'  // CJK Ext. G
  ].join(', ');

  // local() matches a font's *full name* or *PostScript name*, so each font is
  // listed under several names. `regular` is used for weight 1–549, `bold` for
  // 550–1000 (if no bold face exists, the regular one is used with synthetic bold).
  const CANDIDATES = {
    sans: {
      noto: [
        {
          label: 'Noto Sans JP',
          regular: ['Noto Sans JP', 'Noto Sans JP Regular', 'NotoSansJP-Regular'],
          bold: ['Noto Sans JP Bold', 'NotoSansJP-Bold']
        },
        {
          label: 'Noto Sans CJK JP',
          regular: ['Noto Sans CJK JP', 'Noto Sans CJK JP Regular', 'NotoSansCJKjp-Regular', 'NotoSansCJKJP-Regular'],
          bold: ['Noto Sans CJK JP Bold', 'NotoSansCJKjp-Bold', 'NotoSansCJKJP-Bold']
        },
        {
          label: '源ノ角ゴシック (Source Han Sans)',
          regular: ['Source Han Sans JP', 'Source Han Sans JP Regular', 'SourceHanSansJP-Regular',
            'Source Han Sans', 'Source Han Sans Regular', 'SourceHanSans-Regular'],
          bold: ['Source Han Sans JP Bold', 'SourceHanSansJP-Bold', 'Source Han Sans Bold', 'SourceHanSans-Bold']
        }
      ],
      system: [
        {
          label: 'ヒラギノ角ゴシック',
          regular: ['Hiragino Sans W3', 'HiraginoSans-W3', 'Hiragino Kaku Gothic ProN W3', 'HiraKakuProN-W3',
            'Hiragino Kaku Gothic Pro W3', 'HiraKakuPro-W3'],
          bold: ['Hiragino Sans W6', 'HiraginoSans-W6', 'Hiragino Kaku Gothic ProN W6', 'HiraKakuProN-W6',
            'Hiragino Kaku Gothic Pro W6', 'HiraKakuPro-W6']
        },
        {
          label: '游ゴシック',
          // Windows の Yu Gothic Regular は細すぎるため Medium を優先
          regular: ['Yu Gothic Medium', 'YuGothic-Medium', 'YuGothic Medium', 'YuGo-Medium',
            'Yu Gothic UI', 'YuGothicUI-Regular', 'Yu Gothic Regular', 'YuGothic-Regular'],
          bold: ['Yu Gothic Bold', 'YuGothic-Bold', 'YuGothic Bold', 'YuGo-Bold', 'Yu Gothic UI Bold', 'YuGothicUI-Bold']
        },
        {
          label: 'BIZ UDPゴシック',
          regular: ['BIZ UDPGothic', 'BIZ-UDPGothic', 'BIZ UDPGothic Regular'],
          bold: ['BIZ UDPGothic Bold', 'BIZ-UDPGothic-Bold']
        },
        {
          label: 'メイリオ',
          regular: ['Meiryo', 'Meiryo Regular', 'Meiryo UI', 'MeiryoUI'],
          bold: ['Meiryo Bold', 'Meiryo-Bold', 'Meiryo UI Bold', 'MeiryoUI-Bold']
        },
        {
          label: 'IPA ゴシック',
          regular: ['IPAexGothic', 'IPAPGothic', 'IPAGothic', 'TakaoPGothic', 'TakaoGothic', 'VL PGothic', 'VL-PGothic-Regular'],
          bold: []
        },
        {
          label: 'MS Pゴシック',
          regular: ['MS PGothic', 'MS-PGothic', 'MS Gothic', 'MS-Gothic'],
          bold: []
        }
      ]
    },
    serif: {
      noto: [
        {
          label: 'Noto Serif JP',
          regular: ['Noto Serif JP', 'Noto Serif JP Regular', 'NotoSerifJP-Regular'],
          bold: ['Noto Serif JP Bold', 'NotoSerifJP-Bold']
        },
        {
          label: 'Noto Serif CJK JP',
          regular: ['Noto Serif CJK JP', 'Noto Serif CJK JP Regular', 'NotoSerifCJKjp-Regular', 'NotoSerifCJKJP-Regular'],
          bold: ['Noto Serif CJK JP Bold', 'NotoSerifCJKjp-Bold', 'NotoSerifCJKJP-Bold']
        },
        {
          label: '源ノ明朝 (Source Han Serif)',
          regular: ['Source Han Serif JP', 'Source Han Serif JP Regular', 'SourceHanSerifJP-Regular',
            'Source Han Serif', 'Source Han Serif Regular', 'SourceHanSerif-Regular'],
          bold: ['Source Han Serif JP Bold', 'SourceHanSerifJP-Bold', 'Source Han Serif Bold', 'SourceHanSerif-Bold']
        }
      ],
      system: [
        {
          label: 'ヒラギノ明朝',
          regular: ['Hiragino Mincho ProN W3', 'HiraMinProN-W3', 'Hiragino Mincho Pro W3', 'HiraMinPro-W3'],
          bold: ['Hiragino Mincho ProN W6', 'HiraMinProN-W6', 'Hiragino Mincho Pro W6', 'HiraMinPro-W6']
        },
        {
          label: '游明朝',
          regular: ['Yu Mincho Regular', 'YuMincho-Regular', 'YuMincho Medium', 'YuMin-Medium'],
          bold: ['Yu Mincho Demibold', 'YuMincho-Demibold', 'YuMincho Demibold', 'YuMin-Demibold']
        },
        {
          label: 'BIZ UDP明朝',
          regular: ['BIZ UDPMincho', 'BIZ-UDPMincho', 'BIZ UDPMincho Medium', 'BIZ-UDPMincho-Medium'],
          bold: []
        },
        {
          label: 'IPA 明朝',
          regular: ['IPAexMincho', 'IPAPMincho', 'IPAMincho', 'TakaoPMincho', 'TakaoMincho'],
          bold: []
        },
        {
          label: 'MS P明朝',
          regular: ['MS PMincho', 'MS-PMincho', 'MS Mincho', 'MS-Mincho'],
          bold: []
        }
      ]
    }
  };

  function parseCustom(str) {
    return String(str || '')
      .split(/[,、\n]/)
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }

  /** Candidate groups for one kind, in priority order. */
  function orderedGroups(kind, settings) {
    const c = CANDIDATES[kind];
    const groups = settings.fontPreference === 'system'
      ? [...c.system, ...c.noto]
      : [...c.noto, ...c.system];
    const custom = parseCustom(kind === 'serif' ? settings.customSerif : settings.customSans);
    if (custom.length) groups.unshift({ label: custom[0], regular: custom, bold: custom, custom: true });
    return groups;
  }

  /** Ordered local() names for a face. Serif falls back to sans, bold falls back to regular. */
  function sourceNames(kind, weight, settings) {
    const kinds = kind === 'serif' ? ['serif', 'sans'] : ['sans'];
    const names = [];
    for (const k of kinds) {
      const groups = orderedGroups(k, settings);
      if (weight === 'bold') for (const g of groups) names.push(...g.bold);
      for (const g of groups) names.push(...g.regular);
    }
    return [...new Set(names)];
  }

  function toSrc(names) {
    return names.map((n) => `local("${n.replace(/["\\]/g, '')}")`).join(', ');
  }

  /** Returns the label of the first installed font for `kind`, or null. */
  async function detect(kind, settings) {
    const groups = orderedGroups(kind, settings);
    const results = await Promise.all(groups.map(async (g, i) => {
      try {
        const face = new FontFace(`jpff-probe-${kind}-${i}`, toSrc(g.regular));
        await face.load();
        return true;
      } catch (e) {
        return false;
      }
    }));
    const idx = results.indexOf(true);
    return idx === -1 ? null : groups[idx].label;
  }

  // ---- font-family stack classification -------------------------------------

  const GENERIC = new Set([
    'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
    'ui-monospace', 'ui-rounded', 'emoji', 'math', '-apple-system', 'blinkmacsystemfont', 'initial', 'inherit'
  ]);

  // Fonts whose Han glyphs are Chinese / Korean shaped.
  const NON_JA_RE = new RegExp([
    'pingfang', 'yahei', '雅黑', 'jhenghei', '正黑', 'simsun', 'simhei', 'simkai', 'simfang', '宋体', '宋體', '黑体', '黑體',
    'hiragino sans gb', '冬青', 'heiti', 'songti', 'kaiti', '楷体', '楷體', 'fangsong', '仿宋', 'stheiti', 'stxihei',
    'stsong', 'stkaiti', 'stfangsong', 'lisong', 'lihei', 'lantinghei', 'hannotate', 'hanzipen', 'wawati', 'xingkai',
    'yuanti', '圆体', 'dengxian', '等线', 'mingliu', '明體', 'wenquanyi', 'wqy', 'droid sans fallback', 'ar pl',
    'uming', 'ukai', 'lxgw', '霞鹜', 'malgun', '맑은', 'apple sd gothic', 'applegothic', 'nanum', 'gulim', '굴림',
    'dotum', '돋움', 'batang', '바탕', 'gungsuh', 'noto (?:sans|serif)(?: cjk)? (?:sc|tc|hk|kr)\\b',
    'source han (?:sans|serif) (?:sc|tc|hk|kr|cn|tw|k)\\b', '思源', 'sarasa [a-z ]*(?:sc|tc|cl|hc|k)\\b', 'zcool',
    'ma shan zheng', 'long cang', 'zhi mang xing', 'liu jian mao cao', 'harmonyos sans sc', 'harmonyos sans tc',
    'misans', 'alibaba', 'puhuiti', 'opposans', 'arial unicode', 'microsoft jhenghei'
  ].join('|'), 'i');

  // Fonts that already render Japanese correctly.
  const JA_RE = new RegExp([
    'hiragino', 'ヒラギノ', 'yu ?gothic', '游ゴシック', 'yu ?mincho', '游明朝', 'yugo', 'yumin', 'meiryo', 'メイリオ',
    '^ms ?p?gothic', '^ms ?p?mincho', '^ms ?ui ?gothic', 'ｍｓ', '^osaka', 'noto (?:sans|serif) (?:cjk )?jp',
    '^source han (?:sans|serif)(?: jp)?$', '源ノ', 'biz ?ud', '^ipa', 'takao', '^vl ?p?gothic', 'kozuka', '小塚',
    'm ?plus', 'mplus', 'kosugi', 'sawarabi', 'zen (?:kaku|maru|old|antique|kurenaido)', 'kiwi maru', 'shippori',
    'klee', 'dotgothic', 'rocknroll', 'yomogi', 'hina mincho', 'murecho', 'mochiy', 'kaisei', 'yuji ', 'reggae one',
    'rampart one', 'train one', 'potta one', 'hachi maru', 'yusei', 'new tegomin', 'sarasa [a-z ]*j\\b', 'udev',
    'morisawa', 'a-otf', '^fot-', 'tbud', 'ud ?shin', 'ryumin', 'shin ?go', 'tsukushi', '筑紫', 'genshin', 'genjyuu',
    'line seed jp', 'plex sans jp', 'jp$', ' jp '
  ].join('|'), 'i');

  function splitFamilies(fontFamily) {
    return String(fontFamily || '')
      .split(',')
      .map((s) => s.trim().replace(/^["']|["']$/g, '').trim())
      .filter(Boolean);
  }

  /**
   * Looks at a computed font-family stack and decides which font would most
   * likely render Han characters: 'ja' | 'other' (Chinese/Korean) | 'generic' (browser
   * fallback, depends on lang) | 'alias' (already fixed by us).
   */
  function classifyStack(fontFamily) {
    for (const fam of splitFamilies(fontFamily)) {
      if (fam.includes(ALIAS_TOKEN)) return 'alias';
      const f = fam.toLowerCase();
      if (GENERIC.has(f)) return f === 'fangsong' ? 'other' : 'generic';
      if (NON_JA_RE.test(f)) return 'other';
      if (JA_RE.test(f)) return 'ja';
      // Unknown (usually Latin-only web font): keep looking.
    }
    return 'generic';
  }

  const SANS_HINT_RE = /sans|gothic|ゴシック|hei|黑|黒|yahei|pingfang|arial|helvetica|verdana|meiryo|メイリオ|segoe|roboto|system|tahoma|malgun|dotum|gulim|ui$/i;
  const SERIF_HINT_RE = /serif|mincho|明朝|明體|song|宋|ming|batang|바탕|times|georgia|garamond|baskerville|palatino|cambria|kai|楷|fangsong|仿宋|book|charter/i;

  /** 'serif' or 'sans' depending on what the site asked for. */
  function styleKind(fontFamily) {
    for (const fam of splitFamilies(fontFamily)) {
      const f = fam.toLowerCase();
      if (f.includes(ALIAS_TOKEN.toLowerCase())) continue;
      if (f === 'serif' || f === 'ui-serif') return 'serif';
      if (GENERIC.has(f)) return 'sans';
      if (SANS_HINT_RE.test(f)) return 'sans';
      if (SERIF_HINT_RE.test(f)) return 'serif';
    }
    return 'sans';
  }

  globalThis.JPFF_FONTS = {
    ALIAS, ALIAS_TOKEN, UNICODE_RANGE, CANDIDATES,
    orderedGroups, sourceNames, toSrc, detect, classifyStack, styleKind, splitFamilies
  };
})();
