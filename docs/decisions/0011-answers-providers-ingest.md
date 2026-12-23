# 0011: Answers in parts, provider model lists, embedding profiles and richer ingestion (v0.5.0)

- **Status:** accepted (product owner, 22 December 2026)
- **Decided by:** Nabeel (product owner)
- **Tracking:** epic #275, issues #263 to #274 and #276 (milestone v0.5.0)

## Context

The v0.4.0 audit found four groups of problems:

- **Answers (A1 to A9).** One sentence the model got slightly wrong withheld a whole answer. A question about whether a policy is current was answered with no cutoff date. A correction replaced what the model said. Each search hit was a single chunk, cut wherever the chunk ended. A follow-up question lost the one before it. Search did not say when it fell back to keywords.
- **Providers (P1 to P10).** A model had to be typed by name. Requests ignored a model's own limits, so a hosted model with a smaller output cap failed with HTTP 400. HTTP 429 was not retried, and there was no way to send more than one request at once.
- **Embeddings (E1 to E4).** Chunks were embedded only by the first search. Every model got the Qwen query instruction. Every vector was cut to 512 dimensions, whether or not its model was trained for that.
- **Ingestion (I1 to I10).** Files were parsed one at a time. Mail lost its HTML part, its thread and its quoting. DOCX lost its headings and table headers. Scanned PDF pages lost their text. A chunk from row 300 of a sheet did not say which columns it held.

## Decision

### Answers: ask@4, in parts

- The model answers in up to 8 parts (`AnswerPartDraft` in `packages/core`, at most 1,000 characters each). Each part cites its own spans, and each part is checked on its own: quotes, claims, the review check.
- A part that fails its check, even after the one retry, is dropped. The answer comes back `partial`, with the dropped count and the reason codes. A wrong sentence no longer withholds the parts that passed.
- What the evidence does not show goes in `notShown`, set apart from the answer.
- A question about whether a policy is current is judged as of the cutoff. That is `--as-of` if given, else the engagement's assessment date, else today. The answer always says "Judged as of …".
- The policy review check now runs only when both the question and the part ask about review state. It never sets the answer itself: a correction is shown as a note, labelled "Correction (checked against the cited fields)", under the model's text.
- Search hits next to each other in the file are merged into one span, and a passage cut mid-sentence is extended into the next chunk (up to 8 spans from 16 candidates). Each quote is still checked against the stored chunk text. The context header never takes part in quote checks.
- The TUI and the desktop app send the last two answered turns with a follow-up question.
- ask@1 and ask@3 stay in `ASK_PROMPTS`, so the eval can compare them with ask@4. The model still writes nothing and sets no outcome.

### Providers

- `vercel-gateway` is added as a hosted provider, pinned to `https://ai-gateway.vercel.sh/v1/`. It is NC only, as in Amendment A1.
- Every provider's model list is read into `ModelInfo`: the model's kind, limits, and support for `json_schema`, `seed` and `temperature`. `aa init`, `aa model set`, `aa setup`, the TUI and the desktop app all pick models from that list, filtered by role.
- **Local servers (llama-server, Ollama, vLLM) are only read.** Nothing loads or unloads a model.
- A hosted listing goes through the same gate as a model call: on OS, P, S and TS engagements it exits 2 before any request is sent.
- A picked model's facts stay with its endpoint. Requests are clamped to the model's own output cap, and parameters the model does not take are not sent.
- **The `aa ask` reply budget defaults to 8,192 tokens, not the 4,096 that #266 first named.** 8,192 is a proposal's budget (`MAX_REPLY_TOKENS`). It leaves a reasoning model room to think before its JSON reply starts. The clamp above still lowers it to a model's own output cap when the model's list gives one, so no model is sent a budget it refuses. `AskInput.replyTokens` still sets another value.
- HTTP 429 is retried within the existing three tries, waiting at least its Retry-After.
- `--parallel N` (1 to 16) is added. **It defaults to 1 (SR-9).** A llama-server's `total_slots` caps it.

### Embeddings: profiles, and a forced index rebuild

- Each embedding model family has a profile in `packages/core`. The profile gives the model's query and document prefixes, whether it is Matryoshka-trained, and whether it takes `dimensions`.
- Only Matryoshka models are cut to 512 dimensions. Other models are stored at full length, up to 4,096. A wider vector is refused with a message, never cut.
- The vector index header records the profile and `CHUNK_CONTEXT_VERSION`. An index from v0.4.0 is refused for vector search until `aa index rebuild` is run. Keyword search keeps working, and the search output says what to run.
- This is a **minor** bump, because nothing stops working: one rebuild gets vector search back. The changelog says so.
- `aa ingest` now embeds new chunks itself; `--no-embed` skips that. A model that cannot be reached fails nothing: the report says why.

### Ingestion

- **Parse workers.** Files are parsed in a bounded pool of `--parse-workers N` sandbox children. They are settled one at a time in walk order, so the audit log and the rows match a serial run.
  - The default is what P6's 600 MB budget holds. One parse child at its OS limit plus the process comes to about 350 MB, so **the default is 1 worker**, capped by the CPU count and by `MAX_PARSE_WORKERS` (8).
  - The help says what each extra worker costs. The default is not raised, because P6 is a hard requirement.
- **Mail.** Mail keeps:
  - its HTML part, when the plain part is missing or a stub
  - its full header: ids, thread root, attachment names, and the date in ISO 8601 alongside the original
  - quoted text, as a segment of its own
  
  TNEF and S/MIME parts are recorded as unsupported, never OCR'd.
- **DOCX** keeps its headings and the header cells of each table row.
- **PDF.**
  - A page with no text is OCR'd when the OCR pack is installed.
  - With no OCR pack, a PDF whose every page lacks text is recorded `needs_ocr`, the same as an image.
- **XLSX.** Each sheet is labelled with its name and its header row: the first of its first five rows that has two cells or more.
- **Chunk context headers.** Each chunk gets a context header naming its file, its sticky label (email, sheet, title) and its heading path. Search and embeddings read the header with the chunk, and proposals and answers see it. Quote checks never do, and the header is never stored inside the chunk text.
  - **Where it is stored.** Store columns are encrypted BLOBs, so the header goes in a new sealed side table, `chunk_contexts` (store schema 13), together with the `quoted` mark. Chunk rows do not change.
  - **Existing evidence.** Evidence ingested before v0.5.0 has no header. Ingesting it again does not add one, because an unchanged file (same path and SHA-256) is skipped before it is parsed; only new or changed files get headers.

### Eval fixtures

- The eval pack's synthetic checks require printable ASCII files with the synthetic banner, and the banner in every base64 attachment decoded as UTF-8. The following stay as parser fixtures under `packages/parse/test/fixtures/mail/`, tested there, and are not part of the pack:
  - ISO-8859-1 and Windows-1252 bodies
  - winmail.dat and S/MIME parts
  - inline-logo cases
- The pack's forwarded penetration test summary carries a `.txt` attachment, not a PDF. A PDF's cross-reference offsets would trip the pack's long-number check.

### New dependency: lucide-react (approved 22 December 2026)

| Dependency | Pinned version | Licence | Where |
|---|---|---|---|
| `lucide-react` | 1.95.0 | ISC, no dependencies | desktop webview only (`apps/desktop/src/kit/icons.tsx`) |

The desktop app's 49 icons were hand-written SVG paths. They are now drawn by Lucide, behind the same `Icon` API. `tools/checks/src/approved.ts` lists the package. Nothing else is added.

## Evidence

- The ask eval compares ask@1, ask@3 and ask@4 on the same 33 labelled questions, on v0.4.0 (7bd4c1b) and on this branch. The numbers are in the pull request.
- The proposal tuning rerun on Gemini over 21 controls put propose@2 within noise of propose@1. The tuned defaults are unchanged (`packages/eval/tuning/results.md`). That run sent both versions the chunk text alone, so it compared the prompts' wording, not the context headers. The matrix now sends propose@2 each span's page and context header, as `aa map` does; the next tuning run measures the headers.
