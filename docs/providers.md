# Model providers: local servers and hosted API keys

Each engagement has two models, configured separately: a **chat** model (proposals, `aa ask`)
and an **embeddings** model (search). By default both are a model server you run yourself.
Hosted providers (OpenAI, Anthropic, Google Gemini, OpenRouter, the Vercel AI Gateway and
other OpenAI-compatible services) are an opt-in trial mode for **non-classified (NC) engagements only**
([Amendment A1](BUILD-SPEC.md#amendment-a1-15-december-2026-code-style-and-hosted-model-providers),
[decision 0002](decisions/0002-hosted-model-providers.md)).

> [!WARNING]
> A hosted provider gets the text of the evidence a task needs. `aa` refuses one for any engagement
> classified OFFICIAL: Sensitive or above.

| Command | What it does |
|---|---|
| `aa model set --engagement <id> --provider <id> [--role chat\|embeddings] [--model] [--base-url] [--key-env] [--allow-hosted]` | Sets the model for one role (default `chat`) |
| `aa model list --engagement <id>` | Shows both roles: provider, model, base URL, where the key is found (never the key) |
| `aa model test --engagement <id> [--role chat\|embeddings]` | Sends one tiny synthetic call to a model (default `chat`) and prints the latency and the model id the server reported |
| `aa model forget-key --engagement <id> [--role chat\|embeddings]` | Removes the API key the OS keychain holds for that role's provider and endpoint (audited) |

Each of them unlocks the engagement for that one command. The configuration is recorded as a
`model.configured` entry in the engagement's sealed audit log; it is not written to
`engagement.toml`. `aa init` takes the same `--provider`, `--model`, `--base-url`, `--key-env` and
`--allow-hosted` options for the chat model.

With `--provider` naming a hosted service (`openai`, `anthropic`, `gemini`, `openrouter`,
`vercel-gateway`) or
`openai-compatible`, `aa init` no longer asks for a model server's base URL: a hosted service is
served only from its own host, and an OpenAI-compatible service is reached at its `--base-url`.
Search embeddings stay on this machine at the usual local address unless `--endpoint` is given.
For example, `aa init --provider gemini --class NC --key-env GEMINI_API_KEY` asks only for the
name, the model and your consent. The hosted gate is unchanged: NC only, consent the same as
`--allow-hosted` and audited, exit 2 otherwise. The desktop app's new engagement form follows the
same rule ([desktop.md](desktop.md#the-screens)).

All providers are reached through the same OpenAI-compatible client in `packages/llm`; the
provider registry (`PROVIDER_REGISTRY` in `packages/llm/src/provider-registry.ts`) is the one
table that says how each is called:

| Provider id | Base URL | Usual key variable | Embeddings | `json_schema` sent | `seed` sent | `temperature` sent |
|---|---|---|---|---|---|---|
| `llama-cpp` | `http://127.0.0.1:8080/v1` (default, changeable) | none | yes | yes | yes | yes |
| `ollama` | `http://127.0.0.1:11434/v1` (default, changeable) | none | yes | yes | yes | yes |
| `vllm` | `http://127.0.0.1:8000/v1` (default, changeable) | none | yes | yes | yes | yes |
| `openai` | `https://api.openai.com/v1/` (fixed) | `OPENAI_API_KEY` | yes | yes | yes | yes |
| `anthropic` | `https://api.anthropic.com/v1/` (fixed) | `ANTHROPIC_API_KEY` | no | no | no | no |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/openai/` (fixed) | `GEMINI_API_KEY` | yes | yes | no | yes |
| `openrouter` | `https://openrouter.ai/api/v1/` (fixed) | `OPENROUTER_API_KEY` | yes | no | no | yes |
| `vercel-gateway` | `https://ai-gateway.vercel.sh/v1/` (fixed) | `AI_GATEWAY_API_KEY` | yes | yes | no | yes |
| `openai-compatible` | yours, given with `--base-url` | none (name one with `--key-env`) | if the server offers it | no | no | yes |

Where `temperature` is sent it is 0, so replies repeat as closely as the model allows; where it
is not, the provider's own default applies.

### Picking a model, limits and rate limits

- **From the provider's list.** `aa init`, `aa model set` without `--model`, `aa setup`, the
  terminal app (Ctrl-O) and the desktop app ask for the provider, then the key, then the model,
  picked from the provider's own list with the key just given. The list shows only the models that
  fit the role (chat and reasoning models for chat, embedding models for embeddings), each with
  its kind, whether it is loaded (local servers), and its context window, parameters,
  quantisation and size where the provider says. Lists over 10 entries are searchable. Other…
  takes any name; a name the list lacks is kept, with a warning. If the list cannot be read, `aa`
  says why and asks for the name.
- **Hosted lists are model calls.** Reading a hosted provider's list sends the key to it, so it
  goes through the same gate as a model call: on OS, P, S and TS engagements it exits 2 before
  any request is sent.
- **Local servers are only read.** `aa` never loads, unloads or pulls a model on llama-server,
  Ollama or vLLM.
- **Limits.** A model picked from the list keeps its facts with the endpoint. Every request then
  stays within the model's own output cap, and `json_schema`, `seed` and `temperature` go only to
  a model that takes them, even where the provider column above says yes.
- **HTTP 429.** A rate-limited request is retried within the usual three tries, waiting at least
  as long as its `Retry-After` says. If that is more than 60 seconds, the call fails at once and
  says how long. 401, 402 and 403 still fail at once.
- **`--parallel N`.** `aa ask`, `aa map`, `aa gaps`, `aa ingest`, `aa index rebuild` and
  `bun run eval:matrix` take `--parallel N` (1 to 16): how many model requests run at once. **The
  default is 1** (SR-9), and a llama-server's `total_slots` caps it. Results come back in the same
  order whatever N is.

"Fixed" means the provider id is served only from that base URL: `aa model set --provider openai
--base-url https://example.com/v1` is refused (exit 2). For any other host, use
`openai-compatible`. Every provider gets the key as `Authorization: Bearer <key>`.

## 1. Local servers (the default)

Installing and starting a server (llama.cpp `llama-server`, Ollama or vLLM), choosing models and
carrying files to an offline machine are covered in [the model setup guide](model-setup.md). This
section covers pointing `aa` at it.

`aa init --endpoint <url>` (default `http://127.0.0.1:8080/v1`) puts both roles on that server, as
`llama-cpp` with the model name `default`, until you run `aa model set`. llama.cpp's
`llama-server` answers whatever model name is asked, so that works as is. Ollama and vLLM need the
real model name, and the embeddings usually run on a second llama.cpp server:

```sh
# llama.cpp: chat on port 8080, embeddings on a second server on port 8081
aa model set --engagement <id> --provider llama-cpp --model default
aa model set --engagement <id> --provider llama-cpp --role embeddings \
  --base-url http://127.0.0.1:8081/v1 --model default

# Ollama: one server for both roles
aa model set --engagement <id> --provider ollama --model <chat model tag>
aa model set --engagement <id> --provider ollama --role embeddings --model qwen3-embedding:0.6b
```

A local server needs no key. If yours asks for one (for example vLLM started with `--api-key`),
pass `--key-env <VAR>` and keep the key in that variable.

**What counts as local.** Whether an endpoint is local or hosted is decided by its host, never by
the provider id. Local means one of:

- the exact name `localhost`, or a loopback address (`127.0.0.0/8`, `::1`);
- a private address (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`);
- a link-local address (`169.254.0.0/16`, `fe80::/10`).

Every other host is hosted, **including a host name on your own network** such as
`gpu.firm.internal`: `aa` does not resolve names, so it cannot tell where they point. Give a LAN
model server by its IP address (`https://10.0.4.20:8000/v1`), or it is treated as a hosted
provider and refused on OS, P, S and TS engagements.

**Transport rules for local endpoints**, checked at `aa model set` and before every call:

- Plain `http` is accepted for loopback. For a LAN address it needs `--insecure-lan`, given at
  `aa init` (it prints a warning and is audited); otherwise use `https`.
- An API key is never sent over plain `http` to a LAN address, even with `--insecure-lan`.
- If `HTTP_PROXY`, `HTTPS_PROXY` or `ALL_PROXY` is set, in upper or lower case (`HTTP_PROXY` or
  `http_proxy`), a local endpoint is refused, because the proxy would carry the request off the
  machine. It is let through only when **every** `NO_PROXY` and `no_proxy` variable that is set
  lists the endpoint's exact address (or `*`); one list that leaves it out is enough to refuse.

## 2. Hosted providers (NC only, opt-in)

### The rules

- **NC engagements only.** `aa` refuses a hosted endpoint for an engagement classified OS
  (OFFICIAL: Sensitive), P (PROTECTED), S (SECRET) or TS (TOP SECRET) with exit code 2 (security
  refusal), whatever options are given. This is checked when the model is set (`aa init`,
  `aa model set`) and again before every model call. It follows Australian Government guidance
  that security-classified and OFFICIAL: Sensitive information must not be entered into public
  generative AI services. Use only synthetic or non-classified material.
- **Opt in each time.** Setting a hosted endpoint for a role needs `--allow-hosted` on that
  command; without it, `aa` exits 2 with "A hosted model provider needs --allow-hosted". With it,
  `aa` prints a warning that the evidence chunks sent go to that service over the internet, and
  the choice is recorded in the audit log. Moving every role back to a local server clears the
  allowance.
- **https only**, to the provider's own base URL; redirects are refused.
- **What is sent.** Only the chunks a command selects, with one exception: a hosted
  **embeddings** model receives the text of every chunk of the engagement, because the vector
  index is built from all of them, not only the query. By default `aa ingest` sends each new
  chunk to the embeddings model as soon as it is stored, in the same run. With `--no-embed` it
  sends nothing, and the chunks are sent at the first `aa search` (or question) after the ingest
  instead. `aa index rebuild` sends every chunk again. Every call is audited with the provider, host, model,
  the model id the server reported, the chunk ids, the request size and the token counts.
- **You choose the model.** Pass `--model` as the provider spells it (for example
  `gpt-4.1-mini`, or `anthropic/claude-sonnet-4` on OpenRouter). `aa` does not pick one.
- Chat and embeddings are separate, so a hosted chat model can pair with local embeddings.
  `anthropic` has no embeddings endpoint and is refused for that role (exit 1).

### Where the API key is kept

`aa` never takes the key as a command-line option, so it does not end up in shell history. It is
read from one of two places:

1. **An environment variable named at run time.** `--key-env <VAR>` names it. Without
   `--key-env`, a fixed provider uses its usual variable from the table above. The variable is
   read only when a call is made, so it must be set in the shell that runs `aa model test`,
   `aa ask` and so on. Its name must be capital letters, digits and `_`, not starting with a
   digit, and must not start with `AA_` (those are `aa`'s own settings).
2. **The OS keychain** (macOS Keychain, Windows Credential Manager, libsecret on Linux). At a
   terminal, `aa model set` asks "Where is the API key?"; choose the keychain and type the key
   (masked, never echoed). It is stored only after the whole configuration passes its checks,
   under the service `com.assessor-agent`, in an entry bound to the provider id and the
   endpoint's origin, so it is never sent to another host. `aa model forget-key --engagement <id>
   [--role embeddings]` removes it again (audited); the configuration still names the keychain,
   so set a key again with `aa model set` before the next call. The entry belongs to the provider
   and endpoint, not to one engagement, so removing it affects every engagement that uses them.
   If `aa model set` or `aa init` fails after storing a typed key, the keychain is put back as it
   was. A headless Linux server usually has no keychain; use an environment variable there.

The key is never written to the configuration, `engagement.toml`, logs, the audit log or the
terminal. `aa model list` shows only where it is found (`key from $GEMINI_API_KEY` or `key in the
OS keychain`); the variable's name is recorded with the configuration, the key never is.

**The desktop app.** The app's engine reads variables from the app's own environment. An app
started from the Start menu, the Dock or a Linux app launcher does not see variables set in a
shell profile such as `~/.profile` or `~/.zshrc`, so the keychain is the easier choice there. To
use a variable, set it where desktop apps see it (a user environment variable in Windows
settings, `launchctl setenv` on macOS, `~/.config/environment.d/` on most Linux desktops), or
start the app from a shell that has it. The variable is read when a model is called; the app
never sees or stores the key (see [desktop.md](desktop.md)).

With no terminal (scripts, CI), `aa model set` asks nothing: a fixed provider uses its usual
variable unless `--key-env` names another, and `openai-compatible` uses no key unless `--key-env`
is given.

### OpenAI

Create a key on the API keys page of the OpenAI platform, as the
[OpenAI developer quickstart](https://developers.openai.com/api/docs/quickstart) describes.

```sh
export OPENAI_API_KEY=...        # or choose the keychain at the prompt
aa model set --engagement <id> --provider openai --model <model> --allow-hosted
```

`aa` sends `max_completion_tokens` (OpenAI's reasoning models refuse `max_tokens`), `seed` and
`json_schema` structured output. OpenAI also serves embeddings (`--role embeddings`).

### Anthropic (Claude)

Create a key in the Claude Console, as
[Anthropic's OpenAI SDK compatibility page](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk)
describes; `aa` uses that OpenAI-compatible endpoint.

```sh
export ANTHROPIC_API_KEY=...
aa model set --engagement <id> --provider anthropic --model <model> --allow-hosted
```

`aa` sends Anthropic neither `seed` (ignored there) nor `temperature` (Claude 4.7 and later
models refuse any value below 1). It does not send `response_format` either: Anthropic accepts
only `json_schema` with `strict: true`, whose schema rules refuse the length and number bounds
`aa`'s schemas carry, so structured output uses the JSON-only instruction described below.
Anthropic has no embeddings endpoint, so keep embeddings on a local server or another provider.
`aa` sends no headers other than the key, so use a key that works without Anthropic's
`anthropic-workspace-id` header: a personal or service-account key scoped to the whole
organisation needs that header, a workspace key does not.

### Google Gemini

Create a key in Google AI Studio, as
[Using Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key) describes. `aa` uses
Gemini's [OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai) endpoint.

```sh
export GEMINI_API_KEY=...
aa model set --engagement <id> --provider gemini --model <model> --allow-hosted
```

`aa` sends `json_schema` structured output and `temperature` but not `seed`. Gemini also serves
embeddings.

### OpenRouter

Create a key as [OpenRouter's API keys page](https://openrouter.ai/docs/api-keys) describes.

```sh
export OPENROUTER_API_KEY=...
aa model set --engagement <id> --provider openrouter --model <vendor>/<model> --allow-hosted
```

OpenRouter routes to many models whose support differs, so `aa` sends `seed` and `json_schema`
only to a model picked from its list whose `supported_parameters` name them; a model typed by name
gets neither. It serves embeddings (`/embeddings`), listed at `/embeddings/models`.

### Vercel AI Gateway

Create an API key in the gateway section of your Vercel dashboard, as
[the AI Gateway documentation](https://vercel.com/docs/ai-gateway) describes.

```sh
export AI_GATEWAY_API_KEY=...
aa model set --engagement <id> --provider vercel-gateway --model <creator>/<model> --allow-hosted
aa model set --engagement <id> --provider vercel-gateway --role embeddings \
  --model openai/text-embedding-3-small --allow-hosted
```

Model ids are `creator/model` (`google/gemini-3-flash`, `alibaba/qwen3.6-35b-a3b`). The gateway's
model list gives each model's kind, context window and output cap, and tags the ones that take
`json_schema` (`structured_outputs`); no model takes `seed`, so it is never sent. HTTP 402 means
the gateway account has no credit left, and says so.

### Other OpenAI-compatible services

Groq, Mistral, Together, Azure OpenAI and others serve an OpenAI-compatible API. Use
`openai-compatible` with the service's base URL from its own documentation, and name the
variable that holds its key. For example, with the base URL from
[Groq's OpenAI compatibility page](https://console.groq.com/docs/openai):

```sh
export GROQ_API_KEY=...
aa model set --engagement <id> --provider openai-compatible \
  --base-url https://api.groq.com/openai/v1 --model <model> --key-env GROQ_API_KEY --allow-hosted
```

`aa` assumes only the common core of the API: it sends neither `seed` nor `json_schema`, and uses
embeddings only if the server offers them. The same id also fits a model server of your own at an
address that is not local; it is then hosted, with all the rules above.

## Structured output

Where a provider honours `response_format: { type: "json_schema" }` (local servers, `openai`,
`gemini`, `vercel-gateway`), `aa` sends the schema that way. For the others (`anthropic`, `openrouter`,
`openai-compatible`) it adds a JSON-only instruction carrying the same schema to the system
message instead. A server that refuses the `json_schema` request with HTTP 400 (some
self-hosted servers do) is asked once more with the instruction; both calls are audited. Either
way, a Markdown code fence around the reply (any language tag, such as `json` or `jsonc`) is
removed, as is the one fenced block of a reply that starts with a short sentence, and the reply
is parsed with the same schema; a reply that does not parse gets one repair turn, then the call
is recorded as a failure.

## Checking the configuration

```sh
aa model list --engagement <id>
aa model test --engagement <id>
aa model test --engagement <id> --role embeddings
```

`aa model test` runs the same checks as every call, then sends the chat model one synthetic
prompt ("Reply with the single word OK.", at most 16 tokens, no evidence, one try), or, with
`--role embeddings`, asks the embeddings model to embed one synthetic sentence. The call is
audited like any other. It prints the provider, host, latency in milliseconds, the model id the
server reported and, for embeddings, the vector length. Before any `aa model set`, a failed test
says how to name the model for Ollama or vLLM.

Common refusals:

| Message | Exit | What to do |
|---|---|---|
| Hosted model providers are refused for OS, P, S and TS engagements | 2 | Use a local server; hosted providers are for NC engagements only |
| A hosted model provider needs --allow-hosted | 2 | Add `--allow-hosted`, or, for a LAN server given by name, give its IP address |
| This provider is served only from its registered https base URL; use openai-compatible for another host | 2 | Drop `--base-url`, or use `openai-compatible` |
| Plain http to a LAN model server needs --insecure-lan at aa init; use https or a loopback address | 2 | Serve the endpoint over https |
| A hosted model provider must be reached over https | 2 | Use the service's `https` base URL (an `openai-compatible` host given as `http`) |
| A proxy variable (HTTP_PROXY, HTTPS_PROXY or ALL_PROXY) would carry local model calls off the machine; unset it or add the endpoint's address to NO_PROXY | 2 | Unset the proxy variables in that shell, or list the address in every `NO_PROXY`/`no_proxy` that is set |
| This provider has no embeddings endpoint; use a local server or another provider for embeddings | 1 | Set embeddings to a local server, or to a hosted provider the table above marks yes |
| The named environment variable holds no API key | 1 | Set the variable in the shell that runs `aa` |
| No API key is stored in the OS keychain for this provider and endpoint | 1 | Run `aa model set` again at a terminal and choose the keychain |
| The OS keychain is not available; name an environment variable that holds the API key instead | 3 | Use `--key-env` |
| Could not connect to the model server | 3 | Start the server, or check the base URL |

## Evaluating a hosted model

The model matrix (`bun run eval:matrix`, in the repo) runs a model on the synthetic evaluation
pack, which is an NC engagement, so any hosted provider can be evaluated with `"allowHosted": true`
in the matrix file and the key in an environment variable the entry names. Each run records the
provider id, the model id, the version the server reported and the prompt version, and the
comparison table shows them per entry. `packages/eval/matrices/gemini.json` is the example.

The project's own CI calls only Gemini, from the `Evaluation (Gemini)` workflow (only by hand, so
nothing is billed without someone asking; with `kind: tune` it runs the tuning loop of
`docs/model-setup.md` instead), and
GLM-5.4 served by a Modal endpoint, from the `Evaluation (GLM-5.4 on Modal)` workflow
(`packages/eval/matrices/modal-glm.json`). That one starts only by hand, because the endpoint is
billed per token. It reads the endpoint's base URL (`modal endpoint info`, a `modal.direct` host
only) from the `MODAL_GLM_BASE_URL` secret in the `runner` environment, kept out of the public
repo and masked in the log; a dispatch can give another. Keep to the 5-control subset unless
a full run is needed. It sends `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` from the `runner`
environment as one bearer token; Modal documents endpoint access with a proxy token
(`modal workspace proxy-tokens create`), so if the endpoint answers 401, give this workflow a
proxy token under secret names of its own, since GPU tuning needs the API token in this pair. Every other provider is covered offline, with scripted replies: the egress test in
`packages/eval/test/matrix/egress.test.ts` checks that each entry's requests go only to its own
provider's host over https with its own key, and that an OS engagement sends nothing.

## Subscription logins are not supported

Consumer chat subscriptions, such as ChatGPT Plus or Pro and Google Antigravity, cannot be used
with `aa`. Those plans offer no API for other applications, and reusing their sign-in tokens would
likely breach the providers' terms. `aa` has no sign-in flow for them and will not get one. If you
have such a plan, create an API key with the same provider (above) and use that; API usage is
usually billed separately from the subscription.
