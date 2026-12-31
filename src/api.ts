import { invoke } from '@tauri-apps/api/core';

export interface TreeNode {
  name: string;
  path: string;
  is_dir: boolean;
  children: TreeNode[];
}

export interface LinkEntry {
  from: string;
  to: string;
  label: string;
  snippet: string;
}

export interface SearchHit {
  path: string;
  name: string;
  kind: 'name' | 'content';
  snippet: string;
}

export interface SnapshotInfo {
  id: string;
  saved_at: number;
  size: number;
}

export const api = {
  listTree: (root: string) => invoke<TreeNode[]>('list_tree', { root }),
  readText: (path: string) => invoke<string>('read_text_file', { path }),
  writeText: (path: string, content: string) => invoke<void>('write_text_file', { path, content }),
  importAsset: (docPath: string, srcPath: string) => invoke<string>('import_asset', { docPath, srcPath }),
  readFileDataUrl: (path: string) => invoke<string>('read_file_data_url', { path }),
  scanLinks: (root: string) => invoke<LinkEntry[]>('scan_links', { root }),
  searchLibrary: (root: string, query: string) => invoke<SearchHit[]>('search_library', { root, query }),
  createFolder: (path: string) => invoke<void>('create_folder', { path }),
  deletePath: (path: string) => invoke<void>('delete_path', { path }),
  openLocal: (path: string, reveal: boolean) => invoke<void>('open_local', { path, reveal }),
  renamePath: (from: string, to: string) => invoke<void>('rename_path', { from, to }),
  saveSnapshot: (docPath: string, html: string) => invoke<void>('save_snapshot', { docPath, html }),
  listSnapshots: (docPath: string) => invoke<SnapshotInfo[]>('list_snapshots', { docPath }),
  readSnapshot: (docPath: string, id: string) => invoke<string>('read_snapshot', { docPath, id }),
  saveCliLibrary: (root: string) => invoke<void>('save_cli_library', { root }),
  exists: (path: string) => invoke<boolean>('path_exists', { path }),
  homeDir: () => invoke<string>('home_dir'),
  takeOpenedFiles: () => invoke<string[]>('take_opened_files'),
  isSelfTest: () => invoke<boolean>('is_selftest'),
  selfTestSetup: () => invoke<string>('selftest_setup'),
  selfTestReport: (report: string) => invoke<void>('selftest_report', { report }),
  selfTestDone: () => invoke<void>('selftest_done'),
};