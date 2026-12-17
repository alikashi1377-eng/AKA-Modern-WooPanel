import { useMemo, useState } from 'react';
import { Check, Copy, FileCode2, Folder, FolderOpen, Search } from 'lucide-react';
import type { PluginFileRecord } from '../types/plugin';

interface CodeExplorerProps {
  files: PluginFileRecord[];
  totalLines: number;
  totalBytes: number;
}

const DIR_LABELS: Record<string, string> = {
  '.': 'ریشه پلاگین (aka-woopanel/)',
  includes: 'includes/ (هسته و اتولودر PSR-4)',
  'includes/Admin': 'includes/Admin/ (پیشخوان و ایزوله‌سازی)',
  'includes/Database': 'includes/Database/ (دیتابیس و لاگ ممیزی)',
  'includes/Services': 'includes/Services/ (سرویس‌های HPOS، کش و شمسی)',
  'includes/Api': 'includes/Api/ (کنترلرهای aka-panel/v1)',
  'assets/css': 'assets/css/ (استایل ایزوله و چاپ فاکتور)',
  'assets/js': 'assets/js/ (نقطه ورود و روتر SPA)',
  'assets/js/core': 'assets/js/core/ (کلاینت API، استور، تقویم شمسی)',
  'assets/js/components': 'assets/js/components/ (Toast، مودال، گالری، بارکد)',
  'assets/js/views': 'assets/js/views/ (داشبورد، محصولات، سفارش‌ها، تنظیمات)',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function buildAsciiTree(files: PluginFileRecord[]): string {
  const lines: string[] = ['aka-woopanel/'];
  const grouped = new Map<string, PluginFileRecord[]>();
  for (const f of files) {
    const arr = grouped.get(f.dir) ?? [];
    arr.push(f);
    grouped.set(f.dir, arr);
  }

  const dirs = Array.from(grouped.keys()).sort((a, b) => {
    if (a === '.') return -1;
    if (b === '.') return 1;
    return a.localeCompare(b);
  });

  for (const dir of dirs) {
    const dirFiles = grouped.get(dir) ?? [];
    if (dir === '.') {
      for (const f of dirFiles) {
        lines.push(`├── ${f.name}`);
      }
    } else {
      lines.push(`├── ${dir}/`);
      dirFiles.forEach((f, idx) => {
        const branch = idx === dirFiles.length - 1 ? '└──' : '├──';
        lines.push(`│   ${branch} ${f.name}`);
      });
    }
  }
  return lines.join('\n');
}

export function CodeExplorer({ files, totalLines, totalBytes }: CodeExplorerProps) {
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path ?? 'aka-woopanel.php');
  const [search, setSearch] = useState('');
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedTree, setCopiedTree] = useState(false);
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.path.toLowerCase().includes(q) || f.content.toLowerCase().includes(q)
    );
  }, [files, search]);

  const groupedFiles = useMemo(() => {
    const map = new Map<string, PluginFileRecord[]>();
    for (const f of filteredFiles) {
      const list = map.get(f.dir) ?? [];
      list.push(f);
      map.set(f.dir, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === '.') return -1;
      if (b === '.') return 1;
      return a.localeCompare(b);
    });
  }, [filteredFiles]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0],
    [files, selectedPath]
  );

  const codeLines = useMemo(() => (activeFile ? activeFile.content.split('\n') : []), [activeFile]);

  const handleCopyFile = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 1800);
  };

  const handleCopyTree = async () => {
    await navigator.clipboard.writeText(buildAsciiTree(files));
    setCopiedTree(true);
    setTimeout(() => setCopiedTree(false), 1800);
  };

  const toggleDir = (dir: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [dir]: !prev[dir] }));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-5 items-start">
      {/* File Tree Sidebar */}
      <aside className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">ساختار فایل‌های پلاگین</h2>
            <button
              type="button"
              onClick={handleCopyTree}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedTree ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedTree ? 'کپی شد' : 'کپی درخت'}</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در نام فایل یا کد PHP..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 focus:bg-white transition-colors"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{files.length} فایل کامل</span>
            <span aria-hidden="true">·</span>
            <span>{totalLines.toLocaleString('fa-IR')} خط کد</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr">{formatBytes(totalBytes)}</span>
          </div>
        </div>

        <div className="max-h-[680px] overflow-y-auto panel-scroll p-2 space-y-1">
          {groupedFiles.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              فایلی با عبارت جستجو‌شده پیدا نشد.
            </div>
          ) : (
            groupedFiles.map(([dir, dirFiles]) => {
              const isCollapsed = Boolean(collapsedDirs[dir]);
              return (
                <div key={dir} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => toggleDir(dir)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 truncate">
                      {isCollapsed ? (
                        <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      )}
                      <span className="truncate">{DIR_LABELS[dir] ?? dir}</span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                      {dirFiles.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="pr-3 space-y-0.5">
                      {dirFiles.map((file) => {
                        const isActive = activeFile?.path === file.path;
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => setSelectedPath(file.path)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-teal-50 text-teal-900 font-semibold'
                                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <FileCode2
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isActive ? 'text-teal-700' : 'text-slate-400'
                                }`}
                              />
                              <span dir="ltr" className="font-mono text-[12px] truncate">
                                {file.name}
                              </span>
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                              {file.lines}L
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Dark LTR Source Code Viewer */}
      <section className="bg-[#0F172A] border border-slate-800 rounded-xl overflow-hidden min-w-0">
        {activeFile ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-slate-900/90 border-b border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <span dir="ltr" className="font-mono text-sm font-medium text-slate-100 truncate">
                  aka-woopanel/{activeFile.path}
                </span>
                <span className="text-slate-600" aria-hidden="true">
                  /
                </span>
                <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  {activeFile.lines} lines · {formatBytes(activeFile.bytes)} · {activeFile.ext.toUpperCase()}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyFile}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedFile ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFile ? 'کد فایل کپی شد' : 'کپی کامل کد فایل'}</span>
              </button>
            </div>

            <div
              dir="ltr"
              className="max-h-[710px] overflow-auto code-scroll p-4 text-[13px] leading-6 font-mono text-slate-200"
            >
              <table className="w-full border-collapse">
                <tbody>
                  {codeLines.map((line, index) => (
                    <tr key={index} className="hover:bg-slate-800/50">
                      <td className="select-none text-right pr-4 pl-2 text-slate-500 w-12 align-top tabular-nums">
                        {index + 1}
                      </td>
                      <td className="whitespace-pre text-slate-100 pr-4">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
