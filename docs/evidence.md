# Evidence: what it reads, and the limits

Evidence is whatever the client gives you: policies, plans, spreadsheets, exports, screenshots, scans and
email. `aa` takes a copy, encrypts it, reads its text in a separate locked-down process, cuts the text into
short passages (chunks) and indexes them. The originals are only read, never changed or moved.

![The evidence library](images/evidence-library.webp)

## Adding it

- **Desktop app**: on **Evidence**, drop files, folders or ZIP archives, or choose **Add files…** or
  **Add folders…**.
- **Terminal app**: `/ingest`.
- **Command line**: `aa ingest <folder or file> --engagement <id>`.
- **From a client's service**: see [connectors](connectors.md).

![Adding evidence, with its classification and supplier](images/evidence-add.webp)

Give each batch its **classification**, and who it was **supplied by** if you know. Evidence can't be
labelled above the engagement's own classification.

You can add the same folder again at any time: files already stored are recognised by their contents and
skipped. Files and folders whose names start with a dot are left out unless you ask for them, and links are
never followed.

## File types

What a file is comes from its contents, not its name.

| Type | Files | What is read |
|---|---|---|
| Text | `.txt`, `.log` and other plain text | All of it, by line |
| Markdown | `.md`, `.markdown` | All of it, by line |
| Spreadsheets | `.xlsx`, `.csv` | Rows with their headers, by sheet and cell |
| Word | `.docx` | Text and tables |
| PDF | `.pdf` | The text of each page. A page with no text is read by OCR |
| Images | `.png`, `.jpg`, `.tif` | The text in them, by OCR, in English |
| Email | `.eml`, `.msg` | The message, its headers and its attachments |
| Archives | `.zip` | Every file inside, as if it were on its own |

Anything else is stored, encrypted and listed in the evidence register, but gives no text to search. That
includes PowerPoint (`.pptx`), GIF images and the older `.doc` and `.xls`. Ask for a PDF, or save it as
one.

OCR is built in and works offline. It reads clear scans well and poor ones badly, so check a quote that
came from a scan against the picture.

## Limits

These stop a broken or hostile file from taking over your computer:

| Limit | Value |
|---|---|
| One file, and each file inside an archive or email | 200 MB |
| Files inside one archive or email, at every level | 10,000 |
| Everything unpacked from one file | 2 GB |
| Archives inside archives | 3 levels |
| How far a file may expand when unpacked | 100 times its size |
| Pages in a PDF | 5,000 |
| One image for OCR | 20 million pixels, 16,384 on a side |
| Time to OCR one image | 30 seconds |
| Time to read one file | 60 seconds |
| Memory to read one file | 512 MB |

A file that breaks a limit is listed as not read, and the rest carry on.

## What "Needs a look" means

Open the evidence library, or read the end of `aa ingest`, for the files that gave no text.

| It says | What to do |
|---|---|
| No text: it needs OCR | The file is a picture or a scan that OCR did not read. Ask for the original document |
| No text found | The file is empty, or holds only pictures. Open it yourself |
| Parse failed: `unsupported_media_type` | `aa` can't read this type. Ask for a PDF, Word or Excel file |
| Parse failed: `parse_failed` | The file is damaged, or protected by a password. Ask for an unprotected copy |
| Parse failed: `limit_exceeded` or `input_too_large` | It broke a limit above. Split it, or ask for the part you need |
| Parse failed: `timeout` or `memory_limit` | It took too long or too much memory. Split it, or save it in a simpler format |
| Partial: its import did not finish | An import stopped part-way. Import again for the rest |
| not stored | The file could not be read from disk. Check you can open it, then add it again |

## Looking at what was read

Open a row in the library to see each chunk as `aa` will quote it, with its page, lines or cells. Text that
reads like instructions to an AI is marked in place, so a planted prompt stands out.

![One document and the pieces the app quotes from](images/evidence-item.webp)

## Searching it

Search finds passages by their words and by their meaning. Put a phrase in double quotes to match it
exactly.

![Searching the evidence](images/ask-search.webp)

On the command line:

```sh
aa search "multi-factor" --engagement <id>
aa search --any backup restore test --engagement <id>      # any of the words
aa search --keyword-only '"change advisory board"' --engagement <id>
```

Search by meaning needs an embeddings model. Without one, or after you change it, search works by keyword
alone and says so. After a change of embeddings model, rebuild the index: **Rebuild the search index** in
the apps, or `aa index rebuild`.

## Going faster

Adding a large pack is mostly reading files and asking the embeddings model for numbers.

- `--parse-workers 4` reads four files at once. Each extra worker needs up to 350 MB more memory.
- `--parallel 4` sends four requests at once to the model server, up to the slots the server has.
- `--no-embed` stores the evidence now and leaves the embeddings for the first search.

You can stop at any time. What was done is kept, and adding the same path again does the rest.
