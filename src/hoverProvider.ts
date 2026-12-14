import * as vscode from "vscode";
import { KeywordMatch, KeywordMatcher } from "./keywordMatcher";
import { getStepAtPosition } from "./stepParser";

/**
 * Provides Hover information for Gherkin steps.
 * Shows the keyword name, its arguments (with the values the step passes to
 * embedded arguments), documentation, tags and file location.
 *
 * When the user holds Ctrl, VS Code shows this hover together with the
 * keyword body preview from the definition provider.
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

    /**
     * Keyword details in the same order as RobotCode's keyword hover:
     * name, arguments, documentation, then tags and where the keyword lives.
     */
    private appendMatch(content: vscode.MarkdownString, match: KeywordMatch): void {
        // Keyword name
        content.appendMarkdown(`#### ${escapeMarkdown(match.keyword)}\n\n`);

        // Arguments: embedded ${arguments} with the values this step passes in,
        // followed by the ones declared with [Arguments]
        const argumentLines = [
            ...match.embeddedArguments.map(arg => `${inlineCode(arg.name)} = ${inlineCode(arg.value)}`),
            ...(match.arguments ?? []).map(arg => inlineCode(arg))
        ];
        if (argumentLines.length > 0) {
            content.appendMarkdown(
                "**Arguments:**\n\n" + argumentLines.map(line => `- ${line}`).join("\n") + "\n\n"
            );
        }

        // Documentation
        if (match.documentation) {
            content.appendMarkdown("---\n\n");
            content.appendText(match.documentation);
            content.appendMarkdown("\n\n");
        }

        // Tags and location
        content.appendMarkdown("---\n\n");
        if (match.tags && match.tags.length > 0) {
            content.appendMarkdown(`*Tags:* ${match.tags.map(inlineCode).join(" ")}\n\n`);
        }
        const relativePath = vscode.workspace.asRelativePath(match.file);
        const target = vscode.Uri.file(match.file).with({ fragment: `L${match.line + 1}` });
        content.appendMarkdown(
            `$(go-to-file) [${escapeMarkdown(relativePath)}:${match.line + 1}](${target.toString()})`
        );
    }
}

function inlineCode(text: string): string {
    return "`" + text.replace(/`/g, "'") + "`";
}

function escapeMarkdown(text: string): string {
    return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&");
}
