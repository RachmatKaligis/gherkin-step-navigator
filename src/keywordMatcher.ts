import * as vscode from "vscode";

/**
 * Information about a Robot Framework keyword found in a .resource file
 */
export interface KeywordInfo {
    /** The keyword name as written in the file */
    keyword: string;
    /** Absolute path to the file containing the keyword */
    file: string;
    /** 0-based line number where the keyword is defined */
    line: number;
    /** 0-based column where the keyword name starts */
    column: number;
    /** 0-based line number of the last line of the keyword body */
    endLine: number;
    /** Length of the last line of the keyword body (end character of the body range) */
    endCharacter: number;
    /** Keyword documentation from [Documentation] tag */
    documentation?: string;
    /** Arguments from [Arguments] tag */
    arguments?: string[];
    /** Tags from [Tags] tag */
    tags?: string[];
    /** Match priority (1 = exact, 2 = pattern) */
    priority?: number;
    /** Regex pattern for matching steps with variables */
    pattern?: RegExp;
}

/**
 * A value captured from a Gherkin step for an embedded `${variable}` of a keyword
 */
export interface EmbeddedArgument {
    name: string;
    value: string;
}

/**
 * A keyword that matches a given Gherkin step
 */
export interface KeywordMatch extends KeywordInfo {
    /** Match priority (1 = exact, 2 = pattern) */
    priority: number;
    /** Values the step passes to the keyword's embedded arguments */
    embeddedArguments: EmbeddedArgument[];
}

type KeywordSetting = "documentation" | "arguments" | "tags";

/**
 * Shared keyword matching logic for Gherkin step navigation.
 * Parses Robot Framework .resource files and matches Gherkin steps to keyword definitions.
 */
export class KeywordMatcher {
    private keywordCache: Map<string, KeywordInfo[]> = new Map();
    private cacheTimestamp: number = 0;
    private readonly CACHE_TIMEOUT = 30000; // 30 seconds

    /**
     * The cache refresh currently in progress, if any. The hover and definition
     * providers are called at the same time when the user holds Ctrl, so they
     * must share one refresh instead of clearing the cache under each other.
     */
    private refreshInProgress: Promise<void> | undefined;

    /**
     * Find keywords matching a Gherkin step text, best matches first.
     * Each keyword definition appears at most once.
     * @param stepText The step text (without Given/When/Then prefix)
     * @param documentUri URI of the document containing the step (for workspace resolution)
     * @param limit Maximum number of matches to return (default: all)
     */
    async findMatches(
        stepText: string,
        documentUri: vscode.Uri,
        limit?: number
    ): Promise<KeywordMatch[]> {
        await this.refreshCache(documentUri);
        const matches = this.findMatchingKeywords(stepText);
        return limit ? matches.slice(0, limit) : matches;
    }

    /**
     * Find the keywords Robot Framework would consider for a step: exact name
     * matches when there are any, otherwise the keywords with embedded
     * arguments that match. Returns more than one result only when the step
     * is genuinely ambiguous.
     */
    async findBestMatches(stepText: string, documentUri: vscode.Uri): Promise<KeywordMatch[]> {
        const matches = await this.findMatches(stepText, documentUri);
        if (matches.length === 0) {
            return matches;
        }
        const bestPriority = matches[0].priority;
        return matches.filter(m => m.priority === bestPriority);
    }

    /**
     * Refresh the keyword cache if expired
     */
    private async refreshCache(documentUri: vscode.Uri): Promise<void> {
        if (this.refreshInProgress) {
            return this.refreshInProgress;
        }

        const now = Date.now();
        if (now - this.cacheTimestamp < this.CACHE_TIMEOUT && this.keywordCache.size > 0) {
            return;
        }

        this.refreshInProgress = this.rebuildCache(documentUri).finally(() => {
            this.refreshInProgress = undefined;
        });
        return this.refreshInProgress;
    }

    /**
     * Scan the workspace and rebuild the keyword cache. The new cache is built
     * on the side and swapped in at the end, so lookups never see a half-filled cache.
     */
    private async rebuildCache(documentUri: vscode.Uri): Promise<void> {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(documentUri);
        if (!workspaceFolder) {
            return;
        }

        // Find .resource files - prioritize steps/ directories
        const stepsPattern = new vscode.RelativePattern(workspaceFolder, "**/steps/**/*.resource");
        const generalPattern = new vscode.RelativePattern(workspaceFolder, "**/*.resource");

        const [stepsFiles, allFiles] = await Promise.all([
            vscode.workspace.findFiles(stepsPattern),
            vscode.workspace.findFiles(generalPattern)
        ]);

        // Combine and deduplicate
        const fileSet = new Set<string>();
        const uniqueFiles: vscode.Uri[] = [];

        for (const file of [...stepsFiles, ...allFiles]) {
            if (!fileSet.has(file.fsPath)) {
                fileSet.add(file.fsPath);
                uniqueFiles.push(file);
            }
        }

        // Parse all resource files
        const newCache = new Map<string, KeywordInfo[]>();
        const parsed = await Promise.all(uniqueFiles.map(uri => this.parseResourceFile(uri)));
        for (const keywords of parsed) {
            for (const keyword of keywords) {
                this.addKeywordToCache(newCache, keyword);
            }
        }

        this.keywordCache = newCache;
        this.cacheTimestamp = Date.now();
    }

    /**
     * Parse a Robot Framework .resource file and extract keywords
     */
    private async parseResourceFile(fileUri: vscode.Uri): Promise<KeywordInfo[]> {
        try {
            const document = await vscode.workspace.openTextDocument(fileUri);
            return this.parseResourceText(document.getText(), fileUri.fsPath);
        } catch (error) {
            console.error(`[KeywordMatcher] Error parsing ${fileUri.fsPath}:`, error);
            return [];
        }
    }

    /**
     * Extract keyword definitions from the text of a .resource file
     */
    private parseResourceText(content: string, filePath: string): KeywordInfo[] {
        const keywords: KeywordInfo[] = [];
        const lines = content.split(/\r?\n/);

        let inKeywordsSection = false;
        let currentKeyword: KeywordInfo | null = null;
        let lastContentLine = 0;
        /** The setting that a following `...` line continues, if any */
        let continuation: KeywordSetting | undefined;

        const finishKeyword = () => {
            if (currentKeyword) {
                currentKeyword.endLine = lastContentLine;
                currentKeyword.endCharacter = lines[lastContentLine].length;
                keywords.push(currentKeyword);
                currentKeyword = null;
            }
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmedLine = line.trim();

            // Check for *** Keywords *** section
            if (trimmedLine.match(/^\*\*\*\s*Keywords\s*\*\*\*$/i)) {
                finishKeyword();
                inKeywordsSection = true;
                continue;
            }

            // Check for other sections
            if (trimmedLine.match(/^\*\*\*.*\*\*\*$/)) {
                finishKeyword();
                inKeywordsSection = false;
                continue;
            }

            if (!inKeywordsSection || !trimmedLine) {
                continue;
            }

            // Keyword definition: not indented, not a setting, not a comment
            if (!line.startsWith('    ') && !line.startsWith('\t')) {
                // Skip settings and comments
                if (trimmedLine.startsWith('[') || trimmedLine.startsWith('#')) {
                    continue;
                }

                finishKeyword();
                continuation = undefined;

                // Start new keyword
                currentKeyword = {
                    keyword: trimmedLine,
                    file: filePath,
                    line: i,
                    column: line.indexOf(trimmedLine),
                    endLine: i,
                    endCharacter: line.length,
                    arguments: [],
                    tags: [],
                    documentation: "",
                    pattern: this.createKeywordPattern(trimmedLine)
                };
                lastContentLine = i;
            } else if (currentKeyword) {
                lastContentLine = i;
                this.parseKeywordSetting(currentKeyword, trimmedLine, continuation);
                continuation = this.continuedSetting(trimmedLine, continuation);
            }
        }

        // Don't forget the last keyword
        finishKeyword();

        return keywords;
    }

    /**
     * Read a [Documentation], [Arguments] or [Tags] row of a keyword body,
     * or a `...` row that continues one of them.
     */
    private parseKeywordSetting(
        keyword: KeywordInfo,
        trimmedLine: string,
        continuation: KeywordSetting | undefined
    ): void {
        let setting: KeywordSetting | undefined;
        let value: string;

        const settingMatch = /^\[(Documentation|Arguments|Tags)\](.*)$/i.exec(trimmedLine);
        if (settingMatch) {
            setting = settingMatch[1].toLowerCase() as KeywordSetting;
            value = settingMatch[2];
        } else if (continuation && /^\.\.\.(\s|$)/.test(trimmedLine)) {
            setting = continuation;
            value = trimmedLine.slice(3);
        } else {
            return;
        }

        // Robot Framework separates cells with two or more spaces or a tab
        const cells = value.split(/\s{2,}|\t/).map(c => c.trim()).filter(c => c !== "");

        if (setting === "documentation") {
            // Rows of documentation are joined with newlines, cells with a space
            const text = cells.join(" ");
            keyword.documentation = settingMatch || !keyword.documentation
                ? text
                : `${keyword.documentation}\n${text}`;
        } else if (setting === "arguments") {
            keyword.arguments = settingMatch ? cells : [...(keyword.arguments ?? []), ...cells];
        } else {
            keyword.tags = settingMatch ? cells : [...(keyword.tags ?? []), ...cells];
        }
    }

    /**
     * Which setting a following `...` row would continue
     */
    private continuedSetting(
        trimmedLine: string,
        previous: KeywordSetting | undefined
    ): KeywordSetting | undefined {
        const settingMatch = /^\[(Documentation|Arguments|Tags)\]/i.exec(trimmedLine);
        if (settingMatch) {
            return settingMatch[1].toLowerCase() as KeywordSetting;
        }
        if (previous && /^\.\.\.(\s|$)/.test(trimmedLine)) {
            return previous;
        }
        return undefined;
    }

    /**
     * Add a keyword to a cache, avoiding duplicates
     */
    private addKeywordToCache(cache: Map<string, KeywordInfo[]>, keywordInfo: KeywordInfo): void {
        const normalizedKey = this.normalizeForMatching(keywordInfo.keyword);

        if (!cache.has(normalizedKey)) {
            cache.set(normalizedKey, []);
        }

        const existing = cache.get(normalizedKey)!;
        const isDuplicate = existing.some(k =>
            k.keyword === keywordInfo.keyword &&
            k.file === keywordInfo.file &&
            k.line === keywordInfo.line
        );

        if (!isDuplicate) {
            existing.push(keywordInfo);
        }
    }

    /**
     * Create a regex pattern for matching steps with variables
     */
    private createKeywordPattern(keyword: string): RegExp {
        let pattern = keyword;
        let captureGroupIndex = 0;

        // Handle quoted variables first
        pattern = pattern.replace(/["']?(\$\{[^}]+\})["']?/g, () => {
            captureGroupIndex++;
            return `__CAPTURE_${captureGroupIndex}__`;
        });

        // Escape regex special characters
        pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

        // Replace placeholders with capture groups
        for (let i = 1; i <= captureGroupIndex; i++) {
            pattern = pattern.replace(
                `__CAPTURE_${i}__`,
                `(?:["'])?([^"']*)(?:["'])?`
            );
        }

        // Normalize whitespace
        pattern = pattern.replace(/\s+/g, '\\s+');

        return new RegExp(`^${pattern}$`, 'i');
    }

    /**
     * Find keywords matching a step text
     */
    private findMatchingKeywords(stepText: string): KeywordMatch[] {
        const matches: KeywordMatch[] = [];
        const seen = new Set<string>();

        const addMatch = (keywordInfo: KeywordInfo, priority: number, embeddedArguments: EmbeddedArgument[]) => {
            // The same definition can be reached as an exact and a pattern match;
            // list each keyword definition only once.
            const key = `${keywordInfo.file}:${keywordInfo.line}`;
            if (seen.has(key)) {
                return;
            }
            seen.add(key);
            matches.push({ ...keywordInfo, priority, embeddedArguments });
        };

        // Clean step text
        const cleanStepText = stepText
            .replace(/^["']|["']$/g, '')
            .replace(/["']/g, '')
            .trim();

        const normalizedStep = this.normalizeForMatching(cleanStepText);

        // Try direct lookup first (exact match)
        const directMatches = this.keywordCache.get(normalizedStep);
        if (directMatches) {
            directMatches.forEach(m => addMatch(m, 1, []));
        }

        // Then try pattern matching for keywords with variables
        for (const [normalizedKeyword, keywordInfos] of this.keywordCache) {
            if (normalizedKeyword === normalizedStep) {
                continue; // Already added as exact match
            }

            for (const keywordInfo of keywordInfos) {
                const result = keywordInfo.pattern?.exec(cleanStepText);
                if (result) {
                    addMatch(keywordInfo, 2, this.getEmbeddedArguments(keywordInfo.keyword, result));
                }
            }
        }

        // Sort by priority
        return matches.sort((a, b) => a.priority - b.priority);
    }

    /**
     * Pair the `${variables}` of a keyword name with the values captured from a step
     */
    private getEmbeddedArguments(keyword: string, result: RegExpExecArray): EmbeddedArgument[] {
        const names = keyword.match(/\$\{[^}]+\}/g) ?? [];
        return names.map((name, index) => ({ name, value: result[index + 1] ?? "" }));
    }

    /**
     * Normalize text for matching comparison
     */
    private normalizeForMatching(text: string): string {
        return text
            .toLowerCase()
            .replace(/^(given|when|then|and|but)\s+/i, '')
            .replace(/\$\{[^}]+\}/g, 'VAR')
            .replace(/[^\w\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /**
     * Clear the cache (useful for testing or manual refresh)
     */
    clearCache(): void {
        this.keywordCache.clear();
        this.cacheTimestamp = 0;
    }
}
