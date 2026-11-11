import { WorkspaceFiles } from './workspace-files.mjs';
// Shared Markdown data only; the inherited access/path/size checks still apply.
export class MemoryFiles extends WorkspaceFiles {
  directoryParts() { return ['memory']; }
  name(name) {
    super.name(name);
    if (!name.endsWith('.md')) throw new Error('MEMORY_MARKDOWN_REQUIRED');
    return name;
  }
}
