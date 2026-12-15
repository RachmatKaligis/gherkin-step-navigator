import * as vscode from "vscode";

/**
 * A Gherkin step found on a line of a feature file.
 */
export interface GherkinStep {
    /** The step text without the Given/When/Then/And/But prefix */
    text: string;
    /** Range of the step text in the document (used as the Ctrl+Click link range) */
    range: vscode.Range;
}

const STEP_REGEX = /^(\s*(?:Given|When|Then|And|But)\s+)(.*\S)\s*$/i;

/**
 * Returns the Gherkin step at the given position, or undefined when the
 * position is not on the text of a step (e.g. on the Given/When keyword,
 * in leading whitespace, or on a non-step line).
 */
export function getStepAtPosition(
    document: vscode.TextDocument,
    position: vscode.Position
): GherkinStep | undefined {
    const line = document.lineAt(position.line);
    const match = STEP_REGEX.exec(line.text);
    if (!match) {
        return undefined;
    }

    const start = match[1].length;
    const end = start + match[2].length;

    if (position.character < start || position.character > end) {
        return undefined;
    }

    return {
        text: match[2],
        range: new vscode.Range(position.line, start, position.line, end)
    };
}
