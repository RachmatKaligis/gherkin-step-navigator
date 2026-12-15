import * as vscode from "vscode";
import { KeywordMatcher } from "./keywordMatcher";
import { getStepAtPosition } from "./stepParser";

/**
 * Provides Go to Definition for Gherkin steps.
 * Navigates from a Gherkin step to its Robot Framework keyword implementation.
 *
 * Returns LocationLinks rather than plain Locations so that VS Code can:
 * - underline the whole step text while Ctrl is held (originSelectionRange)
 * - highlight the keyword name after Ctrl+Click (targetSelectionRange)
 *
 * targetRange is left empty on purpose: VS Code builds its Ctrl+hover code
 * preview from it, and like RobotCode in .robot files we show the keyword
 * details from the hover provider instead of the keyword's source.
 */
export class GherkinDefinitionProvider implements vscode.DefinitionProvider {
    constructor(private keywordMatcher: KeywordMatcher) {}

    async provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): Promise<vscode.LocationLink[] | undefined> {
        const step = getStepAtPosition(document, position);
        if (!step) {
            return undefined;
        }

        // Only the keywords Robot Framework would actually use, so Ctrl+Click
        // jumps straight to the keyword instead of opening a peek list.
        const matches = await this.keywordMatcher.findBestMatches(step.text, document.uri);

        if (token.isCancellationRequested || matches.length === 0) {
            return undefined;
        }

        return matches.map(match => ({
            originSelectionRange: step.range,
            targetUri: vscode.Uri.file(match.file),
            targetRange: new vscode.Range(match.line, match.column, match.line, match.column),
            targetSelectionRange: new vscode.Range(
                match.line,
                match.column,
                match.line,
                match.column + match.keyword.length
            )
        }));
    }
}
