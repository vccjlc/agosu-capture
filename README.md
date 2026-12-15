# aGosu Capture

Type `// Buy coffee tomorrow 08:15` in Obsidian and press Enter. Capture turns that line into a TickTick task, then marks the line with ↗ when TickTick confirms it.

## Try it locally

1. Install Node.js 24 and run `npm ci`, `npm test` and `npm run build`.
2. Copy `main.js` and `manifest.json` into `.obsidian/plugins/agosu-capture/` in a test vault. Reload Obsidian 1.11.4 or newer and enable the plugin in Community plugins.
3. Start a line with `//` and press Enter. The default preview stays on your device.
4. To send tasks, get a [TickTick Open API OAuth token](https://developer.ticktick.com/docs#/openapi) with `tasks:read` and `tasks:write`. In Capture settings, use [Obsidian’s secret picker](https://docs.obsidian.md/plugins/guides/secret-storage) to store it, then enable **Send to TickTick**.

## Examples

| Line | Outcome |
| --- | --- |
| `// Return books` | Inbox today at 20:00 local time, or in two minutes if it’s already 20:00 or later |
| `// Buy fruit ~Market tomorrow 09:30` | The single list named Market, matched without regard to case |
| `// Water plants every Friday 17:00` | Weekly on Fridays |
| `// Write about tomorrow // Monday 10:00` | Keeps “tomorrow” in the title |

The trigger starts at column one. Pasting several lines, syncing a note, or typing in a fenced code block won’t send them. A named list must match exactly one single-word list name. Unknown or ambiguous names stop the capture.

With sending enabled, the plugin submits the task title and schedule to TickTick. It reads list names only for a named destination. It leaves out the rest of the note, the vault name and the file path. Deleting a note never deletes tasks. If a request times out, check TickTick before retrying to avoid duplicates.
