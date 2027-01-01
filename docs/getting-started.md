# Getting started

This page takes you from a download to a first answer you can check. It uses the project's made-up
evidence, so you can practise without touching client data. Allow about half an hour, plus the time
to download a model.

The pictures on this site show the real app working on that made-up evidence, for a fictional
organisation called Quillfeather. A small scripted stand-in took the place of the AI model, so the
wording of your model's answers will differ. Quotes, checks and results come from the app itself.

## 1. Install it

Follow the guide for your computer: [Windows](install-windows.md), [macOS](install-macos.md) or
[Linux](install-linux.md). Choose the desktop app when the installer offers it if you prefer a window
to a terminal.

Then check the install. Open a new terminal and run:

```sh
aa --version
aa doctor --offline
```

Each check should say `ok` or `skipped`. If one says `failed`, see
[Troubleshooting](troubleshooting.md#aa-doctor-reports-a-failed-check).

## 2. Start a model server

`aa` needs a chat model for questions and proposals, and an embeddings model for search by meaning. If
you have nothing yet, [Ollama](https://ollama.com) is the quickest to try:

```sh
ollama pull <a chat model>          # one your computer has the memory for
ollama pull qwen3-embedding:0.6b    # for search by meaning
```

[Setting up a model server](model-setup.md) covers llama.cpp (the default), vLLM, model sizes and
machines with no internet.

## 3. Run setup

Open the desktop app, or run `aa setup` in a terminal. Setup asks which server you use and where it
is, lists the models the server offers, then checks the installation.

![Setup: choosing where the model runs](images/setup-provider.webp)

The last page says what is ready. A check that needs attention says what to do next.

![Setup: the summary, with each check passed](images/setup-summary.webp)

## 4. Get the practice evidence

On a computer with internet, download the project's
[ZIP archive](https://github.com/uprez-net/assessor-agent/archive/refs/heads/main.zip) and unpack it.
The evidence is in the folder `packages/eval/fixtures/pack`. Start with `policies` inside it.

## 5. Create an engagement

An engagement is one assessment of one system, with its own encryption key. In the desktop app choose
**New engagement**.

![The new engagement form](images/new-engagement.webp)

For practice, choose non-classified (NC) and pick a passphrase of at least 12 characters.

> [!IMPORTANT]
> Write down the recovery code when it is shown. It appears once, and nobody can recover the passphrase for
> you.

In a terminal:

```sh
aa init --name "Practice" --class NC --endpoint http://127.0.0.1:11434/v1 --provider ollama --model <your chat model>
```

It prints the engagement's id. The commands below need it as `--engagement <id>`.

## 6. Add the evidence

In the desktop app, go to **Evidence**, drop the folder on the page and choose **Add the evidence**.

![The evidence library after adding the practice files](images/evidence-library.webp)

In a terminal: `aa ingest <folder> --engagement <id>`. To search by meaning with Ollama, set the
embeddings model first:

```sh
aa model set --engagement <id> --provider ollama --role embeddings --model qwen3-embedding:0.6b
```

## 7. Ask a question

Go to **Ask** and try "How long are event logs kept?". Each part of the answer names the file and lines
it came from. Open the file and check.

![An answer with its quotes](images/ask-answer.webp)

In a terminal: `aa ask "How long are event logs kept?" --engagement <id>`.

## 8. Map one control and decide it

Go to **Analysis**, type `ISM-0580` under **Controls** and run Map. This control asks for a security
monitoring policy, and the practice evidence has one. Then open **Review**, read the highlighted words
and choose **Accept**, **Edit** or **Reject**.

![Reviewing a proposed outcome](images/review-queue.webp)

That is the whole loop: evidence in, a proposal with its quotes, your decision out.

## Next

- [An assessment, step by step](desktop.md#an-assessment-step-by-step) goes all the way to a sealed pack.
- [Security notes](security-notes.md) are worth ten minutes before you add real client evidence.
- To clear the practice engagement away, choose **Destroy…** on Home, or run `aa destroy --engagement <id>`.
