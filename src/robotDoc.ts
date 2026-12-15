/**
 * Converts Robot Framework documentation syntax into Markdown for hovers.
 *
 * Supported (as in libdoc): *bold*, _italic_, ``code``, `= Section =` headings,
 * `- ` lists, `| tables |`, paragraphs separated by empty lines and `\n`.
 * Everything else is shown as plain text.
 */
export function robotDocToMarkdown(doc: string): string {
    const lines = doc.replace(/\\n/g, "\n").split(/\r?\n/);
    const blocks: string[] = [];
    let paragraph: string[] = [];
    let list: string[] = [];
    let table: string[][] = [];

    const flush = () => {
        if (paragraph.length > 0) {
            blocks.push(paragraph.map(formatInline).join(" "));
            paragraph = [];
        }
        if (list.length > 0) {
            blocks.push(list.map(item => `- ${formatInline(item)}`).join("\n"));
            list = [];
        }
        if (table.length > 0) {
            const columns = Math.max(...table.map(row => row.length));
            const toRow = (cells: string[]) =>
                "| " + Array.from({ length: columns }, (_, i) => formatInline(cells[i] ?? "")).join(" | ") + " |";
            blocks.push([
                toRow(table[0]),
                "|" + " --- |".repeat(columns),
                ...table.slice(1).map(toRow)
            ].join("\n"));
            table = [];
        }
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();

        if (line === "") {
            flush();
            continue;
        }

        const heading = /^(=+)\s+(.+?)\s+\1$/.exec(line);
        if (heading) {
            flush();
            blocks.push(`**${formatInline(heading[2])}**`);
            continue;
        }

        const listItem = /^-\s+(.*)$/.exec(line);
        if (listItem) {
            if (paragraph.length > 0 || table.length > 0) {
                flush();
            }
            list.push(listItem[1]);
            continue;
        }

        if (/^\|.*\|$/.test(line)) {
            if (paragraph.length > 0 || list.length > 0) {
                flush();
            }
            table.push(line.slice(1, -1).split("|").map(cell => cell.trim()));
            continue;
        }

        if (list.length > 0 || table.length > 0) {
            flush();
        }
        paragraph.push(line);
    }
    flush();

    return blocks.join("\n\n");
}

/**
 * Inline Robot Framework markup (``code``, *bold*, _italic_) to Markdown,
 * escaping everything else so documentation cannot inject Markdown or HTML.
 */
function formatInline(text: string): string {
    return text
        .split(/(``.+?``)/)
        .map(part => {
            if (/^``.+``$/.test(part)) {
                return "`" + part.slice(2, -2).replace(/`/g, "'") + "`";
            }
            return escapeText(part)
                .replace(/(^|[^\w*])\*(\S(?:.*?\S)?)\*(?=$|[^\w*])/g, "$1**$2**")
                .replace(/(^|[^\w_])_(\S(?:.*?\S)?)_(?=$|[^\w_])/g, "$1*$2*");
        })
        .join("");
}

/** Escape Markdown and HTML, but keep `*` and `_` for Robot Framework's own markup */
function escapeText(text: string): string {
    return text
        .replace(/[\\`{}[\]()#+!|~$]/g, "\\$&")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}
