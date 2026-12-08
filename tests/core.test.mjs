import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';

import {
  getDataDir,
  getDefaultOutputDir,
  getCredentialsFile,
  getArtistPresetsFile,
  getWallpaperFile,
  getHostThemeDefaults,
  resolvePythonCommand
} from '../lib/paths.js';
import { repairV5Prompt, sanitizeParams } from '../lib/linter.js';
import { resolveImageNaming } from '../lib/naming.js';
import { injectPngMetadata, readPngMetadata, readPngMetadataFromFile } from '../lib/png.js';
import { extractPngFromZip } from '../lib/zip.js';
import * as pluginEntry from '../index.js';
import { archiveManager } from '../lib/archive.js';
import { thumbService } from '../lib/thumb.js';
import { isWithinOutputDir, isAllowedOrigin, createApiHandler } from '../lib/api.js';
import {
  NovelAIClient,
  buildMultipartFormBuffer,
  resolveStylePreset,
  resolvePreciseCaption,
  loadArtistPresetsList,
  saveExternalPresets,
  estimateLocalCost
} from '../lib/client.js';
import { danbooruEngine } from '../lib/danbooru.js';
import { createNovelAITools, formatGenerationToolResult } from '../lib/tools.js';
import {
  NAI5_COMPACTION_INSTRUCTION,
  resolveNai5CompactionConfig,
  resolveNai5Budget,
  selectBalancedCompactableRange,
  assembleSummaryStream,
  apply as applyNai5Compaction
} from '../lib/compaction.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'latin1');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makeMinimalPng(extraChunks = [], width = 64, height = 64) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rawRow = Buffer.alloc(1 + width * 4);
  const idat = zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => rawRow)));
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    ...extraChunks,
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function makeSingleEntryZip(filename, contentBuf, deflate = true) {
  const nameBuf = Buffer.from(filename, 'utf8');
  const compMethod = deflate ? 8 : 0;
  const payload = deflate ? zlib.deflateRawSync(contentBuf) : contentBuf;
  const crc = zlib.crc32(contentBuf);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(compMethod, 8);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(payload.length, 18);
  localHeader.writeUInt32LE(contentBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);

  const cdOffset = localHeader.length + nameBuf.length + payload.length;
  const centralDir = Buffer.alloc(46);
  centralDir.writeUInt32LE(0x02014b50, 0);
  centralDir.writeUInt16LE(20, 4);
  centralDir.writeUInt16LE(20, 6);
  centralDir.writeUInt16LE(compMethod, 10);
  centralDir.writeUInt32LE(crc, 16);
  centralDir.writeUInt32LE(payload.length, 20);
  centralDir.writeUInt32LE(contentBuf.length, 24);
  centralDir.writeUInt16LE(nameBuf.length, 28);
  centralDir.writeUInt32LE(0, 42);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralDir.length + nameBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, nameBuf, payload, centralDir, nameBuf, eocd]);
}

function checkPythonPillow() {
  const py = resolvePythonCommand();
  if (!py) return null;
  const probe = spawnSync(py, ['-c', 'import PIL; from PIL import Image'], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true
  });
  return probe.status === 0 ? py : null;
}

test('paths.js resolves cross-platform defaults, config/env overrides, and optional wallpaper', () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-paths-'));
  const prevEnvData = process.env.NAI5_DATA_DIR;
  try {
    delete process.env.NAI5_DATA_DIR;
    const cfg = { dataDir: tmpData, outputDir: path.join(tmpData, 'outputs') };
    assert.equal(getDataDir(cfg), path.resolve(tmpData));
    assert.equal(getDefaultOutputDir(cfg), path.resolve(tmpData, 'outputs'));
    assert.equal(getCredentialsFile(cfg), path.join(tmpData, 'credentials.json'));
    assert.equal(getArtistPresetsFile(cfg), path.join(tmpData, 'artist_presets.json'));
    assert.equal(getWallpaperFile(cfg), '');

    const wpPath = path.join(tmpData, 'wallpaper.webp');
    fs.writeFileSync(wpPath, 'fake-webp');
    assert.equal(getWallpaperFile(cfg), wpPath);

    process.env.NAI5_DATA_DIR = path.join(tmpData, 'env-override');
    assert.equal(getDataDir({}), path.resolve(tmpData, 'env-override'));
  } finally {
    if (prevEnvData === undefined) delete process.env.NAI5_DATA_DIR;
    else process.env.NAI5_DATA_DIR = prevEnvData;
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('linter preserves 1girl, 1boy, strips solo, clamps 3MP / 22 chars, fixes artist digits, and preserves 0 CFG', () => {
  const duo = sanitizeParams({
    positivePrompt: '1girl, 1boy, solo, holding hands, artist:demo01::',
    cfgScale: 0,
    cfgRescale: 0
  });
  assert.match(duo.positivePrompt, /\b1girl\b/);
  assert.match(duo.positivePrompt, /\b1boy\b/);
  assert.doesNotMatch(duo.positivePrompt, /\bsolo\b/i);
  assert.match(duo.positivePrompt, /artist:demo01, ::/);
  assert.match(duo.negativePrompt, /identical faces/);
  assert.equal(duo.cfgScale, 0);
  assert.equal(duo.cfgRescale, 0);

  const manyChars = Array.from({ length: 25 }, (_, i) => ({ prompt: `char_${i}` }));
  const clamped = sanitizeParams({
    positivePrompt: '2girls, 1girl, solo, beach',
    width: 2560,
    height: 2560,
    characterPrompts: manyChars
  });
  assert.doesNotMatch(clamped.positivePrompt, /\b1girl\b/i);
  assert.ok(clamped.width * clamped.height <= 3145728);
  assert.equal(clamped.width % 64, 0);
  assert.equal(clamped.height % 64, 0);
  assert.equal(clamped.characterPrompts.length, 22);

  const repaired = repairV5Prompt('1girl，solo，(long hair:1.25)，1.2::blue eyes：：');
  assert.doesNotMatch(repaired, /[，：]/);
  assert.match(repaired, /1\.25::long hair ::/);
  assert.match(repaired, /1\.2::blue eyes ::/);

  const v2Params = sanitizeParams({
    positivePrompt: '1girl, winter coat',
    effort: 'medium',
    noiseSchedule: 'exponential',
    variety: true,
    transparentBackground: true,
    count: 12
  });
  assert.equal(v2Params.effort, 'medium');
  assert.equal(v2Params.noiseSchedule, 'exponential');
  assert.equal(v2Params.variety, true);
  assert.equal(v2Params.transparentBackground, true);
  assert.equal(v2Params.count, 8);
});

test('naming supports neutral defaults, optional character_rules.json, characterPrompts, and path sanitization', () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-naming-'));
  try {
    const cfg = { dataDir: tmpData };
    const neutral = resolveImageNaming({
      positivePrompt: '1girl, sitting by the window, cherry blossoms'
    }, 123, new Date('2026-11-19T10:20:30Z'), cfg);
    assert.equal(neutral.character, '综合创作');
    assert.equal(neutral.topic, '窗边');
    assert.equal(neutral.rating, 'Safe');
    assert.equal(neutral.styleCode, 'custom');

    const rulesPath = path.join(tmpData, 'character_rules.json');
    fs.writeFileSync(rulesPath, JSON.stringify([
      { name: 'Alice', pattern: '\\balice\\b' }
    ]), 'utf8');

    const matched = resolveImageNaming({
      positivePrompt: 'sunset rooftop',
      characterPrompts: [{ prompt: 'alice, navy blazer, bikini' }],
      style: '02'
    }, 456, new Date('2026-11-19T10:20:30Z'), cfg);
    assert.equal(matched.character, 'Alice');
    assert.equal(matched.rating, 'R18');
    assert.equal(matched.styleCode, 'S02');

    const safeChar = resolveImageNaming({
      positivePrompt: '1girl',
      character: '../../evil_name/test'
    }, 99, new Date(), cfg);
    assert.ok(!safeChar.charDir.includes('..'));
    assert.ok(!safeChar.charDir.includes('/'));
    assert.ok(!safeChar.charDir.includes('_'));
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('png strips duplicate upstream metadata and round-trips CJK via iTXt', () => {
  const oldDesc = makeChunk('tEXt', Buffer.concat([
    Buffer.from('Description', 'latin1'),
    Buffer.from([0]),
    Buffer.from('OLD_UPSTREAM_PROMPT', 'latin1')
  ]));
  const oldComment = makeChunk('tEXt', Buffer.concat([
    Buffer.from('Comment', 'latin1'),
    Buffer.from([0]),
    Buffer.from(JSON.stringify({ prompt: 'OLD_COMMENT', seed: 1 }), 'latin1')
  ]));
  const rawPng = makeMinimalPng([oldDesc, oldComment]);

  const injected = injectPngMetadata(rawPng, {
    prompt: '爱丽丝，黄昏天台, 1girl, masterpiece',
    uc: 'worst quality',
    seed: 777,
    width: 832,
    height: 1216
  });

  const memMeta = readPngMetadata(injected);
  assert.equal(memMeta.Description, '爱丽丝，黄昏天台, 1girl, masterpiece');
  assert.equal(memMeta.parameters?.seed, 777);
  assert.equal(memMeta.parameters?.prompt, '爱丽丝，黄昏天台, 1girl, masterpiece');

  const tmpFile = path.join(os.tmpdir(), `nai5-test-${Date.now()}.png`);
  try {
    fs.writeFileSync(tmpFile, injected);
    const fileMeta = readPngMetadataFromFile(tmpFile);
    assert.equal(fileMeta.Description, '爱丽丝，黄昏天台, 1girl, masterpiece');
    assert.equal(fileMeta.parameters?.seed, 777);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('zip extracts both raw PNG passthrough and deflated/stored ZIP archives', () => {
  const png = makeMinimalPng();
  assert.ok(extractPngFromZip(png).equals(png));

  const zippedDeflate = makeSingleEntryZip('image_0.png', png, true);
  assert.ok(extractPngFromZip(zippedDeflate).equals(png));

  const zippedStore = makeSingleEntryZip('image_0.png', png, false);
  assert.ok(extractPngFromZip(zippedStore).equals(png));
});

test('api boundary guards and HTTP endpoints handle unconfigured state, presets import, and config cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-api-'));
  const siblingRoot = `${tmpDir}2`;
  const outDir = path.join(tmpDir, 'outputs');
  fs.mkdirSync(siblingRoot, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const client = new NovelAIClient({ dataDir: tmpDir, outputDir: outDir });
  const server = http.createServer(createApiHandler(client));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const insideFile = path.join(outDir, '2026-11-19', 'test.png');
    assert.equal(isWithinOutputDir(insideFile, outDir), true);
    assert.equal(isWithinOutputDir(outDir, outDir), false);
    assert.equal(isWithinOutputDir(path.join(outDir, '..', 'secret.json'), outDir), false);
    assert.equal(isWithinOutputDir(path.join(siblingRoot, 'leak.png'), outDir), false);

    assert.equal(isAllowedOrigin(''), true);
    assert.equal(isAllowedOrigin('http://localhost:3000'), true);
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
    assert.equal(isAllowedOrigin('app://-'), true);
    assert.equal(isAllowedOrigin('file://'), true);
    assert.equal(isAllowedOrigin('https://untrusted.example'), false);
    assert.equal(isAllowedOrigin('null'), false);
    assert.equal(isAllowedOrigin('http://100.88.12.34:3080', '100.88.12.34:3080'), true);
    assert.equal(isAllowedOrigin('https://my-pc.tail1234.ts.net', 'my-pc.tail1234.ts.net'), true);
    assert.equal(isAllowedOrigin('https://my-pc.tail1234.ts.net', 'my-pc.tail1234.ts.net:443'), true);
    assert.equal(isAllowedOrigin('http://192.168.1.10:3080', '192.168.1.10:3080'), true);
    assert.equal(isAllowedOrigin('https://untrusted.example', '100.88.12.34:3080'), false);
    assert.equal(isAllowedOrigin('http://100.88.12.35:3080', '100.88.12.34:3080'), false);

    const stateRes = await fetch(`${baseUrl}/api/novelai/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.ok, true);
    assert.equal(stateJson.configured, false);

    const cfgRes = await fetch(`${baseUrl}/api/novelai/config`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.ok, true);
    assert.equal(cfgJson.hasWallpaper, false);
    assert.equal(cfgJson.hasCredentials, false);
    assert.deepEqual(cfgJson.hostTheme, { enabled: false, replaceBrand: false });

    const forbiddenRes = await fetch(`${baseUrl}/api/novelai/config`, {
      headers: { Origin: 'https://untrusted.example' }
    });
    assert.equal(forbiddenRes.status, 403);

    const saveRes = await fetch(`${baseUrl}/api/novelai/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'artist',
        items: {
          '01': { name: 'Soft Pastel', group: 'Painterly', stylePrompt: '<style> pastel, soft </style>' }
        }
      })
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.ok, true);
    assert.equal(saveJson.count, 1);

    const preRes = await fetch(`${baseUrl}/api/novelai/presets`);
    const preJson = await preRes.json();
    assert.equal(preJson.artistPresets.length, 1);
    assert.equal(preJson.artistPresets[0].prompt, '<style> pastel, soft </style>');

    const repRes = await fetch(`${baseUrl}/api/novelai/repair-prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '1girl，(long hair:1.2)' })
    });
    assert.equal(repRes.status, 200);
    const repJson = await repRes.json();
    assert.equal(repJson.ok, true);
    assert.match(repJson.repaired, /1girl, 1\.2::long hair ::/);

    const samplePng = path.join(outDir, 'sample.png');
    fs.writeFileSync(samplePng, makeMinimalPng([], 64, 64));
    archiveManager.setOutputDir(outDir);
    const favRes = await fetch(`${baseUrl}/api/novelai/favorites/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: samplePng })
    });
    assert.equal(favRes.status, 200);
    const favJson = await favRes.json();
    assert.equal(favJson.ok, true);
    assert.equal(favJson.isFavorite, true);
    assert.equal(favJson.count, 1);
  } finally {
    archiveManager.dispose();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(siblingRoot, { recursive: true, force: true });
  }
});

test('client manages accounts cleanly in tmpdir and never injects hardcoded style presets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-client-'));
  try {
    const cfg = { dataDir: tmpDir, outputDir: path.join(tmpDir, 'out') };
    const client = new NovelAIClient(cfg);
    assert.equal(client.hasCredentials(), false);
    assert.equal(resolveStylePreset('01', cfg), '');

    const enhancedNoStyle = client.enhanceWithCodex({
      positivePrompt: '1girl, rooftop',
      negativePrompt: ''
    });
    assert.equal(enhancedNoStyle.stylePrompt || '', '');
    assert.match(enhancedNoStyle.negativePrompt, /worst quality/);

    const events = [];
    const unsub = client.subscribeEvents((ev) => events.push(ev));
    client.addOrUpdateAccount({
      name: 'Official',
      endpoint: 'https://image.novelai.net',
      token: 'pst-demo-token-1'
    });
    client.addOrUpdateAccount({
      name: 'Secondary',
      endpoint: 'https://relay.example.invalid',
      token: 'sk-demo-token-2'
    });
    assert.equal(client.listAccounts().accounts.length, 2);
    const switched = client.switchAccount('Official');
    assert.equal(switched.activeAccount.name, 'Official');
    client.deleteAccount(switched.accounts.find(a => a.name === 'Secondary').id);
    assert.equal(client.listAccounts().accounts.length, 1);
    unsub();
    assert.ok(events.length >= 3);

    // Optional artist_presets.json supports both keyed object map and array formats
    saveExternalPresets('artist', [
      { code: '01', name: 'Crisp Cel', group: 'Anime', prompt: '<style> clean lineart </style>' }
    ], cfg);
    assert.equal(loadArtistPresetsList(cfg).length, 1);
    assert.equal(resolveStylePreset('S1', cfg), '<style> clean lineart </style>');

    assert.equal(estimateLocalCost({ width: 832, height: 1216, steps: 28 }), 0);
    assert.ok(estimateLocalCost({ width: 1280, height: 1920, steps: 28 }) > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('danbooru engine supports graceful empty state, UTF-8/GBK CSVs, optional codexes, and neutral synonyms', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-danbooru-'));
  try {
    danbooruEngine.configure({
      dataDir: tmpDir,
      codexDir: path.join(tmpDir, 'missing-codexes'),
      danbooruCsv: path.join(tmpDir, 'missing.csv')
    });
    const emptyRel = danbooruEngine.getRelatedTags(['逆光']);
    assert.ok(emptyRel.related_tags.includes('backlighting'));
    const emptyArt = danbooruEngine.recommendArtists(['watercolor']);
    assert.equal(emptyArt.fallback, true);
    assert.deepEqual(emptyArt.recommended_artists, []);

    const csvPath = path.join(tmpDir, 'danbooru-cn.csv');
    const codexDir = path.join(tmpDir, 'codexes');
    fs.mkdirSync(codexDir, { recursive: true });
    fs.writeFileSync(
      csvPath,
      'tag,cn_name,wiki,post_count,category,nsfw\n' +
      'backlighting,逆光,,12000,0,0\n' +
      'sample_artist,"示例画师",,5000,1,0\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(codexDir, 'sample_pack.json'),
      JSON.stringify({
        title: 'Sample Pack',
        entries: [
          {
            title: 'Waterfront Dusk',
            chapter: 'Scenes',
            prompt: 'artist:sample_artist, watercolor, twilight harbor, rim light',
            negative: 'harsh contrast'
          }
        ]
      }),
      'utf8'
    );

    danbooruEngine.configure({ dataDir: tmpDir, codexDir, danbooruCsv: csvPath });
    const dbRes = danbooruEngine.searchDanbooru('逆光', { compact: true });
    assert.equal(dbRes.results[0].tag, 'backlighting');

    const cxRes = danbooruEngine.searchCodex('watercolor', { compact: true, include_negative: true });
    assert.equal(cxRes.count, 1);
    assert.equal(cxRes.results[0].codex, 'Sample Pack');
    assert.equal(cxRes.results[0].negative, 'harsh contrast');

    const artRes = danbooruEngine.recommendArtists(['watercolor'], { limit: 5 });
    assert.ok(artRes.recommended_artists.includes('artist:sample_artist'));
  } finally {
    danbooruEngine.reset();
    danbooruEngine.configure({});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('danbooru engine supports 9-col 4-lang CSV, base-CN, alias/meta/nsfw filtering, core.json space dedup, and 12-col/4-col imports', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-danbooru-4lang-'));
  try {
    const csvPath = path.join(tmpDir, 'danbooru-cn.csv');
    const codexDir = path.join(tmpDir, 'codexes');
    const zhDir = path.join(codexDir, 'tag_zh');
    fs.mkdirSync(zhDir, { recursive: true });

    fs.writeFileSync(
      csvPath,
      'name,cn_name,wiki,post_count,category,nsfw,langs,aliases,group\n' +
      'highres,高分辨率,High resolution image,8452416,5,0,高解析度 | 高解像度(highres) | 고해상도,high_res / hires,画风构图与元标签/画质版权与元信息\n' +
      'long_hair,长发,Long hair description,6396295,0,0,長髮 | ロングヘアー | 긴 머리(장발),longhair,人物外貌/发型与发色\n' +
      'skindentation,皮肤勒痕,Skin indentation,166950,0,0,皮膚勒痕 | 食い込み | 피부 압박 자국,勒肉,人物外貌/身材部位与肤色体型\n' +
      'paizuri,乳交,Between breasts,61392,0,1,パイズリ | 파이즈리,titfuck / titjob,动作与姿态/身体状态与生理反应\n' +
      'ahegao,阿黑颜（失神表情）,Ahegao expression,29449,0,1,阿黑顏 | アヘ顔 | 아헤가오,rolling_eyes,表情与视线/面部表情与情绪\n' +
      'hoshimi_miyabi,星见雅（绝区零）,Section 6 chief,8219,4,0,星見雅 | 雅,HoshimiMiyabi,角色人物/热门与常见角色\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(zhDir, 'core.json'),
      JSON.stringify({
        d: {
          'long hair': '长头发',
          'moonlight glow': '月光微芒',
          '//_comment_pollution': '无效注释',
          '测试中文tag': '跳过非ASCII'
        },
        a: {
          'artist alpha': '画师甲'
        }
      }),
      'utf8'
    );

    danbooruEngine.configure({ dataDir: tmpDir, codexDir, danbooruCsv: csvPath });
    danbooruEngine.ensureLoaded();

    // long hair (space) must dedupe onto long_hair (underscore), plus invalid entries skipped -> 6 + 2 = 8 tags
    assert.equal(danbooruEngine.getCodexMeta().totalTags, 8);
    assert.equal(danbooruEngine.searchDanbooru('long_hair', { limit: 10 }).results.filter(r => r.tag === 'long_hair').length, 1);

    // 4-language Japanese token search, base CN without parens, alias search, meta category, NSFW filter
    assert.equal(danbooruEngine.searchDanbooru('食い込み', { compact: true }).results[0].tag, 'skindentation');
    assert.equal(danbooruEngine.searchDanbooru('アヘ顔', { compact: true }).results[0].tag, 'ahegao');
    assert.equal(danbooruEngine.searchDanbooru('星见雅', { compact: true }).results[0].tag, 'hoshimi_miyabi');
    assert.equal(danbooruEngine.searchDanbooru('titfuck', { compact: true }).results[0].tag, 'paizuri');

    const metaRes = danbooruEngine.searchDanbooru('highres', { category: 'meta', compact: true });
    assert.equal(metaRes.results[0].tag, 'highres');
    assert.equal(metaRes.results[0].category, 'meta');

    const safeOnly = danbooruEngine.searchDanbooru('titfuck', { show_nsfw: false, compact: true });
    assert.equal(safeOnly.results.length, 0);

    // Multi-keyword query across cn_name + aliases/langs
    const multiRes = danbooruEngine.searchDanbooru('绝区零 星见雅', { compact: true });
    assert.equal(multiRes.results[0].tag, 'hoshimi_miyabi');

    // Import 12-col Chinese-header CSV via importPackageBuffer
    const cn12Csv =
      '全站使用量排名,D站英文标签,使用量(作品数_截至2026-11-15),使用量分级,一级分类,细分用途,简体中文,繁體中文,日语(日本語),韩语(한국어),含义与用法说明,常用英文别名\n' +
      '1,1girl,8648795,100万次以上,人物外貌,人数特征,一个女孩,一個女孩,女の子1人,소녀 1명,一名女性角色,sole_female\n' +
      '2,ellen_joe,9952,1万次,角色人物,热门角色,艾莲·乔,艾蓮·喬,エレン・ジョー,엘렌 조,绝区零鲨鱼女仆,EllenJoe\n';
    const impCn12 = danbooruEngine.importPackageBuffer(Buffer.from(cn12Csv, 'utf8'), 'export_51w.csv');
    assert.equal(impCn12.mode, 'danbooru_csv');
    assert.equal(danbooruEngine.searchDanbooru('エレン・喬'.replace('喬', 'ジョー'), { compact: true }).results[0].tag, 'ellen_joe');
    assert.equal(danbooruEngine.searchDanbooru('ellen_joe', { category: 'character', compact: true }).results[0].category, 'character');

    // Import 4-col SD tagcomplete CSV via importPackageBuffer
    const sd4Csv =
      'white_thighhighs,0,361853,"白色过膝袜 | 白色過膝襪 | 白ニーソ,thighhighs"\n' +
      'rating:sensitive,5,5270447,"评级：擦边/敏感,rating:s"\n';
    const impSd4 = danbooruEngine.importPackageBuffer(Buffer.from(sd4Csv, 'utf8'), 'sd_zh.csv');
    assert.equal(impSd4.mode, 'danbooru_csv');
    assert.equal(danbooruEngine.searchDanbooru('白ニーソ', { compact: true }).results[0].tag, 'white_thighhighs');
    assert.equal(danbooruEngine.searchDanbooru('rating:sensitive', { category: 'meta', compact: true }).results[0].category, 'meta');
  } finally {
    danbooruEngine.reset();
    danbooruEngine.configure({});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('built client.js loads in mocked __ModuleLoader__ with dsh-nai5-studio id and zero hardcoded presets', () => {
  const clientPath = path.resolve(import.meta.dirname, '../client.js');
  const code = fs.readFileSync(clientPath, 'utf8');
  let captured = null;
  const prevWindow = globalThis.window;
  try {
    globalThis.window = {
      __ModuleLoader__: { load(mod) { captured = mod; } },
      addEventListener() {},
      removeEventListener() {}
    };
    new Function(code)();
    assert.ok(captured && typeof captured.factory === 'function');
    assert.equal(captured.id, 'dsh-nai5-studio');
    const mockReact = {
      createElement: () => ({}),
      Fragment: 'Fragment',
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useEffect: () => {},
      useCallback: (fn) => fn,
      useRef: (v) => ({ current: v }),
      useMemo: (fn) => fn()
    };
    const plugin = captured.factory((id) => (id === 'react' ? mockReact : null));
    assert.equal(plugin.name, 'dsh-nai5-studio');
    assert.equal(typeof plugin.apply, 'function');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('mcp_server.mjs handles initialize, tools/list (17 tools), and list_accounts with isolated NAI5_DATA_DIR', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-mcp-'));
  const serverPath = path.resolve(import.meta.dirname, '../mcp_server.mjs');
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, NAI5_DATA_DIR: tmpData },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });

  const responses = new Map();
  let buffer = '';
  const waiters = new Map();

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const ln of lines) {
      if (!ln.trim()) continue;
      const msg = JSON.parse(ln);
      if (msg.id !== undefined && msg.id !== null) {
        responses.set(msg.id, msg);
        const w = waiters.get(msg.id);
        if (w) {
          waiters.delete(msg.id);
          w(msg);
        }
      }
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 8000);
      waiters.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  try {
    const pkgVersion = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../package.json'), 'utf8')).version;
    const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    assert.equal(initRes.result.serverInfo.name, 'dsh-nai5-studio');
    assert.equal(initRes.result.serverInfo.version, pkgVersion);

    const listRes = await rpc(2, 'tools/list');
    assert.equal(listRes.result.tools.length, 17);
    const toolNames = new Set(listRes.result.tools.map((tool) => tool.name));
    for (const expected of ['generate_image', 'img2img', 'inpaint', 'upscale', 'director_tool', 'typeset_comic']) {
      assert.ok(toolNames.has(expected), `Missing MCP tool: ${expected}`);
    }

    const accRes = await rpc(3, 'tools/call', { name: 'list_accounts', arguments: {} });
    assert.equal(accRes.result.isError, false);
    const parsedAcc = JSON.parse(accRes.result.content[0].text);
    assert.equal(parsedAcc.ok, true);
    assert.deepEqual(parsedAcc.accounts, []);
  } finally {
    child.stdin.end();
    child.kill();
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('Python workers process thumbnails and 4koma comic pages when Pillow is installed', (t) => {
  const pythonCmd = checkPythonPillow();
  if (!pythonCmd) {
    t.skip('Python 3 with Pillow is not installed in this environment');
    return;
  }

  const thumbWorker = path.resolve(import.meta.dirname, '../workers/thumb_worker.py');
  const stitchWorker = path.resolve(import.meta.dirname, '../workers/stitch_comic.py');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-py-'));

  try {
    const pngBuf = makeMinimalPng([], 64, 64);
    const jobs = [];
    for (let i = 1; i <= 4; i++) {
      const src = path.join(tmpDir, `src_${i}.png`);
      const dst = path.join(tmpDir, `dst_${i}.webp`);
      fs.writeFileSync(src, pngBuf);
      jobs.push({ id: i, src, dst, maxW: 32 });
    }
    const stdinText = jobs.map(j => JSON.stringify(j)).join('\n') + '\n';
    const thumbProc = spawnSync(pythonCmd, ['-B', '-u', thumbWorker], {
      input: stdinText,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(thumbProc.status, 0, thumbProc.stderr);
    const lines = thumbProc.stdout.trim().split(/\r?\n/);
    assert.equal(lines.length, 4);
    const results = lines.map(l => JSON.parse(l));
    assert.deepEqual(results.map(r => r.id).sort((a, b) => a - b), [1, 2, 3, 4]);
    assert.ok(results.every(r => r.ok === true));

    const comicOut = path.join(tmpDir, 'comic.png');
    const stitchProc = spawnSync(pythonCmd, [
      '-B',
      stitchWorker,
      '--panels', ...jobs.map(j => j.src),
      '--layout', '4koma',
      '--out', comicOut,
      '--dialogues', 'Line 1', 'Line 2', 'Line 3', 'Line 4'
    ], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(stitchProc.status, 0, stitchProc.stderr);
    assert.ok(fs.existsSync(comicOut) && fs.statSync(comicOut).size > 0);

    const imageHelper = path.resolve(import.meta.dirname, '../workers/image_helper.py');
    const prepProc = spawnSync(pythonCmd, ['-B', imageHelper, 'prepare-ref'], {
      input: pngBuf,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(prepProc.status, 0, prepProc.stderr);
    const prepJson = JSON.parse(prepProc.stdout.trim());
    assert.equal(prepJson.ok, true);
    assert.ok([1024, 1472, 1536].includes(prepJson.width));
    assert.ok([1024, 1472, 1536].includes(prepJson.height));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v2.0 payload builder, multipart serializer, and ArchiveManager favorites/batchMove work cleanly', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-v2-'));
  const outDir = path.join(tmpRoot, 'outputs');
  const charA = path.join(outDir, '2026-11-24', 'CharA');
  fs.mkdirSync(charA, { recursive: true });

  const samplePath = path.join(charA, '120000_CharA_test_Safe_01_s42.png');
  const pngBuf = makeMinimalPng([], 64, 64);
  fs.writeFileSync(samplePath, pngBuf);

  try {
    const client = new NovelAIClient({ dataDir: tmpRoot, outputDir: outDir });
    const builtMedium = await client._buildGenerationPayload(sanitizeParams({
      positivePrompt: '1girl, snow, maple leaves',
      negativePrompt: 'lowres',
      effort: 'medium',
      transparentBackground: true
    }));
    assert.equal(builtMedium.model, 'nai-diffusion-5-full-medium');
    assert.equal(builtMedium.effectiveSteps, 14);
    assert.equal(builtMedium.effectiveNegative, '');
    assert.match(builtMedium.fullPrompt, /transparent background/);

    if (checkPythonPillow()) {
      const dataUri = `data:image/png;base64,${pngBuf.toString('base64')}`;
      const builtVibe = await client._buildGenerationPayload(sanitizeParams({
        positivePrompt: '1girl, portrait'
      }), {
        vibeReferences: [{ image: dataUri, strength: 0.7, infoExtracted: 0.9 }]
      });
      assert.equal(builtVibe.model, 'nai-diffusion-4-5-full');
      assert.equal(builtVibe.payload.parameters.reference_image_multiple.length, 1);
    }

    const mp = buildMultipartFormBuffer(
      { action: 'generate', model: 'nai-diffusion-4-5-full', parameters: {} },
      { refBuffers: [pngBuf] }
    );
    assert.match(mp.contentType, /^multipart\/form-data; boundary=----DshNaiBoundary/);
    assert.equal(mp.contentLength, mp.body.length);
    assert.ok(mp.body.toString('latin1').includes('director_ref_0'));

    archiveManager.setOutputDir(outDir);
    const t1 = archiveManager.toggleFavorite(samplePath);
    assert.equal(t1.ok, true);
    assert.equal(t1.isFavorite, true);
    assert.equal(archiveManager.listFavorites().length, 1);
    const favPage = archiveManager.queryGallery({ favorites: true });
    assert.equal(favPage.records.length, 1);

    const moveRes = archiveManager.batchMoveCharacter([samplePath], 'CharB');
    assert.equal(moveRes.ok, true);
    assert.equal(moveRes.movedCount, 1);
    assert.ok(!fs.existsSync(samplePath));
    assert.ok(fs.existsSync(moveRes.moved[0].to));
  } finally {
    archiveManager.dispose();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('index.js registers webServer routes on root context without tools, and wallpaper/codex import routes work cleanly', async () => {
  assert.equal(pluginEntry.inject, undefined);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-root-ctx-'));
  const dataDir = path.join(tmpRoot, 'data');
  const outDir = path.join(tmpRoot, 'outputs');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    // 1. Root context only has webServer (never provides tools)
    const routes = new Map();
    const disposers = [];
    const mockWebServer = {
      register(entry) {
        routes.set(entry.path, entry.handler);
        return () => routes.delete(entry.path);
      }
    };
    const rootCtx = {
      inject(deps, cb) {
        if (deps.includes('webServer') && !deps.includes('tools')) {
          cb({
            webServer: mockWebServer,
            effect(fn) {
              const d = fn();
              if (typeof d === 'function') disposers.push(d);
            }
          });
        }
      },
      on() {}
    };

    pluginEntry.apply(rootCtx, { dataDir, outputDir: outDir });
    assert.ok(routes.has('/api/novelai/accounts'));
    assert.ok(routes.has('/api/novelai/wallpaper'));
    assert.ok(routes.has('/api/novelai/codex/import'));

    // Dispose and re-apply must cleanly re-register
    while (disposers.length) disposers.pop()();
    assert.equal(routes.size, 0);
    pluginEntry.apply(rootCtx, { dataDir, outputDir: outDir });
    assert.ok(routes.has('/api/novelai/accounts'));

    // Also test tools registration when tools context is injected
    const toolMap = new Map();
    const toolsCtx = {
      inject(deps, cb) {
        if (deps.includes('tools')) {
          cb({
            tools: {
              register(t) { toolMap.set(t.name, t); }
            },
            effect() {}
          });
        }
      },
      on() {}
    };
    pluginEntry.apply(toolsCtx, { dataDir, outputDir: outDir });
    assert.equal(toolMap.size, 17);

    // 2. Test wallpaper upload/get/delete + codex/import over HTTP
    const client = new NovelAIClient({ dataDir, outputDir: outDir });
    const server = http.createServer(createApiHandler(client));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const badWp = await fetch(`${baseUrl}/api/novelai/wallpaper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,aGVsbG8=', filename: 'bad.png' })
      });
      assert.equal(badWp.status, 400);

      const pngBuf = makeMinimalPng([], 64, 64);
      const upWp = await fetch(`${baseUrl}/api/novelai/wallpaper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: `data:image/png;base64,${pngBuf.toString('base64')}`, filename: 'bg.png' })
      });
      assert.equal(upWp.status, 200);
      const upJson = await upWp.json();
      assert.equal(upJson.ok, true);
      assert.equal(upJson.hasWallpaper, true);

      const getWp = await fetch(`${baseUrl}/api/novelai/wallpaper`);
      assert.equal(getWp.status, 200);
      assert.equal(getWp.headers.get('content-type'), 'image/png');
      const fetchedBytes = Buffer.from(await getWp.arrayBuffer());
      assert.deepEqual(fetchedBytes, pngBuf);

      const cfgAfterUp = await (await fetch(`${baseUrl}/api/novelai/config`)).json();
      assert.equal(cfgAfterUp.hasWallpaper, true);

      const delWp = await fetch(`${baseUrl}/api/novelai/wallpaper`, { method: 'DELETE' });
      assert.equal(delWp.status, 200);
      assert.equal((await fetch(`${baseUrl}/api/novelai/wallpaper`)).status, 404);

      // Import gzipped all-in-one bundle (.nai5pack.gz)
      const bundle = {
        format: 'dsh-nai5-codex-bundle',
        version: '1.0',
        danbooruCsv: 'tag,cn_name,wiki,post_count,category,nsfw\nsnowfall,落雪,,9000,0,0\n',
        synonyms: { categories: { lighting: [['rim light', '逆光']] } },
        codexTitles: { test_pack: '测试导入法典' },
        codexes: [
          {
            key: 'test_pack',
            title: '测试导入法典',
            entries: [
              {
                title: '双人雪夜站位',
                tags: 'night, snowfall',
                characterPrompts: [
                  { label: 'char1', prompt: '1girl, winter coat' },
                  { label: 'char2', prompt: '1girl, scarf' }
                ],
                negative: 'lowres'
              }
            ]
          }
        ]
      };
      const gzBundle = zlib.gzipSync(Buffer.from(JSON.stringify(bundle), 'utf8'));
      const impRes = await fetch(`${baseUrl}/api/novelai/codex/import?filename=all.nai5pack.gz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: gzBundle
      });
      assert.equal(impRes.status, 200);
      const impJson = await impRes.json();
      assert.equal(impJson.ok, true);
      assert.equal(impJson.mode, 'codex_bundle');
      assert.equal(impJson.totalEntries, 1);
      assert.equal(impJson.totalTags, 1);
      assert.equal(impJson.codexes[0].name, '测试导入法典');

      const searchRes = await (await fetch(`${baseUrl}/api/novelai/search?q=${encodeURIComponent('落雪')}&codex=all`)).json();
      assert.equal(searchRes.danbooru.results[0].tag, 'snowfall');
      assert.equal(searchRes.codex.results.length, 1);
      assert.equal(searchRes.codex.results[0].characterPrompts.length, 2);

      const compactCodex = danbooruEngine.searchCodex('双人雪夜', { compact: true });
      assert.equal(compactCodex.results.length, 1);
      assert.match(compactCodex.results[0].prompt, /\[char1\] 1girl, winter coat \| \[char2\] 1girl, scarf/);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    danbooruEngine.configure({});
    archiveManager.dispose();
    thumbService.dispose();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('bundled agent skill exists with valid frontmatter and package.json includes skills/', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('skills'));

  const skillPath = path.join(rootDir, 'skills', 'nai5-studio-workflow', 'SKILL.md');
  const guidePath = path.join(rootDir, 'skills', 'nai5-studio-workflow', 'references', 'v5-prompt-guide.md');
  assert.ok(fs.existsSync(skillPath));
  assert.ok(fs.existsSync(guidePath));

  const skillContent = fs.readFileSync(skillPath, 'utf8');
  assert.match(skillContent, /^---\r?\n[\s\S]*?name:\s*nai5-studio-workflow[\s\S]*?description:\s*.+[\s\S]*?\r?\n---/);

  const guideContent = fs.readFileSync(guidePath, 'utf8');
  assert.match(guideContent, /characterPrompts/);
  assert.match(guideContent, /typeset_comic/);
  assert.match(guideContent, /stitch_comic/);
});

test('dsh-nai5-studio registers typeset_comic tool and renders 5 styles while preserving PNG metadata', async (t) => {
  const tools = createNovelAITools(new NovelAIClient());
  const typesetTool = tools.find(t => t.name === 'typeset_comic');
  assert.ok(typesetTool, 'Missing typeset_comic tool');

  const pythonCmd = checkPythonPillow();
  if (!pythonCmd) {
    t.skip('Python 3 with Pillow is not installed in this environment');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-typeset-'));
  try {
    const w = 832;
    const h = 1216;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const raw = Buffer.alloc(h * (1 + w * 4));
    for (let y = 0; y < h; y++) {
      const rowOff = y * (1 + w * 4);
      for (let x = 0; x < w; x++) {
        const p = rowOff + 1 + x * 4;
        raw[p] = 224;
        raw[p + 1] = 228;
        raw[p + 2] = 236;
        raw[p + 3] = 255;
      }
    }
    const basePng = Buffer.concat([
      PNG_SIG,
      makeChunk('IHDR', ihdr),
      makeChunk('IDAT', zlib.deflateSync(raw)),
      makeChunk('IEND', Buffer.alloc(0))
    ]);
    const seededPng = injectPngMetadata(basePng, {
      prompt: '1girl, manga, comic, borderless panels, masterpiece',
      uc: 'worst quality',
      seed: 123456789,
      width: w,
      height: h
    });
    const srcPath = path.join(tmpDir, 'comic_page.png');
    fs.writeFileSync(srcPath, seededPng);

    const res = await typesetTool.execute({
      image: srcPath,
      bubbles: [
        { text: '这下你哪儿也逃不掉了哦♡', x: 0.24, y: 0.16, style: 'speech', direction: 'vertical', tail: 'auto' },
        { text: '绝对不能让他离开……', x: 0.76, y: 0.22, style: 'thought', direction: 'vertical' },
        { text: '给我老实待在这里！', x: 0.26, y: 0.56, style: 'shout', direction: 'vertical' },
        { text: '午后的房间里只剩下急促的呼吸声。', x: 0.50, y: 0.86, style: 'narration', direction: 'horizontal' },
        { text: '咚——！', x: 0.74, y: 0.62, style: 'sfx', color: '#dc2626', angle: -12, scale: 1.3 }
      ]
    });

    assert.equal(res.ok, true);
    assert.equal(res.bubbleCount, 5);
    assert.equal(res.width, w);
    assert.equal(res.height, h);
    assert.equal(res.seed, 123456789);
    assert.ok(fs.existsSync(res.filePath));
    const meta = readPngMetadataFromFile(res.filePath);
    assert.equal(Number(meta.Comment && JSON.parse(meta.Comment).seed), 123456789);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('dsh-nai5-studio stitch_comic tankobon layouts chain into panel-locked typeset_comic (incl. slanted, inset, RTL)', async (t) => {
  const pythonCmd = checkPythonPillow();
  if (!pythonCmd) {
    t.skip('Python 3 with Pillow is not installed in this environment');
    return;
  }

  const tools = createNovelAITools(new NovelAIClient());
  const stitchTool = tools.find(t => t.name === 'stitch_comic');
  const typesetTool = tools.find(t => t.name === 'typeset_comic');
  assert.ok(stitchTool);
  assert.ok(typesetTool);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tankobon-'));
  try {
    const panelBuf = makeMinimalPng([], 160, 120);
    const panels = [];
    for (let i = 1; i <= 6; i++) {
      const p = path.join(tmpDir, `p_${i}.png`);
      fs.writeFileSync(p, panelBuf);
      panels.push(p);
    }

    const stitched = await stitchTool.execute({
      panels: panels.slice(0, 5),
      layout: 'tankobon-5-drama',
      outPath: path.join(tmpDir, 'drama.png')
    });
    assert.equal(stitched.ok, true);
    assert.equal(stitched.layout, 'tankobon-5-drama');
    assert.equal(stitched.width, 1600);
    assert.equal(stitched.height, 2400);
    assert.equal(stitched.panelBoxes.length, 5);

    const lettered = await typesetTool.execute({
      image: stitched.filePath,
      bubbles: [
        { panel: 1, slot: 'top-left', style: 'narration', text: '夜幕降临' },
        { panel: 2, slot: 'top-right', style: 'speech', text: '准备好了吗？' },
        { panel: 3, slot: 'center', style: 'thought', text: '果然还是瞒不住…' },
        { panel: 4, slot: 'bottom-right', style: 'shout', text: '别过来！' },
        { panel: 5, slot: 'top-right', style: 'sfx', text: '咚——！' }
      ]
    });
    assert.equal(lettered.ok, true);
    assert.equal(lettered.bubbleCount, 5);
    assert.ok(fs.existsSync(lettered.filePath));
    const letteredMeta = readPngMetadataFromFile(lettered.filePath);
    assert.ok(letteredMeta.NAI5_ComicLayout);

    const climax = await stitchTool.execute({
      panels,
      layout: 'tankobon-6-climax',
      outPath: path.join(tmpDir, 'climax.png')
    });
    assert.equal(climax.panelBoxes.length, 6);
    assert.equal(climax.panelBoxes[5].isInset, true);

    const rtl = await stitchTool.execute({
      panels: panels.slice(0, 4),
      layout: 'custom',
      readingOrder: 'rtl',
      layoutSpec: {
        rows: [
          { height: 0.45, cols: [{ width: 1.4 }, { width: 1.0 }] },
          { height: 0.55, cols: [{ width: 1.0 }, { width: 1.3 }] }
        ]
      },
      outPath: path.join(tmpDir, 'rtl.png')
    });
    assert.equal(rtl.readingOrder, 'rtl');
    assert.ok(rtl.panelBoxes[0].cx > rtl.panelBoxes[1].cx);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getHostThemeDefaults defaults to false/false and honors config and env overrides', () => {
  const prevEnabled = process.env.NAI5_HOST_THEME;
  const prevReplace = process.env.NAI5_HOST_THEME_REPLACE_BRAND;
  try {
    delete process.env.NAI5_HOST_THEME;
    delete process.env.NAI5_HOST_THEME_REPLACE_BRAND;

    assert.deepEqual(getHostThemeDefaults(), { enabled: false, replaceBrand: false });
    assert.deepEqual(getHostThemeDefaults({ hostTheme: { enabled: true } }), { enabled: true, replaceBrand: false });
    assert.deepEqual(getHostThemeDefaults({ hostTheme: { enabled: true, replaceBrand: true } }), { enabled: true, replaceBrand: true });

    process.env.NAI5_HOST_THEME = '1';
    assert.deepEqual(getHostThemeDefaults({ hostTheme: { enabled: false, replaceBrand: false } }), { enabled: true, replaceBrand: false });

    process.env.NAI5_HOST_THEME = 'false';
    process.env.NAI5_HOST_THEME_REPLACE_BRAND = 'true';
    assert.deepEqual(getHostThemeDefaults({ hostTheme: { enabled: true, replaceBrand: false } }), { enabled: false, replaceBrand: true });
  } finally {
    if (prevEnabled === undefined) delete process.env.NAI5_HOST_THEME;
    else process.env.NAI5_HOST_THEME = prevEnabled;
    if (prevReplace === undefined) delete process.env.NAI5_HOST_THEME_REPLACE_BRAND;
    else process.env.NAI5_HOST_THEME_REPLACE_BRAND = prevReplace;
  }
});

test('built client.js host theme is opt-in (zero side effects when OFF) and toggles cleanly with separate replaceBrand', () => {
  const clientPath = path.resolve(import.meta.dirname, '../client.js');
  const code = fs.readFileSync(clientPath, 'utf8');
  let captured = null;

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage
  };

  const storageMap = new Map();
  const appendedStyles = new Map();
  const mockHtml = {
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: { contains: () => false },
    hasAttribute: () => false,
    getAttribute: () => null
  };
  const mockDoc = {
    documentElement: mockHtml,
    body: {
      tagName: 'BODY',
      classList: { contains: () => false },
      hasAttribute: () => false,
      getAttribute: () => null
    },
    head: {
      appendChild(el) {
        if (el && el.id) appendedStyles.set(el.id, el);
        return el;
      }
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        remove() {
          if (this.id) appendedStyles.delete(this.id);
        }
      };
    },
    getElementById(id) {
      return appendedStyles.get(id) || null;
    }
  };

  try {
    globalThis.document = mockDoc;
    globalThis.localStorage = {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    };
    globalThis.window = {
      __ModuleLoader__: { load(mod) { captured = mod; } },
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      innerWidth: 1440,
      innerHeight: 900
    };

    new Function(code)();
    assert.ok(captured && typeof captured.factory === 'function');

    const effectHooks = [];
    const mockReact = {
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      Fragment: 'Fragment',
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useEffect: (fn) => { effectHooks.push(fn); },
      useCallback: (fn) => fn,
      useRef: (v) => ({ current: v }),
      useMemo: (fn) => fn()
    };

    const plugin = captured.factory((id) => (id === 'react' ? mockReact : null));
    const registeredSlots = new Map();
    const overrideCalls = [];
    const overrideDisposals = [];
    const effectCleanups = [];

    const mockSlots = {
      inject(_slotName, factory) {
        const disp = factory();
        return typeof disp === 'function' ? disp : () => {};
      },
      register(spec, renderFn) {
        const key = `${spec.name}:${spec.id || spec.key || 'default'}`;
        const disposer = () => registeredSlots.delete(key);
        registeredSlots.set(key, { spec, renderFn, disposer });
        return disposer;
      }
    };
    const mockTheme = {
      overrideTokens(source, tokens) {
        overrideCalls.push({ source, tokenCount: Object.keys(tokens).length });
        return () => overrideDisposals.push(source);
      },
      on() { return () => {}; },
      getState: () => ({ effectiveScheme: 'dark' })
    };

    const ctx = {
      inject(deps, cb) {
        if (deps.includes('slots') && deps.includes('sidebarRightTabs')) {
          cb({
            sidebarRightTabs: { register() {} },
            slots: mockSlots
          });
        } else if (deps.includes('slots')) {
          cb({
            slots: mockSlots,
            effect(fn) {
              const d = fn();
              if (typeof d === 'function') effectCleanups.push(d);
            }
          });
        } else if (deps.includes('theme')) {
          cb({
            theme: mockTheme,
            effect(fn) {
              const d = fn();
              if (typeof d === 'function') effectCleanups.push(d);
            }
          });
        }
      }
    };

    plugin.apply(ctx);

    // Default OFF: zero DOM attributes, zero stylesheet, zero token override, zero brand slot replacement
    assert.equal(mockHtml.dataset.nai5HostTheme, undefined);
    assert.equal(appendedStyles.has('nai5-host-theme-style'), false);
    assert.equal(overrideCalls.length, 0);
    assert.equal(registeredSlots.has('sidebar.brand.mark:default'), false);
    assert.equal(registeredSlots.has('settings.general.item:nai5-studio-host-theme'), true);

    const findButtonByText = (node, needle) => {
      if (!node || typeof node !== 'object') return null;
      if (typeof node.type === 'function') {
        return findButtonByText(node.type(node.props || {}), needle);
      }
      if (node.type === 'button' && JSON.stringify(node.children || []).includes(needle)) {
        return node;
      }
      for (const ch of (node.children || [])) {
        if (Array.isArray(ch)) {
          for (const sub of ch) {
            const hit = findButtonByText(sub, needle);
            if (hit) return hit;
          }
        } else {
          const hit = findButtonByText(ch, needle);
          if (hit) return hit;
        }
      }
      return null;
    };

    const settingsEntry = registeredSlots.get('settings.general.item:nai5-studio-host-theme');
    const offTree = settingsEntry.renderFn({});
    const enableBtn = findButtonByText(offTree, '开启 DSH 界面改造');
    assert.ok(enableBtn, 'Settings card must render opt-in enable button');

    // Toggle Host Theme ON -> DOM + stylesheet + token overrides apply, brand stays preserved (replaceBrand=false)
    enableBtn.props.onClick();
    assert.equal(mockHtml.dataset.nai5HostTheme, 'on');
    assert.equal(appendedStyles.has('nai5-host-theme-style'), true);
    assert.equal(overrideCalls.length, 1);
    assert.equal(overrideCalls[0].source, 'dsh-nai5-studio/host-theme');
    assert.equal(registeredSlots.has('sidebar.brand.mark:default'), false);

    // Toggle replaceBrand ON -> brand slots register cleanly
    const onTree = settingsEntry.renderFn({});
    const brandBtn = findButtonByText(onTree, '保留原品牌');
    assert.ok(brandBtn, 'Settings card must render separate replaceBrand toggle when enabled');
    brandBtn.props.onClick();
    assert.equal(registeredSlots.has('sidebar.brand.mark:default'), true);

    // Toggle Host Theme back OFF -> all host styles, dataset attributes, token overrides, and brand slots clean up
    const onWithBrandTree = settingsEntry.renderFn({});
    const disableBtn = findButtonByText(onWithBrandTree, '全局改造：已开启');
    assert.ok(disableBtn);
    disableBtn.props.onClick();
    assert.equal(mockHtml.dataset.nai5HostTheme, undefined);
    assert.equal(appendedStyles.has('nai5-host-theme-style'), false);
    assert.equal(overrideDisposals.length, 1);
    assert.equal(registeredSlots.has('sidebar.brand.mark:default'), false);

    for (const d of effectCleanups) d();
  } finally {
    globalThis.window = prevGlobals.window;
    globalThis.document = prevGlobals.document;
    globalThis.localStorage = prevGlobals.localStorage;
  }
});

test('image_helper.py prepare-ref --v5 preserves aspect ratios cleanly when Pillow is installed', (t) => {
  const pythonCmd = checkPythonPillow();
  if (!pythonCmd) {
    t.skip('Python 3 with Pillow is not installed in this environment');
    return;
  }
  const imageHelper = path.resolve(import.meta.dirname, '../workers/image_helper.py');
  const portraitPng = makeMinimalPng([], 60, 120);
  const v5Proc = spawnSync(pythonCmd, ['-B', imageHelper, 'prepare-ref', '--v5'], {
    input: portraitPng,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });
  assert.equal(v5Proc.status, 0, v5Proc.stderr);
  const v5Json = JSON.parse(v5Proc.stdout.trim());
  assert.equal(v5Json.ok, true);
  assert.ok(v5Json.height > v5Json.width);
  assert.equal(v5Json.width % 64, 0);
  assert.equal(v5Json.height % 64, 0);
});

test('NovelAIClient V5 Native Precise Reference supports 16 refs, 0-5 strength, secondary=0, costume/outfit types, and rejects V5 inpaint', async (t) => {
  // Pure-JS checks (always run even without Pillow)
  assert.equal(resolvePreciseCaption('character_mainoutfit', false), 'character');
  assert.equal(resolvePreciseCaption('character&style_anyoutfit', false), 'character&style');
  assert.throws(() => resolvePreciseCaption('costume', false), /V5 models/);

  const refCost = estimateLocalCost({ width: 832, height: 1216, steps: 28, preciseReferences: [{}, {}], vibeReferences: [{}] });
  assert.equal(refCost, 12);

  if (!checkPythonPillow()) {
    t.skip('Python 3 with Pillow is not installed in this environment');
    return;
  }

  const client = new NovelAIClient();
  const refPng = makeMinimalPng([], 64, 64);

  const refs = [
    { image: refPng, type: 'character_mainoutfit', strength: 3.25 },
    { image: refPng, type: 'character&style_anyoutfit', strength: 6.5 },
    { image: refPng, type: 'costume', strength: 0 },
    { image: refPng, type: 'style', strength: 1.5 },
    { image: refPng, type: 'character', strength: 2.0 },
    { image: refPng, type: 'character&style', strength: 4.5 }
  ];

  const builtFull = await client._buildGenerationPayload(
    sanitizeParams({
      model: 'nai-diffusion-5-full',
      stylePrompt: '<artist> artist:example </artist>',
      positivePrompt: '1girl, solo',
      seed: 123
    }),
    { action: 'generate', preciseReferences: refs }
  );
  assert.equal(builtFull.model, 'nai-diffusion-5-full');
  assert.match(builtFull.fullPrompt, /<artist>\s*artist:example\s*<\/artist>/i);
  assert.equal(builtFull.multipartBuffers.refBuffers.length, 6);
  assert.deepEqual(
    builtFull.payload.parameters.director_reference_descriptions.map((d) => d.caption.base_caption),
    ['character_mainoutfit', 'character&style_anyoutfit', 'costume', 'style', 'character', 'character&style']
  );
  assert.deepEqual(builtFull.payload.parameters.director_reference_strength_values, [3.25, 5, 0, 1.5, 2, 4.5]);
  assert.deepEqual(builtFull.payload.parameters.director_reference_secondary_strength_values, [0, 0, 0, 0, 0, 0]);

  const builtCurated = await client._buildGenerationPayload(
    sanitizeParams({ model: 'nai-diffusion-5-curated', positivePrompt: '1girl', seed: 124 }),
    { action: 'generate', preciseReferences: [{ image: refPng, type: 'costume', strength: 2.2 }] }
  );
  assert.equal(builtCurated.model, 'nai-diffusion-5-curated');

  const builtMedium = await client._buildGenerationPayload(
    sanitizeParams({ model: 'nai-diffusion-5-full-medium', positivePrompt: '1girl', seed: 125 }),
    { action: 'generate', preciseReferences: [{ image: refPng, type: 'character', strength: 1.8 }] }
  );
  assert.equal(builtMedium.model, 'nai-diffusion-5-full-medium');

  const builtI2I = await client._buildGenerationPayload(
    sanitizeParams({ model: 'nai-diffusion-5-full', positivePrompt: '1girl', seed: 126 }),
    {
      action: 'img2img',
      imageInput: refPng,
      strength: 0.6,
      preciseReferences: [{ image: refPng, type: 'character_mainoutfit', strength: 2.5 }]
    }
  );
  assert.equal(builtI2I.model, 'nai-diffusion-5-full');
  assert.ok(Buffer.isBuffer(builtI2I.multipartBuffers.imageBuf));

  await assert.rejects(
    client._buildGenerationPayload(
      sanitizeParams({ model: 'nai-diffusion-5-full', positivePrompt: '1girl', seed: 127 }),
      {
        action: 'infill',
        imageInput: refPng,
        maskInput: refPng,
        preciseReferences: [{ image: refPng, type: 'character', strength: 1 }]
      }
    ),
    /Precise Reference is not supported with V5 inpainting/
  );

  // V4.5 Precise fallback & payload serialization
  const builtV45 = await client._buildGenerationPayload(
    sanitizeParams({
      model: 'nai-diffusion-4-5-full',
      stylePrompt: '<artist> example </artist>',
      positivePrompt: '1girl, solo',
      seed: 128
    }),
    { action: 'generate', preciseReferences: [{ image: refPng, type: 'character', strength: 0.856, fidelity: 0.754 }] }
  );
  assert.equal(builtV45.model, 'nai-diffusion-4-5-full');
  assert.doesNotMatch(builtV45.fullPrompt, /<\/?(artist|style)>/i);
  assert.deepEqual(builtV45.payload.parameters.director_reference_strength_values, [0.86]);
  assert.deepEqual(builtV45.payload.parameters.director_reference_secondary_strength_values, [0.25]);
});

test('tools.js 6-type preciseReferences enum & formatGenerationToolResult omit prompt echo', () => {
  const sampleResult = {
    ok: true,
    filePath: '/tmp/outputs/test.png',
    source_path: '/tmp/outputs/test.png',
    filename: 'test.png',
    character: 'Alice',
    topic: 'Tea',
    rating: 'Safe',
    prompt: 'VERY_LONG_PROMPT_ECHO',
    uc: 'VERY_LONG_UC_ECHO',
    stylePrompt: '<artist>LONG_STYLE</artist>',
    characterPrompts: [{ prompt: 'CHAR_ECHO' }],
    seed: 123456,
    anlas: 0,
    width: 832,
    height: 1216,
    steps: 28,
    model: 'nai-diffusion-5-full'
  };

  const singleRendered = JSON.parse(formatGenerationToolResult(sampleResult));
  assert.equal(singleRendered.ok, true);
  assert.equal(singleRendered.filePath, '/tmp/outputs/test.png');
  assert.equal(singleRendered.seed, 123456);
  assert.equal(singleRendered.prompt, undefined);
  assert.equal(singleRendered.uc, undefined);
  assert.equal(singleRendered.stylePrompt, undefined);
  assert.equal(singleRendered.characterPrompts, undefined);

  const batchRendered = JSON.parse(formatGenerationToolResult({
    ...sampleResult,
    count: 2,
    results: [
      sampleResult,
      { ...sampleResult, filePath: '/tmp/outputs/test_2.png', seed: 123457 }
    ]
  }));
  assert.equal(batchRendered.count, 2);
  assert.equal(batchRendered.results.length, 2);
  assert.equal(batchRendered.results[1].seed, 123457);
  assert.equal(batchRendered.results[1].prompt, undefined);

  const tools = createNovelAITools(new NovelAIClient());
  for (const name of ['generate_image', 'img2img', 'inpaint']) {
    const t = tools.find(x => x.name === name);
    const refTypes = t.parameters.properties.preciseReferences.items.properties.type.enum;
    assert.deepEqual(refTypes, ['character&style', 'character', 'style', 'costume', 'character_mainoutfit', 'character&style_anyoutfit']);
    const out = t.output.render({}, sampleResult);
    const parsed = JSON.parse(out[0].text);
    assert.equal(parsed.prompt, undefined, `${name} render must omit prompt echo`);
    assert.equal(parsed.filePath, sampleResult.filePath);
  }
});

test('sessionBridge ephemeral one-shot evolution applies once for agent and auto-releases on subsequent creations', () => {
  const client = new NovelAIClient();

  client.updateBridgeState({
    ephemeral: {
      active: true,
      remainingUses: 1,
      ttlMs: 60000,
      locks: { lockStyle: true, lockAspect: true },
      overrides: {
        stylePrompt: '<artist>ephemeral_test</artist>',
        width: 1216,
        height: 832
      }
    }
  });
  assert.equal(client.getBridgeState().ephemeral.active, true);
  assert.equal(client.getBridgeState().locks.enabled, false);

  const preSuccessRun = client.applyAgentBridgeLocks(
    { positivePrompt: '1girl, solo' },
    { consumeEphemeral: false }
  );
  assert.equal(preSuccessRun.stylePrompt, '<artist>ephemeral_test</artist>');
  assert.equal(preSuccessRun.width, 1216);
  assert.equal(preSuccessRun.height, 832);
  assert.equal(client.getBridgeState().ephemeral.active, true);

  const customOverrideRun = client.applyAgentBridgeLocks(
    { positivePrompt: '1girl, solo', stylePrompt: '<artist>custom</artist>', width: 1024, height: 1024 },
    { consumeEphemeral: false }
  );
  assert.equal(customOverrideRun.stylePrompt, '<artist>custom</artist>');
  assert.equal(customOverrideRun.width, 1024);
  assert.equal(customOverrideRun.height, 1024);

  client._consumeEphemeralLock();
  assert.equal(client.getBridgeState().ephemeral.active, false);

  const secondRun = client.applyAgentBridgeLocks(
    { positivePrompt: '1boy, solo', width: 832, height: 1216 },
    { consumeEphemeral: true }
  );
  assert.equal(secondRun.stylePrompt, undefined);
  assert.equal(secondRun.width, 832);
  assert.equal(secondRun.height, 1216);
});

test('nai5 compaction resolveNai5Budget scales safely across 1M, 128k, and 32k windows', () => {
  const cfg = resolveNai5CompactionConfig();
  assert.equal(cfg.maxThresholdTokens, 56000);
  assert.equal(cfg.retainTokens, 10000);

  const b1m = resolveNai5Budget(cfg, 1048576, 262144);
  assert.equal(b1m.thresholdTokens, 56000);
  assert.equal(b1m.retainTokens, 10000);

  const b128k = resolveNai5Budget(cfg, 131072, 16384);
  assert.equal(b128k.thresholdTokens, 56000);
  assert.equal(b128k.retainTokens, 10000);

  const b32k = resolveNai5Budget(cfg, 32768, 4096);
  assert.ok(b32k !== null);
  assert.ok(b32k.thresholdTokens < 32768);
  assert.ok(b32k.retainTokens < b32k.thresholdTokens);
  assert.ok(b32k.thresholdTokens <= Math.floor(32768 * cfg.fallbackThresholdRatio));
});

test('nai5 compaction selectBalancedCompactableRange preserves system head and tool-call/result pairs', () => {
  const events = new Map([
    [0, { seq: 0, type: 'system/message', data: {} }],
    [1, { seq: 1, type: 'user/message', data: {} }],
    [2, { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', id: 'c1' }] } } }],
    [3, { seq: 3, type: 'tool/result', data: {} }],
    [4, { seq: 4, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'done 1' }] } } }],
    [5, { seq: 5, type: 'user/message', data: {} }],
    [6, { seq: 6, type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', id: 'c2' }] } } }],
    [7, { seq: 7, type: 'tool/result', data: {} }]
  ]);
  const session = {
    surface: { nodes: [0, 1, 2, 3, 4, 5, 6, 7] },
    eventAt: (seq) => events.get(seq)
  };
  const measurement = {
    nodes: [
      { seq: 0, tokens: 5000 },
      { seq: 1, tokens: 2000 },
      { seq: 2, tokens: 4000 },
      { seq: 3, tokens: 8000 },
      { seq: 4, tokens: 2000 },
      { seq: 5, tokens: 1000 },
      { seq: 6, tokens: 2000 },
      { seq: 7, tokens: 4000 }
    ]
  };
  const range = selectBalancedCompactableRange(session, measurement, 10000);
  assert.deepEqual(range, { start: 1, end: 1 });
  assert.equal(selectBalancedCompactableRange(session, measurement, 50000), null);
});

test('nai5 compaction assembleSummaryStream assembles text, filters reasoning, and rejects truncation/errors', async () => {
  async function* okStream() {
    yield { type: 'block-start', index: 0, blockType: 'reasoning' };
    yield { type: 'reasoning-delta', index: 0, text: 'internal thought' };
    yield { type: 'block-start', index: 1, blockType: 'text' };
    yield { type: 'text-delta', index: 1, text: '## Active Characters\n- Alice' };
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
  const ok = await assembleSummaryStream(okStream());
  assert.equal(ok.summary.length, 1);
  assert.equal(ok.summary[0].text, '## Active Characters\n- Alice');
  assert.equal(ok.rawOutput.length, 2);
  assert.deepEqual(ok.usage, { inputTokens: 100, outputTokens: 20 });

  async function* maxTokensStream() {
    yield { type: 'text-delta', index: 0, text: 'partial' };
    yield { type: 'finish', reason: { kind: 'max-tokens' } };
  }
  await assert.rejects(() => assembleSummaryStream(maxTokensStream()), (err) => err.code === 'MAX_TOKENS');

  async function* errStream() {
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'slow down' } } };
  }
  await assert.rejects(() => assembleSummaryStream(errStream()), (err) => err.code === 'RATE_LIMIT');
});

test('nai5 compaction apply(ctx) wires pre-step pruning/summarization, overflow recovery, and effect cleanup', async () => {
  const listeners = new Map();
  const effectCleanups = [];
  let currentTotalTokens = 62000;
  let replaceGeneration = 0;
  let compactRegionCalls = 0;
  let pruneCalls = 0;
  const streamRequests = [];

  const events = new Map([
    [0, { seq: 0, type: 'system/message', data: {} }],
    [1, { seq: 1, type: 'user/message', data: {} }],
    [2, { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'ok' }] } } }],
    [3, { seq: 3, type: 'user/message', data: {} }]
  ]);
  const session = {
    id: 'sess-test',
    seq: 4,
    surface: {
      nodes: [0, 1, 2, 3],
      get replaceGeneration() { return replaceGeneration; }
    },
    requestHeader: () => ({ config: { provider: 'openai', model: 'test-model', maxTokens: 262144 } }),
    toolHistory: () => [],
    eventAt: (seq) => events.get(seq)
  };

  const originalSummarize = async () => ({ summary: [{ type: 'text', text: 'orig' }] });
  const originalCompactIfNeeded = async () => null;
  const compaction = {
    summarize: originalSummarize,
    compactIfNeeded: originalCompactIfNeeded,
    compactRegion: async (start, end) => {
      compactRegionCalls += 1;
      replaceGeneration += 1;
      currentTotalTokens = 12000;
      return { shadowedRange: { start, end }, shadowedSeqs: [start, end], shadowedTokenCount: 50000 };
    }
  };

  const pruner = {
    pruneSession: () => {
      pruneCalls += 1;
      if (pruneCalls === 1) currentTotalTokens = 40000;
    }
  };

  const ctx = {
    compaction,
    get: (name) => (name === 'toolResultPruner' ? pruner : undefined),
    tokenMeter: {
      measure: () => ({
        totalTokens: currentTotalTokens,
        nodes: [
          { seq: 0, tokens: 4000 },
          { seq: 1, tokens: Math.max(1000, currentTotalTokens - 16000) },
          { seq: 2, tokens: 6000 },
          { seq: 3, tokens: 6000 }
        ]
      })
    },
    llm: {
      resolveModelInfo: async () => ({ context: { contextWindow: 1048576 }, defaultMaxTokens: 262144 }),
      stream: (opts) => {
        streamRequests.push(opts);
        return (async function* () {
          yield { type: 'text-delta', index: 0, text: '## Active Characters & Appearance Locks\n- Alice' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      }
    },
    sessions: {},
    logger: { info() {}, warn() {} },
    on: (ev, fn) => {
      const list = listeners.get(ev) || [];
      list.push(fn);
      listeners.set(ev, list);
    },
    effect: (fn) => { effectCleanups.push(fn()); }
  };

  applyNai5Compaction(ctx, {});

  const preStep = listeners.get('agent/pre-step')[0];
  await preStep({ agent: { session, options: {} }, signal: { aborted: false } }, async () => ({ kind: 'continue' }));
  assert.equal(pruneCalls, 1);
  assert.equal(compactRegionCalls, 0);

  currentTotalTokens = 65000;
  await preStep({ agent: { session, options: {} }, signal: { aborted: false } }, async () => ({ kind: 'continue' }));
  assert.equal(pruneCalls, 2);
  assert.equal(compactRegionCalls, 1);

  const prefixSystem = { role: 'system', content: [{ type: 'text', text: 'sys' }] };
  const dummyTools = [{ name: 'generate_image' }];
  const sumRes = await compaction.summarize(
    { messages: [prefixSystem], tools: dummyTools },
    { session, options: {} }
  );
  assert.equal(sumRes.llmStreamCall, true);
  assert.equal(streamRequests.length, 1);
  assert.equal(streamRequests[0].purpose, 'compaction');
  assert.deepEqual(streamRequests[0].tools, dummyTools);
  assert.equal(streamRequests[0].messages[0], prefixSystem);
  assert.equal(streamRequests[0].messages[1].content[0].text, NAI5_COMPACTION_INSTRUCTION);

  const reqErr = listeners.get('agent/request-error')[0];
  const errAction = await reqErr(
    { agent: { session, options: {} }, failure: { code: 'CONTEXT_WINDOW_EXCEEDED' }, signal: { aborted: false } },
    async () => ({ kind: 'fail' })
  );
  assert.deepEqual(errAction, { kind: 'retry' });
  assert.equal(compactRegionCalls, 2);

  for (const cleanup of effectCleanups) cleanup();
  assert.equal(compaction.summarize, originalSummarize);
  assert.equal(compaction.compactIfNeeded, originalCompactIfNeeded);
});

test('client.js enhanceWithCodex strips no text only when Text: is present', () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-enhance-'));
  try {
    saveExternalPresets('artist', [
      { id: '01', code: '01', name: 'Soft Test', group: 'Test', prompt: '<artist> example </artist> <style> painterly, no text </style>' }
    ], { dataDir: tmpData });

    const client = new NovelAIClient({ dataDir: tmpData });
    const normal = client.enhanceWithCodex({
      positivePrompt: '1girl, solo, standing in garden',
      style: '01'
    });
    assert.match(normal.stylePrompt, /\bno text\b/i);

    const withText = client.enhanceWithCodex({
      positivePrompt: '1girl, solo, holding sign, Text: "Hello"',
      style: '01'
    });
    assert.doesNotMatch(withText.stylePrompt, /\bno text\b/i);
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('archiveManager indexes comics/ subdir and clears metadata/favorites caches on setOutputDir', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nai5-comics-idx-'));
  const dirA = path.join(tmpRoot, 'outA');
  const dirB = path.join(tmpRoot, 'outB');
  const comicDirA = path.join(dirA, 'comics');
  const charDirB = path.join(dirB, '2026-12-08', 'CharB');
  fs.mkdirSync(comicDirA, { recursive: true });
  fs.mkdirSync(charDirB, { recursive: true });

  const pngBuf = makeMinimalPng([], 64, 64);
  const comicImg = path.join(comicDirA, 'comic_page_01_lettered.png');
  const charBImg = path.join(charDirB, '120000_CharB_walk_Safe_01_s55.png');
  fs.writeFileSync(comicImg, pngBuf);
  fs.writeFileSync(charBImg, pngBuf);

  try {
    archiveManager.setOutputDir(dirA);
    archiveManager.toggleFavorite(comicImg);
    const qA = archiveManager.queryGallery({ character: 'comics' });
    assert.equal(qA.records.length, 1);
    assert.equal(qA.records[0].character, 'comics');
    assert.equal(archiveManager.listFavorites().length, 1);

    archiveManager.setOutputDir(dirB);
    assert.equal(archiveManager.listFavorites().length, 0);
    const qB = archiveManager.queryGallery({});
    assert.equal(qB.records.length, 1);
    assert.equal(qB.records[0].character, 'CharB');
  } finally {
    archiveManager.dispose();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('package.json exports ./compaction and cordis.patch.yml sets hostTheme default OFF with compaction group', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./compaction'], './lib/compaction.js');

  const patch = fs.readFileSync(path.join(rootDir, 'cordis.patch.yml'), 'utf8');
  for (const required of [
    'enabled: false',
    'replaceBrand: false',
    '@deepseek-ai/dsh-compaction-tool-result-pruner',
    '@deepseek-ai/dsh-compaction-basic',
    'dsh-nai5-studio/compaction',
    '@deepseek-ai/dsh-command-compact',
    'maxThresholdTokens: 56000',
    'auto: false',
    'tool-fs',
    'tool-fs-search',
    'tool-web'
  ]) {
    assert.ok(patch.includes(required), `cordis.patch.yml missing expected entry: ${required}`);
  }
});
