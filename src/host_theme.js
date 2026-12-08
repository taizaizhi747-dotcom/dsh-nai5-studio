const STUDIO_HOST_THEME_STORAGE_KEY = 'dsh_nai5_host_theme_v1';
const STUDIO_HOST_STYLE_ID = 'nai5-host-theme-style';
const STUDIO_HOST_OVERRIDE_SOURCE = 'dsh-nai5-studio/host-theme';

const STUDIO_DSH_TOKENS = Object.freeze({
  '--dsw-alias-bg-base': {
    light: 'rgba(250, 252, 255, 0.28)',
    dark: 'rgba(8, 15, 24, 0.30)'
  },
  '--dsw-specific-sidebar-fill': {
    light: 'rgba(248, 251, 255, 0.68)',
    dark: 'rgba(9, 17, 27, 0.64)'
  },
  '--dsw-alias-bg-layer-1': {
    light: 'rgba(249, 252, 255, 0.74)',
    dark: 'rgba(11, 21, 33, 0.72)'
  },
  '--dsw-alias-bg-layer-2': {
    light: 'rgba(244, 248, 252, 0.78)',
    dark: 'rgba(14, 26, 40, 0.76)'
  },
  '--dsw-alias-bg-layer-3': {
    light: 'rgba(237, 243, 249, 0.84)',
    dark: 'rgba(18, 32, 48, 0.80)'
  },
  '--dsw-alias-bg-module-platform': {
    light: 'rgba(240, 246, 252, 0.72)',
    dark: 'rgba(14, 25, 38, 0.74)'
  },
  '--dsw-alias-bg-overlay': {
    light: 'rgba(248, 251, 254, 0.90)',
    dark: 'rgba(11, 20, 31, 0.88)'
  },
  '--dsw-alias-bg-document-preview': {
    light: 'rgba(242, 247, 252, 0.78)',
    dark: 'rgba(9, 17, 27, 0.78)'
  },
  '--dsw-alias-card-fill': {
    light: 'rgba(251, 253, 255, 0.70)',
    dark: 'rgba(12, 22, 34, 0.62)'
  },
  '--dsw-alias-card-fill-hover': {
    light: 'rgba(255, 255, 255, 0.86)',
    dark: 'rgba(18, 32, 48, 0.76)'
  },
  '--dsw-alias-settings-card-fill': {
    light: 'rgba(249, 252, 255, 0.72)',
    dark: 'rgba(12, 22, 34, 0.68)'
  },
  '--dsw-alias-settings-card-stroke': {
    light: 'rgba(169, 131, 68, 0.28)',
    dark: 'rgba(214, 182, 124, 0.24)'
  },
  '--dsw-alias-button-elevated-fill': {
    light: 'rgba(255, 255, 255, 0.78)',
    dark: 'rgba(18, 30, 44, 0.72)'
  },
  '--dsw-alias-button-floating-hover': {
    light: 'rgba(194, 28, 52, 0.08)',
    dark: 'rgba(212, 36, 61, 0.16)'
  },
  '--dsw-specific-input-major': {
    light: 'rgba(255, 255, 255, 0.80)',
    dark: 'rgba(10, 19, 30, 0.74)'
  },
  '--dsw-specific-login-input': {
    light: 'rgba(250, 252, 255, 0.82)',
    dark: 'rgba(8, 16, 25, 0.72)'
  },
  '--dsw-specific-selector': {
    light: 'rgba(244, 248, 252, 0.76)',
    dark: 'rgba(16, 28, 42, 0.76)'
  },
  '--dsw-menu-surface-fill': {
    light: 'rgba(250, 252, 255, 0.86)',
    dark: 'rgba(10, 19, 30, 0.84)'
  },
  '--dsw-specific-menu': {
    light: 'rgba(250, 252, 255, 0.86)',
    dark: 'rgba(10, 19, 30, 0.84)'
  },
  '--dsw-alias-menu-group-header-fill': {
    light: 'rgba(244, 248, 252, 0.94)',
    dark: 'rgba(14, 25, 38, 0.92)'
  },
  '--dsw-alias-hovercard-bg': {
    light: 'rgba(21, 30, 41, 0.94)',
    dark: 'rgba(11, 20, 30, 0.94)'
  },
  '--dsw-alias-tooltip-bg': {
    light: 'rgba(21, 30, 41, 0.94)',
    dark: 'rgba(11, 20, 30, 0.94)'
  },
  '--dsw-alias-toast-bg': {
    light: 'rgba(21, 30, 41, 0.92)',
    dark: 'rgba(13, 24, 36, 0.92)'
  },
  '--dsw-alias-toast-label': {
    light: '#eff5fa',
    dark: '#eff5fa'
  },
  '--dsw-alias-toast-action': {
    light: '#e84a5f',
    dark: '#e84a5f'
  },
  '--dsw-alias-brand-primary': {
    light: '#c21c34',
    dark: '#e84a5f'
  },
  '--dsw-alias-brand-text': {
    light: '#c21c34',
    dark: '#f3d7a0'
  },
  '--dsw-alias-button-primary-fill': {
    light: '#c21c34',
    dark: '#d4243d'
  },
  '--dsw-alias-button-primary-hover': {
    light: '#d4243d',
    dark: '#e84a5f'
  },
  '--dsw-alias-label-primary-foreground': {
    light: '#ffffff',
    dark: '#ffffff'
  },
  '--dsw-alias-state-business-primary': {
    light: '#c21c34',
    dark: '#e84a5f'
  },
  '--dsw-alias-state-business-tertiary': {
    light: 'rgba(194, 28, 52, 0.12)',
    dark: 'rgba(212, 36, 61, 0.18)'
  },
  '--dsw-alias-brand-primary-new-colorprimary-new-color': {
    light: '#c21c34',
    dark: '#e84a5f'
  },
  '--dsw-alias-trajectory-accent': {
    light: '#c21c34',
    dark: '#e84a5f'
  },
  '--dsw-alias-link': {
    light: '#1d7ec2',
    dark: '#6cc7ff'
  },
  '--dsw-alias-button-info-fill': {
    light: '#c21c34',
    dark: '#d4243d'
  },
  '--dsw-alias-button-info-hover': {
    light: '#d4243d',
    dark: '#e84a5f'
  },
  '--dsw-specific-bubble': {
    light: 'rgba(253, 232, 237, 0.86)',
    dark: 'rgba(84, 20, 35, 0.76)'
  },
  '--dsw-specific-bubble-highlight': {
    light: 'rgba(194, 28, 52, 0.16)',
    dark: 'rgba(212, 36, 61, 0.28)'
  },
  '--dsw-specific-sidebar-nav-item-active': {
    light: 'rgba(194, 28, 52, 0.10)',
    dark: 'rgba(212, 36, 61, 0.16)'
  },
  '--dsw-specific-sidebar-nav-item-active-accent': {
    light: 'rgba(169, 131, 68, 0.16)',
    dark: 'rgba(214, 182, 124, 0.18)'
  },
  '--dsw-alias-interactive-bg-hover': {
    light: 'rgba(21, 36, 56, 0.06)',
    dark: 'rgba(205, 222, 240, 0.08)'
  },
  '--dsw-alias-interactive-bg-active': {
    light: 'rgba(194, 28, 52, 0.12)',
    dark: 'rgba(212, 36, 61, 0.18)'
  },
  '--dsw-alias-interactive-bg-hover-accent': {
    light: 'rgba(169, 131, 68, 0.14)',
    dark: 'rgba(214, 182, 124, 0.16)'
  },
  '--dsw-alias-border-l1': {
    light: 'rgba(48, 72, 98, 0.09)',
    dark: 'rgba(205, 222, 240, 0.08)'
  },
  '--dsw-alias-border-l2': {
    light: 'rgba(48, 72, 98, 0.14)',
    dark: 'rgba(205, 222, 240, 0.14)'
  },
  '--dsw-alias-border-l2-darkmode-thin': {
    light: 'rgba(48, 72, 98, 0.11)',
    dark: 'rgba(205, 222, 240, 0.10)'
  },
  '--dsw-alias-border-l3': {
    light: 'rgba(169, 131, 68, 0.24)',
    dark: 'rgba(214, 182, 124, 0.22)'
  },
  '--dsw-alias-border-l4': {
    light: 'rgba(169, 131, 68, 0.34)',
    dark: 'rgba(214, 182, 124, 0.30)'
  },
  '--dsw-alias-border-selected': {
    light: 'rgba(194, 28, 52, 0.56)',
    dark: 'rgba(232, 74, 95, 0.65)'
  },
  '--dsw-alias-label-primary': {
    light: '#151e29',
    dark: '#eff5fa'
  },
  '--dsw-alias-label-primary-bluish': {
    light: '#151e29',
    dark: '#eff5fa'
  },
  '--dsw-alias-label-secondary': {
    light: '#435569',
    dark: '#bac9d8'
  },
  '--dsw-alias-label-tertiary': {
    light: '#647991',
    dark: '#8aa0b5'
  },
  '--dsw-alias-label-caption': {
    light: '#72859b',
    dark: '#6f8499'
  },
  '--dsw-alias-label-deep-diving': {
    light: '#b41b32',
    dark: '#f28897'
  },
  '--dsw-alias-label-deep-diving-shimmer': {
    light: '#ef7d8d',
    dark: '#ffe0b5'
  },
  '--dsw-alias-markdown-code-block': {
    light: 'rgba(244, 248, 252, 0.72)',
    dark: 'rgba(7, 13, 21, 0.72)'
  },
  '--dsw-alias-markdown-code-block-banner': {
    light: 'rgba(237, 243, 249, 0.86)',
    dark: 'rgba(11, 20, 31, 0.86)'
  },
  '--dsw-alias-markdown-inline-code': {
    light: 'rgba(235, 242, 249, 0.78)',
    dark: 'rgba(18, 32, 48, 0.75)'
  },
  '--dsw-alias-scrollbar-bg-l1': {
    light: 'rgba(169, 131, 68, 0.22)',
    dark: 'rgba(214, 182, 124, 0.24)'
  },
  '--dsw-alias-scrollbar-bg-l2': {
    light: 'rgba(169, 131, 68, 0.30)',
    dark: 'rgba(214, 182, 124, 0.30)'
  },
  '--dsw-alias-scrollbar-hover-l1': {
    light: 'rgba(194, 28, 52, 0.44)',
    dark: 'rgba(232, 74, 95, 0.50)'
  },
  '--dsw-alias-scrollbar-hover-l2': {
    light: 'rgba(194, 28, 52, 0.56)',
    dark: 'rgba(232, 74, 95, 0.62)'
  }
});

const STUDIO_LAYOUT_MODES = [
  { id: 'atelier', label: '悬浮御阁' },
  { id: 'zen', label: '禅意赏画' },
  { id: 'classic', label: '紧致贴边' }
];

function useStudioHostState() {
  const [hostState, setHostState] = useState(() => studioHostTheme.getState());
  useEffect(() => {
    setHostState(studioHostTheme.getState());
    return studioHostTheme.subscribe(setHostState);
  }, []);
  return hostState;
}

function StudioBrandMark({ size = 24 } = {}) {
  const s = Number(size) || 24;
  const gradId = `nai5-seal-grad-${s}`;
  return h('svg', {
    width: s,
    height: s,
    viewBox: '0 0 32 32',
    fill: 'none',
    className: 'nai5-dsh-brand-svg',
    'aria-hidden': 'true'
  },
    h('defs', null,
      h('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '32', y2: '32', gradientUnits: 'userSpaceOnUse' },
        h('stop', { offset: '0%', stopColor: '#e84a5f' }),
        h('stop', { offset: '55%', stopColor: '#c21c34' }),
        h('stop', { offset: '100%', stopColor: '#7a0e1e' })
      )
    ),
    h('rect', { x: 2, y: 2, width: 28, height: 28, rx: 8, fill: `url(#${gradId})`, stroke: '#d6b67c', strokeWidth: 1.3 }),
    h('path', {
      d: 'M16 6.2L17.9 11.4L23.4 9.9L20.1 14.5L25.2 17.5L19.6 18.8L20.9 23.8L16.7 20.6V26.2H15.3V20.6L11.1 23.8L12.4 18.8L6.8 17.5L11.9 14.5L8.6 9.9L14.1 11.4L16 6.2Z',
      fill: '#fff7f0'
    })
  );
}

function StudioBrandName() {
  return h('span', { className: 'nai5-dsh-brand-lockup' },
    h('span', { className: 'nai5-dsh-brand-cn' }, 'NAI5 Studio'),
    h('span', { className: 'nai5-dsh-brand-tag' }, 'ATELIER')
  );
}

function StudioHeroBrandMark({ size = 34, className = '' } = {}) {
  const s = Number(size) || 34;
  return h('span', { className: `nai5-hero-emblem ${className}`.trim(), 'aria-hidden': 'true' },
    h(StudioBrandMark, { size: s })
  );
}

function StudioSidebarFooterDock({ wide = true } = {}) {
  const hostState = useStudioHostState();
  if (!hostState.enabled) return null;

  const openTab = (tab) => {
    if (typeof studioBus !== 'undefined') studioBus.emit({ type: 'OPEN', tab });
  };

  if (!wide) {
    return h('div', { className: 'nai5-side-dock-rail' },
      h('button', {
        type: 'button',
        className: 'nai5-side-rail-btn',
        title: 'NAI5 Studio 绘卷工坊 (Alt + N)',
        onClick: () => openTab('studio')
      }, h(Icon, { name: 'maple', size: 17 })),
      h('button', {
        type: 'button',
        className: 'nai5-side-rail-btn',
        title: '典藏画廊',
        onClick: () => openTab('gallery')
      }, h(Icon, { name: 'grid', size: 17 }))
    );
  }

  const layoutShort = hostState.layoutMode === 'zen' ? '禅意' : (hostState.layoutMode === 'classic' ? '紧致' : '御阁');

  return h('div', { className: 'nai5-side-dock' },
    h('button', {
      type: 'button',
      className: 'nai5-side-dock-primary',
      title: '展开 NAI5 Studio 绘卷工坊 (Alt + N)',
      onClick: () => openTab('studio')
    }, h(Icon, { name: 'maple', size: 13 }), h('span', null, 'NAI5 绘卷工坊')),
    h('div', { className: 'nai5-side-dock-row' },
      h('button', {
        type: 'button',
        className: 'nai5-side-dock-btn',
        title: '浏览本地高清生成画廊',
        onClick: () => openTab('gallery')
      }, h(Icon, { name: 'grid', size: 12 }), h('span', null, '画廊')),
      h('button', {
        type: 'button',
        className: 'nai5-side-dock-btn',
        title: '检索 Danbooru 词库与已挂载法典',
        onClick: () => openTab('codex')
      }, h(Icon, { name: 'book', size: 12 }), h('span', null, '法典')),
      h('button', {
        type: 'button',
        className: 'nai5-side-dock-btn',
        title: '切换 DSH 全局空间布局：悬浮御阁 / 禅意赏画 / 紧致贴边',
        onClick: () => studioHostTheme.cycleLayoutMode()
      }, h(Icon, { name: 'maximize', size: 12 }), h('span', null, layoutShort))
    )
  );
}

function StudioHeroFrame({ hero = false, children } = {}) {
  const hostState = useStudioHostState();
  if (!hostState.enabled || !hero) return children || null;

  const openTab = (tab) => {
    if (typeof studioBus !== 'undefined') studioBus.emit({ type: 'OPEN', tab });
  };
  const curLayout = STUDIO_LAYOUT_MODES.find((m) => m.id === hostState.layoutMode) || STUDIO_LAYOUT_MODES[0];

  return h(React.Fragment, null,
    h('div', { className: 'nai5-hero-eyebrow', 'aria-hidden': 'true' },
      h('span', { className: 'nai5-hero-eyebrow-line' }),
      h('span', { className: 'nai5-hero-eyebrow-text' }, `NAI5 STUDIO · 枫霜御阁 · 《${hostState.sceneTitle}》`),
      h('span', { className: 'nai5-hero-eyebrow-line' })
    ),
    children,
    h('div', { className: 'nai5-hero-dock' },
      h('button', {
        type: 'button',
        className: 'nai5-hero-pill is-accent',
        onClick: () => openTab('studio')
      }, h(Icon, { name: 'maple', size: 13 }), '绘卷工坊'),
      h('button', {
        type: 'button',
        className: 'nai5-hero-pill',
        onClick: () => openTab('gallery')
      }, h(Icon, { name: 'grid', size: 13 }), '典藏画廊'),
      h('button', {
        type: 'button',
        className: 'nai5-hero-pill',
        onClick: () => openTab('codex')
      }, h(Icon, { name: 'book', size: 13 }), '词库法典'),
      h('button', {
        type: 'button',
        className: 'nai5-hero-pill',
        title: '切换下一套枫霜景致',
        onClick: () => studioHostTheme.cycleScene()
      }, h(Icon, { name: 'image', size: 13 }), '换一幅景'),
      h('button', {
        type: 'button',
        className: 'nai5-hero-pill',
        title: '切换空间布局（悬浮御阁 / 禅意赏画 / 紧致贴边）',
        onClick: () => studioHostTheme.cycleLayoutMode()
      }, h(Icon, { name: 'maximize', size: 13 }), curLayout.label)
    )
  );
}

function StudioHeaderCommandCapsule() {
  const hostState = useStudioHostState();
  if (!hostState.enabled) return null;

  const openTab = (tab) => {
    if (typeof studioBus !== 'undefined') studioBus.emit({ type: 'OPEN', tab });
  };
  const layoutShort = hostState.layoutMode === 'zen' ? '禅意' : (hostState.layoutMode === 'classic' ? '紧致' : '御阁');

  return h('div', { className: 'nai5-header-capsule' },
    h('button', {
      type: 'button',
      className: 'nai5-header-cap-btn is-atelier',
      title: '打开 NAI5 Studio 绘卷工坊 (Alt + N)',
      onClick: () => openTab('studio')
    }, h(Icon, { name: 'maple', size: 12 }), h('span', null, '工坊')),
    h('button', {
      type: 'button',
      className: 'nai5-header-cap-btn',
      title: `当前布局: ${layoutShort}（点击切换 御阁 / 禅意 / 紧致）`,
      onClick: () => studioHostTheme.cycleLayoutMode()
    }, h('span', null, layoutShort)),
    h('button', {
      type: 'button',
      className: 'nai5-header-cap-btn',
      title: `切换背景画卷 · 当前：《${hostState.sceneTitle}》`,
      onClick: () => studioHostTheme.cycleScene()
    }, h(Icon, { name: 'image', size: 12 }))
  );
}

const studioHostTheme = (() => {
  const listeners = new Set();
  const commandListeners = new Set();

  const readPrefs = () => {
    const defaults = {
      enabled: false,
      userSet: false,
      replaceBrand: false,
      replaceBrandUserSet: false,
      material: 'liquid',
      layoutMode: 'atelier',
      blurLevel: 'medium',
      petals: false,
      petalsUserSet: false,
      gauze: true,
      intensity: 'balanced',
      hideOrb: false,
      hideOrbUserSet: false
    };
    try {
      if (typeof localStorage === 'undefined') return defaults;
      const raw = JSON.parse(localStorage.getItem(STUDIO_HOST_THEME_STORAGE_KEY) || 'null');
      const savedIntensity = localStorage.getItem('dsh_nai5_bg_intensity_v1');
      const userSet = Boolean(raw && raw.userSet === true);
      const replaceBrandUserSet = Boolean(raw && raw.replaceBrandUserSet === true);
      const petalsUserSet = Boolean(raw && raw.petalsUserSet === true);
      const hideOrbUserSet = Boolean(raw && raw.hideOrbUserSet === true);
      return {
        enabled: raw && typeof raw.enabled === 'boolean' ? raw.enabled : false,
        userSet,
        replaceBrand: raw && typeof raw.replaceBrand === 'boolean' ? raw.replaceBrand : false,
        replaceBrandUserSet,
        material: raw && ['liquid', 'frosted'].includes(raw.material) ? raw.material : 'liquid',
        layoutMode: raw && ['atelier', 'zen', 'classic'].includes(raw.layoutMode) ? raw.layoutMode : 'atelier',
        blurLevel: raw && ['low', 'medium', 'high'].includes(raw.blurLevel) ? raw.blurLevel : 'medium',
        petals: petalsUserSet && typeof raw.petals === 'boolean' ? raw.petals : false,
        petalsUserSet,
        gauze: raw && typeof raw.gauze === 'boolean' ? raw.gauze : true,
        intensity: ['soft', 'balanced', 'vivid'].includes(savedIntensity)
          ? savedIntensity
          : (raw && ['soft', 'balanced', 'vivid'].includes(raw.intensity) ? raw.intensity : 'balanced'),
        hideOrb: hideOrbUserSet && typeof raw.hideOrb === 'boolean' ? raw.hideOrb : false,
        hideOrbUserSet
      };
    } catch (err) {
      warnSilent('hostTheme.read', err);
      return defaults;
    }
  };

  const resolveSceneSnapshot = (isLight) => {
    let scenePref = 'auto';
    let customBgPath = '';
    try {
      if (typeof localStorage !== 'undefined') {
        scenePref = localStorage.getItem('dsh_nai5_scene_pref_v1') || 'auto';
        customBgPath = localStorage.getItem('dsh_nai5_custom_bg_v1') || '';
      }
    } catch {}
    if (scenePref === 'custom' && customBgPath) {
      return { scenePref, bgUrl: getImageUrl(customBgPath, false), bgGradient: '', bgPos: 'center 24%', sceneTitle: '典藏画卷' };
    }
    if (scenePref === 'wallpaper') {
      return { scenePref, bgUrl: '/api/novelai/wallpaper', bgGradient: '', bgPos: 'center 24%', sceneTitle: '本地上传壁纸' };
    }
    const target = scenePref === 'auto'
      ? STUDIO_SCENES.find((s) => s.id === (isLight ? 'dawn-snow' : 'moonblade'))
      : (STUDIO_SCENES.find((s) => s.id === scenePref) || STUDIO_SCENES[0]);
    const scene = target || STUDIO_SCENES[0];
    return {
      scenePref,
      bgUrl: '',
      bgGradient: scene.gradient || '',
      bgPos: scene.pos,
      sceneTitle: scene.title
    };
  };

  const initialLight = detectHostIsLight();
  const initialScene = resolveSceneSnapshot(initialLight);
  const initialPrefs = readPrefs();

  let state = {
    ...initialPrefs,
    isLight: initialLight,
    ...initialScene
  };

  let boundThemeRuntime = null;
  let activeOverrideDisposer = null;
  let boundSlotsService = null;
  let brandSlotDisposers = [];
  let wallpaperChecked = false;

  const persist = () => {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STUDIO_HOST_THEME_STORAGE_KEY, JSON.stringify({
        enabled: Boolean(state.enabled),
        userSet: Boolean(state.userSet),
        replaceBrand: Boolean(state.replaceBrand),
        replaceBrandUserSet: Boolean(state.replaceBrandUserSet),
        material: state.material,
        layoutMode: state.layoutMode,
        blurLevel: state.blurLevel,
        petals: Boolean(state.petals),
        petalsUserSet: Boolean(state.petalsUserSet),
        gauze: Boolean(state.gauze),
        intensity: state.intensity,
        hideOrb: Boolean(state.hideOrb),
        hideOrbUserSet: Boolean(state.hideOrbUserSet)
      }));
    } catch (err) {
      warnSilent('hostTheme.save', err);
    }
  };

  const disposeBrandSlots = () => {
    for (const d of brandSlotDisposers) {
      try { if (typeof d === 'function') d(); } catch {}
    }
    brandSlotDisposers = [];
  };

  const applyBrandSlots = () => {
    if (!boundSlotsService) return;
    if (state.enabled && state.replaceBrand) {
      if (brandSlotDisposers.length > 0) return;
      const defs = [
        ['sidebar.brand.mark', StudioBrandMark],
        ['sidebar.brand.name', StudioBrandName],
        ['conversation.hero.brand.mark', StudioHeroBrandMark]
      ];
      for (const [slotName, Comp] of defs) {
        try {
          const disp = boundSlotsService.inject(slotName, () => boundSlotsService.register({ name: slotName }, Comp));
          if (typeof disp === 'function') brandSlotDisposers.push(disp);
        } catch {}
      }
    } else {
      disposeBrandSlots();
    }
  };

  const applyTokenOverride = () => {
    if (!boundThemeRuntime || typeof boundThemeRuntime.overrideTokens !== 'function') return;
    if (state.enabled) {
      if (!activeOverrideDisposer) {
        activeOverrideDisposer = boundThemeRuntime.overrideTokens(STUDIO_HOST_OVERRIDE_SOURCE, STUDIO_DSH_TOKENS);
      }
    } else if (activeOverrideDisposer) {
      try { activeOverrideDisposer(); } catch {}
      activeOverrideDisposer = null;
    }
  };

  const applyDom = () => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const html = document.documentElement;
    const existingStyle = document.getElementById(STUDIO_HOST_STYLE_ID);
    if (state.enabled) {
      if (!existingStyle && typeof HOST_THEME_CSS === 'string' && document.head) {
        const styleEl = document.createElement('style');
        styleEl.id = STUDIO_HOST_STYLE_ID;
        styleEl.textContent = HOST_THEME_CSS;
        document.head.appendChild(styleEl);
      }
      html.dataset.nai5HostTheme = 'on';
      html.dataset.nai5HostMaterial = state.material || 'liquid';
      html.dataset.nai5HostScheme = state.isLight ? 'light' : 'dark';
      html.dataset.nai5HostLayout = state.layoutMode || 'atelier';
      html.dataset.nai5HostIntensity = state.intensity || 'balanced';
      html.dataset.nai5HostBlur = state.blurLevel || 'medium';
    } else {
      if (existingStyle) existingStyle.remove();
      delete html.dataset.nai5HostTheme;
      delete html.dataset.nai5HostMaterial;
      delete html.dataset.nai5HostScheme;
      delete html.dataset.nai5HostLayout;
      delete html.dataset.nai5HostIntensity;
      delete html.dataset.nai5HostBlur;
    }
  };

  const emit = () => {
    applyDom();
    applyTokenOverride();
    applyBrandSlots();
    const snap = { ...state };
    listeners.forEach((fn) => {
      try { fn(snap); } catch {}
    });
  };

  const maybeProbeWallpaper = () => {
    if (wallpaperChecked || state.scenePref !== 'wallpaper' || typeof fetch !== 'function') return;
    wallpaperChecked = true;
    fetch('/api/novelai/wallpaper', { method: 'HEAD' })
      .then((res) => {
        if (!res.ok && state.scenePref === 'wallpaper') {
          const fallback = resolveSceneSnapshot(state.isLight);
          state = { ...state, ...fallback, scenePref: 'auto' };
          emit();
        }
      })
      .catch(() => {});
  };

  return {
    getState() {
      return { ...state };
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    subscribeCommand(fn) {
      commandListeners.add(fn);
      return () => commandListeners.delete(fn);
    },
    applyServerDefaults(cfg = {}) {
      if (!cfg || typeof cfg !== 'object') return;
      let changed = false;
      const next = { ...state };
      if (!state.userSet && typeof cfg.enabled === 'boolean' && next.enabled !== cfg.enabled) {
        next.enabled = cfg.enabled;
        changed = true;
      }
      if (!state.replaceBrandUserSet && typeof cfg.replaceBrand === 'boolean' && next.replaceBrand !== cfg.replaceBrand) {
        next.replaceBrand = cfg.replaceBrand;
        changed = true;
      }
      if (changed) {
        state = next;
        emit();
      }
    },
    update(patch) {
      if (!patch || typeof patch !== 'object') return;
      const nextPatch = { ...patch };
      if (Object.prototype.hasOwnProperty.call(patch, 'enabled')) nextPatch.userSet = true;
      if (Object.prototype.hasOwnProperty.call(patch, 'replaceBrand')) nextPatch.replaceBrandUserSet = true;
      if (Object.prototype.hasOwnProperty.call(patch, 'petals')) nextPatch.petalsUserSet = true;
      if (Object.prototype.hasOwnProperty.call(patch, 'hideOrb')) nextPatch.hideOrbUserSet = true;
      state = { ...state, ...nextPatch };
      persist();
      emit();
    },
    cycleLayoutMode() {
      const order = ['atelier', 'zen', 'classic'];
      const next = order[(order.indexOf(state.layoutMode) + 1) % order.length];
      state = { ...state, layoutMode: next };
      persist();
      emit();
      return next;
    },
    cycleScene() {
      const curId = state.scenePref === 'auto'
        ? (state.isLight ? 'dawn-snow' : 'moonblade')
        : state.scenePref;
      const idx = STUDIO_SCENES.findIndex((s) => s.id === curId);
      const nextScene = STUDIO_SCENES[(idx + 1) % STUDIO_SCENES.length] || STUDIO_SCENES[0];
      this.requestSceneChange(nextScene.id);
      return nextScene.id;
    },
    syncFromStudio(info = {}) {
      const nextBgUrl = info.bgUrl !== undefined ? info.bgUrl : state.bgUrl;
      const nextBgGradient = info.bgGradient !== undefined ? info.bgGradient : state.bgGradient;
      const next = {
        bgUrl: nextBgUrl,
        bgGradient: nextBgUrl ? '' : nextBgGradient,
        bgPos: info.bgPos || state.bgPos,
        sceneTitle: info.sceneTitle || state.sceneTitle,
        scenePref: info.scenePref || state.scenePref,
        intensity: ['soft', 'balanced', 'vivid'].includes(info.intensity) ? info.intensity : state.intensity,
        isLight: typeof info.isLight === 'boolean' ? info.isLight : state.isLight
      };
      if (
        next.bgUrl === state.bgUrl &&
        next.bgGradient === state.bgGradient &&
        next.bgPos === state.bgPos &&
        next.sceneTitle === state.sceneTitle &&
        next.scenePref === state.scenePref &&
        next.intensity === state.intensity &&
        next.isLight === state.isLight
      ) {
        return;
      }
      state = { ...state, ...next };
      emit();
    },
    requestSceneChange(sceneId) {
      const nextId = sceneId || 'auto';
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem('dsh_nai5_scene_pref_v1', nextId);
      } catch {}
      const resolved = resolveSceneSnapshot(state.isLight);
      state = { ...state, ...resolved, scenePref: nextId };
      emit();
      commandListeners.forEach((fn) => {
        try { fn({ type: 'SET_SCENE', sceneId: nextId }); } catch {}
      });
    },
    requestIntensityChange(level) {
      if (!['soft', 'balanced', 'vivid'].includes(level)) return;
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem('dsh_nai5_bg_intensity_v1', level);
      } catch {}
      state = { ...state, intensity: level };
      persist();
      emit();
      commandListeners.forEach((fn) => {
        try { fn({ type: 'SET_INTENSITY', intensity: level }); } catch {}
      });
    },
    bindSlots(slotsService) {
      boundSlotsService = slotsService || null;
      applyBrandSlots();
      return () => {
        disposeBrandSlots();
        boundSlotsService = null;
      };
    },
    bindThemeService(themeRuntime, themeCtx) {
      boundThemeRuntime = themeRuntime || null;
      const syncScheme = (snapshot) => {
        const nextIsLight = snapshot && snapshot.active
          ? snapshot.active.colorScheme === 'light'
          : detectHostIsLight();
        const scenePatch = state.scenePref === 'auto' ? resolveSceneSnapshot(nextIsLight) : {};
        state = { ...state, isLight: nextIsLight, ...scenePatch };
        emit();
      };

      if (themeRuntime && typeof themeRuntime.getTheme === 'function') {
        try { syncScheme(themeRuntime.getTheme()); } catch {}
      } else {
        emit();
      }
      maybeProbeWallpaper();

      let offChange = null;
      if (themeCtx && typeof themeCtx.on === 'function') {
        offChange = themeCtx.on('theme/change', syncScheme);
      }

      return () => {
        if (typeof offChange === 'function') {
          try { offChange(); } catch {}
        }
        if (activeOverrideDisposer) {
          try { activeOverrideDisposer(); } catch {}
          activeOverrideDisposer = null;
        }
        boundThemeRuntime = null;
        if (typeof document !== 'undefined' && document.documentElement) {
          delete document.documentElement.dataset.nai5HostTheme;
          delete document.documentElement.dataset.nai5HostMaterial;
          delete document.documentElement.dataset.nai5HostScheme;
          delete document.documentElement.dataset.nai5HostLayout;
          delete document.documentElement.dataset.nai5HostIntensity;
          delete document.documentElement.dataset.nai5HostBlur;
          const styleEl = document.getElementById(STUDIO_HOST_STYLE_ID);
          if (styleEl) styleEl.remove();
        }
      };
    }
  };
})();

function StudioHostBackdrop() {
  const hostState = useStudioHostState();
  if (!hostState.enabled) return null;

  const resolvedBg = hostState.bgUrl ? `url("${hostState.bgUrl}")` : (hostState.bgGradient || '');
  const artStyle = (resolvedBg || hostState.bgPos)
    ? {
        ...(resolvedBg ? { backgroundImage: resolvedBg } : {}),
        ...(hostState.bgPos ? { backgroundPosition: hostState.bgPos } : {})
      }
    : undefined;

  return h('div', { id: 'nai5-host-backdrop', 'aria-hidden': 'true' },
    h('div', { className: 'nai5-host-bg-art', style: artStyle }),
    h('div', { className: 'nai5-host-bg-veil' }),
    hostState.gauze && h('div', { className: 'nai5-host-gauze' }),
    hostState.petals && h('div', { className: 'nai5-host-petals' },
      STUDIO_PARTICLES.slice(0, 10).map((p, i) =>
        h('div', {
          key: i,
          className: `nai5-host-petal ${p.kind === 'snow' ? 'is-snow' : 'is-maple'}`,
          style: { left: p.left, animationDelay: p.delay, animationDuration: p.dur }
        }, h(Icon, { name: p.kind === 'snow' ? 'snowflake' : 'maple', size: p.size }))
      )
    )
  );
}

function StudioHostThemeSettingsCard() {
  const hostState = useStudioHostState();

  return h('div', { className: 'nai5-dsh-settings-card' },
    h('div', { className: 'nai5-dsh-settings-head' },
      h('div', { className: 'nai5-dsh-settings-title' },
        h('span', { className: 'nai5-dsh-settings-seal' }, 'N5'),
        h('div', null,
          h('div', { style: { fontSize: '13px', fontWeight: 700, color: 'var(--dsw-alias-label-primary)' } }, 'NAI5 Studio · DSH 全局界面改造'),
          h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' } },
            hostState.enabled
              ? `已开启 · 画卷《${hostState.sceneTitle}》 · 枫霜液态玻璃全域重塑`
              : '已关闭（当前保持 DSH 原生外观与布局，仅保留独立悬浮球/工作台）'
          )
        )
      ),
      h('button', {
        type: 'button',
        className: `nai5-dsh-pill ${hostState.enabled ? 'active' : ''}`,
        onClick: () => studioHostTheme.update({ enabled: !hostState.enabled })
      }, hostState.enabled ? '全局改造：已开启' : '开启 DSH 界面改造')
    ),

    hostState.enabled && h(React.Fragment, null,
      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '空间布局'),
        h('div', { className: 'nai5-dsh-pill-group' },
          STUDIO_LAYOUT_MODES.map((m) =>
            h('button', {
              key: m.id,
              type: 'button',
              className: `nai5-dsh-pill ${hostState.layoutMode === m.id ? 'active' : ''}`,
              onClick: () => studioHostTheme.update({ layoutMode: m.id })
            }, m.label)
          )
        )
      ),

      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '画卷通透'),
        h('div', { className: 'nai5-dsh-pill-group' },
          [
            { id: 'soft', label: '静谧' },
            { id: 'balanced', label: '平衡' },
            { id: 'vivid', label: '浓映' }
          ].map((lv) =>
            h('button', {
              key: lv.id,
              type: 'button',
              className: `nai5-dsh-pill ${hostState.intensity === lv.id ? 'active' : ''}`,
              onClick: () => studioHostTheme.requestIntensityChange(lv.id)
            }, lv.label)
          )
        )
      ),

      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '玻璃材质'),
        h('div', { className: 'nai5-dsh-pill-group' },
          [
            { id: 'liquid', label: '液态玻璃' },
            { id: 'frosted', label: '柔雾磨砂' }
          ].map((mat) =>
            h('button', {
              key: mat.id,
              type: 'button',
              className: `nai5-dsh-pill ${(hostState.material || 'liquid') === mat.id ? 'active' : ''}`,
              onClick: () => studioHostTheme.update({ material: mat.id })
            }, mat.label)
          )
        )
      ),

      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '磨砂模糊'),
        h('div', { className: 'nai5-dsh-pill-group' },
          [
            { id: 'low', label: '清透' },
            { id: 'medium', label: '柔和' },
            { id: 'high', label: '浓霜' }
          ].map((bl) =>
            h('button', {
              key: bl.id,
              type: 'button',
              className: `nai5-dsh-pill ${hostState.blurLevel === bl.id ? 'active' : ''}`,
              onClick: () => studioHostTheme.update({ blurLevel: bl.id })
            }, bl.label)
          )
        )
      ),

      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '氛围与品牌'),
        h('div', { className: 'nai5-dsh-pill-group' },
          h('button', {
            type: 'button',
            className: `nai5-dsh-pill ${hostState.petals ? 'active' : ''}`,
            onClick: () => studioHostTheme.update({ petals: !hostState.petals })
          }, hostState.petals ? '✓ 落枫飞雪' : '落枫飞雪'),
          h('button', {
            type: 'button',
            className: `nai5-dsh-pill ${hostState.gauze ? 'active' : ''}`,
            onClick: () => studioHostTheme.update({ gauze: !hostState.gauze })
          }, hostState.gauze ? '✓ 金线菱纱' : '金线菱纱'),
          h('button', {
            type: 'button',
            className: `nai5-dsh-pill ${hostState.replaceBrand ? 'active' : ''}`,
            title: '开启后将 DSH 左侧边栏和新建对话页品牌标识替换为 NAI5 Studio',
            onClick: () => studioHostTheme.update({ replaceBrand: !hostState.replaceBrand })
          }, hostState.replaceBrand ? '✓ 替换宿主品牌' : '保留原品牌'),
          h('button', {
            type: 'button',
            className: `nai5-dsh-pill ${!hostState.hideOrb ? 'active' : ''}`,
            title: '启用全局改造时可选择隐藏右下角悬浮球（侧栏与顶栏均有快捷入口）',
            onClick: () => studioHostTheme.update({ hideOrb: !hostState.hideOrb })
          }, hostState.hideOrb ? '悬浮球：自动隐身' : '悬浮球：桌面常驻')
        )
      ),

      h('div', { className: 'nai5-dsh-settings-row' },
        h('span', null, '背景画卷'),
        h('div', { className: 'nai5-dsh-pill-group' },
          h('button', {
            type: 'button',
            className: `nai5-dsh-pill ${hostState.scenePref === 'auto' ? 'active' : ''}`,
            onClick: () => studioHostTheme.requestSceneChange('auto')
          }, '随明暗自动'),
          STUDIO_SCENES.map((sc) =>
            h('button', {
              key: sc.id,
              type: 'button',
              className: `nai5-dsh-pill ${hostState.scenePref === sc.id ? 'active' : ''}`,
              onClick: () => studioHostTheme.requestSceneChange(sc.id)
            }, sc.title)
          ),
          h('button', {
            type: 'button',
            className: 'nai5-dsh-pill',
            onClick: () => {
              if (typeof studioBus !== 'undefined') studioBus.emit({ type: 'OPEN', tab: 'studio' });
            }
          }, '打开工坊上传壁纸')
        )
      )
    )
  );
}
