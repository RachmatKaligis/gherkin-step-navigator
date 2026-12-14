import * as vscode from "vscode";
import { KeywordMatch, KeywordMatcher } from "./keywordMatcher";
import { getStepAtPosition } from "./stepParser";

/**
 * Provides Hover information for Gherkin steps.
 * Shows where the keyword lives, the values passed to embedded arguments,
 * documentation, arguments and tags.
 *
 * The hover is kept compact on purpose: when the user holds Ctrl, VS Code
 * shows it together with the keyword body preview from the definition provider.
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

        // Not trusted: documentation comes from workspace files and must not run commands.
        const content = new vscode.MarkdownString(undefined, true);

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
        // File location, as a link that opens the keyword
        const relativePath = vscode.workspace.asRelativePath(match.file);
        const target = vscode.Uri.file(match.file).with({ fragment: `L${match.line + 1}` });
        content.appendMarkdown(
            `$(go-to-file) [${escapeMarkdown(relativePath)}:${match.line + 1}](${target.toString()})\n\n`
        );

        // For keywords with embedded arguments the name differs from the step,
        // so show it together with the values this step passes in.
        if (match.embeddedArguments.length > 0) {
            content.appendCodeblock(match.keyword, "robotframework");
            content.appendMarkdown(
                match.embeddedArguments
                    .map(arg => `${inlineCode(arg.name)} = ${inlineCode(arg.value)}`)
                    .join(" · ") + "\n\n"
            );
        }

        if (match.documentation) {
            content.appendText(match.documentation);
            content.appendMarkdown("\n\n");
        }

        const details: string[] = [];
        if (match.arguments && match.arguments.length > 0) {
            details.push(`*Arguments:* ${match.arguments.map(inlineCode).join(" ")}`);
        }
        if (match.tags && match.tags.length > 0) {
            details.push(`*Tags:* ${match.tags.map(inlineCode).join(" ")}`);
        }
        if (details.length > 0) {
            content.appendMarkdown(details.join(" · "));
        }
    }
}

function inlineCode(text: string): string {
    return "`" + text.replace(/`/g, "'") + "`";
}

function escapeMarkdown(text: string): string {
    return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&");
}
