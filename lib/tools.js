import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readPngMetadataFromFile, extractNormalizedMeta } from './png.js';
import { archiveManager } from './archive.js';
import { danbooruEngine } from './danbooru.js';
import { getWorkersDir, resolvePythonCommand } from './paths.js';

const execFileAsync = promisify(execFile);
const STITCH_SCRIPT = path.join(getWorkersDir(), 'stitch_comic.py');
const TYPESET_SCRIPT = path.join(getWorkersDir(), 'typeset_comic.py');

const CHAR_PROMPTS_SCHEMA = {
  type: 'array',
  description: 'Independent character prompt boxes with coordinates and character-specific UC (supports up to 22 characters in NAI V5).',
  items: {
    type: 'object',
    properties: {
      prompt: { type: 'string' },
      uc: { type: 'string' },
      negativePrompt: { type: 'string' },
      x: { type: 'number', description: 'Horizontal center position (0 to 1).' },
      y: { type: 'number', description: 'Vertical center position (0 to 1).' },
      useCoords: { type: 'boolean', description: 'Whether to use exact spatial coordinates.' }
    },
    required: ['prompt']
  }
};

const VIBE_REF_SCHEMA = {
  type: 'array',
  description: 'Optional Vibe Transfer reference images ({ image, strength, infoExtracted }). V4.5 only.',
  items: {
    type: 'object',
    properties: {
      image: { type: 'string' },
      strength: { type: 'number' },
      infoExtracted: { type: 'number' }
    },
    required: ['image']
  }
};

const PRECISE_REF_SCHEMA = {
  type: 'array',
  description: 'Optional V5 / V4.5 Precise Reference images ({ image, type, strength, fidelity }), up to 16 entries. V5 uses 0..5 strength (secondary=0) and supports costume/outfit-priority types; V4.5 uses 0..1 strength & fidelity.',
  items: {
    type: 'object',
    properties: {
      image: { type: 'string' },
      type: {
        type: 'string',
        enum: [
          'character&style',
          'character',
          'style',
          'costume',
          'character_mainoutfit',
          'character&style_anyoutfit'
        ]
      },
      strength: { type: 'number', description: 'Reference strength (0..5 on V5, 0..1 on V4.5; default 1).' },
      fidelity: { type: 'number', description: 'Secondary style/fidelity retention 0..1 (V4.5 only; ignored on V5).' }
    },
    required: ['image']
  }
};

export function formatGenerationToolResult(val) {
  if (!val || typeof val !== 'object') return JSON.stringify(val ?? null);
  const compact = {};
  const keepKeys = ['ok', 'filePath', 'seed', 'anlas', 'width', 'height', 'steps', 'model', 'character', 'topic', 'rating', 'cached'];
  for (const key of keepKeys) {
    if (val[key] !== undefined) compact[key] = val[key];
  }
  if (!compact.filePath && val.source_path) compact.filePath = val.source_path;
  if (Array.isArray(val.results) && val.results.length > 1) {
    compact.count = val.count ?? val.results.length;
    compact.results = val.results.map(r => ({
      ...(r?.filePath || r?.source_path ? { filePath: r.filePath || r.source_path } : {}),
      ...(r?.seed !== undefined ? { seed: r.seed } : {}),
      ...(r?.anlas !== undefined ? { anlas: r.anlas } : {})
    }));
  }
  return JSON.stringify(compact);
}

function runPythonJsonWorker(pythonCmd, cmdArgs, specPayload, label = 'Worker') {
  return new Promise((resolve, reject) => {
    const child = execFile(
      pythonCmd,
      cmdArgs,
      { maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', timeout: 60000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          const detail = stderr || stdout || err.message;
          if (/No module named ['"]PIL['"]/i.test(detail)) {
            return reject(new Error(`${label} requires Pillow (\`pip install Pillow\`).`));
          }
          return reject(new Error(`${label} failed: ${detail}`));
        }
        try {
          resolve(JSON.parse(String(stdout || '{}').trim() || '{}'));
        } catch (parseErr) {
          reject(new Error(`${label} returned invalid JSON: ${parseErr.message}`));
        }
      }
    );
    if (child.stdin) {
      child.stdin.write(JSON.stringify(specPayload || {}), 'utf8');
      child.stdin.end();
    }
  });
}

export function createNovelAITools(client) {
  const generateTool = {
    name: 'generate_image',
    description: 'Generate images directly using NovelAI Diffusion V5. Writes production PNGs with embedded metadata directly to disk without external dependencies.',
    parameters: {
      type: 'object',
      properties: {
        positivePrompt: {
          type: 'string',
          description: 'Positive prompt tags and natural language scene description.'
        },
        prompt: {
          type: 'string',
          description: 'Alias for positivePrompt.'
        },
        negativePrompt: {
          type: 'string',
          description: 'Universal negative prompt (UC) tags.'
        },
        uc: {
          type: 'string',
          description: 'Alias for negativePrompt.'
        },
        stylePrompt: {
          type: 'string',
          description: 'Optional artist and style prompt block enclosed in <artist>...</artist>, <style>...</style>.'
        },
        style: {
          type: 'string',
          description: 'Optional preset code or name resolved from user artist_presets.json when stylePrompt is omitted.'
        },
        character: {
          type: 'string',
          description: 'Primary character name for folder and archive classification.'
        },
        topic: {
          type: 'string',
          description: 'Short scene/theme slug for filename and archive organization.'
        },
        rating: {
          type: 'string',
          enum: ['Safe', 'R18', 'X'],
          description: 'Content rating tag for filename and archive classification.'
        },
        idempotencyKey: {
          type: 'string',
          description: 'Optional client request deduplication key to prevent duplicate billing on retries.'
        },
        characterPrompts: CHAR_PROMPTS_SCHEMA,
        width: {
          type: 'number',
          description: 'Width in pixels (default 832 for portrait, 1216 for landscape, 1024 for square).'
        },
        height: {
          type: 'number',
          description: 'Height in pixels (default 1216 for portrait, 832 for landscape, 1024 for square).'
        },
        steps: {
          type: 'number',
          description: 'Sampling steps (default 28).'
        },
        cfgScale: {
          type: 'number',
          description: 'CFG prompt guidance scale (default 5.5).'
        },
        scale: {
          type: 'number',
          description: 'Alias for cfgScale.'
        },
        cfgRescale: {
          type: 'number',
          description: 'CFG rescale factor (default 0).'
        },
        sampler: {
          type: 'string',
          description: 'Sampler algorithm (default k_euler_ancestral).'
        },
        seed: {
          type: 'number',
          description: 'RNG seed (randomized if omitted).'
        },
        fileNamePrefix: {
          type: 'string',
          description: 'Prefix for output filename.'
        },
        model: {
          type: 'string',
          description: 'Model id (nai-diffusion-5-full, nai-diffusion-5-curated, nai-diffusion-5-full-medium, or nai-diffusion-4-5-full).'
        },
        effort: {
          type: 'string',
          enum: ['high', 'medium'],
          description: 'V5 generation effort tier (high=28 steps, medium=14 steps low-cost/fast).'
        },
        noiseSchedule: {
          type: 'string',
          enum: ['karras', 'exponential', 'polyexponential', 'native'],
          description: 'Sampler noise schedule (default karras).'
        },
        variety: {
          type: 'boolean',
          description: 'Enable Variety+ diversity boost (skip_cfg_above_sigma=58).'
        },
        transparentBackground: {
          type: 'boolean',
          description: 'Enable NAI V5 straight-alpha transparent background output.'
        },
        count: {
          type: 'number',
          description: 'Number of sequential batch images to generate (1-8, default 1).'
        },
        vibeReferences: VIBE_REF_SCHEMA,
        preciseReferences: PRECISE_REF_SCHEMA
      }
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          seed: { type: 'number' },
          anlas: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          steps: { type: 'number' }
        },
        required: ['ok', 'filePath', 'seed']
      },
      render: (_args, val) => [{
        type: 'text',
        text: formatGenerationToolResult(val)
      }]
    },
    async execute(args) {
      return await client.generateImage(args || {}, { source: 'agent' });
    }
  };

  const estimateTool = {
    name: 'estimate_cost',
    description: 'Estimate Anlas cost for a generation task without executing it.',
    parameters: {
      type: 'object',
      properties: {
        width: { type: 'number' },
        height: { type: 'number' },
        steps: { type: 'number' }
      }
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          anlas: { type: 'number' }
        },
        required: ['ok', 'anlas']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute(args) {
      const anlas = await client.estimateCost(args || {});
      return { ok: true, anlas };
    }
  };

  const getStateTool = {
    name: 'get_state',
    description: 'Get current active NovelAI account status, subscription tier, endpoint, and remaining Anlas balance.',
    parameters: {
      type: 'object',
      properties: {}
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          configured: { type: 'boolean' },
          tier: { type: 'string' },
          anlasBalance: { oneOf: [{ type: 'number' }, { type: 'null' }] },
          balanceSupported: { type: 'boolean' },
          active: { type: 'boolean' },
          accountId: { type: 'string' },
          accountName: { type: 'string' },
          endpoint: { type: 'string' }
        },
        required: ['ok', 'configured']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute() {
      const data = await client.getUserData();
      return { ok: true, ...data };
    }
  };

  const listHistoryTool = {
    name: 'list_history',
    description: 'List compact summaries of recent image generation archive records (limit default 8, max 20).',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          default: 8,
          description: 'Number of recent records to retrieve (default 8, max 20).'
        }
      }
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          total: { type: 'number' },
          records: {
            type: 'array',
            items: { type: 'object' }
          }
        },
        required: ['ok', 'records']
      },
      render: (_args, val) => {
        const recs = Array.isArray(val?.records) ? val.records : [];
        if (!recs.length) return [{ type: 'text', text: 'History: empty (0 records).' }];
        const lines = recs.map((r, i) =>
          `${i + 1}. ${r.character || '未命名'}/${r.topic || '-'} [${r.rating || '-'}|${r.styleCode || '-'}|s${r.seed ?? ''}|${r.width || '?'}x${r.height || '?'}] ${r.filePath || r.filename || ''}${r.promptPreview ? ' :: ' + r.promptPreview : ''}`
        );
        return [{ type: 'text', text: `History (${recs.length}/${val.total ?? recs.length}):\n${lines.join('\n')}` }];
      }
    },
    async execute(args) {
      const limit = Math.min(20, Math.max(1, Number(args?.limit) || 8));
      const res = archiveManager.listRecent(limit);
      const compactRecords = (res?.records || []).map(r => {
        const rawPrompt = String(r.prompt || '').replace(/\s+/g, ' ').trim();
        return {
          filename: r.filename,
          filePath: r.source_path || r.filePath,
          character: r.character,
          topic: r.topic,
          rating: r.rating,
          styleCode: r.styleCode,
          seed: r.seed,
          width: r.width,
          height: r.height,
          promptPreview: rawPrompt.length > 100 ? rawPrompt.slice(0, 100) + '...' : rawPrompt
        };
      });
      return { ok: true, total: res?.total ?? compactRecords.length, records: compactRecords };
    }
  };

  const readMetadataTool = {
    name: 'read_image_metadata',
    description: 'Read deduplicated NovelAI prompt parameters and generation settings embedded in a PNG file.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Absolute or relative path to the PNG image file.'
        }
      },
      required: ['filePath']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          metadata: { type: 'object' }
        },
        required: ['ok', 'metadata']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute(args) {
      if (!args?.filePath || !fs.existsSync(args.filePath)) {
        throw new Error(`File not found: ${args?.filePath}`);
      }
      const norm = extractNormalizedMeta(args.filePath);
      const cleanMeta = {};
      for (const [k, v] of Object.entries(norm)) {
        if (v !== undefined) cleanMeta[k] = v;
      }
      if (!cleanMeta.prompt && !cleanMeta.seed && !cleanMeta.steps) {
        const raw = readPngMetadataFromFile(args.filePath);
        if (raw.width) cleanMeta.width = raw.width;
        if (raw.height) cleanMeta.height = raw.height;
        if (raw.Software) cleanMeta.software = raw.Software;
        if (raw.Source) cleanMeta.source = raw.Source;
        if (raw.Description) cleanMeta.prompt = String(raw.Description).slice(0, 1500);
        else if (raw.Comment) cleanMeta.commentPreview = String(raw.Comment).slice(0, 800);
      }
      return { ok: true, metadata: cleanMeta };
    }
  };

  const searchDanbooruTool = {
    name: 'search_danbooru',
    description: 'Search user-configured Danbooru bilingual CSV tags and built-in visual synonyms (compact output, default limit 10).',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query in Chinese or English (e.g. 逆光, 旗袍, backlighting, depth of field).'
        },
        category: {
          type: 'string',
          enum: ['all', 'general', 'character', 'copyright', 'artist'],
          default: 'all',
          description: 'Filter category: all, general, character, copyright, or artist.'
        },
        limit: {
          type: 'number',
          default: 10,
          description: 'Maximum number of results to return (default 10, max 15).'
        },
        show_nsfw: {
          type: 'boolean',
          default: true,
          description: 'Whether to include NSFW tags from optional CSV.'
        }
      },
      required: ['query']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          results: { type: 'array', items: { type: 'object' } },
          query: { type: 'string' }
        },
        required: ['prompt', 'results']
      },
      render: (_args, val) => {
        const rows = Array.isArray(val?.results) ? val.results : [];
        if (!rows.length) {
          const hint = val?.source === 'unconfigured_optional_csv'
            ? ' (no optional danbooru-cn.csv loaded; compose standard Danbooru English tags directly)'
            : '';
          return [{ type: 'text', text: `Danbooru "${val?.query || ''}": no hits${hint}.` }];
        }
        const lines = rows.map(r =>
          `- ${r.tag} [${r.category || 'general'},${r.post_count ?? 0}]${r.cn_name ? ' ' + r.cn_name : ''}`
        );
        return [{ type: 'text', text: `Danbooru "${val.query}" (${rows.length}):\n${lines.join('\n')}` }];
      }
    },
    async execute(args) {
      danbooruEngine.configure(client.config);
      return danbooruEngine.searchDanbooru(args?.query || '', { ...(args || {}), compact: true });
    }
  };

  const searchCodexTool = {
    name: 'search_codex',
    description: 'Search optional user-imported prompt codex JSON packs in the configured codex directory (compact output <=2000 chars).',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search term in Chinese or English (e.g. rooftop, neon, 旗袍, 逆光).'
        },
        codex: {
          type: 'string',
          description: 'Optional filter by codex pack name or key.'
        },
        limit: {
          type: 'number',
          default: 4,
          description: 'Maximum results to return (default 4, capped at 6).'
        },
        include_negative: {
          type: 'boolean',
          default: false,
          description: 'Include truncated negative/UC snippets when inspecting UC patterns.'
        },
        max_chars: {
          type: 'number',
          default: 360,
          description: 'Max characters per entry prompt (default 360, max 600).'
        }
      },
      required: ['query']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          results: { type: 'array', items: { type: 'object' } },
          count: { type: 'number' },
          totalMatched: { type: 'number' },
          totalEntries: { type: 'number' }
        },
        required: ['results']
      },
      render: (_args, val) => {
        const rows = Array.isArray(val?.results) ? val.results : [];
        if (!rows.length) {
          const hint = val?.totalEntries === 0 ? ' (codex folder is currently empty; optional feature)' : '';
          return [{ type: 'text', text: `Codex "${val?.query || ''}": no hits${hint}.` }];
        }
        const lines = rows.map((r, i) =>
          `${i + 1}. [${r.codex}] ${r.name}${r.category ? ` (${r.category})` : ''}: ${r.prompt}${r.negative ? `\n   UC: ${r.negative}` : ''}`
        );
        return [{
          type: 'text',
          text: `Codex "${val.query}" (${rows.length}/${val.totalMatched ?? rows.length} matched):\n${lines.join('\n')}`
        }];
      }
    },
    async execute(args) {
      danbooruEngine.configure(client.config);
      return danbooruEngine.searchCodex(args?.query || '', { ...(args || {}), compact: true });
    }
  };

  const getRelatedTagsTool = {
    name: 'get_related_tags',
    description: 'Get related visual and style tags using built-in synonyms and optional local tag database (compact output).',
    parameters: {
      type: 'object',
      properties: {
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of English or Chinese visual tags.'
        },
        limit: {
          type: 'number',
          default: 12
        }
      },
      required: ['tags']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          input_tags: { type: 'array', items: { type: 'string' } },
          related_tags: { type: 'array', items: { type: 'string' } },
          items: { type: 'array', items: { type: 'string' } }
        },
        required: ['related_tags']
      },
      render: (_args, val) => [{
        type: 'text',
        text: `Related tags (${(val?.input_tags || []).join(', ')}): ${(val?.items || val?.related_tags || []).join(', ') || 'none'}`
      }]
    },
    async execute(args) {
      danbooruEngine.configure(client.config);
      return danbooruEngine.getRelatedTags(args?.tags || [], { ...(args || {}), compact: true });
    }
  };

  const getArtistRecommendationsTool = {
    name: 'get_artist_recommendations',
    description: 'Recommend artist tags from optional user artist_presets.json, optional codexes, or optional Danbooru CSV.',
    parameters: {
      type: 'object',
      properties: {
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of style/theme tags.'
        },
        limit: {
          type: 'number',
          default: 10
        }
      },
      required: ['tags']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          query_tags: { type: 'array', items: { type: 'string' } },
          recommended_artists: { type: 'array', items: { type: 'string' } }
        },
        required: ['recommended_artists']
      },
      render: (_args, val) => [{
        type: 'text',
        text: val?.recommended_artists?.length
          ? `Recommended artists: ${val.recommended_artists.join(', ')}`
          : `Recommended artists: none (${val?.note || 'configure optional artist presets or Danbooru CSV to enable'})`
      }]
    },
    async execute(args) {
      danbooruEngine.configure(client.config);
      return danbooruEngine.recommendArtists(args?.tags || [], { ...(args || {}), compact: true });
    }
  };

  const stitchComicTool = {
    name: 'stitch_comic',
    description: 'PRIMARY tankobon manga page stitcher: stitch independently rendered textless panels into a B5 2:3 storyboarded manga page (supports tankobon-auto, tankobon-4-focus, tankobon-4-lshape, tankobon-5-story, tankobon-5-drama, tankobon-5-action, tankobon-6-story, tankobon-6-climax, tankobon-7-epic, custom layoutSpec, and legacy manga-classic/4koma/grid-2x2/vertical-3). NEVER default to grid-2x2 or 4koma unless the user explicitly asks for a 4-panel strip. Returns exact normalized panelBoxes (and embeds them in PNG metadata) so typeset_comic can lock bubbles per panel via panel + slot. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        panels: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of panel PNG paths in reading order (1..N).'
        },
        layout: {
          type: 'string',
          enum: [
            'tankobon-auto',
            'tankobon-4-focus',
            'tankobon-4-lshape',
            'tankobon-5-story',
            'tankobon-5-drama',
            'tankobon-5-action',
            'tankobon-6-story',
            'tankobon-6-climax',
            'tankobon-7-epic',
            'custom',
            'manga-classic',
            '4koma',
            'grid-2x2',
            'vertical-3'
          ],
          default: 'tankobon-auto',
          description: 'Manga page layout preset or "custom" with layoutSpec. Default "tankobon-auto".'
        },
        readingOrder: {
          type: 'string',
          enum: ['ltr', 'rtl'],
          default: 'ltr',
          description: 'Reading order within horizontal tiers: "ltr" (left-to-right, default) or "rtl" (Japanese right-to-left).'
        },
        layoutSpec: {
          type: 'object',
          description: 'Custom tankobon structure when layout="custom": { pageWidth, pageHeight, margin, rowGutter, colGutter, border, bleed, readingOrder, rows: [{ height, bottomSlant, cols: [{ width, colSlant, align, bleed, stack: [{ height, align }] }] }], insets: [{ x, y, w, h, halo, border, align }] }.'
        },
        panelAligns: {
          type: 'array',
          description: 'Optional per-panel smart cover focal point ("auto", "center", "top", "bottom", "left", "right", or [fx, fy]).'
        },
        bleed: {
          type: 'boolean',
          default: false,
          description: 'Extend outer edges of edge panels all the way to the page boundary (0px outer margin).'
        },
        pageWidth: { type: 'number', description: 'Output canvas width in pixels (default 1600).' },
        pageHeight: { type: 'number', description: 'Output canvas height in pixels (default 2400 for tankobon).' },
        rowGutter: { type: 'number', description: 'Vertical spacing between panel tiers in pixels (default 28).' },
        colGutter: { type: 'number', description: 'Horizontal spacing between panels in the same tier in pixels (default 14).' },
        border: { type: 'number', description: 'Panel border stroke width in pixels (default 4 for tankobon).' },
        dialogues: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional legacy simple bubbles. Leave omitted in the default workflow and call typeset_comic on the stitched page using panel + slot instead.'
        },
        outPath: {
          type: 'string',
          description: 'Optional output PNG file path. If omitted, saves under <outputDir>/comics/.'
        }
      },
      required: ['panels']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          layout: { type: 'string' },
          requestedLayout: { type: 'string' },
          readingOrder: { type: 'string' },
          width: { type: 'number' },
          height: { type: 'number' },
          panelCount: { type: 'number' },
          panelBoxes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                panel: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                w: { type: 'number' },
                h: { type: 'number' },
                cx: { type: 'number' },
                cy: { type: 'number' },
                isInset: { type: 'boolean' }
              }
            }
          }
        },
        required: ['ok', 'filePath']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute(args) {
      const panels = args?.panels || [];
      if (!panels.length) throw new Error('At least one panel image is required.');
      const pythonCmd = resolvePythonCommand();
      if (!pythonCmd) {
        throw new Error('Comic stitching requires Python 3 with Pillow installed (`pip install Pillow`).');
      }

      const layout = args?.layout || 'tankobon-auto';
      let outPath = args?.outPath;
      if (!outPath) {
        const now = new Date();
        const dir = path.join(client.getOutputDir(), 'comics');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        outPath = path.join(dir, `manga_${now.toISOString().replace(/[:.]/g, '-')}.png`);
      }

      const spec = {
        panels,
        layout,
        outPath,
        readingOrder: args?.readingOrder || 'ltr',
        ...(args?.layoutSpec ? { layoutSpec: args.layoutSpec } : {}),
        ...(Array.isArray(args?.panelAligns) ? { panelAligns: args.panelAligns } : {}),
        ...(args?.bleed !== undefined ? { bleed: Boolean(args.bleed) } : {}),
        ...(args?.pageWidth !== undefined ? { pageWidth: Number(args.pageWidth) } : {}),
        ...(args?.pageHeight !== undefined ? { pageHeight: Number(args.pageHeight) } : {}),
        ...(args?.rowGutter !== undefined ? { rowGutter: Number(args.rowGutter) } : {}),
        ...(args?.colGutter !== undefined ? { colGutter: Number(args.colGutter) } : {}),
        ...(args?.border !== undefined ? { border: Number(args.border) } : {}),
        ...(Array.isArray(args?.dialogues) && args.dialogues.length > 0 ? { dialogues: args.dialogues } : {})
      };

      const out = await runPythonJsonWorker(pythonCmd, ['-B', STITCH_SCRIPT, '--spec-stdin'], spec, 'Comic stitching');
      return {
        ok: true,
        filePath: out.filePath || outPath.replace(/\\/g, '/'),
        layout: out.layout || layout,
        ...(out.requestedLayout ? { requestedLayout: out.requestedLayout } : {}),
        readingOrder: out.readingOrder || spec.readingOrder,
        width: out.width,
        height: out.height,
        panelCount: out.panelCount ?? panels.length,
        panelBoxes: out.panelBoxes || []
      };
    }
  };

  const listAccountsTool = {
    name: 'list_accounts',
    description: 'List configured NovelAI API accounts (with masked tokens) and show which account is currently active.',
    parameters: {
      type: 'object',
      properties: {}
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          activeAccountId: { type: 'string' },
          accounts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                endpoint: { type: 'string' },
                tokenMasked: { type: 'string' },
                isActive: { type: 'boolean' }
              }
            }
          }
        },
        required: ['ok', 'activeAccountId', 'accounts']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute() {
      const summary = client.listAccounts();
      return { ok: true, ...summary };
    }
  };

  const switchAccountTool = {
    name: 'switch_account',
    description: 'Switch the active NovelAI API account by id, name, or endpoint substring, taking effect immediately.',
    parameters: {
      type: 'object',
      properties: {
        account: {
          type: 'string',
          description: 'Account id (e.g. "acc-official", "acc-relay"), name, or endpoint hostname.'
        }
      },
      required: ['account']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          activeAccountId: { type: 'string' },
          activeAccount: { type: 'object' },
          state: { type: 'object' }
        },
        required: ['ok', 'activeAccountId']
      },
      render: (_args, val) => [{
        type: 'text',
        text: JSON.stringify(val)
      }]
    },
    async execute(args) {
      const switched = client.switchAccount(args?.account || args?.id);
      let state = null;
      try {
        state = await client.getUserData();
      } catch (err) {
        state = { error: err.message };
      }
      return { ok: true, ...switched, state };
    }
  };

  const img2imgTool = {
    name: 'img2img',
    description: 'Run image-to-image transformation using NovelAI V5 or V4.5. Accepts local path, base64, or data URL as source image. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Source image file path, base64, or data URL.' },
        strength: { type: 'number', description: 'Transformation strength 0..1 (default 0.55).' },
        noise: { type: 'number', description: 'Extra noise amount 0..1 (default 0).' },
        positivePrompt: { type: 'string' },
        negativePrompt: { type: 'string' },
        stylePrompt: { type: 'string' },
        style: { type: 'string' },
        character: { type: 'string' },
        topic: { type: 'string' },
        width: { type: 'number' },
        height: { type: 'number' },
        steps: { type: 'number' },
        cfgScale: { type: 'number' },
        seed: { type: 'number' },
        model: { type: 'string' },
        effort: { type: 'string', enum: ['high', 'medium'] },
        characterPrompts: CHAR_PROMPTS_SCHEMA,
        vibeReferences: VIBE_REF_SCHEMA,
        preciseReferences: PRECISE_REF_SCHEMA
      },
      required: ['image']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          seed: { type: 'number' },
          anlas: { type: 'number' }
        },
        required: ['ok', 'filePath']
      },
      render: (_args, val) => [{ type: 'text', text: formatGenerationToolResult(val) }]
    },
    async execute(args) {
      return await client.img2img(args || {}, { source: 'agent' });
    }
  };

  const inpaintTool = {
    name: 'inpaint',
    description: 'Inpaint (redraw masked region) using NovelAI V5/V4.5 inpainting model. Supply either a binary mask image or normalized maskRegions. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Base image path, base64, or data URL.' },
        mask: { type: 'string', description: 'White-on-black mask PNG path or data URL.' },
        maskRegions: {
          type: 'array',
          description: 'Optional list of geometric regions ({ x, y, w, h, shape }) to synthesize mask when mask image is omitted.',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
              shape: { type: 'string', enum: ['rect', 'ellipse'] }
            }
          }
        },
        strength: { type: 'number', description: 'Inpaint blend strength 0..1 (default 0.7).' },
        colorCorrect: { type: 'boolean', description: 'Enable color correction (default true).' },
        positivePrompt: { type: 'string' },
        negativePrompt: { type: 'string' },
        stylePrompt: { type: 'string' },
        style: { type: 'string' },
        character: { type: 'string' },
        topic: { type: 'string' },
        width: { type: 'number' },
        height: { type: 'number' },
        steps: { type: 'number' },
        cfgScale: { type: 'number' },
        seed: { type: 'number' },
        model: { type: 'string' },
        characterPrompts: CHAR_PROMPTS_SCHEMA,
        preciseReferences: PRECISE_REF_SCHEMA
      },
      required: ['image']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          seed: { type: 'number' },
          anlas: { type: 'number' }
        },
        required: ['ok', 'filePath']
      },
      render: (_args, val) => [{ type: 'text', text: formatGenerationToolResult(val) }]
    },
    async execute(args) {
      return await client.inpaint(args || {}, { source: 'agent' });
    }
  };

  const upscaleTool = {
    name: 'upscale',
    description: 'Upscale an artwork 2x or 4x using NovelAI /ai/upscale endpoint and save to the archive. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Source image file path, base64, or data URL.' },
        scale: { type: 'number', enum: [2, 4], description: 'Upscale factor: 2 or 4 (runs two 2x passes).' },
        character: { type: 'string' },
        topic: { type: 'string' }
      },
      required: ['image']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          width: { type: 'number' },
          height: { type: 'number' },
          anlas: { type: 'number' }
        },
        required: ['ok', 'filePath']
      },
      render: (_args, val) => [{ type: 'text', text: JSON.stringify(val) }]
    },
    async execute(args) {
      return await client.upscaleImage(args || {}, { source: 'agent' });
    }
  };

  const directorTool = {
    name: 'director_tool',
    description: 'Apply NovelAI Director Tools (/ai/augment-image): background removal, lineart, sketch, colorize, emotion edit, or declutter. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Source image file path, base64, or data URL.' },
        tool: {
          type: 'string',
          enum: ['bg-removal', 'lineart', 'sketch', 'colorize', 'emotion', 'declutter'],
          description: 'Director tool mode.'
        },
        defry: { type: 'number', description: 'Intensity/defry 0..5 (default 0).' },
        prompt: { type: 'string', description: 'Colorize guidance prompt (used when tool=colorize).' },
        emotion: { type: 'string', description: 'Target expression e.g. happy, sad, angry, blush, surprised.' },
        emotionLevel: { type: 'string', enum: ['normal', 'slightly_weak', 'weak', 'even_weaker', 'very_weak', 'strong'], description: 'Emotion strength.' },
        character: { type: 'string' },
        topic: { type: 'string' }
      },
      required: ['image', 'tool']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          anlas: { type: 'number' }
        },
        required: ['ok', 'filePath']
      },
      render: (_args, val) => [{ type: 'text', text: JSON.stringify(val) }]
    },
    async execute(args) {
      return await client.directorTool(args || {}, { source: 'agent' });
    }
  };

  const typesetComicTool = {
    name: 'typeset_comic',
    description: 'Overlay manga speech bubbles, thought clouds, shout bursts, narration boxes, and SFX onto a stitched (or single-page) comic PNG (2x supersampled anti-aliased Chinese/CJK vertical & horizontal lettering, preserves PNG metadata). Always run automatically right after stitch_comic: when targeting stitched tankobon pages, pass panel (1-based) + slot (e.g. top-right, top-left, bottom-right) to auto-lock onto embedded panelBoxes without manual page-coordinate guessing. Requires Python 3 + Pillow.',
    parameters: {
      type: 'object',
      properties: {
        image: {
          type: 'string',
          description: 'Source stitched (from stitch_comic) or single-page comic PNG file path.'
        },
        bubbles: {
          type: 'array',
          description: 'List of speech bubbles, narration boxes, or SFX overlays to render onto the page. Provide either panel (+ optional slot) or normalized page coordinates (x, y).',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Dialogue, thought, narration, or SFX text.' },
              panel: { type: 'number', description: 'Optional 1-based panel index matching stitch_comic panelBoxes (locks placement, tail, and busy-region search inside that panel).' },
              slot: {
                type: 'string',
                enum: ['top-right', 'top-left', 'top-center', 'bottom-right', 'bottom-left', 'bottom-center', 'left', 'right', 'center'],
                description: 'Preferred corner/region inside the target panel when panel is specified.'
              },
              x: { type: 'number', description: 'Optional normalized horizontal center coordinate (0 to 1, left to right; panel-relative when panelRelative=true).' },
              y: { type: 'number', description: 'Optional normalized vertical center coordinate (0 to 1, top to bottom; panel-relative when panelRelative=true).' },
              panelRelative: { type: 'boolean', description: 'When true with panel + x/y, interprets x and y relative to the panel rect instead of the full page.' },
              overflow: { type: 'boolean', description: 'When true, allows a bubble anchored to panel to slightly cross its border into gutters or neighboring space.' },
              style: {
                type: 'string',
                enum: ['speech', 'thought', 'shout', 'narration', 'sfx'],
                default: 'speech',
                description: 'Bubble or SFX visual style.'
              },
              direction: {
                type: 'string',
                enum: ['vertical', 'horizontal'],
                description: 'Text flow direction. Defaults to vertical for CJK speech/thought bubbles, horizontal for narration/SFX.'
              },
              tail: {
                type: 'string',
                enum: ['auto', 'none', 'bottom-left', 'bottom-right', 'top-left', 'top-right', 'left', 'right'],
                default: 'auto',
                description: 'Speech/thought bubble tail direction.'
              },
              scale: {
                type: 'number',
                description: 'Relative font/bubble scale factor (0.6 to 2.0, default 1.0).'
              },
              color: {
                type: 'string',
                description: 'Optional hex text color (mainly for sfx, e.g. "#18181b" or "#dc2626").'
              },
              angle: {
                type: 'number',
                description: 'Optional rotation angle in degrees (mainly for sfx, default -8).'
              },
              maxWidth: {
                type: 'number',
                description: 'Optional max width ratio (<=1) or pixels (>1) before wrapping.'
              }
            },
            required: ['text']
          }
        },
        defaultDirection: {
          type: 'string',
          enum: ['vertical', 'horizontal'],
          description: 'Optional default text direction for speech/thought bubbles.'
        },
        avoidBusy: {
          type: 'boolean',
          default: true,
          description: 'Slightly nudge bubble placement toward lower-detail whitespace around (x, y) while keeping panel side.'
        },
        outPath: {
          type: 'string',
          description: 'Optional output PNG path. Defaults to <source_stem>_lettered.png in the same folder.'
        }
      },
      required: ['image', 'bubbles']
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          filePath: { type: 'string' },
          sourcePath: { type: 'string' },
          width: { type: 'number' },
          height: { type: 'number' },
          bubbleCount: { type: 'number' },
          seed: { type: 'number' }
        },
        required: ['ok', 'filePath', 'bubbleCount']
      },
      render: (_args, val) => [{ type: 'text', text: JSON.stringify(val) }]
    },
    async execute(args) {
      const image = String(args?.image || '').trim();
      if (!image || !fs.existsSync(image)) {
        throw new Error(`Source comic image not found: ${image}`);
      }
      const bubbles = Array.isArray(args?.bubbles) ? args.bubbles : [];
      if (!bubbles.length) {
        throw new Error('At least one bubble/SFX item is required in bubbles.');
      }
      for (const b of bubbles) {
        const hasPanel = b && b.panel !== undefined && b.panel !== null;
        const hasCoords = b && typeof b.x === 'number' && typeof b.y === 'number';
        if (!hasPanel && !hasCoords) {
          throw new Error('Each bubble must provide either "panel" or normalized "x" and "y" coordinates.');
        }
      }
      const pythonCmd = resolvePythonCommand();
      if (!pythonCmd) {
        throw new Error('Comic typesetting requires Python 3 with Pillow installed (`pip install Pillow`).');
      }
      const cmdArgs = ['-B', TYPESET_SCRIPT, '--input', image, '--spec-stdin'];
      if (args?.outPath) {
        cmdArgs.push('--output', String(args.outPath));
      }
      const spec = {
        bubbles,
        defaultDirection: args?.defaultDirection || undefined,
        avoidBusy: args?.avoidBusy !== false,
        fontPath: args?.fontPath || undefined
      };
      const out = await runPythonJsonWorker(pythonCmd, cmdArgs, spec, 'Comic typesetting');
      let seed = 0;
      try {
        const meta = extractNormalizedMeta(image);
        if (meta?.seed) seed = meta.seed;
      } catch {}
      return {
        ok: true,
        filePath: out.filePath,
        sourcePath: out.sourcePath || image.replace(/\\/g, '/'),
        width: out.width,
        height: out.height,
        bubbleCount: out.bubbleCount,
        seed
      };
    }
  };

  return [
    generateTool,
    img2imgTool,
    inpaintTool,
    upscaleTool,
    directorTool,
    estimateTool,
    getStateTool,
    listAccountsTool,
    switchAccountTool,
    listHistoryTool,
    readMetadataTool,
    searchDanbooruTool,
    searchCodexTool,
    getRelatedTagsTool,
    getArtistRecommendationsTool,
    typesetComicTool,
    stitchComicTool
  ];
}
