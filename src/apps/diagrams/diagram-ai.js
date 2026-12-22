// Enterprise Diagrams: help from AI, with or without a model. Built in: diagrams for many everyday processes, a
// checker that points out loose ends, and plain-language walk-throughs. With a model: diagrams drawn for exactly
// what you describe (as Mermaid text you can read and edit), explanations and suggestions. You review everything.
import * as M from './model.js';
import { shapeOf, isContainer } from './shapes.js';
import { themeById, styleOf } from './themes.js';
import { wrap, fontCSS, LINE, approxMeasure } from './text.js';

/* ---------------- Built-in diagrams for common processes ---------------- */
export const KB = [
  { k: /\b(log ?in|sign ?in|logging in|signing in|authenticat)/, t: 'Signing in', m: `flowchart TD
  A([Open the app]) --> B[Enter email and password]
  B --> C{Details correct?}
  C -->|Yes| D{Two-step check on?}
  C -->|No| E[Show an error]
  E --> F{Too many tries?}
  F -->|No| B
  F -->|Yes| G[Lock the account for 15 minutes]
  D -->|Yes| H[Enter the code from the phone]
  D -->|No| I([Show the home screen])
  H --> I` },
  { k: /\b(forgot|reset).{0,12}password|password reset/, t: 'Resetting a password', m: `flowchart TD
  A([Tap Forgot password]) --> B[Enter email address]
  B --> C{Account found?}
  C -->|No| D[Show the same message anyway]
  C -->|Yes| E[Email a reset link]
  D --> F([Done])
  E --> G[Open the link]
  G --> H{Link still valid?}
  H -->|No| B
  H -->|Yes| I[Choose a new password]
  I --> J[Sign in with the new password]
  J --> F` },
  { k: /\b(sign ?up|register|registration|create (an )?account|onboard(ing)? (a |new )?user)/, t: 'Signing up', m: `flowchart TD
  A([Start sign-up]) --> B[Enter name, email and password]
  B --> C{Email already used?}
  C -->|Yes| D[Offer to sign in instead]
  C -->|No| E[Create the account]
  E --> F[Send a welcome email with a confirm link]
  F --> G{Email confirmed?}
  G -->|Yes| H[Show a quick tour]
  G -->|Not yet| I[Remind after a day]
  I --> G
  H --> J([Ready to use])` },
  { k: /\b(check ?out|online order|ordering|buy(ing)? online|shopping cart|e-?commerce|purchase online|place an order)/, t: 'Ordering online', m: `flowchart TD
  A([Customer opens the cart]) --> B{Signed in?}
  B -->|No| C[Sign in or check out as a guest]
  B -->|Yes| D[Confirm the delivery address]
  C --> D
  D --> E[Choose delivery speed]
  E --> F[Enter payment details]
  F --> G{Payment approved?}
  G -->|No| H[Ask for another payment method]
  H --> F
  G -->|Yes| I[Create the order]
  I --> J[Email the receipt]
  J --> K([Order on its way])` },
  { k: /\b(fulfil+ment|shipping|warehouse|pack(ing)? orders?|deliver)/, t: 'Shipping an order', m: `flowchart TD
  A([New order]) --> B{All items in stock?}
  B -->|No| C[Order from the supplier]
  C --> D[Tell the customer the new date]
  D --> B
  B -->|Yes| E[Pick the items]
  E --> F[Pack and label]
  F --> G[Hand to the courier]
  G --> H[Send the tracking link]
  H --> I{Delivered?}
  I -->|Yes| J([Close the order])
  I -->|Problem| K[Open a delivery claim]` },
  { k: /\b(support|help ?desk|ticket|complain|customer service)/, t: 'Handling a support request', m: `flowchart TD
  A([Customer asks for help]) --> B[Create a ticket]
  B --> C{Answer in the help articles?}
  C -->|Yes| D[Send the article]
  C -->|No| E[Agent looks into it]
  D --> F{Solved?}
  E --> G{Needs a specialist?}
  G -->|Yes| H[Pass to the specialist team]
  G -->|No| I[Agent fixes it]
  H --> I
  I --> F
  F -->|No| E
  F -->|Yes| J[Ask how we did]
  J --> K([Close the ticket])` },
  { k: /\b(hir(e|ing)|recruit|interview|job (opening|application)|candidate)/, t: 'Hiring', m: `flowchart TD
  A([Need a new person]) --> B[Write the job description]
  B --> C[Post the job]
  C --> D[Review applications]
  D --> E{Good fit on paper?}
  E -->|No| F[Send a kind no]
  E -->|Yes| G[Phone screen]
  G --> H{Move forward?}
  H -->|No| F
  H -->|Yes| I[Team interviews]
  I --> J{Make an offer?}
  J -->|No| F
  J -->|Yes| K[Send the offer]
  K --> L{Accepted?}
  L -->|Yes| M([Plan the first day])
  L -->|No| D` },
  { k: /\b(approv|expense|reimburs|purchase request|sign-?off|budget request)/, t: 'Getting approval', m: `flowchart TD
  A([Submit the request]) --> B[Manager reviews it]
  B --> C{Approved?}
  C -->|No| D[Send back with a reason]
  D --> E{Fix and resubmit?}
  E -->|Yes| A
  E -->|No| F([Request closed])
  C -->|Yes| G{Over the spending limit?}
  G -->|Yes| H[Finance approves]
  G -->|No| I[Process the request]
  H --> I
  I --> J([Requester is told])` },
  { k: /\b(bug|issue|defect|triag)/, t: 'Handling a bug report', m: `flowchart TD
  A([Bug reported]) --> B[Try to reproduce it]
  B --> C{Reproduced?}
  C -->|No| D[Ask the reporter for details]
  D --> B
  C -->|Yes| E{How serious?}
  E -->|Critical| F[Fix it now]
  E -->|Normal| G[Add to the next sprint]
  E -->|Minor| H[Add to the backlog]
  F --> I[Test the fix]
  G --> I
  I --> J{Fixed?}
  J -->|No| F
  J -->|Yes| K[Release the fix]
  K --> L([Tell the reporter])` },
  { k: /\b(onboard|new (hire|employee|starter)|first day)/, t: 'Welcoming a new team member', m: `flowchart TD
  A([Offer accepted]) --> B[Order a laptop and accounts]
  B --> C[Send a welcome email]
  C --> D[First day: meet the team]
  D --> E[Set up tools]
  E --> F[Pick a buddy]
  F --> G[First small task]
  G --> H{Check-in after 30 days}
  H -->|All good| I([Fully on board])
  H -->|Needs help| J[Plan extra support]
  J --> H` },
  { k: /\b(publish|blog post|article|content|newsletter|editorial)/, t: 'Publishing an article', m: `flowchart TD
  A([Idea]) --> B[Write a draft]
  B --> C[Editor reviews]
  C --> D{Ready?}
  D -->|Needs changes| E[Revise the draft]
  E --> C
  D -->|Yes| F[Add pictures and links]
  F --> G[Schedule it]
  G --> H[Publish]
  H --> I[Share on social media]
  I --> J([Check how it did after a week])` },
  { k: /\b(refund|return(ing)? (an )?(item|order|product)|returns)/, t: 'Returning an item', m: `flowchart TD
  A([Customer asks to return]) --> B{Within 30 days?}
  B -->|No| C[Explain the policy and offer help]
  C --> D([Closed])
  B -->|Yes| E[Send a return label]
  E --> F[Item arrives]
  F --> G{Item OK?}
  G -->|Yes| H[Refund in full]
  G -->|Damaged| I[Partial refund or repair]
  H --> J([Email the customer])
  I --> J` },
  { k: /\b(incident|outage|downtime|on-?call|emergency response)/, t: 'Handling an outage', m: `flowchart TD
  A([Alert fires]) --> B[On-call person looks]
  B --> C{Real problem?}
  C -->|No| D[Tune the alert]
  D --> E([Done])
  C -->|Yes| F[Open an incident and tell the team]
  F --> G[Find the cause]
  G --> H[Apply a fix or roll back]
  H --> I{Service healthy?}
  I -->|No| G
  I -->|Yes| J[Tell customers it is fixed]
  J --> K[Write what we learned]
  K --> E` },
  { k: /\b(deploy|releas|ci\b|ci\/cd|continuous|ship(ping)? code|pull request|code review)/, t: 'Releasing code', m: `flowchart TD
  A([Code change]) --> B[Open a pull request]
  B --> C[Automatic tests]
  C --> D{Tests pass?}
  D -->|No| E[Fix the code]
  E --> C
  D -->|Yes| F[Teammate reviews]
  F --> G{Approved?}
  G -->|No| E
  G -->|Yes| H[Merge]
  H --> I[Deploy to staging]
  I --> J{Looks good?}
  J -->|No| E
  J -->|Yes| K([Deploy to production])` },
  { k: /\b(loan|mortgage|credit application|apply for credit)/, t: 'Applying for a loan', m: `flowchart TD
  A([Fill in the application]) --> B[Upload ID and income proof]
  B --> C[Credit check]
  C --> D{Meets the rules?}
  D -->|No| E[Explain why and suggest options]
  D -->|Maybe| F[Underwriter reviews]
  D -->|Yes| G[Make an offer]
  F --> D
  G --> H{Customer accepts?}
  H -->|Yes| I[Sign the papers]
  I --> J([Money sent])
  H -->|No| K([Closed])` },
  { k: /\b(coffee|tea|cook|recipe|breakfast|bake|baking)/, t: 'Making coffee', m: `flowchart TD
  A([Want coffee]) --> B{Beans at home?}
  B -->|No| C[Buy beans]
  C --> D[Grind the beans]
  B -->|Yes| D
  D --> E[Boil water]
  E --> F[Brew for 4 minutes]
  F --> G{Milk?}
  G -->|Yes| H[Add milk]
  G -->|No| I([Enjoy])
  H --> I` },
  { k: /\b(project|plan(ning)? a project|kick ?off)/, t: 'Running a project', m: `flowchart TD
  A([Idea]) --> B[Agree on the goal]
  B --> C[Plan the work]
  C --> D[Do the work]
  D --> E[Review progress each week]
  E --> F{On track?}
  F -->|No| G[Adjust the plan]
  G --> D
  F -->|Yes| H{Finished?}
  H -->|No| D
  H -->|Yes| I[Hand over the results]
  I --> J([Look back: what to keep and change])` },
];
const MIND_HINT = /\b(mind ?map|brainstorm|ideas? (for|about)|topics?|map out|overview of|everything about|aspects of|pros and cons)\b/i;
const ORG_HINT = /\b(org(ani[sz]ation(al)?)? ?chart|who reports|reporting lines|team structure|company structure|hierarchy of (the )?(team|company))\b/i;
const FLOW_HINT = /\b(process|flow|steps?|workflow|how (to|do|does|is|we)|procedure|when .* then|decision|journey|lifecycle|life cycle|pipeline|funnel)\b/i;

/** What kind of diagram someone is asking for. */
export function intentOf(text) {
  const t = String(text || '');
  if (ORG_HINT.test(t)) return 'org';
  if (MIND_HINT.test(t)) return 'mind';
  if (FLOW_HINT.test(t)) return 'flow';
  if (KB.some((x) => x.k.test(t.toLowerCase()))) return 'flow';
  return t.trim().split(/\s+/).length <= 4 ? 'mind' : 'flow';
}
const topicOf = (text) => String(text || '').replace(/^(please\s+)?(make|create|draw|build|give me|show( me)?|do)\s+(me\s+)?(a|an|the)?\s*/i, '').replace(/^(mind ?map|flow ?chart|diagram|chart|map)\s+(of|for|about|showing|on)\s+/i, '').replace(/\b(mind ?map|flow ?chart|diagram)\b/gi, '').replace(/^[\s:;,\-–—]+/, '').replace(/^(of|for|about|on|showing)\s+/i, '').replace(/[.?!]+$/, '').trim();

/** A diagram from the built-in knowledge (no model needed). Returns { kind, mermaid|tree|csv, title, matched }. */
export function localDiagram(text) {
  const t = String(text || '').toLowerCase(); const kind = intentOf(text);
  if (kind === 'org') return { kind: 'org', title: 'Org chart', matched: false, csv: `Name,Title,Manager\nLeader,Head of the team,\nPerson A,Role,Leader\nPerson B,Role,Leader\nPerson C,Role,Leader\nPerson D,Role,Person A\nPerson E,Role,Person A` };
  const hit = KB.find((x) => x.k.test(t));
  if (kind === 'flow' && hit) return { kind: 'flow', title: hit.t, matched: true, mermaid: hit.m };
  if (kind === 'flow') {
    const topic = topicOf(text) || 'the process';
    return { kind: 'flow', title: cap(topic), matched: false, mermaid: `flowchart TD\n  A([Start: ${clean(topic)}]) --> B[First step]\n  B --> C[Next step]\n  C --> D{Is it done?}\n  D -->|No| C\n  D -->|Yes| E([End])` };
  }
  const topic = cap(topicOf(text) || 'Main idea');
  return { kind: 'mind', title: topic, matched: false, tree: { text: topic, children: ['Why it matters', 'Who is involved', 'What is needed', 'How to do it', 'When', 'Risks and questions'].map((x) => ({ text: x, children: [] })) } };
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clean = (s) => String(s).replace(/["[\]{}()|<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/* ---------------- Asking a model ---------------- */
export function drawPrompt(text, kind = intentOf(text), detail = 'balanced') {
  const D = { brief: ['5 to 8', '3 to 5', '1 to 2'], balanced: ['5 to 16', '4 to 7', '1 to 4'], detailed: ['10 to 25', '5 to 8', '2 to 5'] }[detail] || ['5 to 16', '4 to 7', '1 to 4'];
  if (kind === 'org') return `Make an org chart for: "${text}".
Reply with only CSV in a \`\`\`csv block, with the header Name,Title,Manager. Manager is the Name of the person they report to (empty for the top person). Use 5 to 20 people. If no names are given, use roles as names.`;
  if (kind === 'mind') return `Make a mind map for: "${text}".
Reply with only Mermaid code in a \`\`\`mermaid block, starting with "mindmap", then root((Main topic)) and ${D[1]} branches, each with ${D[2]} sub-topics. Keep every topic under 6 words. No icons, no styling, no comments.`;
  return `Draw a flowchart for: "${text}".
Reply with only Mermaid code in a \`\`\`mermaid block, starting with "flowchart TD" (or "flowchart LR" for a long simple sequence).
Rules: ${D[0]} shapes. Labels under 7 words, written plainly. Use ([Start]) and ([End]) shapes, [Step] for actions, {Question?} for decisions, [(Name)] for stored data. Every decision has two or more labeled branches like -->|Yes| and -->|No|. Use loops where a step repeats. You may group steps with subgraph ... end when it helps. No styling, no classDef, no comments.`;
}
/** Pulls Mermaid (or CSV) out of a model's answer. */
export function extractCode(text, lang = 'mermaid') {
  const s = String(text || '');
  const fence = new RegExp('```\\s*' + lang + '\\s*\\n([\\s\\S]*?)```', 'i').exec(s) || /```[a-z]*\s*\n([\s\S]*?)```/i.exec(s);
  if (fence) return fence[1].trim();
  if (lang === 'mermaid') { const i = s.search(/^\s*(flowchart|graph|mindmap)\b/im); if (i >= 0) return s.slice(i).trim(); }
  return s.trim();
}
export function explainPrompt(page) {
  return `Here is a diagram as a list of shapes and lines:\n${M.describeGraph(page, { max: 120 })}\n\nExplain what it shows in plain, friendly words for someone seeing it for the first time: start with one sentence on what it is about, then walk through it in order (use a short numbered list), and point out any decision points. Keep it under 200 words. Don't mention ids.`;
}
export function suggestPrompt(page, node, kind) {
  const ctx = M.describeGraph(page, { max: 80 });
  if (kind === 'mind') return `A mind map:\n${ctx}\n\nSuggest 3 to 6 new sub-topics for the topic "${M.label(node)}". Reply with only a JSON array of short strings (under 6 words each), like ["...", "..."].`;
  return `A flowchart:\n${ctx}\n\nSuggest what should come right after the step "${M.label(node)}" (id ${node.id}). Reply with only a JSON array of 1 to 3 short step labels (under 7 words each). If "${M.label(node)}" is a question, give its answers as objects like {"label": "Yes", "step": "..."}.`;
}
export function parseList(text) {
  const s = String(text || ''); const m = /\[[\s\S]*\]/.exec(s); if (!m) return null;
  try { const v = JSON.parse(m[0]); return Array.isArray(v) ? v.slice(0, 8) : null; } catch { return null; }
}
/** Built-in ideas for a topic's children (no model). */
export function localIdeas(page, node) {
  const d = M.depthOf(page, node);
  if (d === 0) return ['Goals', 'People', 'Timeline', 'Resources', 'Risks', 'Ideas'];
  const t = M.label(node).toLowerCase();
  if (/risk|problem|issue/.test(t)) return ['What could happen', 'How likely', 'How to prevent it'];
  if (/goal|aim|objective/.test(t)) return ['Must have', 'Nice to have', 'How we measure it'];
  if (/people|team|who/.test(t)) return ['Who leads', 'Who helps', 'Who decides'];
  if (/time|when|date|schedule/.test(t)) return ['Start', 'Milestones', 'Deadline'];
  return ['Example', 'Why it matters', 'Next step'];
}

/* ---------------- The checker ---------------- */
const ENDISH = new Set(['terminator', 'target', 'document', 'multidoc', 'cylinder', 'display', 'offpage', 'connector', 'comment', 'note', 'sticky', 'text']);
/** Loose ends and small problems. Each: { level: 'warn' | 'tip', text, ids, fix? } */
export function checkPage(page, T = themeById('clean'), measure = approxMeasure) {
  const out = []; const nodes = page.items.filter((n) => !isContainer(n) && !M.isTree(n) && !['text', 'sticky', 'note', 'comment', 'image', 'lines', 'checkbox', 'switch', 'slider', 'field', 'select', 'button', 'avatar', 'imgph'].includes(n.shape));
  const flowy = page.conns.length > 0;
  const name = (n) => `“${M.label(n).slice(0, 40)}”`;
  if (flowy) {
    const loose = nodes.filter((n) => !M.connsOf(page, n.id).length && shapeOf(n).role === 'shape');
    if (loose.length) out.push({ level: 'warn', text: loose.length === 1 ? `${name(loose[0])} isn’t connected to anything.` : `${loose.length} shapes aren’t connected to anything: ${loose.slice(0, 4).map(name).join(', ')}${loose.length > 4 ? '…' : ''}.`, ids: loose.map((n) => n.id) });
    for (const n of nodes.filter((x) => x.shape === 'diamond')) {
      const outs = M.outgoing(page, n.id);
      if (outs.length === 1) out.push({ level: 'warn', text: `The question ${name(n)} has only one way out. Add the other answer.`, ids: [n.id] });
      else if (outs.length === 0 && M.incoming(page, n.id).length) out.push({ level: 'warn', text: `The question ${name(n)} doesn’t lead anywhere yet.`, ids: [n.id] });
      const unl = outs.filter((c) => !c.text?.trim());
      if (outs.length >= 2 && unl.length) out.push({ level: 'tip', text: `Label the answers coming out of ${name(n)} (like Yes and No) so readers know which way to go.`, ids: [n.id, ...unl.map((c) => c.id)] });
    }
    const hasEnd = page.items.some((n) => n.shape === 'terminator' || n.shape === 'target');
    if (hasEnd) for (const n of nodes) {
      if (ENDISH.has(n.shape) || n.shape === 'diamond') continue;
      if (M.incoming(page, n.id).length && !M.outgoing(page, n.id).length) out.push({ level: 'tip', text: `Nothing comes after ${name(n)}. Add the next step, or an End shape if this is where it stops.`, ids: [n.id] });
    }
    const connected = nodes.filter((n) => M.connsOf(page, n.id).length);
    if (!page.items.some((n) => n.shape === 'terminator' || n.shape === 'dot') && connected.length >= 4 && connected.some((n) => n.shape === 'diamond')) out.push({ level: 'tip', text: 'Add a Start shape (the rounded pill) so readers know where to begin.', ids: [] });
    const free = page.conns.filter((c) => !c.from.id || !c.to.id);
    if (free.length) out.push({ level: 'warn', text: free.length === 1 ? 'A line isn’t attached to a shape at one end.' : `${free.length} lines aren’t attached to a shape at one end.`, ids: free.map((c) => c.id) });
  }
  // Overlaps
  const solid = page.items.filter((n) => !isContainer(n));
  for (let i = 0; i < solid.length && out.length < 40; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j]; if (a.parent === b.id || b.parent === a.id) continue;
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 0 && oy > 0 && ox * oy > 0.3 * Math.min(a.w * a.h, b.w * b.h)) out.push({ level: 'warn', text: `${name(a)} and ${name(b)} overlap.`, ids: [a.id, b.id], fix: 'tidy' });
  }
  // Text that doesn't fit
  const info = M.treeInfo(page, ['blue']);
  const tight = [];
  for (const n of page.items) {
    const S = shapeOf(n); if (!n.text || !S.tb || S.role === 'table' || S.role === 'mind' || isContainer(n)) continue;
    const tb = S.tb(n.w, n.h, n, info.get(n.id) || {}); if (tb.y >= n.h - 1) continue;
    const st = styleOf(n, T, info.get(n.id) || {}); const ls = wrap(n.text, tb.w, measure, fontCSS(st));
    const tooWide = ls.some((l) => measure(l, fontCSS(st)) > tb.w + 2);
    if (ls.length * st.size * LINE > tb.h + 6 || tooWide) tight.push(n);
  }
  if (tight.length) out.push({ level: 'warn', text: tight.length === 1 ? `The text in ${name(tight[0])} doesn’t fit its shape.` : `The text doesn’t fit in ${tight.length} shapes.`, ids: tight.map((n) => n.id), fix: 'fit' });
  const empty = nodes.filter((n) => !n.text?.trim() && shapeOf(n).role === 'shape' && M.connsOf(page, n.id).length);
  if (empty.length) out.push({ level: 'tip', text: empty.length === 1 ? 'One shape has no text.' : `${empty.length} shapes have no text.`, ids: empty.map((n) => n.id) });
  return out;
}

/* ---------------- Explaining without a model ---------------- */
export function explainLocal(page) {
  const roots = page.items.filter((n) => M.isTree(n) && !n.parent);
  const lines = [];
  for (const r of roots) {
    if (r.tree === 'mind') { lines.push(`**${M.label(r)}** (mind map)`); const walk = (n, d) => { for (const k of M.kids(page, n.id).sort((a, b) => a.y - b.y)) { lines.push(`${'  '.repeat(d)}- ${M.label(k)}`); walk(k, d + 1); } }; walk(r, 0); lines.push(''); }
    else { const count = M.subtree(page, r.id).length - 1; lines.push(`**${M.label(r).split('\n')[0]}** leads a team of ${count} ${count === 1 ? 'person' : 'people'}.`); for (const k of M.kids(page, r.id)) { const n = M.subtree(page, k.id).length - 1; lines.push(`- ${M.label(k).replace(/\s+/g, ' ')}${n ? ` (${n} ${n === 1 ? 'person reports' : 'people report'} to them)` : ''}`); } lines.push(''); }
  }
  const nodes = page.items.filter((n) => !isContainer(n) && !M.isTree(n) && M.connsOf(page, n.id).length);
  if (nodes.length) {
    const starts = nodes.filter((n) => !M.incoming(page, n.id).length).sort((a, b) => (b.shape === 'terminator') - (a.shape === 'terminator') || a.y - b.y || a.x - b.x);
    const order = []; const seen = new Set();
    const visit = (n) => { if (seen.has(n.id)) return; seen.add(n.id); order.push(n); for (const c of M.outgoing(page, n.id).sort((a, b) => (/^(yes|ok|true|approved)/i.test(b.text || '') ? 1 : 0) - (/^(yes|ok|true|approved)/i.test(a.text || '') ? 1 : 0))) { const t = M.nodeById(page, c.to.id); if (t) visit(t); } };
    for (const s of starts.length ? starts : [nodes[0]]) visit(s);
    for (const n of nodes) visit(n);
    const num = new Map(order.map((n, i) => [n.id, i + 1]));
    if (lines.length) lines.push('**The process**');
    order.forEach((n, i) => {
      const outs = M.outgoing(page, n.id).map((c) => ({ c, t: M.nodeById(page, c.to.id) })).filter((x) => x.t);
      let line = `${i + 1}. ${M.label(n).replace(/\s+/g, ' ')}`;
      if (outs.length > 1 || n.shape === 'diamond') line += ' ' + outs.map(({ c, t }) => `${c.text ? `If **${c.text.replace(/\s+/g, ' ')}**` : 'Or'}: step ${num.get(t.id)} (${M.label(t).replace(/\s+/g, ' ')}).`).join(' ');
      else if (outs.length === 1) { const t = outs[0].t; if (num.get(t.id) !== i + 2) line += ` Then back to step ${num.get(t.id)} (${M.label(t).replace(/\s+/g, ' ')}).`; if (outs[0].c.text) line += ` (${outs[0].c.text.replace(/\s+/g, ' ')})`; }
      else if (!ENDISH.has(n.shape) || n.shape === 'terminator') line += i === order.length - 1 || n.shape === 'terminator' ? '' : ' (nothing comes after this yet)';
      lines.push(line);
    });
  }
  const stray = page.items.filter((n) => !isContainer(n) && !M.isTree(n) && !M.connsOf(page, n.id).length && n.text);
  if (stray.length && stray.length <= 12) { lines.push(''); lines.push('**Also on the page**'); for (const n of stray) lines.push(`- ${M.label(n).replace(/\s+/g, ' ')}`); }
  return lines.join('\n').trim() || 'This page is empty.';
}

/** Short context for the assistant. */
export function contextOf(doc, page, sel) {
  if (!doc || !page) return 'No diagram is open.';
  const ids = [...(sel || [])];
  return `Diagram “${doc.title}”, page “${page.name}” (${page.items.length} shapes, ${page.conns.length} lines, theme ${doc.theme}).${ids.length ? ` Selected: ${ids.slice(0, 12).join(', ')}.` : ''}\n${M.describeGraph(page, { max: 60 })}`;
}
