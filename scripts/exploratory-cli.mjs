import console from 'node:console';
import { spawn } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { fileURLToPath, URL } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDirectory = join(repositoryRoot, 'cli-artifacts');
const siteUrl = process.env.SITE_URL || 'https://www.popelnuh.com';
const site = new URL(siteUrl);
if (!['http:', 'https:'].includes(site.protocol) || site.username || site.password) {
  throw new Error('SITE_URL must be an HTTP(S) URL without embedded credentials.');
}
const mapUrl = new URL('/maps/', site.origin).toString();
const sessionName = `exploratory-cli-${process.pid}`;
const commandTimeoutMs = 60_000;
const generationTimeoutMs = 180_000;
const generationPollIntervalMs = 5_000;
const actions = [];
let sessionAttempted = false;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function parseCliJson(output) {
  const jsonStart = output.indexOf('{');
  if (jsonStart === -1) return null;

  try {
    return JSON.parse(output.slice(jsonStart));
  } catch {
    return null;
  }
}

function runCli(command, args = [], { useSession = true, timeoutMs = commandTimeoutMs } = {}) {
  const cliArguments = [
    'playwright-cli',
    '--json',
    ...(useSession ? [`-s=${sessionName}`] : []),
    command,
    ...args,
  ];
  const isWindows = process.platform === 'win32';
  const executable = isWindows ? (process.env.ComSpec || 'cmd.exe') : 'npx';
  const windowsCommand = ['npx.cmd', ...cliArguments];
  // cmd.exe cannot preserve arbitrary argument boundaries without custom quoting.
  if (isWindows && windowsCommand.some((argument) => /\s/.test(argument))) {
    return Promise.resolve({
      command,
      stdout: '',
      stderr: '',
      payload: null,
      timedOut: false,
      spawnError: new Error('Playwright CLI arguments must not contain whitespace on Windows.'),
    });
  }
  const commandArguments = isWindows
    ? ['/d', '/s', '/c', windowsCommand.join(' ')]
    : cliArguments;

  return new Promise((resolveResult) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const child = spawn(executable, commandArguments, {
      cwd: repositoryRoot,
      env: process.env,
      windowsVerbatimArguments: isWindows,
    });

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolveResult({
        command,
        stdout,
        stderr,
        payload: parseCliJson(stdout),
        timedOut,
        ...result,
      });
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => finish({ spawnError: error }));
    child.on('close', (exitCode, signal) => finish({ exitCode, signal }));
  });
}

function cliFailure(result) {
  if (result.spawnError) return `Could not start Playwright CLI: ${errorMessage(result.spawnError)}`;
  if (result.timedOut) return `Playwright CLI "${result.command}" timed out.`;

  const embeddedError = result.payload?.result?.isError
    ? result.payload.result.error
    : result.payload?.isError
      ? result.payload.error
      : null;

  if (embeddedError) return String(embeddedError);
  if (result.exitCode !== 0) {
    const stderr = result.stderr.trim();
    return `Playwright CLI "${result.command}" exited with ${result.exitCode ?? result.signal ?? 'an unknown status'}${stderr ? `: ${stderr}` : ''}`;
  }

  return null;
}

function addAction(name, status, detail) {
  actions.push({ name, status, detail: String(detail || 'Completed.') });
}

async function runAction(name, operation) {
  try {
    const result = await operation();
    if (result && typeof result === 'object' && result.skip) {
      addAction(name, 'SKIP', result.detail);
      return { status: 'SKIP', value: result };
    }

    addAction(name, 'PASS', typeof result === 'string' ? result : 'Completed.');
    return { status: 'PASS', value: result };
  } catch (error) {
    const detail = errorMessage(error);
    addAction(name, 'FAIL', detail);
    return { status: 'FAIL', error: detail };
  }
}

function assertCliSucceeded(result) {
  const failure = cliFailure(result);
  if (failure) throw new Error(failure);
  return result.payload;
}

function resultText(payload) {
  if (typeof payload?.result === 'string') return payload.result;
  if (payload?.result !== undefined) return JSON.stringify(payload.result, null, 2);
  return JSON.stringify(payload ?? {}, null, 2);
}

async function captureSnapshot(filename) {
  const result = await runCli('snapshot');
  const snapshot = result.payload?.snapshot;
  const file = join(artifactDirectory, filename);
  await writeFile(file, `${JSON.stringify(snapshot ?? result.payload ?? result.stdout, null, 2)}\n`);
  assertCliSucceeded(result);
  if (!Array.isArray(snapshot)) throw new Error('Playwright CLI did not return an accessibility snapshot.');
  return snapshot;
}

async function currentSnapshot() {
  const result = await runCli('snapshot');
  assertCliSucceeded(result);
  if (!Array.isArray(result.payload?.snapshot)) {
    throw new Error('Playwright CLI did not return an accessibility snapshot.');
  }
  return result.payload.snapshot;
}

async function captureScreenshot(filename) {
  const relativePath = `cli-artifacts/${filename}`;
  const result = await runCli('screenshot', [`--filename=${relativePath}`]);
  assertCliSucceeded(result);
  const screenshot = await stat(join(repositoryRoot, relativePath));
  if (screenshot.size === 0) throw new Error(`Screenshot ${relativePath} is empty.`);
  return `Saved ${relativePath}.`;
}

function flattenSnapshot(snapshot) {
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

function findNode(snapshot, rolePattern, namePattern) {
  return flattenSnapshot(snapshot).find((node) => (
    rolePattern.test(node.role)
    && namePattern.test([node.name, node.text].filter(Boolean).join(' '))
  ));
}

function requireRef(node, controlName) {
  if (!node?.ref) throw new Error(`The ${controlName} control has no Playwright CLI reference.`);
  return String(node.ref);
}

async function clickNamedControl(actionName, rolePattern, namePattern) {
  const snapshot = await currentSnapshot();
  const node = findNode(snapshot, rolePattern, namePattern);
  if (!node) throw new Error(`Could not find ${actionName} in the accessibility snapshot.`);

  const result = await runCli('click', [requireRef(node, actionName)]);
  assertCliSucceeded(result);
  return `Clicked "${actionName}".`;
}

async function setMinimumDistance() {
  const snapshot = await currentSnapshot();
  const node = findNode(snapshot, /^(spinbutton|textbox)$/i, /min(?:imum)?\s*distance|distance.*km/i);
  if (!node) return { skip: true, detail: 'The optional minDistanceKm control was not present.' };

  const result = await runCli('fill', [requireRef(node, 'minDistanceKm'), '20']);
  assertCliSucceeded(result);
  return 'Set minDistanceKm to 20.';
}

async function toggleContainsX() {
  const snapshot = await currentSnapshot();
  const node = findNode(snapshot, /^(checkbox|switch)$/i, /contains.*x|x.*name/i);
  if (!node) return { skip: true, detail: 'The optional includeContainsX control was not present.' };

  const command = typeof node.checked === 'boolean'
    ? (node.checked ? 'uncheck' : 'check')
    : 'click';
  const result = await runCli(command, [requireRef(node, 'includeContainsX')]);
  assertCliSucceeded(result);
  return `Toggled includeContainsX using ${command}.`;
}

function parseEvalValue(payload) {
  let value = payload?.result;
  if (value && typeof value === 'object' && Object.hasOwn(value, 'value')) {
    value = value.value;
  }
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

async function waitForGeneration() {
  const deadline = Date.now() + generationTimeoutMs;
  let lastStatus = '';

  while (Date.now() < deadline) {
    const result = await runCli('eval', ['document.body.innerText'], { timeoutMs: 30_000 });
    assertCliSucceeded(result);
    const pageText = String(parseEvalValue(result.payload) || '');
    const statusMatch = pageText.match(
      /Settlements could not be loaded\. Please try again\.|No settlements were returned\.[^\r\n]*|\d+ random settlements loaded\.[^\r\n]*/i,
    );
    lastStatus = statusMatch?.[0] || '';

    if (/settlements could not be loaded|failed to load settlements/i.test(lastStatus)) {
      return { outcome: 'api-error', status: lastStatus };
    }
    if (/no settlements (?:were )?returned/i.test(lastStatus)) {
      return { outcome: 'empty', status: lastStatus };
    }
    if (/random settlements loaded/i.test(lastStatus)) {
      const markerResult = await runCli(
        'eval',
        ['document.getElementsByClassName`uk-letter-marker`.length'],
        { timeoutMs: 30_000 },
      );
      assertCliSucceeded(markerResult);
      const markerCount = Number(parseEvalValue(markerResult.payload));
      return {
        outcome: markerCount > 0 ? 'success' : 'empty',
        markerCount,
        status: lastStatus,
      };
    }

    await new Promise((resolveDelay) => setTimeout(resolveDelay, generationPollIntervalMs));
  }

  return { outcome: 'timeout', status: lastStatus };
}

async function retryGenerationAfterColdStart() {
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 10_000));
  return clickNamedControl(
    'Generate Random UK A–Z',
    /^button$/i,
    /Generate Random UK A.*Z/i,
  );
}

async function captureConsoleDiagnostics() {
  const result = await runCli('console');
  const file = join(artifactDirectory, 'console.txt');
  await writeFile(file, `${resultText(result.payload)}\n`);
  assertCliSucceeded(result);
  if (result.payload?.result === undefined) {
    throw new Error('Playwright CLI returned no console diagnostics.');
  }

  const text = resultText(result.payload);
  const count = text.match(/\bErrors?\s*:\s*(\d+)/i);
  const errorLine = text.split(/\r?\n/).some((line) => (
    /^\s*(?:\[error\]|error:|uncaught\b)/i.test(line)
  ));
  const hasErrors = (count && Number(count[1]) > 0)
    || errorLine
    || /\bconsole\s+error\b/i.test(text);
  if (hasErrors) throw new Error(`Console errors were reported. See cli-artifacts/console.txt.`);
  return `No console errors detected. Log saved to cli-artifacts/console.txt.`;
}

async function captureNetworkDiagnostics() {
  const result = await runCli('requests', ['--static']);
  const file = join(artifactDirectory, 'network.txt');
  const text = resultText(result.payload);
  await writeFile(file, `${text}\n`);
  assertCliSucceeded(result);
  if (result.payload?.result === undefined) {
    throw new Error('Playwright CLI returned no network diagnostics.');
  }

  const failures = text.split(/\r?\n/).filter((line) => (
    /\[FAILED\]|\b(?:HTTP\s*)?[45]\d{2}\b|\bnet::ERR_[A-Z_]+\b|\brequest failed\b|\bfailed to load\b/i.test(line)
  ));
  if (failures.length > 0) {
    throw new Error(`${failures.length} failed network request(s) were reported. See cli-artifacts/network.txt.`);
  }
  return `No failed network requests detected. Log saved to cli-artifacts/network.txt.`;
}

async function checkHorizontalOverflow() {
  const result = await runCli(
    'eval',
    ['document.documentElement.scrollWidth-document.documentElement.clientWidth'],
  );
  assertCliSucceeded(result);
  const overflowPixels = Number(parseEvalValue(result.payload));
  if (!Number.isFinite(overflowPixels)) {
    throw new Error('Playwright CLI did not return numeric document dimensions.');
  }
  if (overflowPixels > 0) throw new Error(`Horizontal overflow detected (${overflowPixels}px).`);
  return `No horizontal overflow detected (scrollWidth - clientWidth = ${overflowPixels}px).`;
}

function markdownCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function buildSummary() {
  const failures = actions.filter((action) => action.status === 'FAIL').length;
  const overall = failures > 0 ? 'FAIL' : 'PASS';
  const lines = [
    '# Exploratory Playwright CLI',
    '',
    `- **Overall:** ${overall}`,
    `- **Target:** ${mapUrl}`,
    `- **Completed:** ${new Date().toISOString()}`,
    '',
    '## Actions',
    '',
    '| Action | Result | Details |',
    '| --- | --- | --- |',
    ...actions.map((action) => (
      `| ${markdownCell(action.name)} | ${action.status} | ${markdownCell(action.detail)} |`
    )),
    '',
    '## Artifacts',
    '',
    '- `initial-snapshot.json` and `post-interaction-snapshot.json` contain accessibility snapshots.',
    '- `initial.png` and `post-interaction.png` contain screenshots.',
    '- `console.txt` and `network.txt` contain Playwright CLI diagnostics.',
    '',
  ];
  return { overall, markdown: lines.join('\n') };
}

async function main() {
  try {
    await mkdir(artifactDirectory, { recursive: true });

    sessionAttempted = true;
    const openResult = await runAction('Open /maps/', async () => {
      const result = await runCli('open', [mapUrl], { timeoutMs: 90_000 });
      assertCliSucceeded(result);
      return `Opened ${mapUrl}.`;
    });

    if (openResult.status === 'PASS') {
      await runAction('Set desktop viewport to 1440x900', async () => {
        const result = await runCli('resize', ['1440', '900']);
        assertCliSucceeded(result);
        return 'Set viewport to 1440x900.';
      });
    }

    await runAction('Capture initial accessibility snapshot', async () => {
      const snapshot = await captureSnapshot('initial-snapshot.json');
      return `Saved initial-snapshot.json (${flattenSnapshot(snapshot).length} accessible nodes).`;
    });
    await runAction('Capture initial screenshot', () => captureScreenshot('initial.png'));

    if (openResult.status !== 'PASS') {
      addAction('Explore map controls', 'SKIP', 'Navigation failed; map controls were not available.');
    } else {
      await runAction('Set minDistanceKm to 20', setMinimumDistance);
      await runAction('Toggle includeContainsX', toggleContainsX);

      const generationClick = await runAction('Click Generate Random UK A–Z', () => clickNamedControl(
        'Generate Random UK A–Z',
        /^button$/i,
        /Generate Random UK A.*Z/i,
      ));

      if (generationClick.status === 'PASS') {
        let generation = await waitForGeneration();
        let recoveredFromColdStart = false;

        if (generation.outcome === 'api-error') {
          const retry = await runAction('Retry generation after API cold start', retryGenerationAfterColdStart);
          if (retry.status === 'PASS') {
            generation = await waitForGeneration();
            recoveredFromColdStart = generation.outcome === 'success';
          }
        }

        if (generation.outcome === 'success') {
          addAction(
            'Wait for settlement markers',
            'PASS',
            `Rendered ${generation.markerCount} marker(s).${recoveredFromColdStart ? ' A transient API cold-start response recovered on retry.' : ''}`,
          );
        } else {
          const detail = generation.outcome === 'api-error'
            ? `The API reported an error: ${generation.status || 'no status text'}.`
            : generation.outcome === 'empty'
              ? `Generation completed without markers: ${generation.status || 'no status text'}.`
              : generation.outcome === 'timeout'
                ? `No completed settlement result appeared within ${generationTimeoutMs / 1000} seconds.`
                : 'Settlement generation did not complete.';
          addAction('Wait for settlement markers', 'FAIL', detail);
        }
      } else {
        addAction('Wait for settlement markers', 'SKIP', 'Generation button could not be clicked.');
      }

      await runAction('Click School Uniforms education filter', () => clickNamedControl(
        'School Uniforms education filter',
        /^(tab|button)$/i,
        /School Uniforms/i,
      ));
      await runAction('Click Kon-Tiki expedition filter', () => clickNamedControl(
        'Kon-Tiki expedition filter',
        /^button$/i,
        /Kon-Tiki/i,
      ));
    }

  } catch (error) {
    addAction('Runner execution', 'FAIL', errorMessage(error));
  } finally {
    if (sessionAttempted) {
      await runAction('Capture post-interaction accessibility snapshot', async () => {
        const snapshot = await captureSnapshot('post-interaction-snapshot.json');
        return `Saved post-interaction-snapshot.json (${flattenSnapshot(snapshot).length} accessible nodes).`;
      });
      await runAction('Capture post-interaction screenshot', () => captureScreenshot('post-interaction.png'));
      await runAction('Inspect browser console', captureConsoleDiagnostics);
      await runAction('Inspect network requests', captureNetworkDiagnostics);
      await runAction('Check horizontal overflow', checkHorizontalOverflow);
    } else {
      addAction('Capture post-interaction artifacts', 'SKIP', 'A Playwright CLI session was not started.');
      addAction('Inspect browser diagnostics', 'SKIP', 'A Playwright CLI session was not started.');
    }

    await runAction('Close all Playwright CLI sessions', async () => {
      const result = await runCli('close-all', [], { useSession: false, timeoutMs: 30_000 });
      assertCliSucceeded(result);
      return 'Issued close-all from the runner finally block.';
    });

    const summary = buildSummary();
    try {
      await mkdir(artifactDirectory, { recursive: true });
      await writeFile(join(artifactDirectory, 'summary.md'), summary.markdown);
    } catch (error) {
      console.error(`Could not write cli-artifacts/summary.md: ${errorMessage(error)}`);
      process.exitCode = 1;
    }

    if (summary.overall === 'FAIL') process.exitCode = 1;
  }
}

await main();
