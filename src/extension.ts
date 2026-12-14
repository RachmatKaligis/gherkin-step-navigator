import * as vscode from "vscode";
import { KeywordMatcher } from "./keywordMatcher";
import { GherkinDefinitionProvider } from "./definitionProvider";
import { COPY_COMMAND, GherkinHoverProvider } from "./hoverProvider";

/**
 * Activates the Gherkin Step Navigator extension.
 * Registers definition and hover providers for Gherkin feature files.
 */
export function activate(context: vscode.ExtensionContext): void {
    console.log("[Gherkin Step Navigator] Activating...");

    // Create shared keyword matcher
    const keywordMatcher = new KeywordMatcher();

    // Create providers
    const definitionProvider = new GherkinDefinitionProvider(keywordMatcher);
    const hoverProvider = new GherkinHoverProvider(keywordMatcher);

    // Copy buttons in the hover (keyword name, or keyword with all details)
    context.subscriptions.push(
        vscode.commands.registerCommand(COPY_COMMAND, async (text: string) => {
            await vscode.env.clipboard.writeText(text);
            vscode.window.setStatusBarMessage("$(check) Keyword copied to clipboard", 2000);
        })
    );

    // Register for 'gherkin' language (used by Gherkin extensions)
    context.subscriptions.push(
        vscode.languages.registerDefinitionProvider("gherkin", definitionProvider),
        vscode.languages.registerHoverProvider("gherkin", hoverProvider)
    );

    // Also register for .feature.md files (markdown language). Limited to that file
    // pattern so ordinary markdown lines starting with "And"/"But" are left alone.
    const featureMarkdown: vscode.DocumentSelector = { language: "markdown", pattern: "**/*.feature.md" };
    context.subscriptions.push(
        vscode.languages.registerDefinitionProvider(featureMarkdown, definitionProvider),
        vscode.languages.registerHoverProvider(featureMarkdown, hoverProvider)
    );

    console.log("[Gherkin Step Navigator] Activated successfully");
}

export function deactivate(): void {
    console.log("[Gherkin Step Navigator] Deactivated");
}
