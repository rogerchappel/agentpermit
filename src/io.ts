import { mkdir, open, readFile, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { AgentPermitError } from './errors.js';
import { defaultPolicy } from './defaultPolicy.js';
import { parsePolicyJson, parseTraceJson } from './schema.js';
import type { Policy, ProposedAction, WorkspaceInput } from './types.js';

export const policyFileName = 'agentpermit.policy.json';
export const traceFileName = 'agentpermit.trace.json';

export async function loadWorkspace(rootInput: string, policyOverride?: string, traceOverride?: string): Promise<WorkspaceInput> {
  const root = path.resolve(rootInput);
  const policyPath = path.resolve(policyOverride ?? path.join(root, policyFileName));
  const tracePath = path.resolve(traceOverride ?? path.join(root, traceFileName));
  const policy = await readPolicy(policyPath);
  const actions = await readTrace(tracePath);
  return { root, policyPath, tracePath, policy, actions };
}

export async function readPolicy(filePath: string): Promise<Policy> {
  return parsePolicyJson(await readJson(filePath), filePath);
}

export async function readTrace(filePath: string): Promise<ProposedAction[]> {
  return parseTraceJson(await readJson(filePath), filePath);
}

export async function writeInitFiles(targetInput: string, filesystem = { mkdir, open, unlink }): Promise<{ target: string; files: string[] }> {
  const target = path.resolve(targetInput);
  await filesystem.mkdir(target, { recursive: true });
  const policyPath = path.join(target, policyFileName);
  const tracePath = path.join(target, traceFileName);
  const handles: Array<{ handle: FileHandle; filePath: string }> = [];
  let collisionFile = policyFileName;
  let initialized = false;

  try {
    const policyHandle = await filesystem.open(policyPath, 'wx');
    handles.push({ handle: policyHandle, filePath: policyPath });
    collisionFile = traceFileName;
    const traceHandle = await filesystem.open(tracePath, 'wx');
    handles.push({ handle: traceHandle, filePath: tracePath });
    await policyHandle.writeFile(`${JSON.stringify(defaultPolicy, null, 2)}\n`);
    await traceHandle.writeFile(`${JSON.stringify(sampleTrace(), null, 2)}\n`);
    initialized = true;
    return { target, files: [policyPath, tracePath] };
  } catch (error) {
    if (isFileExistsError(error)) {
      throw new AgentPermitError(`Refusing to initialize: ${collisionFile} already exists`);
    }
    throw error;
  } finally {
    await Promise.allSettled(handles.map(({ handle }) => handle.close()));
    if (!initialized) {
      await Promise.allSettled(handles.map(({ filePath }) => filesystem.unlink(filePath)));
    }
  }
}

function isFileExistsError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST');
}

async function readJson(filePath: string): Promise<unknown> {
  try {
    return parseJsonRejectingDuplicateKeys(await readFile(filePath, 'utf8'), filePath);
  } catch (error) {
    if (error instanceof SyntaxError) throw new AgentPermitError(`Invalid JSON in ${filePath}: ${error.message}`);
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      throw new AgentPermitError(`Missing required file: ${filePath}`);
    }
    throw error;
  }
}


function parseJsonRejectingDuplicateKeys(source: string, filePath: string): unknown {
  const seen = new Set<string>();
  const stack: Array<{ keys: Set<string>; expectKey: boolean }> = [];
  let inString = false;
  let escaped = false;
  let tokenStart = -1;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inString = false;
        const parent = stack[stack.length - 1];
        let j = i + 1; while (/\s/.test(source[j] ?? '')) j += 1;
        if (parent && parent.expectKey && source[j] === ':') {
          const key = JSON.parse(source.slice(tokenStart, i + 1)) as string;
          if (parent.keys.has(key)) throw new AgentPermitError(`Duplicate JSON object key "${key}" in ${filePath}`);
          parent.keys.add(key); parent.expectKey = false;
        }
      }
      continue;
    }
    if (ch === '"') { inString = true; tokenStart = i; continue; }
    if (ch === '{') stack.push({ keys: new Set(), expectKey: true });
    else if (ch === '}') stack.pop();
    else if (ch === ',') { const parent = stack[stack.length - 1]; if (parent) parent.expectKey = true; }
  }
  return JSON.parse(source) as unknown;
}

function sampleTrace(): { actions: ProposedAction[] } {
  return {
    actions: [
      {
        id: 'read-readme',
        tool: 'read',
        kind: 'file.read',
        path: 'README.md',
        description: 'Read local project context.'
      },
      {
        id: 'review-network',
        tool: 'web_fetch',
        kind: 'network.request',
        url: 'https://example.com/policy-notes',
        description: 'Network requests are warnings by default.'
      }
    ]
  };
}
