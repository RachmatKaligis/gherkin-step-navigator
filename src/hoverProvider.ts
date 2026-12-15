import * as vscode from "vscode";
import { KeywordMatch, KeywordMatcher } from "./keywordMatcher";
import { robotDocToMarkdown } from "./robotDoc";
import { getStepAtPosition } from "./stepParser";

/** Command used by the copy buttons in the hover */
export const COPY_COMMAND = "robotframework-gherkin-step-navigator.copyToClipboard";

/**
 * Provides Hover information for Gherkin steps, laid out like a libdoc entry:
 *
 *   Keyword <name>        (bold, link colour)
 *   Arguments:            (only when the keyword has any)
 *   Documentation:        (only when the keyword has any)
 *   Tags:                 (only when the keyword has any)
 *   ----
 *   <name>                (bare keyword name, easy to copy)
 *
 * Holding Ctrl shows this same hover, with the step underlined as a link.
 */
export class GherkinHoverProvider implements vscode.HoverProvider {
    constructor(private keywordMatcher: KeywordMatcher) {}

    async provideHover(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): Promise<vscode.Hover | undefined> {
        const step = getStepAtPosition(document, position);
        if (!step) {
            return undefined;
        }

        const matches = await this.keywordMatcher.findBestMatches(step.text, document.uri);

        if (token.isCancellationRequested || matches.length === 0) {
            return undefined;
        }

        const content = new vscode.MarkdownString(undefined, true);
        content.supportHtml = true;
        // Only our copy command may run from the hover. Documentation comes from
        // workspace files, so no other command links are allowed.
        content.isTrusted = { enabledCommands: [COPY_COMMAND] };

        if (matches.length > 1) {
            content.appendMarkdown(
                `$(warning) **${matches.length} keywords match this step.** Ctrl+Click to choose one.\n\n---\n\n`
            );
        }

        matches.forEach((match, index) => {
            if (index > 0) {
                content.appendMarkdown("\n\n---\n\n");
            }
            this.appendMatch(content, match);
        });

        return new vscode.Hover(content, step.range);
    }

    private appendMatch(content: vscode.MarkdownString, match: KeywordMatch): void {
        const name = escapeMarkdown(match.keyword);

        // Title: Keyword <name>, bold in the link colour, with a button that copies all details
        content.appendMarkdown(
            `<span style="color:var(--vscode-textLink-foreground);">**Keyword ${name}**</span>` +
            ` ${copyLink(formatDetails(match), "Copy keyword with arguments and documentation")}\n\n`
        );

        // Arguments: embedded ${arguments} with the values this step passes in,
        // followed by the ones declared with [Arguments]
        const argumentLines = [
            ...match.embeddedArguments.map(arg => `${inlineCode(arg.name)} = ${inlineCode(arg.value)}`),
            ...(match.arguments ?? []).map(arg => inlineCode(arg))
        ];
        if (argumentLines.length > 0) {
            content.appendMarkdown("**Arguments:**\n\n" + argumentLines.map(line => `- ${line}`).join("\n") + "\n\n");
        }

        // Documentation, rendered from Robot Framework documentation syntax
        if (match.documentation) {
            content.appendMarkdown("**Documentation:**\n\n" + robotDocToMarkdown(match.documentation) + "\n\n");
        }

        if (match.tags && match.tags.length > 0) {
            content.appendMarkdown("**Tags:** " + match.tags.map(inlineCode).join(" ") + "\n\n");
        }

        // Bare keyword name, with a button that copies just the name
        content.appendMarkdown(`---\n\n${name} ${copyLink(match.keyword, "Copy keyword name")}`);
    }
}

/**
 * Plain-text version of the hover, libdoc style, for the clipboard
 */
function formatDetails(match: KeywordMatch): string {
    const lines = [`Keyword: ${match.keyword}`];
    const args = [
        ...match.embeddedArguments.map(arg => `${arg.name} = ${arg.value}`),
        ...(match.arguments ?? [])
    ];
    if (args.length > 0) {
        lines.push("Arguments:", ...args.map(arg => `    ${arg}`));
    }
    if (match.documentation) {
        lines.push("Documentation:", ...match.documentation.split("\n").map(line => `    ${line}`));
    }
    if (match.tags && match.tags.length > 0) {
        lines.push(`Tags: ${match.tags.join(", ")}`);
    }
    lines.push(`Source: ${vscode.workspace.asRelativePath(match.file)}:${match.line + 1}`);
    return lines.join("\n");
}

function copyLink(text: string, tooltip: string): string {
    // encodeURIComponent leaves ( and ) alone, which would end the Markdown link early
    const args = encodeURIComponent(JSON.stringify([text])).replace(/\(/g, "%28").replace(/\)/g, "%29");
    return `[$(copy)](command:${COPY_COMMAND}?${args} "${tooltip}")`;
}

function inlineCode(text: string): string {
    return "`" + text.replace(/`/g, "'") + "`";
}

function escapeMarkdown(text: string): string {
    return text
        .replace(/[\\`*_{}[\]()#+\-.!|$]/g, "\\$&")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}
