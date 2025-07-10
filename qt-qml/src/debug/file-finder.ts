// Copyright (C) 2025 The Qt Company Ltd.
// SPDX-License-Identifier: LicenseRef-Qt-Commercial OR LGPL-3.0-only

import * as vscode from 'vscode';
import * as fs from 'fs';

import { QRCParser } from '@debug/qrc-parser';

// Create a debug output channel
const debugChannel = vscode.window.createOutputChannel('Qt-Qml-FileFinder-Debug');

// Ensure the debug channel is exported so it can be shown from extension.ts
export { debugChannel as fileFinderDebugChannel };

export class FileFinder {
  private readonly _qrcParser: QRCParser;
  private readonly _cache: Map<string, string>;
  private allFiles: vscode.Uri[] = [];
  private _buildDirs: string[] = [];
  constructor() {
    debugChannel.appendLine("FileFinder constructor called");
    this._qrcParser = new QRCParser();
    this._cache = new Map();
    this.allFiles = [];
    
    try {
      // Show initialization in a notification to ensure visibility
      void vscode.window.showInformationMessage("FileFinder initialized");
      
      
      debugChannel.appendLine("FileFinder initialization complete");
    } catch (error) {
      debugChannel.appendLine(`FileFinder initialization error: ${String(error)}`);
      void vscode.window.showErrorMessage(`FileFinder error: ${String(error)}`);
    }
  }

  set buildDirs(dirs: string[]) {
    this._buildDirs = dirs;
  }
  get buildDirs() {
    return this._buildDirs;
  }

  async findFile(fileUrl: string) {
    debugChannel.appendLine(`[findFile] Called with fileUrl: ${fileUrl}`);
    debugChannel.appendLine(`[findFile] Current build directories: ${JSON.stringify(this._buildDirs)}`);
    
    if (fileUrl.startsWith('qrc') || fileUrl.startsWith(':')) {
      debugChannel.appendLine(`[findFile] File URL appears to be a QRC resource, calling findInQrcFiles`);
      const result = await this.findInQrcFiles(fileUrl, this._buildDirs);
      debugChannel.appendLine(`[findFile] findInQrcFiles returned: ${result ?? 'undefined'}`);
      return result;
    }
    debugChannel.appendLine(`[findFile] File URL appears to be a standard path, calling checkProjectFiles`);
    const result = await this.checkProjectFiles(fileUrl);
    debugChannel.appendLine(`[findFile] checkProjectFiles returned: ${result ?? 'undefined'}`);
    return result;
  }
  async findInQrcFiles(fileUrl: string, additionalFolders: string[] = []) {
    debugChannel.appendLine(`[findInQrcFiles] Called with fileUrl: ${fileUrl}, additionalFolders: ${JSON.stringify(additionalFolders)}`);
    
    const fileUrlParts = fileUrl.split(':');
    debugChannel.appendLine(`[findInQrcFiles] fileUrl split into parts: ${JSON.stringify(fileUrlParts)}`);
    
    const fileUrlPath = fileUrlParts[1];
    debugChannel.appendLine(`[findInQrcFiles] fileUrlPath extracted: ${fileUrlPath ?? 'undefined'}`);
    
    if (fileUrlParts.length !== 2 || !fileUrlPath) {
      debugChannel.appendLine(`[findInQrcFiles] ERROR: Invalid file URL format`);
      throw new Error('Invalid file URL');
    }
    
    const filePath = this._cache.get(fileUrlPath);
    if (filePath) {
      debugChannel.appendLine(`[findInQrcFiles] Found in cache: ${fileUrlPath} → ${filePath}`);
      return filePath;
    }
    debugChannel.appendLine(`[findInQrcFiles] Not found in cache, will search QRC files`);
    
    const allQrcFiles = await vscode.workspace.findFiles('**/*.qrc');
    debugChannel.appendLine(`[findInQrcFiles] Found ${allQrcFiles.length} QRC files in workspace`);
    allQrcFiles.forEach((file, i) => {
      debugChannel.appendLine(`[findInQrcFiles] Workspace QRC file ${i+1}: ${file.fsPath}`);
    });
    
    for (const folder of additionalFolders) {
      debugChannel.appendLine(`[findInQrcFiles] Searching for QRC files in additional folder: ${folder}`);
      try {
        const pattern = new vscode.RelativePattern(folder, '**/*.qrc');
        const additionalQrcFiles = await vscode.workspace.findFiles(pattern);
        debugChannel.appendLine(`[findInQrcFiles] Found ${additionalQrcFiles.length} additional QRC files in ${folder}`);
        additionalQrcFiles.forEach((file, i) => {
          debugChannel.appendLine(`[findInQrcFiles] Additional QRC file ${i+1} from ${folder}: ${file.fsPath}`);
        });
        allQrcFiles.push(...additionalQrcFiles);
      } catch (error) {
        debugChannel.appendLine(`[findInQrcFiles] ERROR searching folder ${folder}: ${String(error)}`);
      }
    }
    
    debugChannel.appendLine(`[findInQrcFiles] Total QRC files to parse: ${allQrcFiles.length}`);
    
    // parse all qrc files asynchronously
    debugChannel.appendLine(`[findInQrcFiles] Starting to parse QRC files`);
    const parsePromises = allQrcFiles.map((file) => {
      debugChannel.appendLine(`[findInQrcFiles] Parsing QRC file: ${file.fsPath}`);
      return this._qrcParser.parseQRCFile(file.fsPath);
    });
    
    const parsedQrcFiles = await Promise.all(parsePromises);
    debugChannel.appendLine(`[findInQrcFiles] All QRC files parsed, clearing cache`);
    this._cache.clear();
    
    let entriesAdded = 0;
    for (const parsedQrcFile of parsedQrcFiles) {
      if (parsedQrcFile) {
        for (const [alias, path] of parsedQrcFile) {
          this._cache.set(alias, path);
          entriesAdded++;
          debugChannel.appendLine(`[findInQrcFiles] Added to cache: ${alias} → ${path}`);
        }
      }
    }
    
    debugChannel.appendLine(`[findInQrcFiles] Total entries added to cache: ${entriesAdded}`);
    
    const result = this._cache.get(fileUrlPath);
    debugChannel.appendLine(`[findInQrcFiles] Final lookup result for ${fileUrlPath}: ${result ?? 'undefined'}`);
    return result;
  }
  async checkProjectFiles(originalPath: string) {
    debugChannel.appendLine(`[checkProjectFiles] Called with originalPath: ${originalPath}`);
    
    // Filter .qml and .js files
    // Rewrite again becuase new files may be added or removed
    this.allFiles = await vscode.workspace.findFiles('**/*.{qml,js}');
    debugChannel.appendLine(`[checkProjectFiles] Found ${this.allFiles.length} QML and JS files in workspace`);
    
    const matches: string[] = [];
    const lastSegment = originalPath.split('/').pop();
    debugChannel.appendLine(`[checkProjectFiles] Last segment of path: ${lastSegment ?? 'undefined'}`);
    
    if (!lastSegment) {
      debugChannel.appendLine(`[checkProjectFiles] ERROR: Invalid path, no last segment`);
      throw new Error('Invalid path');
    }
    
    const files = this.filesWithSameFileName(lastSegment);
    debugChannel.appendLine(`[checkProjectFiles] Found ${files.length} files with name: ${lastSegment}`);
    files.forEach((file, i) => {
      debugChannel.appendLine(`[checkProjectFiles] Matching file ${i+1}: ${file.fsPath}`);
    });
    
    matches.push(...files.map((file) => file.fsPath));
    
    const matchedFilePaths = FileFinder.bestMatches(matches, originalPath);
    debugChannel.appendLine(`[checkProjectFiles] Best matches count: ${matchedFilePaths.length}`);
    matchedFilePaths.forEach((path, i) => {
      debugChannel.appendLine(`[checkProjectFiles] Best match ${i+1}: ${path}`);
    });
    
    if (matchedFilePaths.length === 0) {
      debugChannel.appendLine(`[checkProjectFiles] No matches found, returning undefined`);
      return undefined;
    }
    
    const hits: string[] = [];
    for (const matchedFilePath of matchedFilePaths) {
      debugChannel.appendLine(`[checkProjectFiles] Checking path: ${matchedFilePath}`);
      if (FileFinder.checkPath(matchedFilePath)) {
        debugChannel.appendLine(`[checkProjectFiles] Path check passed: ${matchedFilePath}`);
        hits.push(matchedFilePath);
      } else {
        debugChannel.appendLine(`[checkProjectFiles] Path check failed: ${matchedFilePath}`);
      }
    }
    
    debugChannel.appendLine(`[checkProjectFiles] Total valid hits: ${hits.length}`);
    debugChannel.appendLine(`[checkProjectFiles] Returning result: ${hits[0] ?? 'undefined'}`);
    
    // return the first hit
    return hits[0];
  }
  filesWithSameFileName(fileName: string) {
    return this.allFiles.filter((file) => file.fsPath.endsWith(fileName));
  }

  static commonPostFixLength(
    candidatePath: string,
    filePathToFind: string
  ): number {
    let rank = 0;
    let a = candidatePath.length;
    let b = filePathToFind.length;

    while (
      --a >= 0 &&
      --b >= 0 &&
      candidatePath.charAt(a) === filePathToFind.charAt(b)
    ) {
      rank++;
    }

    return rank;
  }
  static checkPath(candidate: string) {
    // check if the file exists
    if (fs.existsSync(candidate)) {
      return true;
    }
    return false;
  }

  static bestMatches(filePaths: string[], filePathToFind: string): string[] {
    if (filePaths.length === 0) {
      return [];
    }

    if (filePaths.length === 1) {
      console.debug(
        `FileInProjectFinder: found ${filePaths[0]} in project files`
      );
      return filePaths;
    }

    let bestRank = -1;
    let bestFilePaths: string[] = [];

    for (const fp of filePaths) {
      const currentRank = FileFinder.commonPostFixLength(fp, filePathToFind);
      if (currentRank < bestRank) {
        continue;
      }
      if (currentRank > bestRank) {
        bestRank = currentRank;
        bestFilePaths = [];
      }
      bestFilePaths.push(fp);
    }

    if (bestFilePaths.length === 0) {
      throw new Error('No best file paths found');
    }

    return bestFilePaths;
  }
}
