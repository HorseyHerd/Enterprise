// Starter projects for Enterprise Code.
export const TEMPLATES = [
  { id: 'website', name: 'Website', icon: 'globe', color: '#e34f26', desc: 'HTML, CSS and JavaScript with live preview', open: 'index.html', run: true, files: {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My website</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header>
    <h1>Hello, world 👋</h1>
    <p>Edit <code>index.html</code>, <code>style.css</code> and <code>script.js</code>. The preview updates as you type.</p>
  </header>
  <main>
    <button id="counter">Clicked 0 times</button>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
    'style.css': `:root { font-family: system-ui, sans-serif; color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: linear-gradient(160deg, #0f172a, #1e3a8a); color: #f8fafc; }
header { text-align: center; max-width: 560px; padding: 24px; }
h1 { font-size: 48px; margin: 0 0 12px; }
code { background: rgba(255,255,255,.12); padding: 2px 6px; border-radius: 4px; }
button { font: inherit; font-size: 18px; padding: 12px 22px; border-radius: 12px; border: 0; background: #38bdf8; color: #0f172a; cursor: pointer; }
button:hover { filter: brightness(1.1); }
`,
    'script.js': `const btn = document.getElementById('counter');
let count = 0;
btn.addEventListener('click', () => {
  count++;
  btn.textContent = \`Clicked \${count} time\${count === 1 ? '' : 's'}\`;
  console.log('Button clicked', count);
});
`,
  } },
  { id: 'game', name: 'Canvas game', icon: 'gamepad-2', color: '#a3e635', desc: 'A small playable game to remix', open: 'game.js', run: true, files: {
    'index.html': `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Star catcher</title>
<style>html,body{margin:0;height:100%;background:#0b1020;display:grid;place-items:center;font-family:system-ui;color:#fff}canvas{background:linear-gradient(#0b1020,#1b2550);border-radius:12px;box-shadow:0 10px 40px #0008}</style>
</head><body><canvas id="c" width="640" height="420"></canvas><script src="game.js"></script></body></html>
`,
    'game.js': `// Star catcher: move with ← → (or A / D). Catch stars, avoid rocks.
const c = document.getElementById('c'), x = c.getContext('2d');
const player = { x: 300, y: 380, w: 60, h: 14, speed: 360 };
let items = [], score = 0, lives = 3, last = performance.now(), spawn = 0, keys = {};
addEventListener('keydown', (e) => keys[e.key.toLowerCase()] = true);
addEventListener('keyup', (e) => keys[e.key.toLowerCase()] = false);

function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = Math.max(last, now); // a frame's time can be a little before the start
  if (keys['arrowleft'] || keys['a']) player.x -= player.speed * dt;
  if (keys['arrowright'] || keys['d']) player.x += player.speed * dt;
  player.x = Math.max(0, Math.min(c.width - player.w, player.x));
  spawn -= dt;
  if (spawn <= 0) { items.push({ x: Math.random() * (c.width - 20), y: -20, v: 120 + Math.random() * 160, star: Math.random() > 0.3 }); spawn = 0.6; }
  for (const it of items) it.y += it.v * dt;
  items = items.filter((it) => {
    const hit = it.y > player.y - 16 && it.y < player.y + player.h && it.x > player.x - 16 && it.x < player.x + player.w;
    if (hit) { if (it.star) score++; else lives--; return false; }
    return it.y < c.height + 20;
  });
  x.clearRect(0, 0, c.width, c.height);
  for (const it of items) { x.font = '22px serif'; x.fillText(it.star ? '⭐' : '🪨', it.x, it.y); }
  x.fillStyle = '#38bdf8'; x.fillRect(player.x, player.y, player.w, player.h);
  x.fillStyle = '#fff'; x.font = 'bold 18px system-ui'; x.fillText(\`Score \${score}   Lives \${'♥'.repeat(Math.max(0, lives))}\`, 14, 28);
  if (lives <= 0) { x.font = 'bold 40px system-ui'; x.fillText('Game over! Press R', 160, 210); if (keys['r']) { score = 0; lives = 3; items = []; } }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
`,
  } },
  { id: 'python', name: 'Python', icon: 'file-code', color: '#3776ab', desc: 'A Python script', open: 'main.py', files: {
    'main.py': `# Python in Enterprise Code. Press Ctrl+Enter to run.
def fizzbuzz(n):
    for i in range(1, n + 1):
        if i % 15 == 0:
            yield "FizzBuzz"
        elif i % 3 == 0:
            yield "Fizz"
        elif i % 5 == 0:
            yield "Buzz"
        else:
            yield str(i)

print(", ".join(fizzbuzz(20)))
`,
  } },
  { id: 'js', name: 'JavaScript', icon: 'file-code', color: '#f7df1e', desc: 'Plain JavaScript with console output', open: 'main.js', files: {
    'main.js': `// JavaScript runs in a safe sandbox. Use console.log to print.
const people = [{ name: 'Ada', born: 1815 }, { name: 'Grace', born: 1906 }, { name: 'Linus', born: 1969 }];
for (const p of people) console.log(\`\${p.name} was born \${new Date().getFullYear() - p.born} years ago\`);
`,
  } },
  { id: 'node', name: 'Node.js server', icon: 'server', color: '#539e43', desc: 'An HTTP server you can host with Enterprise Server', open: 'server.js', files: {
    'server.js': `// A tiny web server. Start it from Enterprise Server (or Run with Node.js).
const http = require('http');
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<h1>Hello from Node.js!</h1><p>You asked for ' + req.url + '</p>');
}).listen(port, () => console.log('Server running at http://localhost:' + port));
`,
    'package.json': `{\n  "name": "my-server",\n  "version": "1.0.0",\n  "main": "server.js",\n  "scripts": { "start": "node server.js" }\n}\n`,
  } },
  { id: 'c', name: 'C', icon: 'file-code', color: '#5c6bc0', desc: 'Compiled with gcc', open: 'main.c', files: { 'main.c': `#include <stdio.h>\n\nint main(void) {\n    for (int i = 1; i <= 5; i++) printf("Hello from C, line %d\\n", i);\n    return 0;\n}\n` } },
  { id: 'cpp', name: 'C++', icon: 'file-code', color: '#f34b7d', desc: 'Compiled with g++', open: 'main.cpp', files: { 'main.cpp': `#include <iostream>\n#include <vector>\n#include <numeric>\n\nint main() {\n    std::vector<int> v(10);\n    std::iota(v.begin(), v.end(), 1);\n    std::cout << "Sum of 1..10 = " << std::accumulate(v.begin(), v.end(), 0) << std::endl;\n}\n` } },
  { id: 'rust', name: 'Rust', icon: 'file-code', color: '#dea584', desc: 'Compiled with rustc', open: 'main.rs', files: { 'main.rs': `fn main() {\n    let words = vec!["fast", "safe", "fun"];\n    for (i, w) in words.iter().enumerate() {\n        println!("Rust is {} ({})", w, i + 1);\n    }\n}\n` } },
  { id: 'go', name: 'Go', icon: 'file-code', color: '#00add8', desc: 'Runs with go run', open: 'main.go', files: { 'main.go': `package main\n\nimport "fmt"\n\nfunc main() {\n\tfor i := 1; i <= 3; i++ {\n\t\tfmt.Printf("Hello from Go #%d\\n", i)\n\t}\n}\n` } },
  { id: 'java', name: 'Java', icon: 'file-code', color: '#b07219', desc: 'Runs with java (11+)', open: 'Main.java', files: { 'Main.java': `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java!");\n    }\n}\n` } },
  { id: 'csharp', name: 'C#', icon: 'file-code', color: '#178600', desc: 'Runs with the .NET SDK', open: 'Program.cs', files: { 'Program.cs': `Console.WriteLine("Hello from C#!");\nfor (var i = 1; i <= 3; i++) Console.WriteLine($"Line {i}");\n` } },
];
