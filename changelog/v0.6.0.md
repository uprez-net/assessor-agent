---
bump: minor
---

### Added

- The December 2026 ISM (OSCAL release 2026.12.18, 1,179 controls) is bundled beside September's
  2026.09.4 and is the default for new engagements; engagements pinned to September keep it, and
  `aa controls diff` compares the two (#225)
- `controls-matrix.xlsx` has a second sheet in the columns and words of ASD's System Security
  Plan Annex Template (December 2026), ready to paste into the template (#225)
- `aa export --degree <Basic|Focused|Comprehensive>`, also in the TUI's export form: one
  assessment degree for the whole assessment, stated in the report draft's new section 6.1 and
  recorded in the audit log (#225)
- Each control carries its guideline section, as the annex template lists it (#225)

### Changed

- December's OSCAL no longer marks Essential Eight maturity levels, so controls of release
  2026.12.18 list none (#225)

### Fixed

- An SSP annex in ASD's template is read by its Assessment Outcome and Assessment Comments
  columns, not its Implementation Status; matrix lint accepts the template's outcome words and
  no longer reports its principle rows (GOV-01 and the like) as malformed ids (#225)
