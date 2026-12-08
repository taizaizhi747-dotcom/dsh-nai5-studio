function LightboxOverlay({
  lightboxRef,
  activeItem,
  previewIndex,
  displayedRecords,
  zoomScale,
  setZoomScale,
  panOffset,
  isPanning,
  isFullscreen,
  showInspector,
  setShowInspector,
  fullLoaded,
  setFullLoaded,
  closeLightbox,
  handlePrev,
  handleNext,
  resetZoom,
  toggleFullscreen,
  handleWheel,
  handleMouseDown,
  handleDragStart,
  sendToChatComposer,
  handleForkToWorkbench,
  onToggleFavorite,
  onSetAsBackdrop,
  onUpscale,
  onDirector,
  onSendToImg2Img,
  onSendToInpaint,
  copyFullParams,
  copyToClipboard,
  copyImageToClipboard,
  handleRevealInExplorer,
  handleDeleteImage,
  isMobileViewport = false
}) {
  const touchStartRef = useRef(null);
  const ctxMenuRef = useRef(null);
  const toolsAnchorRef = useRef(null);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);

  const imgPath = activeItem ? (activeItem.source_path || activeItem.filePath || '') : '';

  useEffect(() => {
    setCtxMenu(null);
    setToolsMenuOpen(false);
  }, [imgPath]);

  useEffect(() => {
    if (!ctxMenu && !toolsMenuOpen) return undefined;
    const onDown = (e) => {
      if (ctxMenuRef.current && ctxMenuRef.current.contains(e.target)) return;
      if (toolsAnchorRef.current && toolsAnchorRef.current.contains(e.target)) return;
      setCtxMenu(null);
      setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [ctxMenu, toolsMenuOpen]);

  useEffect(() => {
    if (!activeItem) return undefined;
    const onCaptureKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape' && (ctxMenu || toolsMenuOpen)) {
        e.preventDefault();
        e.stopPropagation();
        setCtxMenu(null);
        setToolsMenuOpen(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        const sel = typeof window !== 'undefined' && window.getSelection ? String(window.getSelection() || '') : '';
        if (!sel && imgPath && copyImageToClipboard) {
          e.preventDefault();
          copyImageToClipboard(imgPath);
        }
      }
    };
    window.addEventListener('keydown', onCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', onCaptureKeyDown, true);
  }, [activeItem, ctxMenu, toolsMenuOpen, imgPath, copyImageToClipboard]);

  if (!activeItem) return null;

  const clampContextCoords = (rawX, rawY) => {
    const menuW = 248;
    const menuH = 440;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    return {
      x: Math.max(12, Math.min(vw - menuW - 12, rawX)),
      y: Math.max(46, Math.min(vh - menuH - 12, rawY))
    };
  };

  const openContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setToolsMenuOpen(false);
    setCtxMenu(clampContextCoords(e.clientX, e.clientY));
  };

  const runCtxAction = (fn) => {
    setCtxMenu(null);
    setToolsMenuOpen(false);
    if (typeof fn === 'function') fn();
  };

  const copyTextSafe = (val, label) => {
    if (copyToClipboard) {
      copyToClipboard(val, label);
    } else if (typeof navigator !== 'undefined' && navigator.clipboard && val !== undefined && val !== null) {
      navigator.clipboard.writeText(String(val));
    }
  };

  const isPortrait = (Number(activeItem.width) || 832) <= (Number(activeItem.height) || 1216);

  return h('div', {
    ref: lightboxRef,
    className: `nai5-lightbox-overlay nai5-theme-dark ${isMobileViewport ? 'is-mobile' : ''}`,
    tabIndex: -1,
    onClick: (e) => {
      if (e.target === e.currentTarget) {
        if (ctxMenu || toolsMenuOpen) {
          setCtxMenu(null);
          setToolsMenuOpen(false);
        } else {
          closeLightbox();
        }
      }
    }
  },
    // Floating Detached Top Liquid Glass Islands
    h('div', {
      className: 'nai5-lightbox-topbar',
      onClick: e => e.stopPropagation()
    },
      h('div', { className: 'nai5-lb-island nai5-lb-identity' },
        previewIndex !== null && h('span', { className: 'nai5-lb-counter' }, `${previewIndex + 1} / ${displayedRecords.length}`),
        h('strong', { className: 'nai5-lb-title' }, activeItem.character || 'NovelAI 图像'),
        h('span', { className: 'nai5-lb-specs nai5-mobile-hide' },
          `${activeItem.width || 832}×${activeItem.height || 1216} · ${activeItem.steps || 28}s · CFG ${activeItem.cfg || 5.5}`
        ),
        activeItem.seed !== undefined && activeItem.seed !== null && h('button', {
          type: 'button',
          className: 'nai5-lb-seed-chip nai5-mobile-hide',
          title: '点击复制 Seed',
          onClick: () => copyTextSafe(String(activeItem.seed || ''), `Seed: ${activeItem.seed}`)
        }, `#${activeItem.seed}`)
      ),
      h('div', { className: 'nai5-lb-island nai5-lb-controls' },
        h('button', {
          type: 'button',
          className: 'nai5-lb-icon-btn',
          title: '缩小画面 (-)',
          onClick: () => setZoomScale(z => Math.max(0.15, Number((z * 0.8).toFixed(2))))
        }, h(Icon, { name: 'minus', size: 13 })),
        h('button', {
          type: 'button',
          className: 'nai5-lb-zoom-readout',
          title: '点击重置为适应窗口 (100% · 快捷键 0)',
          onClick: resetZoom
        }, `${Math.round(zoomScale * 100)}%`),
        h('button', {
          type: 'button',
          className: 'nai5-lb-icon-btn',
          title: '放大画面 (+)',
          onClick: () => setZoomScale(z => Math.min(8, Number((z * 1.25).toFixed(2))))
        }, h(Icon, { name: 'plus', size: 13 })),
        h('span', { className: 'nai5-lb-divider' }),
        h('button', {
          type: 'button',
          className: 'nai5-lb-icon-btn nai5-mobile-hide',
          title: isFullscreen ? '退出全屏 (F)' : '沉浸全屏 (F)',
          onClick: toggleFullscreen
        }, h(Icon, { name: isFullscreen ? 'minimize' : 'maximize', size: 13 })),
        h('button', {
          type: 'button',
          className: `nai5-lb-icon-btn ${showInspector ? 'is-active' : ''}`,
          title: isMobileViewport ? '查看参数详情' : '切换参数元数据面板 (I)',
          onClick: () => setShowInspector(s => !s)
        }, h(Icon, { name: 'info', size: 13 })),
        h('button', {
          type: 'button',
          className: 'nai5-lb-icon-btn is-danger',
          title: '关闭暗房预览 (Esc)',
          onClick: closeLightbox
        }, h(Icon, { name: 'close', size: 14 }))
      )
    ),

    // Full-Viewport Darkroom Cinema Canvas
    h('div', {
      className: 'nai5-lightbox-canvas',
      style: { cursor: isPanning ? 'grabbing' : 'grab' },
      onWheel: (e) => {
        if (ctxMenu) setCtxMenu(null);
        handleWheel(e);
      },
      onMouseDown: (e) => {
        if (e.button === 2) return;
        handleMouseDown(e);
      },
      onContextMenu: openContextMenu,
      onTouchStart: (e) => {
        if (e.touches && e.touches.length === 1 && zoomScale <= 1.05) {
          touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else {
          touchStartRef.current = null;
        }
      },
      onTouchEnd: (e) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        if (!start || !e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && previewIndex !== null && displayedRecords.length > 1) {
          if (dx < 0) handleNext();
          else handlePrev();
        }
      },
      onClick: (e) => {
        e.stopPropagation();
        if (ctxMenu || toolsMenuOpen) {
          setCtxMenu(null);
          setToolsMenuOpen(false);
        }
      }
    },
      previewIndex !== null && displayedRecords.length > 1 && h('button', {
        type: 'button',
        className: 'nai5-lightbox-nav-arrow prev',
        title: '上一张 (←)',
        onClick: (e) => { e.stopPropagation(); handlePrev(); }
      }, h(Icon, { name: 'chevronLeft', size: 20 })),

      h('div', {
        className: 'nai5-lb-stage-frame',
        style: {
          aspectRatio: `${activeItem.width || 832} / ${activeItem.height || 1216}`,
          height: isPortrait ? 'min(84vh, 1220px)' : 'auto',
          width: isPortrait ? 'auto' : 'min(86vw, 1440px)',
          maxHeight: '84vh',
          maxWidth: '86vw',
          transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
          transition: isPanning ? 'none' : 'transform 0.05s ease-out'
        }
      },
        h('img', {
          key: 'thumb_' + imgPath,
          src: getImageUrl(imgPath, true),
          className: 'nai5-lb-img-thumb',
          style: {
            filter: fullLoaded ? 'none' : 'blur(1.5px)',
            opacity: fullLoaded ? 0 : 1
          },
          draggable: false
        }),
        h('img', {
          key: 'full_' + imgPath,
          src: getImageUrl(imgPath, false),
          className: 'nai5-lb-img-full',
          style: {
            boxShadow: fullLoaded ? '0 28px 72px rgba(0, 0, 0, 0.86)' : 'none',
            opacity: fullLoaded ? 1 : 0
          },
          draggable: false,
          decoding: 'async',
          onLoad: () => setFullLoaded(true),
          onDoubleClick: () => (zoomScale > 1.1 ? resetZoom() : setZoomScale(2.0))
        }),
        !fullLoaded && h('div', { className: 'nai5-lb-loading-badge' },
          h(Icon, { name: 'sparkles', size: 11, style: { color: 'var(--fx-crimson-soft)' } }),
          '高清原图载入中...'
        )
      ),

      previewIndex !== null && displayedRecords.length > 1 && h('button', {
        type: 'button',
        className: 'nai5-lightbox-nav-arrow next',
        title: '下一张 (→)',
        onClick: (e) => { e.stopPropagation(); handleNext(); }
      }, h(Icon, { name: 'chevronRight', size: 20 })),

      // Floating Liquid Glass Metadata Inspector Card
      showInspector && h('div', {
        className: 'nai5-lightbox-inspector',
        onClick: e => e.stopPropagation()
      },
        h('div', { className: 'nai5-lb-insp-head' },
          h('strong', null, '画面生成元数据'),
          h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } },
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => copyFullParams(activeItem)
            }, h(Icon, { name: 'code', size: 11 }), '复制 JSON'),
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => setShowInspector(false)
            }, h(Icon, { name: 'close', size: 12 }))
          )
        ),
        h('div', { className: 'nai5-lb-meta-grid' },
          h('div', { className: 'nai5-lb-meta-cell' }, h('span', null, '尺寸'), h('strong', null, `${activeItem.width || 832}×${activeItem.height || 1216}`)),
          h('div', { className: 'nai5-lb-meta-cell' }, h('span', null, '步数'), h('strong', null, String(activeItem.steps || 28))),
          h('div', { className: 'nai5-lb-meta-cell' }, h('span', null, 'CFG'), h('strong', null, String(activeItem.cfg || 5.5))),
          h('div', {
            className: 'nai5-lb-meta-cell is-clickable',
            title: '点击复制 Seed',
            onClick: () => copyTextSafe(String(activeItem.seed || ''), `Seed: ${activeItem.seed}`)
          }, h('span', null, 'Seed'), h('strong', { style: { color: '#f3d299' } }, `#${activeItem.seed}`)),
          h('div', { className: 'nai5-lb-meta-cell' }, h('span', null, '采样器'), h('strong', null, activeItem.sampler || 'k_euler_ancestral')),
          h('div', { className: 'nai5-lb-meta-cell' }, h('span', null, '多角色框'), h('strong', null, `${(activeItem.characterPrompts || []).length} 个`))
        ),
        h('div', { className: 'nai5-lb-insp-section' },
          h('div', { className: 'nai5-lb-insp-sec-head' },
            h('span', { style: { color: '#e86a7d' } }, '正向提示词'),
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => copyTextSafe(activeItem.prompt || '', '正向提示词')
            }, h(Icon, { name: 'copy', size: 10 }), '复制')
          ),
          h('div', { className: 'nai5-lb-insp-code' }, activeItem.prompt || '（无）')
        ),
        activeItem.uc && h('div', { className: 'nai5-lb-insp-section' },
          h('div', { className: 'nai5-lb-insp-sec-head' },
            h('span', { style: { color: '#6cc7ff' } }, '负向排他词 (UC)'),
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => copyTextSafe(activeItem.uc, '负向排他词')
            }, h(Icon, { name: 'copy', size: 10 }), '复制')
          ),
          h('div', { className: 'nai5-lb-insp-code' }, activeItem.uc)
        ),
        activeItem.stylePrompt && h('div', { className: 'nai5-lb-insp-section' },
          h('div', { className: 'nai5-lb-insp-sec-head' },
            h('span', { style: { color: '#f3d299' } }, '画师风格串'),
            h('button', {
              type: 'button',
              className: 'nai5-btn xs',
              onClick: () => copyTextSafe(activeItem.stylePrompt, '画师风格串')
            }, h(Icon, { name: 'copy', size: 10 }), '复制')
          ),
          h('div', { className: 'nai5-lb-insp-code' }, activeItem.stylePrompt)
        )
      )
    ),

    // Floating Centered Liquid Glass Command Dock
    h('div', {
      className: 'nai5-lightbox-bottombar',
      onClick: e => e.stopPropagation()
    },
      h('div', { className: 'nai5-lb-dock' },
        h('div', { className: 'nai5-lb-dock-group' },
          h('button', {
            type: 'button',
            className: 'nai5-btn primary xs',
            title: '将此图配方与底模送入 DSH 对话继续演进',
            onClick: () => sendToChatComposer(activeItem)
          }, '💬 送入对话'),
          h('button', {
            type: 'button',
            className: 'nai5-btn xs',
            title: '复制原图到剪贴板 (Ctrl+C / 右键菜单)',
            onClick: () => copyImageToClipboard(imgPath)
          }, h(Icon, { name: 'copy', size: 12 }), '复制图片'),
          h('span', {
            className: 'nai5-btn xs nai5-mobile-hide',
            style: { cursor: 'grab' },
            title: '按住可直接拖出原图',
            draggable: true,
            onDragStart: (e) => handleDragStart(e, activeItem)
          }, h(Icon, { name: 'external', size: 12 }), '拖出')
        ),
        h('span', { className: 'nai5-lb-divider' }),
        h('div', { className: 'nai5-lb-dock-group' },
          h('button', {
            type: 'button',
            className: 'nai5-btn xs',
            title: '接管完整提示词与参数至工作台',
            onClick: () => handleForkToWorkbench(activeItem)
          }, h(Icon, { name: 'zap', size: 11 }), '回灌'),
          onSendToImg2Img && h('button', {
            type: 'button',
            className: 'nai5-btn xs',
            onClick: () => onSendToImg2Img(activeItem)
          }, '图生图'),
          onSendToInpaint && h('button', {
            type: 'button',
            className: 'nai5-btn xs',
            onClick: () => onSendToInpaint(activeItem)
          }, '重绘'),
          h('div', { ref: toolsAnchorRef, className: 'nai5-lb-pop-anchor' },
            h('button', {
              type: 'button',
              className: `nai5-btn xs ${toolsMenuOpen ? 'primary' : ''}`,
              onClick: () => {
                setCtxMenu(null);
                setToolsMenuOpen(v => !v);
              }
            }, '✨ 处理 ▾'),
            toolsMenuOpen && h('div', { className: 'nai5-lb-popover' },
              onUpscale && h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => onUpscale(activeItem, 2))
              }, h(Icon, { name: 'sparkles', size: 13 }), h('span', null, '2× 无损超分')),
              onUpscale && h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => onUpscale(activeItem, 4))
              }, h(Icon, { name: 'sparkles', size: 13 }), h('span', null, '4× 极清输出')),
              onDirector && h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => onDirector(activeItem, { tool: 'bg-removal', defry: 0 }))
              }, h(Icon, { name: 'wand', size: 13 }), h('span', null, '一键去背景')),
              onDirector && h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => onDirector(activeItem, { tool: 'lineart', defry: 0 }))
              }, h(Icon, { name: 'wand', size: 13 }), h('span', null, '提取线稿')),
              onSetAsBackdrop && h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => onSetAsBackdrop(activeItem))
              }, h(Icon, { name: 'image', size: 13 }), h('span', null, '设为工坊背景画卷')),
              h('div', { className: 'nai5-lb-ctx-sep' }),
              h('button', {
                type: 'button',
                className: 'nai5-lb-ctx-item',
                onClick: () => runCtxAction(() => copyFullParams(activeItem))
              }, h(Icon, { name: 'code', size: 13 }), h('span', null, '复制完整参数 JSON'))
            )
          )
        ),
        h('span', { className: 'nai5-lb-divider' }),
        h('div', { className: 'nai5-lb-dock-group' },
          onToggleFavorite && h('button', {
            type: 'button',
            className: `nai5-lb-icon-btn ${activeItem.isFavorite ? 'is-fav-active' : ''}`,
            title: activeItem.isFavorite ? '取消收藏' : '加入收藏夹',
            onClick: () => onToggleFavorite(imgPath)
          }, activeItem.isFavorite ? '★' : '☆'),
          h('button', {
            type: 'button',
            className: 'nai5-lb-icon-btn nai5-mobile-hide',
            title: '在文件管理器中定位原图',
            onClick: () => handleRevealInExplorer(imgPath)
          }, h(Icon, { name: 'folder', size: 13 })),
          h('button', {
            type: 'button',
            className: `nai5-lb-icon-btn ${ctxMenu ? 'is-active' : ''}`,
            title: '更多操作与快捷复制（或直接在画面右键）',
            onClick: (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setToolsMenuOpen(false);
              setCtxMenu(prev => (prev ? null : clampContextCoords(r.left - 180, r.top - 450)));
            }
          }, '⋯'),
          h('button', {
            type: 'button',
            className: 'nai5-lb-icon-btn is-danger',
            title: '从磁盘永久删除此图片',
            onClick: () => handleDeleteImage(activeItem)
          }, h(Icon, { name: 'trash', size: 13 }))
        )
      )
    ),

    // Native-Feel Right-Click Liquid Glass Context Menu
    ctxMenu && h('div', {
      ref: ctxMenuRef,
      className: 'nai5-lb-ctx-menu',
      style: { left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` },
      onClick: e => e.stopPropagation(),
      onContextMenu: (e) => { e.preventDefault(); e.stopPropagation(); }
    },
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => copyImageToClipboard(imgPath))
      }, h(Icon, { name: 'copy', size: 13 }), h('span', null, '复制图片到剪贴板'), h('span', { className: 'nai5-lb-ctx-shortcut' }, 'Ctrl+C')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => copyTextSafe(activeItem.prompt || '', '正向提示词'))
      }, h(Icon, { name: 'sparkles', size: 13 }), h('span', null, '复制正向提示词')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => copyTextSafe(String(activeItem.seed || ''), `Seed: ${activeItem.seed}`))
      }, h(Icon, { name: 'dice', size: 13 }), h('span', null, '复制 Seed'), h('span', { className: 'nai5-lb-ctx-shortcut' }, `#${activeItem.seed}`)),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => copyFullParams(activeItem))
      }, h(Icon, { name: 'code', size: 13 }), h('span', null, '复制完整参数 JSON')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => copyTextSafe(imgPath, '原图路径'))
      }, h(Icon, { name: 'folder', size: 13 }), h('span', null, '复制原图文件路径')),

      h('div', { className: 'nai5-lb-ctx-sep' }),

      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => sendToChatComposer(activeItem))
      }, h(Icon, { name: 'message', size: 13 }), h('span', null, '送入对话继续演进')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => handleForkToWorkbench(activeItem))
      }, h(Icon, { name: 'zap', size: 13 }), h('span', null, '接管配方至工作台')),
      onSendToImg2Img && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onSendToImg2Img(activeItem))
      }, h(Icon, { name: 'image', size: 13 }), h('span', null, '送入图生图')),
      onSendToInpaint && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onSendToInpaint(activeItem))
      }, h(Icon, { name: 'wand', size: 13 }), h('span', null, '局部重绘 (Inpaint)')),

      h('div', { className: 'nai5-lb-ctx-sep' }),

      onUpscale && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onUpscale(activeItem, 2))
      }, h(Icon, { name: 'sparkles', size: 13 }), h('span', null, '2× 无损超分')),
      onDirector && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onDirector(activeItem, { tool: 'bg-removal', defry: 0 }))
      }, h(Icon, { name: 'wand', size: 13 }), h('span', null, '一键去背景')),
      onToggleFavorite && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onToggleFavorite(imgPath))
      }, h('span', { style: { width: '13px', textAlign: 'center' } }, activeItem.isFavorite ? '★' : '☆'), h('span', null, activeItem.isFavorite ? '取消收藏' : '加入收藏夹')),
      onSetAsBackdrop && h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => onSetAsBackdrop(activeItem))
      }, h(Icon, { name: 'image', size: 13 }), h('span', null, '设为工坊背景画卷')),

      h('div', { className: 'nai5-lb-ctx-sep' }),

      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => (zoomScale > 1.05 ? resetZoom() : setZoomScale(2.0)))
      }, h(Icon, { name: zoomScale > 1.05 ? 'minimize' : 'maximize', size: 13 }), h('span', null, zoomScale > 1.05 ? '重置为适应窗口 (100%)' : '放大至 200%')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => setShowInspector(s => !s))
      }, h(Icon, { name: 'info', size: 13 }), h('span', null, showInspector ? '收起参数详情' : '查看参数详情'), h('span', { className: 'nai5-lb-ctx-shortcut' }, 'I')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item',
        onClick: () => runCtxAction(() => handleRevealInExplorer(imgPath))
      }, h(Icon, { name: 'folder', size: 13 }), h('span', null, '在文件管理器中定位')),
      h('button', {
        type: 'button',
        className: 'nai5-lb-ctx-item is-danger',
        onClick: () => runCtxAction(() => handleDeleteImage(activeItem))
      }, h(Icon, { name: 'trash', size: 13 }), h('span', null, '删除磁盘原图'))
    )
  );
}
