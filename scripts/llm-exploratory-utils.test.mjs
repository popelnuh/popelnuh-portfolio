import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MODEL,
  MAX_ALLOWED_STEPS,
  MODEL_REQUEST_INTERVAL_MS,
  executeToolBatch,
  formatSnapshotForModel,
  getRetryDelayMs,
  isRateLimitedResponse,
  parseTokenUsage,
  resolveMaxSteps,
  resolveModel,
} from './llm-exploratory-utils.mjs';

test('model and step configuration use bounded, documented values', () => {
  assert.equal(resolveModel(undefined), DEFAULT_MODEL);
  assert.equal(resolveModel('gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
  assert.equal(resolveModel('gemini-3.8-flash'), 'gemini-3.8-flash');
  assert.equal(MODEL_REQUEST_INTERVAL_MS, 5000);
  assert.throws(() => resolveModel('gemini-unknown'), /GEMINI_MODEL/);

  assert.equal(resolveMaxSteps(undefined), 6);
  assert.equal(resolveMaxSteps(String(MAX_ALLOWED_STEPS)), MAX_ALLOWED_STEPS);
  assert.throws(() => resolveMaxSteps('0'), /MAX_STEPS/);
  assert.throws(() => resolveMaxSteps(String(MAX_ALLOWED_STEPS + 1)), /MAX_STEPS/);
  assert.throws(() => resolveMaxSteps('many'), /MAX_STEPS/);
});

test('snapshot compaction preserves headings, controls, and errors within the cap', () => {
  const snapshot = [
    { role: 'heading', name: 'UK settlements', ref: 'heading-1' },
    { role: 'alert', name: 'Settlements failed to load', ref: 'alert-1' },
    ...Array.from({ length: 40 }, (_, index) => ({
      role: 'button',
      name: `Map control ${index} ${'x'.repeat(120)}`,
      ref: `button-${index}`,
    })),
    { role: 'generic', name: `irrelevant ${'y'.repeat(5000)}` },
  ];

  const formatted = formatSnapshotForModel(snapshot, 1200);
  const compact = JSON.parse(formatted);

  assert.ok(formatted.length <= 1200);
  assert.equal(compact.headings[0].name, 'UK settlements');
  assert.equal(compact.errors[0].name, 'Settlements failed to load');
  assert.ok(compact.interactive.length > 0);
  assert.ok(compact.omitted.interactive > 0);
});

test('tool batches execute sequentially and stop after a failed action', async () => {
  const calls = ['first', 'second', 'third', 'fourth'].map((id) => ({ id }));
  const executed = [];
  const results = await executeToolBatch(calls, async (call) => {
    executed.push(call.id);
    if (call.id === 'second') {
      return { status: 'FAIL', detail: 'CLI failed', stopBatch: true };
    }
    return { status: 'PASS', detail: 'ok' };
  }, { remainingSteps: 6 });

  assert.deepEqual(executed, ['first', 'second']);
  assert.deepEqual(results.map(({ status }) => status), ['PASS', 'FAIL', 'SKIP', 'REJECTED']);
});

test('tool batches stop after actions that may navigate or invalidate later references', async () => {
  const calls = ['click', 'dependent-action'].map((id) => ({ id }));
  const executed = [];
  const results = await executeToolBatch(calls, async (call) => {
    executed.push(call.id);
    return {
      status: 'PASS',
      detail: 'ok',
      stopBatch: call.id === 'click',
      stopReason: 'Refresh the snapshot before continuing.',
    };
  }, { remainingSteps: 6 });

  assert.deepEqual(executed, ['click']);
  assert.deepEqual(results.map(({ status }) => status), ['PASS', 'SKIP']);
  assert.match(results[1].detail, /Refresh the snapshot/);
});

test('tool batches do not execute actions beyond the remaining step allowance', async () => {
  const calls = ['allowed', 'over-cap'].map((id) => ({ id }));
  const executed = [];
  const results = await executeToolBatch(calls, async (call) => {
    executed.push(call.id);
    return { status: 'PASS', detail: 'ok' };
  }, { remainingSteps: 1 });

  assert.deepEqual(executed, ['allowed']);
  assert.deepEqual(results.map(({ status }) => status), ['PASS', 'SKIP']);
  assert.match(results[1].detail, /MAX_STEPS/);
});

test('rate-limit detection and retry delays handle headers and Google error bodies', () => {
  assert.equal(isRateLimitedResponse(429, ''), true);
  assert.equal(isRateLimitedResponse(400, '{"status":"RESOURCE_EXHAUSTED"}'), true);
  assert.equal(isRateLimitedResponse(400, '{"status":"INVALID_ARGUMENT"}'), false);
  assert.equal(getRetryDelayMs(new Headers({ 'retry-after': '3' }), ''), 3000);
  assert.equal(
    getRetryDelayMs(new Headers(), '{"error":{"details":[{"retryDelay":"7s"}]}}'),
    7000,
  );
  assert.equal(
    getRetryDelayMs(
      new Headers(),
      JSON.stringify({
        error: { details: [{ retryDelay: `${'9'.repeat(400)}s` }] },
      }),
    ),
    null,
  );
});

test('token usage distinguishes zero from unavailable usage', () => {
  assert.deepEqual(parseTokenUsage({
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  }), { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  assert.deepEqual(parseTokenUsage({
    usage: { promptTokenCount: 12, candidatesTokenCount: 8 },
  }), { promptTokens: 12, completionTokens: 8, totalTokens: 20 });
  assert.equal(parseTokenUsage({}), null);
});
