# Model catalogue fixtures

Replies the catalogue adapters are tested against (#264, #265). None holds client data.

- **Recorded on 22 December 2026, trimmed to a few models each:**
  - `gemini-openai-models.json` (`GET /v1beta/openai/models`)
  - `gemini-native-models.json` (`GET /v1beta/models`)
  - `openrouter-models.json` (`GET /api/v1/models`)
  - `openrouter-embeddings.json` (`GET /api/v1/embeddings/models`)
  - `vercel-models.json` (`GET https://ai-gateway.vercel.sh/v1/models`)
- **Built from each provider's documented reply shape**, because no key or server was available
  when they were written. Replace them with recorded replies when one is:
  - `openai-models.json`, `anthropic-models.json`
  - `llama-server-*.json` (llama.cpp `tools/server/README.md`)
  - `ollama-*.json` (Ollama `docs/api.md`), `vllm-models.json` (vLLM's OpenAI-compatible server)
