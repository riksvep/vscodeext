// Copyright (C) 2025 The Qt Company Ltd.
// SPDX-License-Identifier: LicenseRef-Qt-Commercial OR LGPL-3.0-only

import { XMLParser } from 'fast-xml-parser';
import * as fs from 'fs';
import * as path from 'path';
import { fileFinderDebugChannel } from './file-finder';

// Define the structure for the QRC XML
interface QRCFile {
  '@_alias': string | undefined; // The alias for the file
  '#text': string | undefined; // The file path
}

interface QRCResource {
  '@_prefix': string;
  file: QRCFile | QRCFile[]; // A file or an array of files
}

interface QRCParsed {
  RCC: {
    qresource: QRCResource | QRCResource[] | undefined; // One or more qresource elements
  };
}

export class QRCParser {
  private readonly parser: XMLParser;
  private readonly _cache = new Map<string, Map<string, string>>();

  constructor() {
    this.parser = new XMLParser({
      ignoreAttributes: false,
      parseAttributeValue: true
    });
  }

  parseQRCFile(filePath: string) {
    fileFinderDebugChannel.appendLine(`[QRCParser] Parsing QRC file: ${filePath}`);
    
    if (!fs.existsSync(filePath)) {
      fileFinderDebugChannel.appendLine(`[QRCParser] ERROR: File does not exist: ${filePath}`);
      throw new Error(`Cannot find file: ${filePath}`);
    }
    
    const cachedContent = this._cache.get(filePath);
    if (cachedContent) {
      fileFinderDebugChannel.appendLine(`[QRCParser] Using cached content for: ${filePath}`);
      return cachedContent;
    }
    
    try {
      fileFinderDebugChannel.appendLine(`[QRCParser] Reading file content: ${filePath}`);
      const xmlContent = fs.readFileSync(filePath, 'utf8');
      fileFinderDebugChannel.appendLine(`[QRCParser] File read successfully, content length: ${xmlContent.length} bytes`);
      
      const fileMapping = this.parseQRC(xmlContent);
      
      if (!fileMapping) {
        fileFinderDebugChannel.appendLine(`[QRCParser] No file mapping found for: ${filePath}`);
        return undefined;
      }
      
      fileFinderDebugChannel.appendLine(`[QRCParser] File mapping found with ${fileMapping.size} entries`);
      
      // Make file paths absolute by combining with QRC file's directory
      const qrcDir = path.dirname(filePath);
      fileFinderDebugChannel.appendLine(`[QRCParser] QRC directory: ${qrcDir}`);
      
      const absoluteMapping = new Map<string, string>();
      for (const [key, relativePath] of fileMapping.entries()) {
        const absolutePath = path.join(qrcDir, relativePath);
        fileFinderDebugChannel.appendLine(`[QRCParser] Converting relative path to absolute: ${relativePath} → ${absolutePath}`);
        absoluteMapping.set(key, absolutePath);
      }
      
      fileFinderDebugChannel.appendLine(`[QRCParser] Created absolute path mapping with ${absoluteMapping.size} entries`);
      this._cache.set(filePath, absoluteMapping);
      return absoluteMapping;
    } catch (error) {
      fileFinderDebugChannel.appendLine(`[QRCParser] Error parsing file ${filePath}: ${String(error)}`);
      return undefined;
    }
  }

  parseQRC(xmlContent: string) {
    try {
      // Parse the XML content into the defined structure
      const jsonObj = this.parser.parse(xmlContent) as QRCParsed; // Type assertion to QRCParsed

      // Extract the resources (qresource)
      const resources = jsonObj.RCC.qresource;

      if (!resources) {
        return undefined;
      }

      // Ensure resources is always an array
      const resourcesArray = Array.isArray(resources) ? resources : [resources];

      // Initialize a Map to store file paths and corresponding aliases
      const resourceMap = new Map<string, string>();

      // Loop through each <qresource> and add its files to the map
      resourcesArray.forEach((resource) => {
        const prefix = resource['@_prefix'] || '';
        const files = Array.isArray(resource.file)
          ? resource.file
          : [resource.file];

        files.forEach((file) => {
          const filePath = typeof file === 'string' ? file : file['#text']; 
          const fileAlias = file['@_alias'] ?? filePath; // Use the alias as the key
          if (!filePath) {
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Skipping file due to missing path`);
            return;
          }
          
          // Only keep .qml and .js files
          if (filePath.endsWith('.qml') || filePath.endsWith('.js')) {
            const alias = prefix + fileAlias; // Combine the prefix and alias
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Adding mapping: ${alias} → ${filePath}`);
            resourceMap.set(alias, filePath); // Store alias as key, file path as value
          }
        });
      });

      return resourceMap;
    } catch (error) {
      throw new Error(`Cannot parse QRC file: ${error as string}`);
    }
  }
}
