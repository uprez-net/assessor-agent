# Issue #225 item 3: open the report draft in Microsoft Word

`word-test-report-draft.docx` is a report draft written by `aa`'s own DOCX writer (the code in
`packages/export` on `staging` at 8676110, v0.6.0). It uses the synthetic test engagement, with
every justification replaced by one of the awkward strings below. The engagement is synthetic:
no client data.

## What is in it

Each justification in section 8.1 holds one of these:

1. `&`, `<`, `>`, quotes, a fake XML tag and already-escaped entities.
2. Control characters: NUL, BEL, backspace, vertical tab, form feed, an ANSI escape, DEL and two
   C1 characters.
3. Lone surrogates (high, low, and a reversed pair) beside a real emoji.
4. Line breaks of every kind: LF, CRLF, CR alone, line separator and paragraph separator.
5. Tabs, runs of spaces, a non-breaking space, a zero-width space, a byte order mark, and a
   right-to-left override.
6. Japanese, Arabic, Hebrew, Greek and Cyrillic text, and combining accents.
7. A pipe, a backslash and Markdown markup.
8. A justification of about 2,800 characters.

An out-of-scope reason with line breaks and a document path with `<&>` and BEL are in too.

## Checks done here

- Every XML part of the file parses.
- No NUL or BEL character is left in the document's XML.
- LibreOffice 24.2 (headless) converts it to PDF with every string present; the lone surrogates
  show as the replacement character.

## Checks for you in Word

Open the file in desktop Microsoft Word (Windows and Mac if you can) and note the result:

| Check | Word for Windows | Word for Mac |
|---|---|---|
| Opens with no "unreadable content" or repair prompt | | |
| Headings and section order match the ASD template (front matter, 3, 3.1, 6.1 to 6.3, 7.8, 8.1) | | |
| Section 6.1 says the Focused degree | | |
| Each awkward justification shows as readable text, with line breaks kept | | |
| Arabic and Hebrew read right to left, and the override does not flip the rest of the page | | |
| The long justification wraps and is not cut off | | |
| Save as a new .docx, close and reopen: no repair prompt | | |
| Word Online (optional): opens and shows the same | | |

When it passes, tick item 3 in #225 and note the Word version and platform there.
