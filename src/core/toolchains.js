// Compilers and build tools that Enterprise Code can build apps with: how to find each one and its version,
// and how to install it on each system. Shared by the local service (Node) and the app. No DOM here.

/**
 * install: per system, a command to install it (copy or run in the Terminal) and an official page.
 * managed: Enterprise can install it by itself into its own folder (no admin rights needed).
 */
export const TOOLCHAINS = [
  { id: 'gcc', name: 'GCC', group: 'C and C++', langs: ['c', 'cpp'], find: ['gcc', 'g++'], version: ['gcc', '--version'],
    about: 'The GNU C and C++ compiler.',
    install: { win: { cmd: 'winget install -e --id MSYS2.MSYS2', note: 'Then, in the MSYS2 UCRT64 window: pacman -S mingw-w64-ucrt-x86_64-gcc, and add C:\\msys64\\ucrt64\\bin to PATH.' }, mac: { cmd: 'xcode-select --install', note: 'Installs Apple’s compilers (gcc runs Clang on a Mac).' }, linux: { cmd: 'sudo apt install build-essential', alt: 'sudo dnf install gcc gcc-c++ make' }, url: 'https://www.msys2.org/' } },
  { id: 'clang', name: 'Clang', group: 'C and C++', langs: ['c', 'cpp'], find: ['clang', 'clang++'], version: ['clang', '--version'],
    about: 'The LLVM C and C++ compiler.',
    install: { win: { cmd: 'winget install -e --id LLVM.LLVM' }, mac: { cmd: 'xcode-select --install' }, linux: { cmd: 'sudo apt install clang', alt: 'sudo dnf install clang' }, url: 'https://github.com/llvm/llvm-project/releases' } },
  { id: 'msvc', name: 'Visual Studio C++ (MSVC)', group: 'C and C++', langs: ['c', 'cpp'], only: 'win32',
    about: 'Microsoft’s C and C++ compiler, from Visual Studio or its free Build Tools.',
    install: { win: { cmd: 'winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive --wait"' }, url: 'https://visualstudio.microsoft.com/downloads/' } },
  { id: 'zig', name: 'Zig', group: 'C and C++', langs: ['c', 'cpp', 'zig'], find: ['zig'], version: ['zig', 'version'], managed: true,
    about: 'A small compiler for Zig, C and C++ that can also build for Windows, macOS and Linux from any of them.',
    install: { win: { cmd: 'winget install -e --id zig.zig' }, mac: { cmd: 'brew install zig' }, linux: { cmd: 'sudo snap install zig --classic --beta' }, url: 'https://ziglang.org/download/' } },
  { id: 'rust', name: 'Rust (rustc and Cargo)', group: 'Rust', langs: ['rust'], find: ['cargo', 'rustc'], version: ['rustc', '--version'], managed: true,
    about: 'The Rust compiler and its build tool, Cargo.',
    install: { win: { cmd: 'winget install -e --id Rustlang.Rustup' }, mac: { cmd: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" }, linux: { cmd: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" }, url: 'https://rustup.rs/' } },
  { id: 'go', name: 'Go', group: 'Go', langs: ['go'], find: ['go'], version: ['go', 'version'], managed: true,
    about: 'The Go compiler. It can build for every system from any system.',
    install: { win: { cmd: 'winget install -e --id GoLang.Go' }, mac: { cmd: 'brew install go' }, linux: { cmd: 'sudo apt install golang-go', alt: 'sudo dnf install golang' }, url: 'https://go.dev/dl/' } },
  { id: 'dotnet', name: '.NET SDK', group: 'C#', langs: ['csharp'], find: ['dotnet'], version: ['dotnet', '--version'],
    about: 'Builds C# apps, and can package them to run without .NET installed.',
    install: { win: { cmd: 'winget install -e --id Microsoft.DotNet.SDK.8' }, mac: { cmd: 'brew install --cask dotnet-sdk' }, linux: { cmd: 'sudo apt install dotnet-sdk-8.0', alt: 'sudo dnf install dotnet-sdk-8.0' }, url: 'https://dotnet.microsoft.com/download' } },
  { id: 'jdk', name: 'Java (JDK)', group: 'Java and Kotlin', langs: ['java', 'kotlin'], find: ['javac', 'jar', 'java'], version: ['javac', '-version'], managed: true,
    about: 'Compiles Java and packs it into a runnable .jar file.',
    install: { win: { cmd: 'winget install -e --id Microsoft.OpenJDK.21' }, mac: { cmd: 'brew install --cask temurin' }, linux: { cmd: 'sudo apt install default-jdk', alt: 'sudo dnf install java-21-openjdk-devel' }, url: 'https://adoptium.net/' } },
  { id: 'kotlin', name: 'Kotlin compiler', group: 'Java and Kotlin', langs: ['kotlin'], find: ['kotlinc'], version: ['kotlinc', '-version'], slow: true,
    about: 'Compiles Kotlin into a runnable .jar file (needs Java too).',
    install: { mac: { cmd: 'brew install kotlin' }, linux: { cmd: 'sudo snap install kotlin --classic' }, url: 'https://kotlinlang.org/docs/command-line.html' } },
  { id: 'maven', name: 'Maven', group: 'Java and Kotlin', langs: ['java', 'kotlin'], find: ['mvn'], version: ['mvn', '-v'], slow: true,
    about: 'Builds Java projects that have a pom.xml.',
    install: { mac: { cmd: 'brew install maven' }, linux: { cmd: 'sudo apt install maven', alt: 'sudo dnf install maven' }, url: 'https://maven.apache.org/download.cgi' } },
  { id: 'gradle', name: 'Gradle', group: 'Java and Kotlin', langs: ['java', 'kotlin'], find: ['gradle'],
    about: 'Builds projects with a build.gradle file. Projects that include gradlew don’t need it installed.',
    install: { mac: { cmd: 'brew install gradle' }, linux: { cmd: 'sudo apt install gradle' }, url: 'https://gradle.org/install/' } },
  { id: 'swift', name: 'Swift', group: 'Swift', langs: ['swift'], find: ['swiftc'], version: ['swiftc', '--version'],
    about: 'The Swift compiler.',
    install: { mac: { cmd: 'xcode-select --install' }, url: 'https://www.swift.org/install/' } },
  { id: 'pyinstaller', name: 'PyInstaller', group: 'Python', langs: ['python'], managed: true,
    about: 'Packs a Python program and Python itself into one app file.',
    install: { win: { cmd: 'python -m pip install pyinstaller' }, mac: { cmd: 'python3 -m pip install pyinstaller' }, linux: { cmd: 'python3 -m pip install --user pyinstaller' }, url: 'https://pyinstaller.org/' } },
  { id: 'python', name: 'Python', group: 'Python', langs: ['python'], find: ['python3', 'python'], version: ['python3', '--version'],
    about: 'Needed to run and package Python programs.',
    install: { win: { cmd: 'winget install -e --id Python.Python.3.12' }, mac: { cmd: 'brew install python' }, linux: { cmd: 'sudo apt install python3 python3-venv', alt: 'sudo dnf install python3' }, url: 'https://www.python.org/downloads/' } },
  { id: 'cmake', name: 'CMake', group: 'Build tools', langs: ['c', 'cpp'], find: ['cmake'], version: ['cmake', '--version'], managed: true,
    about: 'Builds C and C++ projects that have a CMakeLists.txt.',
    install: { win: { cmd: 'winget install -e --id Kitware.CMake' }, mac: { cmd: 'brew install cmake' }, linux: { cmd: 'sudo apt install cmake', alt: 'sudo dnf install cmake' }, url: 'https://cmake.org/download/' } },
  { id: 'ninja', name: 'Ninja', group: 'Build tools', langs: ['c', 'cpp'], find: ['ninja'], version: ['ninja', '--version'], managed: true,
    about: 'A fast build runner that CMake can use.',
    install: { win: { cmd: 'winget install -e --id Ninja-build.Ninja' }, mac: { cmd: 'brew install ninja' }, linux: { cmd: 'sudo apt install ninja-build', alt: 'sudo dnf install ninja-build' }, url: 'https://ninja-build.org/' } },
  { id: 'make', name: 'Make', group: 'Build tools', langs: ['c', 'cpp'], find: ['make', 'mingw32-make'], version: ['make', '--version'],
    about: 'Builds projects that have a Makefile.',
    install: { win: { cmd: 'winget install -e --id MSYS2.MSYS2', note: 'MSYS2 includes make (pacman -S make).' }, mac: { cmd: 'xcode-select --install' }, linux: { cmd: 'sudo apt install build-essential', alt: 'sudo dnf install make' }, url: 'https://www.gnu.org/software/make/' } },
  { id: 'node', name: 'Node.js and npm', group: 'Build tools', langs: ['javascript', 'typescript'], find: ['node', 'npm'], version: ['node', '--version'],
    about: 'Builds JavaScript and TypeScript projects with a build script in package.json.',
    install: { win: { cmd: 'winget install -e --id OpenJS.NodeJS.LTS' }, mac: { cmd: 'brew install node' }, linux: { cmd: 'sudo apt install nodejs npm', alt: 'sudo dnf install nodejs npm' }, url: 'https://nodejs.org/' } },
];
export const toolchain = (id) => TOOLCHAINS.find((t) => t.id === id);

/** Systems Enterprise can build for. "native" is the computer it runs on. */
export const TARGETS = [
  { id: 'native', name: 'This computer' },
  { id: 'windows-x64', name: 'Windows (64-bit)', os: 'win32', arch: 'x64', goos: 'windows', goarch: 'amd64', zig: 'x86_64-windows-gnu', rid: 'win-x64' },
  { id: 'windows-arm64', name: 'Windows (ARM)', os: 'win32', arch: 'arm64', goos: 'windows', goarch: 'arm64', zig: 'aarch64-windows-gnu', rid: 'win-arm64' },
  { id: 'macos-arm64', name: 'macOS (Apple silicon)', os: 'darwin', arch: 'arm64', goos: 'darwin', goarch: 'arm64', zig: 'aarch64-macos', rid: 'osx-arm64' },
  { id: 'macos-x64', name: 'macOS (Intel)', os: 'darwin', arch: 'x64', goos: 'darwin', goarch: 'amd64', zig: 'x86_64-macos', rid: 'osx-x64' },
  { id: 'linux-x64', name: 'Linux (64-bit)', os: 'linux', arch: 'x64', goos: 'linux', goarch: 'amd64', zig: 'x86_64-linux-gnu', rid: 'linux-x64' },
  { id: 'linux-arm64', name: 'Linux (ARM, like Raspberry Pi)', os: 'linux', arch: 'arm64', goos: 'linux', goarch: 'arm64', zig: 'aarch64-linux-gnu', rid: 'linux-arm64' },
];
/** The target id of a computer (e.g. "linux-x64"). */
export function hostTarget(os, arch) {
  const o = os === 'win32' ? 'windows' : os === 'darwin' ? 'macos' : 'linux';
  return `${o}-${arch === 'arm64' ? 'arm64' : 'x64'}`;
}
/** Short words for the system field of an install guide. */
export const osKey = (os) => (os === 'win32' ? 'win' : os === 'darwin' ? 'mac' : 'linux');
