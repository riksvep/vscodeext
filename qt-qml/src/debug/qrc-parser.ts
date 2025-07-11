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
      parseAttributeValue: true,
      // Add textNodeName option to specify how text content is accessed
      //textNodeName: "#text"
    });
    //fileFinderDebugChannel.appendLine("[QRCParser] Initialized with updated parser configuration");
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
    fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Parsing XML content`);
    
    try {
      // Parse the XML content into the defined structure
      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Parsing XML with parser`);
      const jsonObj = this.parser.parse(xmlContent) as QRCParsed; // Type assertion to QRCParsed
      
      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Checking for RCC in parsed content: ${Boolean(jsonObj?.RCC)}`);
      
      // Extract the resources (qresource)
      const resources = jsonObj?.RCC?.qresource;
      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Found qresource: ${Boolean(resources)}`);

      if (!resources) {
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] No resources found, returning undefined`);
        return undefined;
      }

      // Ensure resources is always an array
      const resourcesArray = Array.isArray(resources) ? resources : [resources];
      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Resource array length: ${resourcesArray.length}`);

      // Initialize a Map to store file paths and corresponding aliases
      const resourceMap = new Map<string, string>();

      // Loop through each <qresource> and add its files to the map
      resourcesArray.forEach((resource, resourceIndex) => {
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Processing resource #${resourceIndex + 1}`);
        const prefix = resource['@_prefix'] || '';
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Resource prefix: "${prefix}"`);
        
        if (!resource.file) {
          fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] No files in this resource`);
          return;
        }
        
        const files = Array.isArray(resource.file)
          ? resource.file
          : [resource.file];
          
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Files count in resource: ${files.length}`);

        files.forEach((file, fileIndex) => {
          fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Processing file #${fileIndex + 1}`);
          
          // Try different ways to get the file path
          let filePath = typeof file === 'string' ? file : file['#text']; 
          
          if (filePath === undefined) {
            // Dump the file object to see what's there
            const fileKeys = typeof file === 'object' ? Object.keys(file) : [];
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] File object keys: ${JSON.stringify(fileKeys)}`);
            
            // Last resort: just stringify the whole thing
            if (fileKeys.length === 0 && typeof file !== 'string') {
              filePath = JSON.stringify(file);
              fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Using file object stringified value`);
            }
          }
        
          // Get file info, accounting for different ways XML parser might structure the data
          const fileAlias = file['@_alias'] ?? filePath; // Use the alias as the key
          fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] File alias: ${fileAlias ?? 'undefined'}, path: ${filePath ?? 'undefined'}`);

          // Modified condition: don't require an alias, only a path
          if (!filePath) {
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Skipping file due to missing path`);
            return;
          }
          
          // Only keep .qml and .js files
          if (filePath.endsWith('.qml') || filePath.endsWith('.js')) {
            const alias = prefix + fileAlias; // Combine the prefix and alias
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Adding mapping: ${alias} → ${filePath}`);
            resourceMap.set(alias, filePath); // Store alias as key, file path as value
          } else {
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Skipping file as it's not .qml or .js: ${filePath}`);
          }
        });
      });

      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Final resource map size: ${resourceMap.size}`);
      if (resourceMap.size > 0) {
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Resource map entries:`);
        let count = 0;
        for (const [key, value] of resourceMap.entries()) {
          count++;
          if (count <= 20) { // Limit to first 20 entries to avoid overwhelming logs
            fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] ${count}. ${key} → ${value}`);
          }
        }
        if (count > 20) {
          fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] (${count - 20} more entries not shown)`);
        }
      } else {
        fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] Warning: Resource map is empty!`);
      }

      return resourceMap;
    } catch (error) {
      fileFinderDebugChannel.appendLine(`[QRCParser.parseQRC] ERROR during parsing: ${String(error)}`);
      throw new Error(`Cannot parse QRC file: ${String(error)}`);
    }
  }
}
