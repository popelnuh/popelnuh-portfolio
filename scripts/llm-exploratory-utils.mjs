export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const SUPPORTED_MODELS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
]);
export const DEFAULT_MAX_STEPS = 6;
export const MAX_ALLOWED_STEPS = 12;
export const MAX_BATCH_ACTIONS = 3;
export const MAX_SNAPSHOT_CHARS = 10_000;
export const MODEL_REQUEST_INTERVAL_MS = 5_000;

const interactiveRoles = new Set([
  'button',
  'checkbox',
  'link',
  'radio',
  'searchbox',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
]);
const errorTextPattern = /\b(?:error|failed|failure|exception|invalid|unavailable|unable|denied|not loaded)\b/i;

export class RateLimitError extends Error {
  constructor(message, retryDelayMs = null) {
    super(message);
    this.name = 'RateLimitError';
    this.retryDelayMs = retryDelayMs;
  }
}

export function resolveModel(value) {
  const model = value === undefined ? DEFAULT_MODEL : value;
  if (typeof model !== 'string' || !SUPPORTED_MODELS.includes(model)) {
    throw new Error(`GEMINI_MODEL must be one of: ${SUPPORTED_MODELS.join(', ')}.`);
  }
  return model;
}

export function resolveMaxSteps(value) {
  if (value === undefined) return DEFAULT_MAX_STEPS;
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    throw new Error(`MAX_STEPS must be an integer from 1 to ${MAX_ALLOWED_STEPS}.`);
  }

  const steps = Number(value.trim());
  if (!Number.isSafeInteger(steps) || steps < 1 || steps > MAX_ALLOWED_STEPS) {
    throw new Error(`MAX_STEPS must be an integer from 1 to ${MAX_ALLOWED_STEPS}.`);
  }
  return steps;
}

export function flattenSnapshot(snapshot) {
  const nodes = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;

    if (typeof value.role === 'string') nodes.push(value);
    Object.values(value).forEach(visit);
  };
  visit(snapshot);
  return nodes;
}

function nodeLabel(node) {
  return [node.name, node.text]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
}

function summarizeNode(node) {
  const summary = { role: node.role };
  const label = nodeLabel(node);
  if (label) summary.name = label.slice(0, 200);
  if (typeof node.ref === 'string' || typeof node.ref === 'number') {
    summary.ref = String(node.ref);
  }
  if (typeof node.checked === 'boolean') summary.checked = node.checked;
  if (typeof node.disabled === 'boolean') summary.disabled = node.disabled;
  if (typeof node.type === 'string') summary.type = node.type;

  const href = node.url ?? node.href ?? node.attributes?.href;
  if (typeof href === 'string') summary.href = href.slice(0, 240);
  return summary;
}

export function formatSnapshotForModel(snapshot, maxChars = MAX_SNAPSHOT_CHARS) {
  if (!Number.isSafeInteger(maxChars) || maxChars < 256) {
    throw new RangeError('Snapshot character limit must be an integer of at least 256.');
  }

  const nodes = flattenSnapshot(snapshot);
  const selected = { headings: [], interactive: [], errors: [] };
  const omitted = { headings: 0, interactive: 0, errors: 0 };
  const categories = [
    ['errors', (node) => (
      ['alert', 'alertdialog'].includes(node.role.toLowerCase())
      || errorTextPattern.test(nodeLabel(node))
    )],
    ['headings', (node) => node.role.toLowerCase() === 'heading'],
    ['interactive', (node) => interactiveRoles.has(node.role.toLowerCase())],
  ];
  const seen = new Map(categories.map(([category]) => [category, new Set()]));
  const reservedChars = 48;

  for (const [category, matches] of categories) {
    for (const node of nodes) {
      if (!matches(node)) continue;
      const summary = summarizeNode(node);
      const key = `${summary.role}\u0000${summary.ref ?? ''}\u0000${summary.name ?? ''}`;
      if (seen.get(category).has(key)) continue;
      seen.get(category).add(key);

      const candidate = {
        ...selected,
        [category]: [...selected[category], summary],
      };
      if (JSON.stringify(candidate).length <= maxChars - reservedChars) {
        selected[category] = candidate[category];
      } else {
        omitted[category] += 1;
      }
    }
  }

  let formatted = JSON.stringify({ ...selected, omitted });

  while (formatted.length > maxChars) {
    const category = selected.interactive.length
      ? 'interactive'
      : selected.headings.length
        ? 'headings'
        : 'errors';
    if (selected[category].length === 0) break;
    selected[category].pop();
    omitted[category] += 1;
    formatted = JSON.stringify({ ...selected, omitted });
  }
  return formatted;
}

export function isRateLimitedResponse(status, body) {
  return status === 429 || /RESOURCE_EXHAUSTED/i.test(String(body ?? ''));
}

function parseDurationMs(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value * 1000;
  }
  if (typeof value !== 'string') return null;

  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?|m|min|minutes?)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  const multiplier = unit === 'ms'
    ? 1
    : ['m', 'min', 'minute', 'minutes'].includes(unit)
      ? 60_000
      : 1000;
  const durationMs = amount * multiplier;
  return Number.isFinite(durationMs) ? durationMs : null;
}

function findBodyRetryDelay(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const delay = findBodyRetryDelay(entry, depth + 1);
      if (delay !== null) return delay;
    }
    return null;
  }

  for (const [key, entry] of Object.entries(value)) {
    if (/^(retrydelay|retry_after|retryafter)$/i.test(key)) {
      const delay = parseDurationMs(entry);
      if (delay !== null) return delay;
    }
  }
  for (const entry of Object.values(value)) {
    const delay = findBodyRetryDelay(entry, depth + 1);
    if (delay !== null) return delay;
  }
  return null;
}

export function getRetryDelayMs(headers, body) {
  const retryAfter = headers?.get?.('retry-after');
  if (retryAfter !== null && retryAfter !== undefined) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      const delayMs = seconds * 1000;
      if (Number.isFinite(delayMs)) return delayMs;
    }

    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }

  try {
    return findBodyRetryDelay(JSON.parse(String(body ?? '')));
  } catch {
    return null;
  }
}

function readTokenCount(usage, keys) {
  for (const key of keys) {
    const value = usage[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.floor(value);
    }
  }
  return null;
}

export function parseTokenUsage(payload) {
  const usage = payload?.usage ?? payload?.usageMetadata;
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return null;

  const promptTokens = readTokenCount(usage, [
    'prompt_tokens',
    'promptTokens',
    'promptTokenCount',
    'input_tokens',
    'inputTokens',
  ]);
  const completionTokens = readTokenCount(usage, [
    'completion_tokens',
    'completionTokens',
    'candidatesTokenCount',
    'output_tokens',
    'outputTokens',
  ]);
  const reportedTotalTokens = readTokenCount(usage, [
    'total_tokens',
    'totalTokens',
    'totalTokenCount',
  ]);
  const totalTokens = reportedTotalTokens ?? (
    promptTokens !== null && completionTokens !== null
      ? promptTokens + completionTokens
      : null
  );

  if (promptTokens === null && completionTokens === null && totalTokens === null) return null;
  return { promptTokens, completionTokens, totalTokens };
}

export async function executeToolBatch(
  toolCalls,
  executeAction,
  { remainingSteps, maxActions = MAX_BATCH_ACTIONS },
) {
  const results = [];
  let stopReason = null;

  for (let index = 0; index < toolCalls.length; index += 1) {
    const call = toolCalls[index];
    let result;

    if (index >= maxActions) {
      result = { status: 'REJECTED', detail: `Only ${maxActions} actions are allowed in one batch.` };
    } else if (index >= remainingSteps) {
      result = { status: 'SKIP', detail: 'MAX_STEPS was reached; this action was not executed.' };
    } else if (stopReason) {
      result = { status: 'SKIP', detail: stopReason };
    } else {
      try {
        result = await executeAction(call, index);
      } catch (error) {
        result = {
          status: 'FAIL',
          detail: error instanceof Error ? error.message : String(error),
          stopBatch: true,
        };
      }
      if (result.stopBatch) {
        stopReason = result.stopReason || 'The previous action failed or may have invalidated later references.';
      }
    }
    results.push({ call, ...result });
  }
  return results;
}
