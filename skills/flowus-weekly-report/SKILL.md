---
name: flowus-weekly-report
description: "Use when the user asks for a weekly report, weekly summary or status digest built from their FlowUs workspace: gather recent pages and database records, synthesize what changed, and optionally save the report as a FlowUs page under a parent the user confirms."
whenToUse: "The user asks for a weekly report, weekly update or status summary from FlowUs, or wants this week's FlowUs pages, databases or tasks turned into a structured digest."
---

# FlowUs weekly report

Build a factual weekly report from what is actually in FlowUs: recent pages,
database records and their statuses. This skill repeats the operating rules of
the `flowus` skill; load `flowus` for the full tool reference.

## Ground rules

- **Help first.** Look up arguments with `flowus_help(query=[...], detail="input")` (1-20 names per call) before using a tool; reuse what you learn for the rest of the run.
- **Issue FlowUs calls one at a time.** A parallel second call is rejected with JSON-RPC `-32002`; retry that call once after a short backoff instead of reordering.
- **IDs come from reads.** Never invent or reuse a remembered page, database or property ID.
- **Confirm before writing.** Present the report in chat first. Creating or editing a FlowUs page is a write: state the parent, title and content, and get the user's confirmation unless they already gave those details.
- Report only what you read; mark anything you could not access as a gap rather than filling it in.

## 1. Fix the scope and period

- Default period: the last 7 days ending today (state the timezone and exact dates). Use the user's dates if given.
- Determine the audience and desired sections; ask only if the request is genuinely ambiguous.
- Identify the sources before reading deeply:
  - A database the user names, or one found by searching (`flowus_search_text`, or `flowus_list_workspace_directory` for a full directory listing).
  - A parent page the user names: `flowus_list_pages` with its `parent_id`, descending into nodes with `has_children: true`.
  - Otherwise, search for likely terms (project, team, status) and inspect the hits.
- Do not read the whole workspace blindly. Keep the source list small, state which sources you used, and say if you capped the reading.

## 2. Read the evidence

- For a database: `flowus_get_database` first to get property names and IDs, then `flowus_query_database` with `page_size` at the top level and filters/sorts in `body`. Follow the returned cursor while `has_more` is true. Formula and rollup values are read-only: report `formula.value`, or `formula.error` if present.
- For pages: `flowus_get_page` / `flowus_get_page_property` for metadata and properties, `flowus_get_page_markdown` or `flowus_fetch` for the body. `flowus_fetch` is the default for links.
- For each item you plan to include, capture: title, page ID, date or last-edited time if present, status/owner/due date from database properties, and the few facts that matter.
- If a filter cannot be expressed (for example a condition on a formula property), read the records and filter locally; say that you did.
- Note pages or records that are empty, blocked or unreadable.

## 3. Write the report

Use this structure unless the user asked for another:

1. **Header** — period with dates and timezone, scope and sources.
2. **Summary** — 3-7 bullets: what moved, what was completed, what is stuck.
3. **Progress** — grouped by project/area or as a table of records (title, status, owner, due date).
4. **Decisions and risks** — decisions recorded, blockers, overdue items.
5. **Next week** — open items and priorities, ordered by due date or stated priority.
6. **Sources and gaps** — titles plus page/database IDs that were read, and what was not.

Separate facts from inference (label inferences). Do not pad with generic advice.
If the period has no activity, say so plainly.

## 4. Present, then optionally save

- Show the report in chat first. Do not create anything unless the user asked to save it or confirms when you offer.
- Before saving, confirm all three: the parent page, the title (for example `Weekly report — 2026-12-08 to 2026-12-14`), and that the content shown is what will be written. Use a parent ID that you read; never guess one.
- Look up `flowus_create_page` with `flowus_help(query=["flowus_create_page"], detail="input")` right before writing. Its `body` accepts `parent`, `title` and initial `markdown` (or `children`). Pass the parent and title you confirmed, and a stable `idempotency_key` when retrying. If the report is longer than the creation body comfortably allows, create the page with the summary and first sections, then append the rest with `flowus_append_block_children` (look up its input first) instead of creating a second page.
- Read the new page back with `flowus_get_page_markdown` and report its title and page ID only after the read-back succeeds.
- Do not "refresh" an existing report by overwriting or trashing it unless the user explicitly asks; confirm the target first. For a small text fix use `flowus_edit_page_text` after reading the page; anything structural goes through `flowus_update_block`.
