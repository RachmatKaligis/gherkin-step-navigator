# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [1.1.0] - 2026-12-15

### Changed
- **Ctrl+Hover** now underlines the whole step text like a link and shows the keyword details, like RobotCode does for keywords in `.robot` and `.resource` files
- **Ctrl+Click** jumps straight to the keyword. Exact name matches win over keywords with embedded `${variables}` (same as Robot Framework), so the peek list only opens when a step is genuinely ambiguous
- After the jump the keyword name is highlighted
- Hover is laid out like a libdoc entry: a bold **Keyword <name>** title, **Arguments:** (including the values the step passes to embedded arguments, e.g. `${name}` = `Alice`), **Documentation:**, **Tags:**, and the bare keyword name at the bottom. One entry per keyword
- Documentation in the hover is rendered from Robot Framework documentation syntax (`*bold*`, `_italic_`, ``` ``code`` ```, `= Section =`, lists and tables)
- Copy buttons in the hover copy the keyword name, or the keyword with its arguments, documentation and tags
- Multi-line `[Documentation]`, `[Arguments]` and `[Tags]` (continued with `...`) are read in full, and cells are split on Robot Framework separators (two or more spaces or a tab)
- Hover warns when more than one keyword matches a step
- Hover and links only trigger on the step text, not on the `Given`/`When`/`Then` keyword
- `.feature.md` support is limited to `*.feature.md` files instead of every markdown file

### Fixed
- The same keyword location no longer appears twice in the hover
- Hover and Go to Definition running at the same time (as on Ctrl+Hover) no longer race on the keyword cache, which could return empty or partial results
- Hover markdown only allows the extension's own copy command, since documentation comes from workspace files

## [1.0.0] - 2026-03-30

### Added
- **Go to Definition** — Ctrl+Click on Gherkin steps to navigate to Robot Framework keyword definitions
- **Hover Information** — Hover over steps to see keyword signature, documentation, arguments, and location
- **Smart Matching** — Exact matching and pattern matching for keywords with `${variable}` placeholders
- **Keyword Caching** — 30-second cache for fast repeated lookups
- Support for `.resource` files in `steps/` directories and workspace-wide
- Support for both `gherkin` and `markdown` language IDs (for `.feature.md` files)
