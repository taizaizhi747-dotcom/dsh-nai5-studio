// ============================================================
// Post-Process Single-Row Glass Dock, Reference Panel & Prompt Chunks Drawer
// Zero-JSX h(...) matching NAI5 Studio Canvas-First Atelier v4.0
// ============================================================

function PostProcessToolbar(props) {
  const {
    hasImage,
    isFavorite,
    busyAction,
    onUpscale,
    onDirector,
    onSendToChat,
    onForkToWorkbench,
    onSendToImg2Img,
    onSendToInpaint,
    onToggleFavorite,
    onCopyImage,
    onReveal,
    onOpenLightbox
  } = props || {};

  const [openMenu, setOpenMenu] = useState(null); // null | 'upscale' | 'director'
  const [defry, setDefry] = useState(0);
  const [colorizePrompt, setColorizePrompt] = useState('');
  const [emotion, setEmotion] = useState('happy');
  const [emotionLevel, setEmotionLevel] = useState('normal');
  const dockRef = useRef(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDocDown = (e) => {
      if (dockRef.current && !dockRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [openMenu]);

  if (!hasImage) return null;

  const isBusy = Boolean(busyAction);
  const isUpscaling = busyAction && busyAction.startsWith('upscale');
  const isDirectorBusy = busyAction && busyAction.startsWith('director:');

  const runUpscale = (scale) => {
    setOpenMenu(null);
    onUpscale && onUpscale(scale);
  };

  const runDirector = (opts) => {
    setOpenMenu(null);
    onDirector && onDirector(opts);
  };

  return h('div', { ref: dockRef, className: 'nai-action-dock' },
    // Primary workflow group
    h('div', { className: 'nai-dock-group' },
      onSendToChat ? h('button', {
        type: 'button',
        className: 'nai5-btn primary xs',
        title: '将此图配方与 Seed 推送至 DSH 对话继续创作',
        onClick: onSendToChat
      }, '💬 送入对话') : null,
      onForkToWorkbench ? h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        title: '接管当前成图的完整提示词与参数至左侧面板',
        onClick: onForkToWorkbench
      }, h(Icon, { name: 'zap', size: 11 }), '回灌配方') : null,
      h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        disabled: isBusy,
        title: '以此作为底图进入图生图微调',
        onClick: () => onSendToImg2Img && onSendToImg2Img()
      }, '图生图'),
      h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        disabled: isBusy,
        title: '涂抹蒙版进行局部重绘',
        onClick: () => onSendToInpaint && onSendToInpaint()
      }, '局部重绘')
    ),

    // Post-process popovers group (upward overlays)
    h('div', { className: 'nai-dock-group' },
      h('div', { className: 'nai-popover-anchor' },
        h('button', {
          type: 'button',
          className: 'nai5-btn xs' + (openMenu === 'upscale' ? ' primary' : ''),
          disabled: isBusy,
          onClick: () => setOpenMenu(m => (m === 'upscale' ? null : 'upscale'))
        }, isUpscaling ? '超分中…' : '✨ 超分 ▾'),
        openMenu === 'upscale' && h('div', { className: 'nai-popover-up is-narrow' },
          h('div', { className: 'nai-popover-up-title' }, 'NovelAI 无损超分'),
          h('button', {
            type: 'button',
            className: 'nai-menu-item',
            onClick: () => runUpscale(2)
          },
            h('strong', null, '2× 清晰放大'),
            h('span', null, '快速倍增分辨率并自动归档')
          ),
          h('button', {
            type: 'button',
            className: 'nai-menu-item',
            onClick: () => runUpscale(4)
          },
            h('strong', null, '4× 极清输出'),
            h('span', null, '双轮精炼，适合超高清海报壁纸')
          )
        )
      ),
      h('div', { className: 'nai-popover-anchor' },
        h('button', {
          type: 'button',
          className: 'nai5-btn xs' + (openMenu === 'director' ? ' primary' : ''),
          disabled: isBusy,
          onClick: () => setOpenMenu(m => (m === 'director' ? null : 'director'))
        }, isDirectorBusy ? '处理中…' : '🎨 导演工具 ▾'),
        openMenu === 'director' && h('div', { className: 'nai-popover-up is-wide' },
          h('div', { className: 'nai-popover-up-head' },
            h('span', { className: 'nai-popover-up-title' }, 'NovelAI 导演辅助引擎'),
            h('label', { className: 'nai-defry-inline' },
              h('span', null, 'Defry ' + defry),
              h('input', {
                type: 'range',
                className: 'nai5-slider',
                min: 0,
                max: 5,
                step: 1,
                value: defry,
                onChange: (e) => setDefry(Number(e.target.value) || 0)
              })
            )
          ),
          h('div', { className: 'nai-director-grid' },
            h('button', { type: 'button', className: 'nai-menu-chip', onClick: () => runDirector({ tool: 'bg-removal', defry }) }, '✂ 一键去背景'),
            h('button', { type: 'button', className: 'nai-menu-chip', onClick: () => runDirector({ tool: 'lineart', defry }) }, '✒ 提取线稿'),
            h('button', { type: 'button', className: 'nai-menu-chip', onClick: () => runDirector({ tool: 'sketch', defry }) }, '✏ 素描草图'),
            h('button', { type: 'button', className: 'nai-menu-chip', onClick: () => runDirector({ tool: 'declutter', defry }) }, '🧹 净屏去字')
          ),
          h('div', { className: 'nai-director-row' },
            h('input', {
              type: 'text',
              className: 'nai-input-mini',
              style: { flex: 1 },
              placeholder: '上色光线/氛围 (如 warm sunset light)...',
              value: colorizePrompt,
              onChange: (e) => setColorizePrompt(e.target.value)
            }),
            h('button', {
              type: 'button',
              className: 'nai5-btn primary xs',
              onClick: () => runDirector({ tool: 'colorize', defry, prompt: colorizePrompt })
            }, 'AI 上色')
          ),
          h('div', { className: 'nai-director-row' },
            h('select', {
              className: 'nai-select-mini',
              value: emotion,
              onChange: (e) => setEmotion(e.target.value)
            },
              ['happy', 'sad', 'angry', 'blush', 'surprised', 'shy', 'smug', 'tears'].map((em) =>
                h('option', { key: em, value: em }, em)
              )
            ),
            h('select', {
              className: 'nai-select-mini',
              value: emotionLevel,
              onChange: (e) => setEmotionLevel(e.target.value)
            },
              ['normal', 'strong', 'slightly_weak', 'weak'].map((lv) =>
                h('option', { key: lv, value: lv }, lv)
              )
            ),
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => runDirector({ tool: 'emotion', defry, emotion, emotionLevel })
            }, '😊 微调表情')
          )
        )
      )
    ),

    // Utility icon group
    h('div', { className: 'nai-dock-group' },
      onToggleFavorite ? h('button', {
        type: 'button',
        className: 'nai5-btn xs' + (isFavorite ? ' is-fav-active' : ''),
        title: isFavorite ? '取消收藏' : '标星收藏此作品',
        onClick: onToggleFavorite
      }, isFavorite ? '★' : '☆') : null,
      onCopyImage ? h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        title: '复制原图到剪贴板',
        onClick: onCopyImage
      }, h(Icon, { name: 'copy', size: 11 })) : null,
      onReveal ? h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        title: '在资源管理器中定位原图',
        onClick: onReveal
      }, h(Icon, { name: 'folder', size: 11 })) : null,
      onOpenLightbox ? h('button', {
        type: 'button',
        className: 'nai5-btn xs',
        title: '打开高清灯箱视图',
        onClick: onOpenLightbox
      }, h(Icon, { name: 'maximize', size: 11 })) : null
    )
  );
}

function ReferencePanel(props) {
  const {
    refTab,
    setRefTab,
    vibeReferences = [],
    setVibeReferences,
    preciseReferences = [],
    setPreciseReferences,
    onUseCurrentCanvas,
    model = 'nai-diffusion-5-full',
    setModel,
    genMode = 'txt2img',
    effort,
    setEffort,
    setSteps
  } = props || {};

  const fileInputRef = useRef(null);
  const isPrecise = refTab === 'precise';
  const isV5 = !String(model || '').includes('4-5') && !String(model || '').includes('4.5');
  const activeList = isPrecise ? preciseReferences : vibeReferences;
  const maxRefs = isPrecise ? 16 : 6;
  const minStrength = isPrecise && isV5 ? 0 : 0.05;
  const maxStrength = isPrecise && isV5 ? 5.0 : 1.0;

  const switchToV45 = () => {
    if (setModel) setModel('nai-diffusion-4-5-full');
    if (effort === 'medium') {
      if (setEffort) setEffort('high');
      if (setSteps) setSteps(28);
    }
  };

  const updateItem = (idx, patch) => {
    const updater = isPrecise ? setPreciseReferences : setVibeReferences;
    updater((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeItem = (idx) => {
    const updater = isPrecise ? setPreciseReferences : setVibeReferences;
    updater((prev) => prev.filter((_, i) => i !== idx));
  };

  const addFiles = (files) => {
    Array.from(files || []).slice(0, maxRefs).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const item = isPrecise
          ? { image: reader.result, name: file.name, type: 'character&style', strength: 1.0, fidelity: 1.0 }
          : { image: reader.result, name: file.name, strength: 0.6, infoExtracted: 1.0 };
        const updater = isPrecise ? setPreciseReferences : setVibeReferences;
        updater((prev) => [...prev, item].slice(0, maxRefs));
      };
      reader.readAsDataURL(file);
    });
  };

  const hasCostumeOnV45 = isPrecise && !isV5 && preciseReferences.some((r) => r && r.type === 'costume');
  const isV5Inpaint = isPrecise && isV5 && genMode === 'inpaint';
  const isV5Vibe = !isPrecise && isV5;

  return h('div', { className: 'nai-ref-panel' },
    h('div', { className: 'nai-ref-tabs' },
      h('button', {
        type: 'button',
        className: 'nai-pill-btn' + (isPrecise ? ' is-active' : ''),
        onClick: () => setRefTab('precise')
      }, (isV5 ? '精准参考 V5 (' : '精准参考 V4.5 (') + preciseReferences.length + '/16)'),
      h('button', {
        type: 'button',
        className: 'nai-pill-btn' + (!isPrecise ? ' is-active' : ''),
        onClick: () => setRefTab('vibe')
      }, '氛围迁移 Vibe (' + vibeReferences.length + '/6)'),
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button',
        className: 'nai-pill-btn',
        onClick: () => fileInputRef.current && fileInputRef.current.click()
      }, '+ 传参考图'),
      onUseCurrentCanvas ? h('button', {
        type: 'button',
        className: 'nai-pill-btn',
        onClick: () => onUseCurrentCanvas(isPrecise ? 'precise' : 'vibe')
      }, '抓当前成图') : null,
      h('input', {
        ref: fileInputRef,
        type: 'file',
        multiple: true,
        accept: 'image/png,image/jpeg,image/webp',
        style: { display: 'none' },
        onChange: (e) => { addFiles(e.target.files); e.target.value = ''; }
      })
    ),
    isV5Inpaint ? h('div', { className: 'nai-ref-hint-row' },
      h('span', { className: 'nai-ref-hint' }, 'NAI V5 局部重绘 (Inpaint) 暂不支持精准参考，请切换至 V4.5 或改用文生图/图生图。'),
      setModel ? h('button', { type: 'button', className: 'nai-pill-btn', onClick: switchToV45 }, '切换 V4.5') : null
    ) : null,
    isV5Vibe ? h('div', { className: 'nai-ref-hint-row' },
      h('span', { className: 'nai-ref-hint' }, '氛围迁移 Vibe 仅支持 NAI V4.5（生成时将自动切至 V4.5）。'),
      setModel ? h('button', { type: 'button', className: 'nai-pill-btn', onClick: switchToV45 }, '立即切换 V4.5') : null
    ) : null,
    hasCostumeOnV45 ? h('div', { className: 'nai-ref-hint-row' },
      h('span', { className: 'nai-ref-hint' }, '「仅服装 costume」为 NAI V5 专属参考类型，V4.5 下请改选其他类型或切回 V5。')
    ) : null,
    isPrecise && !isV5Inpaint ? h('div', { className: 'nai-ref-hint' },
      isV5
        ? 'NAI V5 原生精准参考：支持 0–5 强度、最多 16 张、服装参考与优先相同服装（与氛围迁移互斥）。'
        : 'NAI V4.5 精准参考：支持 0–1 强度与还原度微调（与氛围迁移互斥）。'
    ) : null,
    activeList.length === 0
      ? h('div', { className: 'nai-ref-empty' }, '暂无参考图。上传本地参考图或点击「抓当前成图」，即可微调迁移强度与提取率。')
      : h('div', { className: 'nai-ref-list' },
          activeList.map((ref, idx) => {
            const refType = ref.type || 'character&style';
            const rawStrength = Number(ref.strength ?? (isPrecise ? 1.0 : 0.6));
            const displayStrength = Math.max(minStrength, Math.min(maxStrength, Number.isNaN(rawStrength) ? 1.0 : rawStrength));
            const supportsOutfitToggle = isPrecise && isV5 && (
              refType === 'character' ||
              refType === 'character_mainoutfit' ||
              refType === 'character&style' ||
              refType === 'character&style_anyoutfit'
            );
            const outfitPriorityChecked = refType === 'character_mainoutfit' || refType === 'character&style';
            const toggleOutfitPriority = (checked) => {
              if (refType === 'character' || refType === 'character_mainoutfit') {
                updateItem(idx, { type: checked ? 'character_mainoutfit' : 'character' });
              } else if (refType === 'character&style' || refType === 'character&style_anyoutfit') {
                updateItem(idx, { type: checked ? 'character&style' : 'character&style_anyoutfit' });
              }
            };

            return h('div', { key: idx, className: 'nai-ref-card' },
              h('img', { src: ref.image, className: 'nai-ref-thumb', alt: ref.name || 'ref' }),
              h('div', { className: 'nai-ref-controls' },
                isPrecise
                  ? h('select', {
                      className: 'nai-select-mini',
                      value: refType,
                      onChange: (e) => updateItem(idx, { type: e.target.value })
                    },
                      isV5
                        ? h(React.Fragment, null,
                            h('option', { value: 'character&style' }, '角色 + 画风 (含服装)'),
                            h('option', { value: 'character&style_anyoutfit' }, '角色 + 画风 (自由服装)'),
                            h('option', { value: 'character' }, '仅角色 (自由服装)'),
                            h('option', { value: 'character_mainoutfit' }, '仅角色 (优先相同服装)'),
                            h('option', { value: 'style' }, '仅画风'),
                            h('option', { value: 'costume' }, '服装参考 (V5 专属)')
                          )
                        : h(React.Fragment, null,
                            h('option', { value: 'character&style' }, '角色 + 画风'),
                            h('option', { value: 'character' }, '仅角色'),
                            h('option', { value: 'style' }, '仅画风'),
                            refType === 'costume' ? h('option', { value: 'costume', disabled: true }, '服装参考 (需 V5)') : null,
                            refType === 'character_mainoutfit' ? h('option', { value: 'character_mainoutfit' }, '仅角色 (优先相同服装 → 角色)') : null,
                            refType === 'character&style_anyoutfit' ? h('option', { value: 'character&style_anyoutfit' }, '角色 + 画风 (自由服装 → 角色+画风)') : null
                          )
                    )
                  : null,
                supportsOutfitToggle
                  ? h('label', { className: 'nai-ref-outfit-toggle' },
                      h('input', {
                        type: 'checkbox',
                        checked: outfitPriorityChecked,
                        onChange: (e) => toggleOutfitPriority(e.target.checked)
                      }),
                      h('span', null, '优先相同服装')
                    )
                  : null,
                h('label', { className: 'nai-ref-slider' },
                  h('span', { className: 'nai-ref-slider-head' },
                    h('span', null, '参考强度 ' + displayStrength.toFixed(2)),
                    h('input', {
                      type: 'number',
                      className: 'nai-ref-num-input',
                      min: minStrength,
                      max: maxStrength,
                      step: 0.05,
                      value: displayStrength,
                      onChange: (e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isNaN(v)) {
                          updateItem(idx, { strength: Math.round(Math.max(minStrength, Math.min(maxStrength, v)) * 100) / 100 });
                        }
                      }
                    })
                  ),
                  h('input', {
                    type: 'range',
                    min: minStrength,
                    max: maxStrength,
                    step: 0.05,
                    value: displayStrength,
                    onChange: (e) => updateItem(idx, { strength: Number(e.target.value) })
                  })
                ),
                !(isPrecise && isV5)
                  ? h('label', { className: 'nai-ref-slider' },
                      h('span', null, (isPrecise ? '还原度 ' : '信息提取 ') + Number(isPrecise ? (ref.fidelity ?? 1) : (ref.infoExtracted ?? 1)).toFixed(2)),
                      h('input', {
                        type: 'range',
                        min: 0.05,
                        max: 1.0,
                        step: 0.05,
                        value: isPrecise ? (ref.fidelity ?? 1.0) : (ref.infoExtracted ?? 1.0),
                        onChange: (e) => updateItem(
                          idx,
                          isPrecise ? { fidelity: Number(e.target.value) } : { infoExtracted: Number(e.target.value) }
                        )
                      })
                    )
                  : null
              ),
              h('button', {
                type: 'button',
                className: 'nai-ref-del',
                onClick: () => removeItem(idx),
                title: '移除参考图'
              }, '✕')
            );
          })
        )
  );
}

function PromptChunksDrawer(props) {
  const {
    prompt = '',
    onChangePrompt,
    onRepairSyntax
  } = props || {};

  const chunks = React.useMemo(() => {
    return String(prompt || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [prompt]);

  const bumpChunk = (idx, delta) => {
    const next = [...chunks];
    const current = next[idx];
    const m = current.match(/^(-?\d+(?:\.\d+)?)::(.*?)\s*::$/);
    if (m) {
      const nextWeight = Math.max(-3, Math.min(3, +(parseFloat(m[1]) + delta).toFixed(2)));
      if (Math.abs(nextWeight - 1) < 0.01) {
        next[idx] = m[2].trim();
      } else {
        next[idx] = nextWeight + '::' + m[2].trim() + ' ::';
      }
    } else {
      const nextWeight = delta > 0 ? 1.15 : 0.85;
      next[idx] = nextWeight + '::' + current + ' ::';
    }
    onChangePrompt && onChangePrompt(next.join(', '));
  };

  const removeChunk = (idx) => {
    const next = chunks.filter((_, i) => i !== idx);
    onChangePrompt && onChangePrompt(next.join(', '));
  };

  return h('div', { className: 'nai-chunks-drawer' },
    h('div', { className: 'nai-chunks-head' },
      h('span', { className: 'nai-chunks-title' }, '分段权重滑块 (' + chunks.length + ' 词组)'),
      onRepairSyntax ? h('button', {
        type: 'button',
        className: 'nai-pill-btn',
        onClick: onRepairSyntax
      }, '✨ V5 语法一键修复') : null
    ),
    h('div', { className: 'nai-chunks-list' },
      chunks.map((chunk, idx) =>
        h('div', { key: idx + '_' + chunk.slice(0, 12), className: 'nai-chunk-pill' },
          h('span', { className: 'nai-chunk-text', title: chunk }, chunk),
          h('button', { type: 'button', className: 'nai-chunk-op', onClick: () => bumpChunk(idx, -0.1), title: '降权 -0.1' }, '−'),
          h('button', { type: 'button', className: 'nai-chunk-op', onClick: () => bumpChunk(idx, 0.1), title: '加权 +0.1' }, '+'),
          h('button', { type: 'button', className: 'nai-chunk-op is-del', onClick: () => removeChunk(idx), title: '删除词条' }, '×')
        )
      )
    )
  );
}
