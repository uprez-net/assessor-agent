# Third-party data bundled in `aa`

Both releases below are bundled: the newest is the default for a new engagement, and the
older one stays so that engagements pinned to it still open and `aa controls diff` can compare them.

## Information security manual (ISM) OSCAL release 2026.12.18

- **Files:** `src/ism/2026.12.18/ISM_catalog.json` and the five baseline profiles
  (`ISM_NON_CLASSIFIED`, `ISM_OFFICIAL_SENSITIVE`, `ISM_PROTECTED`, `ISM_SECRET` and
  `ISM_TOP_SECRET-baseline_profile.json`), byte for byte as published. `src/ism/2026.12.18/snapshot.json`
  is ours: it pins each file's SHA-256, which `@aa/controls` checks before it reads the file.
- **Publisher:** the Australian Signals Directorate (ASD), through the Australian Cyber Security
  Centre. The authoritative source is <https://www.cyber.gov.au/ism/oscal>.
- **Taken from:** ASD's own repository on GitHub, release `v2026.12.18`
  (<https://github.com/AustralianCyberSecurityCentre/ism-oscal/releases/tag/v2026.12.18>,
  commit `f4fc2a986c5dddfb499921e279aa91c27ac1766d`), retrieved on 23 December 2026.
- **Licence:** Creative Commons Attribution 4.0 International (CC BY 4.0),
  <https://creativecommons.org/licenses/by/4.0/>. The release's README states: "With the exception
  of the Coat of Arms, the Australian Signals Directorate logo and where otherwise stated, all
  material presented in this publication is provided under a Creative Commons Attribution 4.0
  International licence." Neither exception is in the bundled files.
- **Attribution:** Information security manual (ISM) OSCAL release 2026.12.18, © Commonwealth of
  Australia, published by the Australian Signals Directorate. The files are bundled unchanged.
  `aa` reads the controls from them and leaves ASD's cyber security principles out of what it
  lists; it does not change or redistribute the files in another form.
- **Disclaimer (ASD's):** the material is of a general nature and should not be regarded as legal
  advice or relied on for assistance in any particular circumstance or emergency situation. The
  Commonwealth accepts no responsibility or liability for any damage, loss or expense incurred as
  a result of the reliance on information contained in it.

## Information security manual (ISM) OSCAL release 2026.09.4

- **Files:** `src/ism/2026.09.4/ISM_catalog.json` and the five baseline profiles
  (`ISM_NON_CLASSIFIED`, `ISM_OFFICIAL_SENSITIVE`, `ISM_PROTECTED`, `ISM_SECRET` and
  `ISM_TOP_SECRET-baseline_profile.json`), byte for byte as published. `src/ism/2026.09.4/snapshot.json`
  is ours: it pins each file's SHA-256, which `@aa/controls` checks before it reads the file.
- **Publisher:** the Australian Signals Directorate (ASD), through the Australian Cyber Security
  Centre. The authoritative source is <https://www.cyber.gov.au/ism/oscal>.
- **Taken from:** ASD's own repository on GitHub, release `v2026.09.4`
  (<https://github.com/AustralianCyberSecurityCentre/ism-oscal/releases/tag/v2026.09.4>,
  commit `9f77120a7f8671c73da02431cdc299fac264edab`), retrieved on 17 December 2026.
- **Licence:** Creative Commons Attribution 4.0 International (CC BY 4.0),
  <https://creativecommons.org/licenses/by/4.0/>. The release's README states: "With the exception
  of the Coat of Arms, the Australian Signals Directorate logo and where otherwise stated, all
  material presented in this publication is provided under a Creative Commons Attribution 4.0
  International licence." Neither exception is in the bundled files.
- **Attribution:** Information security manual (ISM) OSCAL release 2026.09.4, © Commonwealth of
  Australia, published by the Australian Signals Directorate. The files are bundled unchanged.
  `aa` reads the controls from them and leaves ASD's cyber security principles out of what it
  lists; it does not change or redistribute the files in another form.
- **Disclaimer (ASD's):** the material is of a general nature and should not be regarded as legal
  advice or relied on for assistance in any particular circumstance or emergency situation. The
  Commonwealth accepts no responsibility or liability for any damage, loss or expense incurred as
  a result of the reliance on information contained in it.

The OCR language data (`@tesseract.js-data/eng`, Apache-2.0) is recorded with its SHA-256 and
licence in `tools/checks/src/embedded-data.ts`.
