import type { DiffFile } from '../api/types'

function languageFor(path: string): string | undefined {
  const extension = path.split('.').pop()?.toLowerCase()
  return {
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    rb: 'ruby',
    rs: 'rust',
    go: 'go',
    java: 'java',
    json: 'json',
    css: 'css',
    html: 'html',
    md: 'markdown',
    yml: 'yaml',
    yaml: 'yaml',
  }[extension ?? '']
}

export function synthesizeUnifiedDiff(file: DiffFile): string {
  const oldHeader = file.new_file ? '/dev/null' : `a/${file.old_path}`
  const newHeader = file.deleted_file ? '/dev/null' : `b/${file.new_path}`
  return [
    `diff --git a/${file.old_path} b/${file.new_path}`,
    `--- ${oldHeader}`,
    `+++ ${newHeader}`,
    file.diff,
  ].join('\n')
}

/** Both sides of a file, when the reader asked for the whole of it. */
export interface FileContents {
  old: string
  new: string
}

export function toDiffData(file: DiffFile, contents?: FileContents) {
  const language = languageFor(file.new_path || file.old_path)
  return {
    oldFile: {
      fileName: file.old_path,
      fileLang: language,
      content: contents?.old ?? '',
    },
    newFile: {
      fileName: file.new_path,
      fileLang: language,
      content: contents?.new ?? '',
    },
    hunks: [synthesizeUnifiedDiff(file)],
  }
}
