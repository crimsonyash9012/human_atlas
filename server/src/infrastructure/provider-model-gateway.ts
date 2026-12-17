import type { CompletionInput, CompletionResult, ModelGateway } from "../application/ports.js";
import { DomainError } from "../domain/errors.js";
import { metricsStore, type ProviderCallMode, type ProviderName } from "./metrics-store.js";
import type { OntologyIndex } from "./ontology-index.js";

export interface ProviderModelGatewayOptions {
  groqApiKey: string;
  openRouterApiKey: string;
  googleApiKey: string;
  models: {
    storyCompiler: string;
    boundedReasoner: string;
    responseGenerator: string;
    nodeExpansion: string;
  };
  fallbackModels: {
    storyCompiler: string;
    boundedReasoner: string;
    responseGenerator: string;
    nodeExpansion: string;
  };
  requestTimeoutMs: number;
  fetch?: typeof fetch;
  /** Compiled ontology lookup; when present, constrains Phase 2 to at most 15 Tier-1 concepts. */
  ontologyIndex?: OntologyIndex | null;
}

type ModelTask = keyof ProviderModelGatewayOptions["models"];

interface ProviderCallContext {
  jobId: string;
  callMode: ProviderCallMode;
}

interface ProviderLabel {
  provider: ProviderName;
  model: string;
}

/** Which provider/model produced a given parsed output object. */
const lastSuccess = new WeakMap<object, ProviderLabel>();

/** Routes task aliases to provider APIs without exposing provider response metadata upstream. */
export class ProviderModelGateway implements ModelGateway {
  private readonly options: ProviderModelGatewayOptions;
  private readonly request: typeof fetch;

  constructor(options: ProviderModelGatewayOptions) {
    if (!Number.isInteger(options.requestTimeoutMs) || options.requestTimeoutMs < 1_000) throw new Error("Model request timeout is invalid.");
    this.options = options;
    this.request = options.fetch ?? fetch;
    const tasks: ModelTask[] = ["storyCompiler", "boundedReasoner", "responseGenerator", "nodeExpansion"];
    if (!tasks.every((task) => this.chainFor(task).length > 0)) {
      throw new Error("Live model gateway needs at least one provider with an API key and a model id for every task.");
    }
  }

  /**
   * Providers that are actually configured, in preference order. Google uses the primary aliases;
   * Groq (ids without a slash) and OpenRouter (vendor/model ids) use the fallback aliases.
   * Missing keys are skipped instead of making every call fail first.
   */
  private chainFor(task: ModelTask): Array<ProviderLabel & { call: (instruction: string, payload: Record<string, unknown>, maxTokens?: number) => Promise<Record<string, unknown>> }> {
    const chain: Array<ProviderLabel & { call: (instruction: string, payload: Record<string, unknown>, maxTokens?: number) => Promise<Record<string, unknown>> }> = [];
    const primary = this.options.models[task]?.trim() ?? "";
    const fallback = this.options.fallbackModels[task]?.trim() ?? "";
    if (this.options.googleApiKey?.trim() && primary) {
      chain.push({ provider: "google", model: primary, call: (i, p, t) => this.googleGenerate(primary, i, p, t) });
    }
    if (this.options.groqApiKey?.trim() && fallback && !fallback.includes("/")) {
      chain.push({ provider: "groq", model: fallback, call: (i, p, t) => this.groqChat(fallback, i, p, t) });
    }
    if (this.options.openRouterApiKey?.trim() && fallback) {
      const model = resolveOpenRouterModel(fallback);
      chain.push({ provider: "openrouter", model, call: (i, p, t) => this.openRouterChat(model, i, p, t) });
    }
    return chain;
  }

  private runTask(task: ModelTask, instruction: string, payload: Record<string, unknown>, jobId: string, maxTokens?: number) {
    const chain = this.chainFor(task);
    return this.executeWithFallback(task, chain, { jobId, callMode: "pipeline" }, ...chain.map((link) => () => link.call(instruction, payload, maxTokens)));
  }

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const task: ModelTask = input.task === "initial_graph" ? "storyCompiler" : input.task === "question" ? "boundedReasoner" : "nodeExpansion";
    const output = await this.runTask(task, input.system, input.payload, input.jobId, input.maxOutputTokens);
    const label = lastSuccess.get(output);
    return { output, provider: label?.provider ?? "unknown", model: label?.model ?? null };
  }

  async compile(input: { jobId: string; manifestId: string; context?: Record<string, unknown> }): Promise<Record<string, unknown>> {
    const instruction = isMetricsValidationContext(input.context)
      ? metricsValidationInstruction()
      : "Compile only explicit observations and evidence anchors into a bounded JSON object. Do not infer motives, diagnoses, or causal claims.";
    const payload = { job_id: input.jobId, context_manifest_id: input.manifestId, context: input.context ?? {} };
    return this.runTask("storyCompiler", instruction, payload, input.jobId);
  }

  async reason(input: {
    jobId: string;
    graphId: string;
    targetIds: string[];
    context?: Record<string, unknown>;
    question?: string;
  }): Promise<Record<string, unknown>> {
    const instruction = isMetricsValidationContext(input.context)
      ? metricsValidationInstruction()
      : input.question
        ? "A specific question is provided. Directly answer the question in the 'proposition' field using only the provided context. Return bounded JSON grounded only in that authorized context. Separate observations from hypotheses, include counterexamples when relevant, and never return hidden reasoning traces."
        : "Return a bounded JSON hypothesis set grounded only in the supplied authorized context. Separate observations from hypotheses, include counterexamples, and never return hidden reasoning traces.";
    const payload: Record<string, unknown> = {
      job_id: input.jobId,
      graph_id: input.graphId,
      target_ids: input.targetIds,
      context: input.context ?? {},
    };
    if (input.question) payload.question = input.question;
    if (this.options.ontologyIndex) {
      // Max 15 Tier-1 concepts passed to Phase 2 (manifest.yaml `max_concepts_per_phase2_call`).
      payload.ontology_slice = this.options.ontologyIndex.mapQueryToConcepts(JSON.stringify(input.context ?? {}));
    }
    return this.runTask("boundedReasoner", instruction, payload, input.jobId);
  }

  async respond(input: { jobId: string; committedObjectIds: string[]; context?: Record<string, unknown> }): Promise<Record<string, unknown>> {
    const instruction = "Produce a concise JSON response grounded only in the committed object IDs and supplied authorized context. Cite object IDs; do not introduce new durable claims.";
    const payload = { job_id: input.jobId, committed_object_ids: input.committedObjectIds, context: input.context ?? {} };
    return this.runTask("responseGenerator", instruction, payload, input.jobId);
  }

  async expand(input: { jobId: string; graphId: string; targetIds: string[]; context?: Record<string, unknown> }): Promise<Record<string, unknown>> {
    const instruction = "Return a schema-shaped JSON node-expansion proposal. Keep the patch small, evidence-linked, uncertainty-calibrated, and explicitly reviewable.";
    const payload = { job_id: input.jobId, graph_id: input.graphId, target_ids: input.targetIds, context: input.context ?? {} };
    return this.runTask("nodeExpansion", instruction, payload, input.jobId);
  }

  /**
   * Direct single-provider call for benchmark scripts. Skips the fallback chain.
   * Does not affect compile/reason/respond/expand paths.
   */
  async callDirect(
    provider: ProviderName,
    task: ModelTask,
    input: Record<string, unknown>,
    ctx: ProviderCallContext,
  ): Promise<Record<string, unknown>> {
    const instruction = instructionForTask(task);
    let model = provider === "google" ? this.options.models[task] : this.options.fallbackModels[task];
    if (provider === "openrouter") model = resolveOpenRouterModel(model);
    const callStart = Date.now();
    try {
      const result = provider === "google"
        ? await this.googleGenerate(model, instruction, input)
        : provider === "groq"
          ? await this.groqChat(model, instruction, input)
          : await this.openRouterChat(model, instruction, input);
      metricsStore.recordProviderCall({
        jobId: ctx.jobId,
        task,
        provider,
        model,
        callMode: ctx.callMode,
        attemptIndex: 0,
        startedAt: callStart,
        endedAt: Date.now(),
        success: true,
      });
      return result;
    } catch (error) {
      metricsStore.recordProviderCall({
        jobId: ctx.jobId,
        task,
        provider,
        model,
        callMode: ctx.callMode,
        attemptIndex: 0,
        startedAt: callStart,
        endedAt: Date.now(),
        success: false,
        errorCode: extractErrorCode(error),
      });
      throw error;
    }
  }

  private async executeWithFallback(
    task: string,
    providerLabels: ProviderLabel[],
    ctx: ProviderCallContext,
    ...chain: Array<() => Promise<Record<string, unknown>>>
  ): Promise<Record<string, unknown>> {
    let lastError: unknown;
    for (let index = 0; index < chain.length; index += 1) {
      const { provider, model } = providerLabels[index]!;
      const callStart = Date.now();
      try {
        const result = await chain[index]!();
        metricsStore.recordProviderCall({
          jobId: ctx.jobId,
          task,
          provider,
          model,
          callMode: ctx.callMode,
          attemptIndex: index,
          startedAt: callStart,
          endedAt: Date.now(),
          success: true,
        });
        lastSuccess.set(result, { provider, model });
        return result;
      } catch (error) {
        lastError = error;
        metricsStore.recordProviderCall({
          jobId: ctx.jobId,
          task,
          provider,
          model,
          callMode: ctx.callMode,
          attemptIndex: index,
          startedAt: callStart,
          endedAt: Date.now(),
          success: false,
          errorCode: extractErrorCode(error),
        });
        // Any failure (outage, bad model id, rejected key, malformed JSON) moves on to the next
        // configured provider: an answer from any of them is better than an error.
        if (index >= chain.length - 1) throw error;
        const detail = error instanceof Error && error.cause instanceof Error ? error.cause.message : error instanceof Error ? error.message : "unknown";
        console.warn(`[model-gateway] ${task} attempt ${index + 1} failed (${detail}); trying next provider`);
      }
    }
    throw lastError instanceof Error ? lastError : providerUnavailable();
  }

  private groqChat(model: string, instruction: string, input: Record<string, unknown>, maxTokens = 4_096): Promise<Record<string, unknown>> {
    // Groq model IDs do not contain a provider slash (e.g. llama-3.3-70b-versatile).
    if (model.includes("/")) {
      return Promise.reject(annotatedProviderError({
        retryable: true,
        message: "The configured Groq fallback model id is invalid.",
        diag: `invalid_groq_model:${model}`,
      }));
    }
    return this.openAiCompatible("https://api.groq.com/openai/v1/chat/completions", this.options.groqApiKey, model, instruction, input, maxTokens);
  }

  private openRouterChat(model: string, instruction: string, input: Record<string, unknown>, maxTokens = 4_096): Promise<Record<string, unknown>> {
    return this.openAiCompatible(
      "https://openrouter.ai/api/v1/chat/completions",
      this.options.openRouterApiKey,
      resolveOpenRouterModel(model),
      instruction,
      input,
      maxTokens,
    );
  }

  async checkHealth(): Promise<void> {
    // Construction validates complete routing. Provider outages degrade AI jobs but must
    // not make the canonical interactive API unready.
  }

  private async openAiCompatible(
    url: string,
    apiKey: string,
    model: string,
    instruction: string,
    input: Record<string, unknown>,
    maxTokens = 4_096,
  ): Promise<Record<string, unknown>> {
    const body = await this.fetchJson(url, {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      accept: "application/json",
    }, {
      model,
      temperature: 0.2,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: instruction },
        { role: "user", content: boundedJson(input) },
      ],
    });
    const choices = Array.isArray(body.choices) ? body.choices : [];
    const first = isRecord(choices[0]) ? choices[0] : null;
    const message = isRecord(first?.message) ? first.message : null;
    const content = typeof message?.content === "string" ? message.content : null;
    if (!content) throw invalidProviderResponse();
    return parseModelObject(content);
  }

  private async googleGenerate(model: string, instruction: string, input: Record<string, unknown>, maxTokens = 4_096): Promise<Record<string, unknown>> {
    const encodedModel = encodeURIComponent(model);
    const body = await this.fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`, {
      "x-goog-api-key": this.options.googleApiKey,
      "content-type": "application/json",
      accept: "application/json",
    }, {
      systemInstruction: { parts: [{ text: instruction }] },
      contents: [{ role: "user", parts: [{ text: boundedJson(input) }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
      },
    });
    const candidates = Array.isArray(body.candidates) ? body.candidates : [];
    const first = isRecord(candidates[0]) ? candidates[0] : null;
    const content = isRecord(first?.content) ? first.content : null;
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    const text = parts.filter(isRecord).map((part) => typeof part.text === "string" ? part.text : "").join("");
    if (!text) throw invalidProviderResponse();
    return parseModelObject(text);
  }

  private async fetchJson(url: string, headers: Record<string, string>, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.request(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.options.requestTimeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? `${error.name}${error.cause instanceof Error ? `:${error.cause.message}` : ""}` : "unknown";
      throw providerUnavailable(undefined, `network:${hostOf(url)}:${reason}`);
    }
    if (!response.ok) {
      const detail = await safeErrorSnippet(response);
      const host = hostOf(url);
      // Credential rejection is not transient.
      if (response.status === 401 || response.status === 403) {
        throw annotatedProviderError({
          retryable: false,
          message: "The configured model provider rejected the API credentials.",
          diag: `http_${response.status}:${host}${detail ? `:${detail}` : ""}`,
        });
      }
      // Unknown/retired model IDs usually surface as 404 or 400 from Google/Groq/OpenRouter.
      if (response.status === 404 || response.status === 400) {
        throw annotatedProviderError({
          retryable: true,
          message: "The configured model id was rejected by the provider. Update GEMINI_MODEL or the task/fallback aliases.",
          diag: `http_${response.status}:${host}${detail ? `:${detail}` : ""}`,
        });
      }
      throw providerUnavailable(response.status === 429 ? 30 : undefined, `http_${response.status}:${host}${detail ? `:${detail}` : ""}`);
    }
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > 2_000_000) throw invalidProviderResponse();
    const text = await response.text();
    if (text.length > 2_000_000) throw invalidProviderResponse();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw invalidProviderResponse();
    }
    if (!isRecord(parsed)) throw invalidProviderResponse();
    return parsed;
  }
}

function instructionForTask(task: ModelTask): string {
  switch (task) {
    case "storyCompiler":
      return "Compile only explicit observations and evidence anchors into a bounded JSON object. Do not infer motives, diagnoses, or causal claims.";
    case "boundedReasoner":
      return "Return a bounded JSON hypothesis set grounded only in the supplied authorized context. Separate observations from hypotheses, include counterexamples, and never return hidden reasoning traces.";
    case "responseGenerator":
      return "Produce a concise JSON response grounded only in the committed object IDs and supplied authorized context. Cite object IDs; do not introduce new durable claims.";
    case "nodeExpansion":
      return "Return a schema-shaped JSON node-expansion proposal. Keep the patch small, evidence-linked, uncertainty-calibrated, and explicitly reviewable.";
  }
}

function isMetricsValidationContext(context: Record<string, unknown> | undefined): boolean {
  return context?.metrics_validation_run === true && typeof context.source_narrative === "string";
}

function metricsValidationInstruction(): string {
  return [
    "Extract a graph proposal only from context.source_narrative.",
    "Return exactly one JSON object with label (string), proposition (string), evidence (array of {excerpt}), claimed_roles (string array), and operation_count (integer).",
    "Every evidence excerpt must be copied verbatim from source_narrative and anchored to a specific event, person, time, or first-person statement; otherwise return evidence: [].",
    "If fragments do not support a complete subject and predicate, return empty label and proposition strings.",
    "Use claimed_roles only for categorical roles explicitly asserted by the same claim, including freely_chosen_goal or externally_imposed_constraint.",
    "Set operation_count to the number of node and edge operations needed for faithful extraction, from 2 through 100; do not hide density to satisfy a patch budget.",
    "Do not add facts, repair malformed source text, or resolve contradictions.",
  ].join(" ");
}

/** Map Groq-style bare ids onto OpenRouter provider/model slugs. */
function resolveOpenRouterModel(model: string): string {
  if (model.includes("/")) return model;
  // Prefer a JSON-reliable OpenRouter model when the shared fallback id is Groq-native.
  if (model === "llama-3.3-70b-versatile" || model.startsWith("llama-3.3")) return "openai/gpt-4o-mini";
  if (model.startsWith("llama-")) return `meta-llama/${model.replace(/-versatile$/u, "-instruct")}`;
  return `meta-llama/${model}`;
}

function extractErrorCode(error: unknown): string | undefined {
  if (error instanceof DomainError) return error.code;
  if (error instanceof Error) return error.name;
  return undefined;
}

function boundedJson(value: Record<string, unknown>): string {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new DomainError({ statusCode: 400, code: "MODEL_CONTEXT_INVALID", message: "The authorized model context could not be serialized." });
  }
  if (serialized.length > 200_000) {
    throw new DomainError({ statusCode: 413, code: "MODEL_CONTEXT_TOO_LARGE", message: "The authorized model context exceeds the task budget." });
  }
  return serialized;
}

function parseModelObject(value: string): Record<string, unknown> {
  let parsed: unknown;
  let cleanValue = value.trim();
  if (cleanValue.startsWith("```json")) {
    cleanValue = cleanValue.replace(/^```json\n?/, "").replace(/```$/, "").trim();
  } else if (cleanValue.startsWith("```")) {
    cleanValue = cleanValue.replace(/^```\n?/, "").replace(/```$/, "").trim();
  }
  try {
    parsed = JSON.parse(cleanValue);
  } catch {
    throw invalidProviderResponse();
  }
  if (!isRecord(parsed)) throw invalidProviderResponse();
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function providerUnavailable(retryAfterSeconds?: number, diag?: string): DomainError {
  return annotatedProviderError({
    retryable: true,
    message: "The requested model task is temporarily unavailable.",
    retryAfterSeconds,
    diag,
  });
}

function annotatedProviderError(input: {
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
  diag?: string;
}): DomainError {
  const error = new DomainError({
    statusCode: 503,
    code: "PROVIDER_UNAVAILABLE",
    message: input.message,
    retryable: input.retryable,
    retryAfterSeconds: input.retryAfterSeconds,
  });
  if (input.diag) {
    // Surfaced only in server logs via Error.cause — never in the public error envelope.
    error.cause = new Error(input.diag);
  }
  return error;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown-host";
  }
}

async function safeErrorSnippet(response: Response): Promise<string | null> {
  try {
    const text = (await response.clone().text()).trim();
    if (!text) return null;
    // Short non-secret fragment for server logs only.
    return text
      .replace(/\s+/gu, " ")
      .replace(/"user_id"\s*:\s*"[^"]*"/gu, '"user_id":"[redacted]"')
      .slice(0, 160);
  } catch {
    return null;
  }
}

function invalidProviderResponse(): DomainError {
  return new DomainError({
    statusCode: 502,
    code: "PROVIDER_RESPONSE_INVALID",
    message: "A model provider returned an invalid structured response.",
    retryable: true,
  });
}
