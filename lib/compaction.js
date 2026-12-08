/**
 * NAI5 Drawing-Specialized Auto-Compaction Plugin (`dsh-nai5-studio/compaction`).
 *
 * Zero external npm imports so Cordis can load it directly from a junctioned local
 * bundle outside DSH's own node_modules tree. Wraps the sibling `compaction` service
 * (`@deepseek-ai/dsh-compaction-basic` with `auto: false`) to provide:
 *  - Cross-model absolute low-watermark pressure trigger (default 56,000 tokens, retain 10,000)
 *  - Model-free tool-result pruning before any LLM summary call
 *  - Drawing State Checkpoint summarization preserving OC tags, style codes, seeds & file paths
 *  - KV-cache prefix reuse (`system/message` + `tools` + shadowed messages + trailing directive)
 *  - Automatic recovery on model switch and `CONTEXT_WINDOW_EXCEEDED`
 *
 * @module dsh-nai5-studio/compaction
 */

export const name = 'nai5-compaction';
export const inject = ['compaction', 'llm', 'tokenMeter', 'sessions'];

export const NAI5_COMPACTION_INSTRUCTION = [
  'You are acting as a drawing-workflow context compaction engine for NovelAI Diffusion V5 (NAI5 Studio). Condense the conversation ABOVE into a compact Drawing State Checkpoint so the assistant can seamlessly continue generating, editing, or continuing stories/comics with zero loss of visual continuity.',
  '',
  'Output EXACTLY the Markdown structure below: keep every section, in order. Use terse bullet points, not prose paragraphs. Write "(none)" for an empty section — never drop a section.',
  '',
  '## Active Characters & Appearance Locks',
  '- [character/OC name: hair, eyes, body type, facial traits, exact Danbooru appearance tags, current outfit/state]',
  '',
  '## Active Style, Rating & Technical Settings',
  '- [artist preset code e.g. "01"/"60" or custom <artist>/<style> tweaks, aspect/resolution, rating / content tier, model/effort/variety, recurring UC additions, fixed seed if locked]',
  '',
  '## Latest Generated Works (Keep Last 3-5 Key Outputs)',
  '- [exact filePath | seed | 1-line scene/pose summary for img2img, inpaint, upscale, or series continuation]',
  '',
  '## Current Scene, Story Continuity & Next Direction',
  '- [ongoing plot/comic progress, character dynamics, lighting/mood, pending multi-panel or variation plan]',
  '',
  '## User Preferences, Corrections & Taboos',
  '- [explicit user preferences, aesthetic/intensity requirements, corrections made, banned elements]',
  '',
  'Rules:',
  '- Preserve exact file paths, numeric seeds, preset codes, Danbooru tags, and prompt terminology verbatim without dropping details.',
  '- Drop obsolete prompt drafts, superseded variations, and verbose tool call/result payloads.',
  '- Keep the entire checkpoint concise (target 300-800 tokens).',
  '- Do NOT mention this compaction request or call any tool.',
  '- If a prior <compacted-summary> block appears above, merge still-valid facts with newer progress into one consolidated checkpoint.',
].join('\n');

const DEFAULTS = Object.freeze({
  maxThresholdTokens: 56000,
  fallbackThresholdRatio: 0.55,
  headroomTokens: 16384,
  retainTokens: 10000,
  maxSummaryTokens: 16384,
  compactionRetries: 1,
  maxOverflowRetries: 1,
  summarizationProvider: '',
  summarizationModel: '',
  auto: true,
});

function assertPositiveInt(label, value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`nai5-compaction: ${label} (${String(value)}) must be a positive integer`);
  }
}

function assertNonNegativeInt(label, value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`nai5-compaction: ${label} (${String(value)}) must be a non-negative integer`);
  }
}

/**
 * Validate and freeze plugin configuration with NAI5 low-watermark defaults.
 */
export function resolveNai5CompactionConfig(raw = {}) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const maxThresholdTokens = cfg.maxThresholdTokens ?? DEFAULTS.maxThresholdTokens;
  const fallbackThresholdRatio = cfg.fallbackThresholdRatio ?? DEFAULTS.fallbackThresholdRatio;
  const headroomTokens = cfg.headroomTokens ?? DEFAULTS.headroomTokens;
  const retainTokens = cfg.retainTokens ?? DEFAULTS.retainTokens;
  const maxSummaryTokens = cfg.maxSummaryTokens ?? DEFAULTS.maxSummaryTokens;
  const compactionRetries = cfg.compactionRetries ?? DEFAULTS.compactionRetries;
  const maxOverflowRetries = cfg.maxOverflowRetries ?? DEFAULTS.maxOverflowRetries;
  const summarizationProvider = cfg.summarizationProvider ?? DEFAULTS.summarizationProvider;
  const summarizationModel = cfg.summarizationModel ?? DEFAULTS.summarizationModel;
  const auto = cfg.auto ?? DEFAULTS.auto;

  assertPositiveInt('maxThresholdTokens', maxThresholdTokens);
  if (typeof fallbackThresholdRatio !== 'number' || !Number.isFinite(fallbackThresholdRatio) || fallbackThresholdRatio <= 0 || fallbackThresholdRatio > 1) {
    throw new Error(`nai5-compaction: fallbackThresholdRatio (${String(fallbackThresholdRatio)}) must be in (0, 1]`);
  }
  assertNonNegativeInt('headroomTokens', headroomTokens);
  assertNonNegativeInt('retainTokens', retainTokens);
  assertPositiveInt('maxSummaryTokens', maxSummaryTokens);
  assertNonNegativeInt('compactionRetries', compactionRetries);
  assertNonNegativeInt('maxOverflowRetries', maxOverflowRetries);
  if (typeof summarizationProvider !== 'string' || typeof summarizationModel !== 'string') {
    throw new Error('nai5-compaction: summarizationProvider and summarizationModel must be strings');
  }
  if ((summarizationProvider.length === 0) !== (summarizationModel.length === 0)) {
    throw new Error('nai5-compaction: summarizationProvider and summarizationModel must both be empty or both be non-empty');
  }
  if (typeof auto !== 'boolean') {
    throw new Error('nai5-compaction: auto must be a boolean');
  }

  return Object.freeze({
    maxThresholdTokens,
    fallbackThresholdRatio,
    headroomTokens,
    retainTokens,
    maxSummaryTokens,
    compactionRetries,
    maxOverflowRetries,
    summarizationProvider,
    summarizationModel,
    auto,
  });
}

/**
 * Compute concrete trigger and retention budgets for a model capacity.
 * Ensures safe scaling from 32k models up to 1M-2M context windows.
 */
export function resolveNai5Budget(config, contextWindow, reservedCompletionTokens = 0) {
  if (!Number.isInteger(contextWindow) || contextWindow <= 0) return null;
  const safeReserved = Math.max(0, Number.isFinite(reservedCompletionTokens) ? Math.floor(reservedCompletionTokens) : 0);
  const messageBudget = contextWindow - safeReserved;
  if (messageBudget <= 0) return null;

  const effectiveHeadroom = Math.min(config.headroomTokens, Math.floor(messageBudget * 0.25));
  const pressureBudget = messageBudget - effectiveHeadroom;
  if (pressureBudget <= 0) return null;

  const ratioThreshold = Math.floor(Math.min(contextWindow * config.fallbackThresholdRatio, pressureBudget));
  const thresholdTokens = Math.max(1, Math.min(config.maxThresholdTokens, ratioThreshold));
  const retainTokens = Math.min(config.retainTokens, Math.max(0, Math.floor(thresholdTokens * 0.35)));

  return { thresholdTokens, retainTokens, pressureBudget };
}

/**
 * Select the oldest contiguous balanced surface range before the retained recent tail.
 * Never includes a leading `system/message` (index 0) and never splits a tool-call/result pair.
 */
export function selectBalancedCompactableRange(session, measurement, retainTokens) {
  const pricedNodes = measurement?.nodes;
  if (!Array.isArray(pricedNodes) || pricedNodes.length === 0) return null;

  const surfaceNodes = session?.surface?.nodes;
  if (!Array.isArray(surfaceNodes) || surfaceNodes.length !== pricedNodes.length
    || surfaceNodes.some((seq, index) => seq !== pricedNodes[index]?.seq)) {
    throw new Error('nai5-compaction: token-meter surface does not match the current session surface');
  }

  const headEvent = session.eventAt(surfaceNodes[0]);
  const firstIdx = headEvent?.type === 'system/message' ? 1 : 0;

  let accumulated = 0;
  let keepFromIdx = pricedNodes.length;
  for (let index = pricedNodes.length - 1; index >= 0; index -= 1) {
    accumulated += Number(pricedNodes[index]?.tokens) || 0;
    keepFromIdx = index;
    if (accumulated >= retainTokens) break;
  }
  if (keepFromIdx <= firstIdx) return null;

  // Build cutBalanced[0..n]: cutBalanced[i] is true iff no unanswered tool-call crosses before surfaceNodes[i].
  const cutBalanced = new Array(surfaceNodes.length + 1);
  cutBalanced[0] = true;
  let openToolCalls = 0;
  for (let i = 0; i < surfaceNodes.length; i += 1) {
    const seq = surfaceNodes[i];
    const event = session.eventAt(seq);
    if (!event || event.seq !== seq) {
      throw new Error(`nai5-compaction: surface seq ${seq} has no matching session event`);
    }
    if (event.type === 'assistant/message') {
      const blocks = event.data?.message?.content;
      if (Array.isArray(blocks)) {
        for (const block of blocks) {
          if (block?.type === 'tool-call') openToolCalls += 1;
        }
      }
    } else if (event.type === 'tool/result') {
      openToolCalls -= 1;
      if (openToolCalls < 0) {
        throw new Error(`nai5-compaction: tool/result at seq ${seq} has no matching tool-call`);
      }
    }
    cutBalanced[i + 1] = openToolCalls === 0;
  }

  while (keepFromIdx > firstIdx && !cutBalanced[keepFromIdx]) {
    keepFromIdx -= 1;
  }
  if (keepFromIdx <= firstIdx) return null;

  return {
    start: surfaceNodes[firstIdx],
    end: surfaceNodes[keepFromIdx - 1],
  };
}

/**
 * Assemble a `ctx.llm.stream()` async iterable into text-only summary blocks.
 */
export async function assembleSummaryStream(stream) {
  const partials = new Map();
  const order = [];
  let usage;
  let finish;

  const ensure = (index, blockType) => {
    let p = partials.get(index);
    if (!p) {
      p = { blockType, text: '', toolCallArguments: '' };
      partials.set(index, p);
      order.push(index);
    }
    return p;
  };

  for await (const chunk of stream) {
    if (!chunk || typeof chunk !== 'object') continue;
    switch (chunk.type) {
      case 'block-start': {
        if (!partials.has(chunk.index)) {
          order.push(chunk.index);
          partials.set(chunk.index, {
            blockType: chunk.blockType,
            text: '',
            toolCallArguments: '',
          });
        }
        break;
      }
      case 'text-delta':
      case 'reasoning-delta': {
        const p = ensure(chunk.index, chunk.type === 'text-delta' ? 'text' : 'reasoning');
        if (!p.block) p.text += chunk.text ?? '';
        break;
      }
      case 'tool-call-delta': {
        const p = ensure(chunk.index, 'tool-call');
        if (!p.block) {
          p.toolCallId = chunk.id;
          if (chunk.name) p.toolCallName = chunk.name;
          p.toolCallArguments += chunk.argumentsDelta ?? '';
        }
        break;
      }
      case 'block-end': {
        const p = ensure(chunk.index, chunk.block?.type || 'text');
        if (!p.block) p.block = chunk.block;
        break;
      }
      case 'usage': {
        usage = chunk.usage;
        break;
      }
      case 'finish': {
        finish = chunk.reason;
        break;
      }
      default:
        break;
    }
  }

  if (finish?.kind === 'error' || finish?.kind === 'aborted') {
    const failure = finish.failure;
    const err = new Error(failure?.message || `summarization failed (${finish.kind})`);
    err.code = failure?.code || 'SUMMARY_ERROR';
    err.failure = failure;
    throw err;
  }
  if (finish?.kind === 'max-tokens') {
    const err = new Error('summarization truncated at the token cap (incomplete checkpoint)');
    err.code = 'MAX_TOKENS';
    throw err;
  }

  const all = order.map((index) => {
    const p = partials.get(index);
    if (p.block) return p.block;
    switch (p.blockType) {
      case 'text':
        return { type: 'text', text: p.text };
      case 'reasoning':
        return { type: 'reasoning', text: p.text };
      case 'tool-call':
        return {
          type: 'tool-call',
          id: p.toolCallId ?? `call-${index}`,
          name: p.toolCallName ?? '',
          arguments: p.toolCallArguments,
        };
      default:
        throw new Error(`cannot assemble incomplete block of type "${p.blockType}"`);
    }
  });

  const rawOutput = finish?.kind === 'max-tokens'
    ? all.filter(block => block?.type !== 'tool-call')
    : all;

  if (rawOutput.some(block => block?.type === 'image')) {
    const err = new Error('compaction summary cannot contain image output');
    err.code = 'UNSUPPORTED_CONTENT';
    throw err;
  }

  const summary = rawOutput.filter(block => block?.type === 'text');
  if (!summary.some(block => typeof block.text === 'string' && block.text.trim().length > 0)) {
    throw new Error('summarization produced no text summary content');
  }

  return { summary, rawOutput, ...(usage === undefined ? {} : { usage }) };
}

function routedTarget(session) {
  const cfg = session?.requestHeader?.()?.config;
  if (!cfg || !cfg.provider || !cfg.model) return undefined;
  return { provider: cfg.provider, model: cfg.model };
}

function resolveSummaryTarget(config, agent) {
  if (config.summarizationProvider.length > 0 && config.summarizationModel.length > 0) {
    return { provider: config.summarizationProvider, model: config.summarizationModel };
  }
  const latest = routedTarget(agent?.session);
  if (latest) return latest;
  const optProvider = agent?.options?.provider;
  const optModel = agent?.options?.model;
  if (optProvider && optModel) return { provider: optProvider, model: optModel };
  return undefined;
}

function hasActiveUnmatchedCompaction(session) {
  let latestEndSeedSeq;
  for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
    const ev = session.eventAt(seq);
    if (!ev) continue;
    if (latestEndSeedSeq === undefined && ev.type === 'session/end-seed') {
      latestEndSeedSeq = ev.seq;
    }
    if (ev.type === 'compaction/start') {
      return !(latestEndSeedSeq !== undefined && latestEndSeedSeq > ev.seq);
    }
    if (ev.type === 'compaction/end') {
      return false;
    }
  }
  return false;
}

function createDirectiveMessage() {
  return Object.freeze({
    role: 'user',
    content: Object.freeze([
      Object.freeze({ type: 'text', text: NAI5_COMPACTION_INSTRUCTION }),
    ]),
  });
}

export function apply(ctx, rawConfig = {}) {
  const config = resolveNai5CompactionConfig(rawConfig);
  const compaction = ctx.compaction;
  const originalSummarize = compaction.summarize;
  const originalCompactIfNeeded = compaction.compactIfNeeded;

  const warnedTargets = new Set();
  const overflowRetries = new WeakMap();
  const overflowAgents = new WeakMap();

  const logResult = (result, trigger) => {
    ctx.logger?.info?.(
      `nai5-compaction (${trigger}): shadowed ${result.shadowedSeqs.length} surface nodes `
      + `(seqs ${result.shadowedRange.start}-${result.shadowedRange.end}, `
      + `~${result.shadowedTokenCount} tokens)`,
    );
  };

  compaction.summarize = async (input, agent, signal) => {
    const target = resolveSummaryTarget(config, agent);
    if (!target) {
      throw new Error(
        'nai5-compaction: no provider/model available for summarization; route one request or set summarizationProvider/summarizationModel',
      );
    }

    const messages = [
      ...(Array.isArray(input?.messages) ? input.messages : []),
      createDirectiveMessage(),
    ];
    const options = {
      provider: target.provider,
      model: target.model,
      messages,
      toolHistory: agent.session.toolHistory(),
      ...(input?.tools === undefined ? {} : { tools: [...input.tools] }),
      maxTokens: config.maxSummaryTokens,
      sessionId: agent.session.id,
      purpose: 'compaction',
      ...(signal === undefined ? {} : { signal }),
    };

    try {
      const assembled = await assembleSummaryStream(ctx.llm.stream(options));
      return {
        summary: assembled.summary,
        rawOutput: assembled.rawOutput,
        llmStreamCall: true,
        provider: options.provider,
        model: options.model,
        maxTokens: config.maxSummaryTokens,
        ...(assembled.usage === undefined ? {} : { usage: assembled.usage }),
      };
    } catch (err) {
      // Preserve DSH's instanceof LlmError handling inside dsh-compaction-image-offload
      if (err?.code === 'IMAGE_OFFLOAD_REQUIRED' && typeof originalSummarize === 'function') {
        return await originalSummarize.call(compaction, input, agent, signal);
      }
      throw err;
    }
  };

  async function compactPressure(agent, header, signal, requireBelowThreshold) {
    const target = header.config;
    const targetKey = `${target.provider}/${target.model}`;
    const meter = ctx.tokenMeter;
    let measurement = meter.measure(agent.session, header);
    const info = await ctx.llm.resolveModelInfo(target.provider, target.model, signal);

    if (hasActiveUnmatchedCompaction(agent.session)) {
      const busyErr = new Error('automatic pressure compaction: compaction already in progress');
      busyErr.code = 'busy';
      throw busyErr;
    }
    if (info?.context === undefined) {
      const cfgErr = new Error(
        `nai5-compaction: no context capacity for ${targetKey}; configure contextWindow on that adapter model`,
      );
      cfgErr.targetKey = targetKey;
      throw cfgErr;
    }

    const reserved = header.config?.maxTokens ?? info.defaultMaxTokens ?? 0;
    const budget = resolveNai5Budget(config, info.context.contextWindow, reserved);
    if (budget === null) {
      const cfgErr = new Error(
        `nai5-compaction: ${targetKey} reserves ${reserved} completion tokens of ${info.context.contextWindow}, leaving no pressure budget`,
      );
      cfgErr.targetKey = targetKey;
      throw cfgErr;
    }

    if (measurement.totalTokens < budget.thresholdTokens) return null;

    // Step 1: model-free pruning of oversized tool outputs first
    const pruner = typeof ctx.get === 'function' ? ctx.get('toolResultPruner') : ctx.toolResultPruner;
    if (pruner && typeof pruner.pruneSession === 'function') {
      pruner.pruneSession(agent.session);
      measurement = meter.measure(agent.session, header);
    }
    if (measurement.totalTokens < budget.thresholdTokens) return null;

    // Step 2: Drawing State Checkpoint summarization over oldest balanced range
    let result = null;
    for (let attempt = 0; attempt <= config.compactionRetries; attempt += 1) {
      const range = selectBalancedCompactableRange(agent.session, measurement, budget.retainTokens);
      if (range === null) {
        if (result === null && !requireBelowThreshold) return null;
        throw new Error(
          'no safe compaction range can reduce context below threshold '
          + `(${measurement.totalTokens} estimated tokens >= threshold ${budget.thresholdTokens})`,
        );
      }
      result = await compaction.compactRegion(range.start, range.end, agent, signal);
      measurement = meter.measure(agent.session, header);
      if (measurement.totalTokens < budget.thresholdTokens) return result;
    }

    if (!requireBelowThreshold) return result;

    throw new Error(
      `compaction still above threshold after ${config.compactionRetries + 1} compaction attempts `
      + `(${measurement.totalTokens} estimated tokens >= threshold ${budget.thresholdTokens})`,
    );
  }

  compaction.compactIfNeeded = async (agent, trigger, signal) => {
    const header = agent.session.requestHeader();
    if (header === undefined || routedTarget(agent.session) === undefined) return null;
    if (trigger === 'pressure') {
      return compactPressure(agent, header, signal, false);
    }
    if (trigger === 'context-overflow') {
      const pruner = typeof ctx.get === 'function' ? ctx.get('toolResultPruner') : ctx.toolResultPruner;
      pruner?.pruneSession(agent.session);
      const measurement = ctx.tokenMeter.measure(agent.session);
      const range = selectBalancedCompactableRange(agent.session, measurement, 0);
      if (range === null) return null;
      return compaction.compactRegion(range.start, range.end, agent, signal);
    }
    throw new Error(`nai5-compaction: unknown compaction trigger "${String(trigger)}"`);
  };

  if (config.auto) {
    ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
      if (!signal?.aborted) {
        try {
          const result = await compaction.compactIfNeeded(agent, 'pressure', signal);
          if (result !== null) logResult(result, 'step pressure');
        } catch (error) {
          if (error?.targetKey) {
            if (warnedTargets.has(error.targetKey)) return next();
            warnedTargets.add(error.targetKey);
          }
          const message = error instanceof Error ? error.message : String(error);
          ctx.logger?.warn?.(`nai5-compaction step compaction failed: ${message}; continuing the turn`);
        }
      }
      return next();
    });

    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'idle') overflowRetries.delete(agent);
    });

    ctx.on('agent/request', async ({ agent, signal }, next) => {
      const reqConfig = await next();
      const previous = agent.session.requestHeader();
      if (signal?.aborted || previous === undefined || !reqConfig?.provider || !reqConfig?.model
        || (previous.config.provider === reqConfig.provider && previous.config.model === reqConfig.model)) {
        return reqConfig;
      }
      try {
        const header = { ...previous, config: reqConfig };
        const result = await compactPressure(agent, header, signal, true);
        if (result !== null) logResult(result, 'model switch');
      } catch (error) {
        signal?.throwIfAborted?.();
        const message = error instanceof Error ? error.message : String(error);
        const switchErr = new Error(
          `Cannot switch to ${reqConfig.provider}/${reqConfig.model}: context compaction failed: ${message}. `
          + 'The previous request model is preserved; retry or select a model with a larger context window.',
          { cause: error },
        );
        switchErr.code = 'MODEL_SWITCH_COMPACTION_FAILED';
        throw switchErr;
      }
      return reqConfig;
    }, { prepend: true });

    ctx.on('session/event', (session, event) => {
      if (event?.type !== 'assistant/message') return;
      const agent = overflowAgents.get(session);
      if (agent !== undefined) overflowRetries.delete(agent);
    });

    ctx.on('agent/request-error', async ({ agent, failure, signal }, next) => {
      if (failure?.code !== 'CONTEXT_WINDOW_EXCEEDED' || signal?.aborted) return next();
      overflowAgents.set(agent.session, agent);
      if (routedTarget(agent.session) === undefined) return next();
      const retries = overflowRetries.get(agent) ?? 0;
      if (retries >= config.maxOverflowRetries) return next();

      const generation = agent.session.surface.replaceGeneration;
      let result;
      try {
        result = await compaction.compactIfNeeded(agent, 'context-overflow', signal);
      } catch (recoveryError) {
        const message = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
        if (!signal?.aborted && agent.session.surface.replaceGeneration > generation) {
          ctx.logger?.warn?.(
            `nai5-compaction context-overflow failed after durable progress: ${message}; retrying from replacement surface`,
          );
          overflowRetries.set(agent, retries + 1);
          return { kind: 'retry' };
        }
        ctx.logger?.warn?.(
          `nai5-compaction context-overflow compaction failed: ${message}; `
          + `${signal?.aborted ? 'cancellation prevents retry' : 'preserving original request error'}`,
        );
        return next();
      }

      if (signal?.aborted || agent.session.surface.replaceGeneration <= generation) return next();
      if (result !== null) logResult(result, 'context overflow recovery');
      overflowRetries.set(agent, retries + 1);
      return { kind: 'retry' };
    });
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      compaction.summarize = originalSummarize;
      compaction.compactIfNeeded = originalCompactIfNeeded;
    }, 'nai5-compaction:restore');
  }
}

export default { name, inject, apply };
