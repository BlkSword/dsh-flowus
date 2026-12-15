---
name: flowus-trash-restore
description: "Use when the user wants to delete, trash, recover or restore FlowUs pages or blocks, or asks whether a delete can be undone. Explains FlowUs soft-delete semantics, the flowus_trash_* and flowus_restore_* tools, restore ordering, and why overwrite-style updates are harder to undo than trash."
whenToUse: "The user asks to delete, remove, trash, recover or restore a FlowUs page or block, or asks whether a FlowUs change or deletion can be undone."
---

# FlowUs trash and restore

FlowUs deletion is a **soft delete**, not an erase. The real tools are
`flowus_trash_page`, `flowus_trash_block`, `flowus_restore_page` and
`flowus_restore_block` — there are no `flowus_delete*` tools. This skill repeats
the operating rules of the `flowus` skill; load `flowus` for the full reference.

## Ground rules

- **Help first.** Look up arguments with `flowus_help(query=[...], detail="input")` before calling a tool; all four trash/restore tools take a single ID.
- **Issue FlowUs calls one at a time.** A parallel second call is rejected with JSON-RPC `-32002`; retry that call once after a short backoff.
- **IDs come from reads or the user.** Verify an ID resolves to the intended object before trashing it.
- **Confirm before destructive changes.** State the target and the effect, and get explicit confirmation unless the user named that exact page or block themselves.
- **Report only what the tools confirm.** If a call fails, report the error; do not claim something was trashed or restored.

## The tools

| Action | Tool | Argument |
|---|---|---|
| Move a page and its subtree to trash | `flowus_trash_page` | `page_id` |
| Move a block and its subtree to trash | `flowus_trash_block` | `block_id` |
| Restore a trashed page | `flowus_restore_page` | `page_id` |
| Restore a trashed block | `flowus_restore_block` | `block_id` |

Trashing is a subtree operation, not a single-object edit: trashing a page takes
its child pages and blocks with it, and trashing a block takes its children.
Restoring brings the trashed object back; a child cannot be restored until its
parent is out of trash.

## Trash a page or block safely

1. **Resolve the target from a read.** For a link use `flowus_fetch`; for an ID use `flowus_get_page` (page) or `flowus_get_block` / `flowus_get_block_children` (block and its tree). If the user only described it, search with `flowus_search_text` or list pages with `flowus_list_pages`; if several objects match, show titles and IDs and ask which one.
2. **Check what goes with it.** Read the page title and parent, or the block content/type and parent. Say explicitly: "This trashes page <title> (<id>) and its <n> child pages/blocks" or "This trashes block <snippet> (<id>) and its children."
3. **Confirm.** Ask for explicit confirmation before calling the trash tool unless the user's request already named that exact object or ID. Never trash a parent as a shortcut for trashing one child.
4. **Trash once, then verify.** Call `flowus_trash_page` or `flowus_trash_block`. Report success from the result; if useful, read the page or block back to confirm its state. If it fails, report the error and do not try a different ID speculatively.

## Restore safely

1. **Get the exact ID.** If the user gives a link or ID, keep it. Trashed items may not appear in ordinary search or listings; if you cannot locate the target through reads, ask the user for the link or ID instead of guessing.
2. **Check ancestors first.** A child cannot be restored while its parent or any ancestor is still in trash. Read the parent chain where possible. Start with the topmost trashed ancestor: restore the parent (page) first, then the child. Never restore an unrelated page or block to make an error go away.
3. **Confirm the restore** if the user has not explicitly asked to restore that object; state what will come back and where.
4. **Restore, then read back.** Call `flowus_restore_page` or `flowus_restore_block`, then read the page or block (`flowus_get_page_markdown`, `flowus_fetch`, `flowus_get_block_children`) to confirm it is back and where. Report what was restored and anything still in trash.

## What trash cannot undo

Trash/restore is the only undo FlowUs MCP offers. Overwrite-style updates have
no version history, and the restore tools do not revert them:

- `flowus_update_block` replaces block fields (omitted fields keep their value; `text_color` or `background_color` set to `default` clears that channel).
- `flowus_update_page` overwrites the icon, cover and properties you send.
- `flowus_edit_page_text` replaces matched text; with `replace_all` it replaces every match.
- `flowus_mutate_database` and `flowus_update_database` change records and schema; `flowus_update_database_view` replaces each supplied field (filter, sorts, `page_sort` — the complete record list) wholesale.
- `flowus_move_page` changes parent and position; moving back requires the original parent and order, which you must read before moving.

Before any of these, read the current state, say what could be lost, keep the
values you may need, and get explicit confirmation. Prefer adding over
rewriting. To remove content, trash the block or page (with confirmation)
instead of blanking it through an update. If the user wants a safety copy
before a destructive edit, offer `flowus_duplicate_page` first (it is
synchronous) and confirm.

A database record is itself a page. `flowus_mutate_database` cannot delete
records (`delete_records` is rejected), so trashing a record means trashing its
page with `flowus_trash_page` after confirming; to restore it, the parent
database page must not be in trash.
