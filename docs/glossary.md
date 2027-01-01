# Glossary

The words the app uses, in plain English. The desktop app shows the same list under **System**, Help, and
the info buttons beside terms open it.

## Engagement

One assessment of one system. Its evidence, answers, decisions and audit log are kept together, encrypted under its passphrase.

## ISM release

A dated edition of the Australian Government's Information Security Manual. An engagement is pinned to one release, so the controls it assesses never change under it.

## Classification

The highest security classification of the information in the system you assess (NC, OS, P, S or TS). It decides which controls apply and where the AI model may run.

## Control

One requirement in the ISM, such as ISM-1234. Each control applies to some classifications and is assessed against the evidence.

## Evidence

The client's documents you add: policies, configurations, screenshots and the like. The app only reads them; the originals are never changed or moved.

## Chunk

A short passage of a piece of evidence. Evidence is split into chunks so the app can quote the exact lines that support an answer.

## Embeddings

Numbers that capture what a chunk means, made by the embeddings model on your model server. They let a search find passages by meaning, not just by words.

## Search index

The encrypted index of the chunks' words and embeddings that Ask, Map and Gaps search. Rebuild it after a change of embeddings model.

## Map

A first pass that links each control to the evidence that seems to address it. Every link is a proposal for you to review.

## Gaps

The controls that the map found little or no evidence for. They are a starting point for requests for information.

## Proposal

The model's suggested outcome for a control, with the quotes it rests on. Nothing counts until you accept, edit or reject it.

## Outcome

Your decision on a control, one of: Effective, Ineffective, Alternate control, Not assessed, Not applicable, No visibility, Not implemented. Only an assessor sets it; the model only proposes.

## RFI

A request for information: a question to the client about a control, tracked until it is answered and closed.

## Scope

Which controls this engagement assesses. Controls out of scope are left out of the map, the gaps and the report.

## Memory

Notes the app keeps for this engagement, such as facts you confirmed. They help later answers and can be edited or deleted.

## Seal

A signed record of an export, so anyone can later check that the report has not been changed since it was sealed.

## Audit log

An append-only, tamper-evident record of what was done in the engagement and by whom. Verify it to show that nothing was altered.

## Recovery key

A one-time code that opens the engagement if the passphrase is lost. It is shown once: write it down and keep it offline.

## Model server

The program that runs the AI model, on this computer or your network: llama.cpp's llama-server, Ollama or vLLM. The app sends it what a task needs: your questions, and evidence text for answers and for search by meaning.

## Hosted provider

An AI service on the internet, such as OpenAI, Anthropic, Gemini, OpenRouter or the Vercel AI Gateway. Allowed only for NC engagements, after you agree; the agreement is recorded in the audit log.

## Classifications

| Code | Means |
|---|---|
| NC | Non-classified |
| OS | OFFICIAL: Sensitive |
| P | PROTECTED |
| S | SECRET |
| TS | TOP SECRET |

## Other words in these guides

| Word | Means |
|---|---|
| ASD | The Australian Signals Directorate, which publishes the ISM and runs IRAP |
| IRAP | The Infosec Registered Assessors Program |
| ISM | The Information Security Manual, a catalogue of security controls |
| SSP | System security plan: the document that describes a system and how it is secured |
| SSP annex | The spreadsheet that lists each ISM control and how the system meets it |
| Baseline | The controls of an ISM release that apply to a classification |
| Evidence quality | How strong the evidence behind an outcome is: Excellent, Good, Fair or Poor |
| OCR | Reading the text in an image or a scan |
| SBOM | Software bill of materials: the list of components in a release |
