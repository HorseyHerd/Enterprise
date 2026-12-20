// How to run a program in each language with locally installed tools.
// Shared by the companion server (Node) and the installed desktop app. No DOM use here.

export const LANGS = {
  python: { name: 'Python', ext: 'py', tool: 'python3', cmd: (f, os) => `${os === 'win32' ? 'python' : 'python3'} -u "${f}"` },
  javascript: { name: 'JavaScript (Node)', ext: 'js', tool: 'node', cmd: (f) => `node "${f}"` },
  typescript: { name: 'TypeScript', ext: 'ts', tool: 'node', cmd: (f) => `npx --yes tsx "${f}"` },
  c: { name: 'C', ext: 'c', tool: 'gcc', cmd: (f, os) => `gcc "${f}" -O2 -lm -o prog && ${os === 'win32' ? 'prog.exe' : './prog'}` },
  cpp: { name: 'C++', ext: 'cpp', tool: 'g++', cmd: (f, os) => `g++ -std=c++20 -O2 "${f}" -o prog && ${os === 'win32' ? 'prog.exe' : './prog'}` },
  rust: { name: 'Rust', ext: 'rs', tool: 'rustc', cmd: (f, os) => `rustc -O "${f}" -o prog && ${os === 'win32' ? 'prog.exe' : './prog'}` },
  go: { name: 'Go', ext: 'go', tool: 'go', cmd: (f) => `go run "${f}"` },
  java: { name: 'Java', ext: 'java', tool: 'java', cmd: (f) => `java "${f}"` },
  kotlin: { name: 'Kotlin', ext: 'kt', tool: 'kotlinc', cmd: (f) => `kotlinc "${f}" -include-runtime -d prog.jar && java -jar prog.jar` },
  csharp: { name: 'C#', ext: 'cs', tool: 'dotnet', cmd: () => `dotnet run`, extraFiles: (entry) => ({ 'app.csproj': `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>disable</Nullable></PropertyGroup></Project>` }) },
  ruby: { name: 'Ruby', ext: 'rb', tool: 'ruby', cmd: (f) => `ruby "${f}"` },
  php: { name: 'PHP', ext: 'php', tool: 'php', cmd: (f) => `php "${f}"` },
  lua: { name: 'Lua', ext: 'lua', tool: 'lua', cmd: (f) => `lua "${f}"` },
  bash: { name: 'Bash', ext: 'sh', tool: 'bash', cmd: (f) => `bash "${f}"` },
  powershell: { name: 'PowerShell', ext: 'ps1', tool: 'pwsh', cmd: (f) => `pwsh -NoProfile -File "${f}"` },
  perl: { name: 'Perl', ext: 'pl', tool: 'perl', cmd: (f) => `perl "${f}"` },
  r: { name: 'R', ext: 'r', tool: 'Rscript', cmd: (f) => `Rscript "${f}"` },
  swift: { name: 'Swift', ext: 'swift', tool: 'swift', cmd: (f) => `swift "${f}"` },
  dart: { name: 'Dart', ext: 'dart', tool: 'dart', cmd: (f) => `dart run "${f}"` },
  haskell: { name: 'Haskell', ext: 'hs', tool: 'runghc', cmd: (f) => `runghc "${f}"` },
  julia: { name: 'Julia', ext: 'jl', tool: 'julia', cmd: (f) => `julia "${f}"` },
  scala: { name: 'Scala', ext: 'scala', tool: 'scala', cmd: (f) => `scala "${f}"` },
  zig: { name: 'Zig', ext: 'zig', tool: 'zig', cmd: (f) => `zig run "${f}"` },
  elixir: { name: 'Elixir', ext: 'exs', tool: 'elixir', cmd: (f) => `elixir "${f}"` },
};

const EXT_TO_LANG = Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [v.ext, k]));
Object.assign(EXT_TO_LANG, { mjs: 'javascript', cjs: 'javascript', h: 'c', hpp: 'cpp', cc: 'cpp', cxx: 'cpp', tsx: 'typescript', jsx: 'javascript', bat: 'powershell', zsh: 'bash', R: 'r', ex: 'elixir' });

export function langFromPath(path) { const ext = (path.split('.').pop() || '').toLowerCase(); return EXT_TO_LANG[ext] || null; }
export function runCommand(lang, entry, os = 'linux') { const L = LANGS[lang]; if (!L) throw new Error('Unknown language: ' + lang); return L.cmd(entry, os); }
