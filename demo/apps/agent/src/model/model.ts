/*
 * Copyright 2024 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified for the talk-a2ui demo (2026): changes are marked "Demo:".
 * Original: https://github.com/a2ui-project/a2ui/blob/3a64be7/samples/agent/node/restaurant_finder/src/model.ts
 */

import fs from 'fs';
import path from 'path';

import type {AgentToRendererMessage} from '@a2ui/agent';
import {
  Chat,
  FunctionCall,
  type GenerateContentConfig,
  GoogleGenAI,
  PartListUnion,
  type ThinkingLevel,
} from '@google/genai';

import {readMessages, toResponseText} from '../catalog/examples.js';
import {LruCache} from './lru-cache.js';
import {executeGetTickets, getPackageRootDir, getTicketsDeclaration} from './tools.js';
import {VERSIONS, type VersionProfile} from '../turn/versions.js';

/** One model turn, as the executor asks for it. */
export interface TurnInput {
  contextId: string;
  query: string;
  actionName?: string;
  profile: VersionProfile;
  systemPrompt: string;
}

/** Where the text of a turn comes from: a real model or the canned response. */
export interface ModelBackend {
  /** Streams the model's text for one turn. Tool calls are handled inside. */
  streamTurn(input: TurnInput): AsyncIterable<string>;
}

/** Demo: MINIMAL unless GEMINI_THINKING_LEVEL says otherwise; DEFAULT omits the setting. */
export function thinkingConfig(raw: string | undefined): {thinkingConfig?: {thinkingLevel: ThinkingLevel}} {
  const level = raw?.trim().toUpperCase() || 'MINIMAL';
  if (level === 'DEFAULT') return {};
  if (!['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'].includes(level)) {
    throw new Error(`GEMINI_THINKING_LEVEL must be MINIMAL, LOW, MEDIUM, HIGH or DEFAULT, but it is "${raw}".`);
  }
  return {thinkingConfig: {thinkingLevel: level as ThinkingLevel}};
}

/** Demo: a model call that takes longer than this fails the attempt (GEMINI_CALL_TIMEOUT_MS). */
const DEFAULT_CALL_TIMEOUT_MS = 30_000;
/** Demo: tool rounds per turn. The ticket flow needs one; more means the model is looping. */
const MAX_TOOL_ROUNDS = 3;

/** Calls Gemini, keeping one chat per conversation and answering its tool calls. */
export class GeminiBackend implements ModelBackend {
  private readonly client: Pick<GoogleGenAI, 'chats'>;
  private readonly chats = new LruCache<Chat>(1000);

  constructor(
    private readonly options: {
      apiKey: string;
      modelName: string;
      /** Demo: the directory with data/tickets.json, for the get_tickets tool. */
      assetsDir: string;
      /** Demo: the thinking level, read per turn (the demo panel can change it). Default: the env. */
      thinkingLevel?: () => string | undefined;
      /** Demo: per model call; default GEMINI_CALL_TIMEOUT_MS, or 30 s. */
      callTimeoutMs?: number;
      /** For tests: a stand-in for the Gemini client. */
      client?: Pick<GoogleGenAI, 'chats'>;
    },
  ) {
    this.client = options.client ?? new GoogleGenAI({apiKey: options.apiKey});
  }

  private callTimeoutMs(): number {
    const fromEnv = Number(process.env.GEMINI_CALL_TIMEOUT_MS);
    return this.options.callTimeoutMs ?? (fromEnv > 0 ? fromEnv : DEFAULT_CALL_TIMEOUT_MS);
  }

  async *streamTurn({contextId, query, profile, systemPrompt}: TurnInput): AsyncIterable<string> {
    // The system prompt differs by version, so a conversation gets one chat per version.
    // Demo: and per thinking level, which is fixed when a chat is created; changing the level
    // mid-conversation starts a fresh chat.
    const level = this.options.thinkingLevel?.() ?? process.env.GEMINI_THINKING_LEVEL;
    const chatKey = `${contextId}:${profile.version}:${level ?? ''}`;
    const chatConfig: GenerateContentConfig = {
      systemInstruction: systemPrompt,
      tools: [{functionDeclarations: [getTicketsDeclaration]}],
      // Demo: the model thinks before its first token on every call; MINIMAL cut the time to
      // the first UI token from ~10 s to ~3 s (README, "Latency"). GEMINI_THINKING_LEVEL
      // overrides it (MINIMAL | LOW | MEDIUM | HIGH); DEFAULT leaves the model's own setting.
      ...thinkingConfig(level),
    };
    const chat = this.chats.getOrCreate(chatKey, () =>
      this.client.chats.create({model: this.options.modelName, config: chatConfig}),
    );

    let input: PartListUnion = query;
    // Demo: timing per model call, to see where the wait before the first stream goes.
    const turnStart = Date.now();
    let call = 0;
    // Demo: the chat records a call only once its stream is read to the end. A call that fails
    // or is abandoned halfway (timeout, 503, a stream the agent stopped reading) can leave the
    // history ending in a tool call with no answer, which Gemini refuses on every later turn.
    // So a turn that doesn't finish drops its chat: the next attempt starts a fresh one.
    let finished = false;
    try {
      while (true) {
        call++;
        if (call > MAX_TOOL_ROUNDS + 1) {
          throw new Error(`The model asked for tools ${MAX_TOOL_ROUNDS} times in one turn; stopping.`);
        }
        const callStart = Date.now();
        let first = 0;
        const timeoutMs = this.callTimeoutMs();
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), timeoutMs);
        const toolCalls: FunctionCall[] = [];
        try {
          const responseStream = await chat.sendMessageStream({
            message: input,
            // Demo: a per-message config REPLACES the chat's config in @google/genai (it is
            // `params.config ?? this.config`, not a merge), so the system prompt, the tool and
            // the thinking level must be repeated here, or the model gets none of them.
            config: {...chatConfig, abortSignal: abort.signal},
          });
          for await (const chunk of responseStream) {
            if (!first) first = Date.now();
            if (chunk.text) {
              yield chunk.text;
            }
            toolCalls.push(...(chunk.functionCalls ?? []));
          }
        } catch (error) {
          if (abort.signal.aborted) throw new Error(`Gemini call ${call} timed out after ${timeoutMs} ms.`);
          throw error;
        } finally {
          clearTimeout(timer);
        }
        console.log(
          `--- timing: call ${call} first chunk ${first ? first - callStart : -1} ms, done ${Date.now() - callStart} ms ` +
            `(turn ${Date.now() - turnStart} ms)${toolCalls.length ? ', then tool call' : ''} ---`,
        );
        if (toolCalls.length === 0) {
          finished = true;
          return;
        }
        input = toolCalls.map(fc => ({
          functionResponse: {
            name: fc.name ?? 'unknown',
            // Demo: get_tickets is the only tool; anything else gets an error, not ticket data.
            response:
              fc.name === getTicketsDeclaration.name
                ? {result: executeGetTickets((fc.args ?? {}) as Record<string, unknown>, this.options.assetsDir)}
                : {error: `Unknown tool "${fc.name}". The only tool is ${getTicketsDeclaration.name}.`},
          },
        }));
      }
    } finally {
      if (!finished) {
        this.chats.delete(chatKey);
        console.log(`--- chat ${contextId} reset: the turn did not finish ---`);
      }
    }
  }
}

/**
 * Answers without a model. Each turn is the stub notice (a separate `stub-notice`
 * surface saying no model was called) followed by the example that matches the action,
 * written as Direct JSON and cut into four chunks like a model stream.
 */
export class StubBackend implements ModelBackend {
  /** Response text by version, then by example name. */
  private readonly responses = new Map<string, Record<string, string>>();
  /** Demo: the same responses with a priority outside the catalog, by version and example. */
  private readonly invalidResponses = new Map<string, Record<string, string>>();
  /** Demo: the same responses with a priority outside the catalog in the data model. */
  private readonly clientInvalidResponses = new Map<string, Record<string, string>>();

  constructor(
    packageRoot: string = getPackageRootDir(),
    /**
     * Demo: when true (`STUB_INVALID_FIRST=true`), a turn's first attempt answers with a
     * PriorityBadge whose priority is `critical`, outside the catalog's enum, so validation
     * fails and the retry answers with the valid response. Shows the retry without a model.
     */
    private readonly invalidFirstAttempt = false,
    /**
     * Demo: when true (`STUB_LEAKY=true`), the replies are what a careless model would write:
     * every ticket in the data model keeps its `internal_notes`, and the detail view shows
     * them in an extra Text (the Delete button is in the example already). Valid against the
     * catalog, so only the policy (src/policy/policy.ts) stops them. The reply streams in small
     * chunks, so each message is re-sent many times as it grows and the notes appear mid-stream.
     */
    private readonly leaky = false,
    /**
     * Demo: when true (`STUB_CLIENT_INVALID=true`), a turn's first attempt writes the priority
     * `critical` into the data model, not into a component: the PriorityBadge still binds
     * `{path: 'priority'}`, which the catalog allows, so the agent's validation passes it (it
     * checks components, not the values bindings resolve to). The renderer resolves the
     * binding and rejects the value, then reports VALIDATION_FAILED; the agent's retry,
     * whose query starts with the error, answers with the valid response.
     */
    private readonly clientInvalidFirstAttempt = false,
  ) {
    for (const profile of VERSIONS) {
      const notice = readMessages(path.join(packageRoot, 'data', 'stub_notice', `${profile.version}.json`));
      const byExample: Record<string, string> = {};
      const invalid: Record<string, string> = {};
      const clientInvalid: Record<string, string> = {};
      // Demo: the ticket flow: list, then one ticket, then the resolved confirmation.
      for (const name of ['ticket_list', 'ticket_detail', 'ticket_resolved']) {
        const read = readMessages(
          path.join(packageRoot, 'data', 'examples', profile.version, `${name}.json`),
        );
        const example = leaky ? leakInternalNotes(read, packageRoot) : read;
        byExample[name] = toResponseText([...notice, ...example]);
        invalid[name] = toResponseText([
          ...notice,
          ...JSON.parse(JSON.stringify(example).replace(/"priority":\{"path":"[^"]*"\}/g, '"priority":"critical"')),
        ]);
        clientInvalid[name] = toResponseText([
          ...notice,
          ...priorityOutsideCatalog(example),
        ]);
      }
      this.responses.set(profile.version, byExample);
      this.invalidResponses.set(profile.version, invalid);
      this.clientInvalidResponses.set(profile.version, clientInvalid);
    }
  }

  async *streamTurn({actionName, profile, query}: TurnInput): AsyncIterable<string> {
    console.log('Using stub LLM response...');
    const exampleName =
      actionName === 'open_ticket'
        ? 'ticket_detail'
        : actionName === 'resolve_ticket'
          ? 'ticket_resolved'
          : 'ticket_list';
    // Demo: a retry's query starts with this (prompt.ts, retryQuery).
    const isRetry = query.startsWith('Your previous response was invalid.');
    const responses = isRetry
      ? this.responses
      : this.invalidFirstAttempt
        ? this.invalidResponses
        : this.clientInvalidFirstAttempt
          ? this.clientInvalidResponses
          : this.responses;
    const text = responses.get(profile.version)![exampleName];
    // Demo: STUB_LEAKY streams 80-character chunks, so the notes show up in re-sends.
    const chunkSize = this.leaky ? 80 : Math.ceil(text.length / 4);
    for (let start = 0; start < text.length; start += chunkSize) {
      yield text.substring(start, start + chunkSize);
    }
  }
}

/**
 * Demo: the example messages with the priority `critical` in the data model: the first
 * ticket of a list, or the ticket of a detail view. What `STUB_CLIENT_INVALID=true` serves.
 */
export function priorityOutsideCatalog(messages: AgentToRendererMessage[]): AgentToRendererMessage[] {
  return (JSON.parse(JSON.stringify(messages)) as Record<string, any>[]).map(message => {
    const value = message.updateDataModel?.value;
    if (Array.isArray(value?.tickets) && value.tickets.length > 0) value.tickets[0].priority = 'critical';
    if (value?.ticket) value.ticket.priority = 'critical';
    return message;
  }) as AgentToRendererMessage[];
}

/**
 * Demo: the example messages with each ticket's `internal_notes` (from data/tickets.json)
 * put back into the data model, and, where a detail view binds `/ticket`, a Text showing them.
 * What `STUB_LEAKY=true` serves.
 */
export function leakInternalNotes(messages: AgentToRendererMessage[], packageRoot: string): AgentToRendererMessage[] {
  const tickets = JSON.parse(fs.readFileSync(path.join(packageRoot, 'data', 'tickets.json'), 'utf-8')) as {
    id: string;
    internal_notes: string;
  }[];
  const notes = new Map(tickets.map(t => [t.id, t.internal_notes]));
  const withNotes = (t: Record<string, unknown>) => ({...t, internal_notes: notes.get(t.id as string) ?? ''});
  return (JSON.parse(JSON.stringify(messages)) as Record<string, any>[]).map(message => {
    const value = message.updateDataModel?.value;
    if (Array.isArray(value?.tickets)) value.tickets = value.tickets.map(withNotes);
    if (value?.ticket) value.ticket = withNotes(value.ticket);
    const components = message.updateComponents?.components as Record<string, any>[] | undefined;
    const column = components?.find(c => c.id === 'detail_column');
    if (components && column) {
      column.children.splice(column.children.indexOf('detail_description') + 1, 0, 'detail_notes');
      const at = components.findIndex(c => c.id === 'detail_description') + 1;
      components.splice(at, 0, {id: 'detail_notes', component: 'Text', variant: 'caption', text: {path: '/ticket/internal_notes'}});
    }
    return message;
  }) as AgentToRendererMessage[];
}
