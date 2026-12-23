# Setting up a model server offline

This guide ships at the top of the offline bundle as `MODEL-SETUP.md` (in the repository it is
`docs/model-setup.md`). Installing `aa` itself is in `INSTALL.md`.

Assessor Agent never bundles or downloads a model server or model weights (BUILD-SPEC, Model
runtime). You run a model server you trust, on the same machine or on your firm's network, and
`aa` talks to it over its OpenAI-compatible API. Every file in this guide is fetched by a person
on a connected machine, checked, and carried to the offline machine; nothing here runs in the
project's CI (see issue #110 for the decision that would allow it).

## What to set up

| Setting | Server | Chat model | Embedding model |
|---|---|---|---|
| Laptop, 32 GB or more | llama.cpp `llama-server` (default) or Ollama | A 20B to 30B open-weight model in 4-bit | Qwen3-Embedding-0.6B, GGUF Q8_0 |
| Firm server with GPU | llama.cpp `llama-server`, or vLLM on Linux | A 70B to 120B open-weight model | The same, on the same or a second server |
| Weak laptop | llama.cpp `llama-server` | Rules-only mode, plus a small model for `aa ask` | bge-small-en-v1.5 (384 dimensions) |

The chat models are examples; the evaluation suite picks the recommended model for each tier
before each release, and the release notes name it. Choose a model whose licence suits your firm,
and record which file you used: `aa` audits the model name the server reports for every call.

`aa model defaults` prints the recommendation for each tier, with the prompt version, whether it
is `recorded` (picked from a real evaluation run) or `provisional` (the starting list above), and
why. **The local tiers are provisional:** no real local model run has been recorded yet, so no
chat model is named for them. The `hosted` tier is recorded as rules-only, because the Gemini
model the evaluation workflow tried missed the targets (#163). See "How the defaults are picked"
below.

`aa` knows each common embedding family's profile: the instruction or prefix its queries and
documents need, and whether it was trained to be cut short (Matryoshka). Qwen3-Embedding,
OpenAI text-embedding-3 and Gemini embedding vectors are stored at 512 dimensions; any other
model's vectors (bge-small-en-v1.5's 384, or nomic-embed-text's 768, for example) are stored
whole, up to 4,096. If the
embedding model or its profile changes, `aa` refuses vector search until `aa index rebuild`
re-embeds the evidence; keyword search keeps working meanwhile. **An index built by v0.4.0 or
earlier needs one `aa index rebuild` after upgrading to v0.5.0** (in the desktop app: Rebuild the
search index). Engagement memory (`aa memory`) needs no rebuild: each `aa memory search`
embeds again any item whose embedding is of another model, or of an older text.

## Carrying files to the offline machine

For every file you download (server archive, model `.gguf`, installer):

1. Download it on a connected machine from the project's own release page or model page.
2. Record its SHA-256 there (`sha256sum <file>`, `shasum -a 256 <file>`, or
   `Get-FileHash -Algorithm SHA256 <file>` in PowerShell), and compare it with the checksum the
   publisher gives, where it gives one (Hugging Face shows a SHA-256 for each large file).
3. Copy it to removable media together with a text file of the checksums you recorded.
4. On the offline machine, compute the SHA-256 again and compare before you use the file.

## llama.cpp `llama-server` (default)

One binary, no daemon, prebuilt for all six platforms, MIT licensed.

1. On a connected machine, download the prebuilt archive for the offline machine's platform from
   the llama.cpp releases page on GitHub (`ggml-org/llama.cpp`). Pick the build for its hardware:
   CPU, Metal (macOS, built in), CUDA or Vulkan. Note the release number (`b` and a number) for
   your records.
2. Download the models as GGUF files, for example from the publishers' Hugging Face pages:
   - the chat model your release notes recommend, in a 4-bit quantisation (`Q4_K_M`) for a laptop;
   - `Qwen3-Embedding-0.6B-Q8_0.gguf` from `Qwen/Qwen3-Embedding-0.6B-GGUF` (Apache-2.0).
3. Carry them over and check them as above. Unpack the server archive into a folder such as
   `/opt/llama.cpp` (on macOS, also `xattr -dr com.apple.quarantine /opt/llama.cpp`; on Windows,
   `Unblock-File` each file).
4. Start the chat server, bound to this machine only:

   ```sh
   llama-server -m /models/chat-model-Q4_K_M.gguf \
     --host 127.0.0.1 --port 8080 --ctx-size 32768 --jinja
   ```

   `--jinja` uses the model's own chat template, which tool calls and structured output need.
   Set `--ctx-size` to what the model and your memory allow; `aa` uses up to 70% of the context
   for each request and leaves the rest for the answer.

5. Start the embedding server on a second port:

   ```sh
   llama-server -m /models/Qwen3-Embedding-0.6B-Q8_0.gguf \
     --host 127.0.0.1 --port 8081 --embedding --pooling last --ubatch-size 8192
   ```

   Qwen3-Embedding uses the last token's state (`--pooling last`). For bge-small-en-v1.5 use
   `--pooling cls` instead. bge-small-en-v1.5 is MIT licensed (the model card of
   `BAAI/bge-small-en-v1.5` on Hugging Face; #76).

6. Check both answer, still offline: `curl http://127.0.0.1:8080/health` and
   `curl http://127.0.0.1:8081/health` must print `{"status":"ok"}`, and
   `curl http://127.0.0.1:8080/v1/models` names the model.

The endpoints for `aa` are `http://127.0.0.1:8080/v1` (chat) and `http://127.0.0.1:8081/v1`
(embeddings).

## Ollama

Ollama suits laptops. It runs as a background service. Its native Windows ARM64 build works
with `aa`, chat and embeddings (checked in CI on Windows on Arm; decision 0001, #76).

1. On a connected machine, download the installer for the offline machine from the Ollama
   releases page on GitHub (`ollama/ollama`): the macOS app, the Windows installer, or the Linux
   archive for the machine's architecture.
2. Get the models. `ollama pull` needs the network, so pull on a connected machine that runs the
   same Ollama version:

   ```sh
   ollama pull <chat model tag from the release notes>
   ollama pull qwen3-embedding:0.6b
   ```

   Then copy that machine's models folder (`~/.ollama/models` on macOS and Linux,
   `%USERPROFILE%\.ollama\models` on Windows; `/usr/share/ollama/.ollama/models` for the Linux
   system service) to the same place on the offline machine. Alternatively, copy a checked
   `.gguf` file and import it offline with a `Modelfile` containing `FROM ./model.gguf` and
   `ollama create <name> -f Modelfile`.
3. Install Ollama on the offline machine from the files you carried. Keep it bound to this
   machine (`OLLAMA_HOST=127.0.0.1:11434`, the default) and give it a context length the model
   supports, for example `OLLAMA_CONTEXT_LENGTH=32768`; Ollama's default is much shorter.
4. Check it: `ollama list` shows both models, and `curl http://127.0.0.1:11434/v1/models` lists
   them.

The endpoint for `aa` is `http://127.0.0.1:11434/v1`, for chat and embeddings.

## vLLM (Linux GPU servers)

For a firm server with a GPU, vLLM serves the same OpenAI-compatible API. Install it from a
wheel set prepared on a connected machine, copy the model folder, and start it with
`vllm serve <model folder> --host <address> --port 8000`. Put TLS in front of it (below).

## Connecting `aa`

- A server on the same machine (`127.0.0.1`) needs no TLS.
- A server on another machine must be reached over HTTPS. Plain HTTP to another host is refused
  unless `--insecure-lan` was given when the engagement was set up, and that choice is audited.
- `aa` sends requests only to the configured endpoint's scheme, host and port, and refuses
  redirects.
- `aa model set` records the chat and embedding endpoints and `aa model test` tries either
  model; `PROVIDERS.md` in this bundle (`docs/providers.md` in the repository) shows the
  commands and the refusals you may meet. `aa doctor --engagement <id>` without `--offline` checks that
  the engagement's endpoint answers and, over HTTPS, that its certificate is valid; it sends no
  key and no evidence.

**Picking the model.** `aa init`, `aa model set` without `--model`, `aa setup`, the terminal app
(Ctrl-O) and the desktop app read the server's model list and offer the models that fit the role:
chat and reasoning models for chat, embedding models for embeddings. Each entry shows whether the
server has it loaded, and its context window, parameters, quantisation and size where the server
says (llama-server's `/v1/models` and `/props`, Ollama's `/api/tags`, `/api/ps` and `/api/show`,
vLLM's `max_model_len`). `aa` only reads these lists: it never loads, unloads or pulls a model.
Other… takes any name, and a name the list lacks is kept with a warning. A llama-server's
`total_slots` caps `--parallel`, which stays at one request at a time unless you raise it.

`aa init` asks for the local server's address only when the chat model runs on it: with
`--provider` naming a hosted service or `openai-compatible`, no server address is asked. `aa setup`
in the desktop app lists the hosted services as well, but never contacts one.

Hosted model providers are off by default and refused for OFFICIAL: Sensitive, PROTECTED, SECRET
and TOP SECRET engagements; this guide covers local servers only. Hosted providers are covered by
`PROVIDERS.md` in this bundle (`docs/providers.md` in the repository).

## How the defaults are picked

The recommendations come from one table in the code (`TIER_DEFAULTS` in `packages/core`), which
`aa model defaults` prints. The tuning loop (`bun run eval:tune`, in the repository) writes the
results that justify it:

1. It runs the model matrix on the synthetic evaluation pack once per proposal prompt version
   (`propose@1` and `propose@2`, which adds each chunk's context header, today) and records each model's ratio metrics: false "Effective" rate, citation
   precision and recall, outcome agreement, gap recall, guard failures.
2. For each tier it keeps the candidates that meet the PRD's targets (false "Effective" under 1%,
   at least 90% of seeded gaps found, something cited, no "Effective" without a citation) and are
   not worse than the release in force on false "Effective" rate or citation precision. The best
   of those (fewest false "Effective", then best citation precision, then best agreement) becomes
   the tier's default. When none qualifies, a recorded default stays and the release is blocked;
   a provisional one falls back to rules-only.
3. A dry run (an offline stand-in model) changes nothing: it only checks the plumbing.

The committed results are in `packages/eval/tuning/results.json` and `results.md`, and a test keeps
`TIER_DEFAULTS` equal to what they pick. Today they record one real run on all 21 controls, rerun on 22 December 2026 for v0.5.0 (#272)
with both prompt versions. With `propose@1`, gemini-3.1-flash-lite agreed on 57.1% of outcomes
but proposed "Effective" for 70% of the controls labelled otherwise (4.8% of all controls by the
PRD's own measure) and found 33.3% of the gaps. With `propose@2` it agreed on 61.9%, at 80% (9.5%)
false "Effective" and 22.2% of the gaps. Neither meets the targets, so the `hosted` tier is
recorded as rules-only until a model does. The local tiers have no recorded run and stay
provisional.

To record a real run, a maintainer either dispatches the `Evaluation (Gemini)` workflow with
`kind: tune` (it records the `hosted` tier) or runs, on hardware with the local servers of
`packages/eval/matrices/local-tiers.json` started and the model names filled in:

```sh
bun run eval:tune --matrix packages/eval/matrices/local-tiers.json --out packages/eval/tuning --controls all
```

then copies each tier's picked default into `TIER_DEFAULTS` and commits both, so the test passes.

