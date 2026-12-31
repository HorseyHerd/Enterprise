// Every Enterprise app. Apps load on first open and then stay alive, so switching is instant
// and nothing is lost. Each module's default export is create(ctx) -> app instance.
export const APPS = [
  { id: 'home', name: 'Enterprise Home', short: 'Home', icon: 'house', color: '#94a3b8', group: 'top', desc: 'Start here: projects, apps and quick starts.', load: () => import('./home.js') },
  { id: 'ai', name: 'Enterprise AI', short: 'AI', icon: 'sparkles', color: '#8b7bff', group: 'top', desc: 'Ask anything. Chat, write and code with local or cloud AI.', load: () => import('./chat.js') },

  { id: 'video', name: 'Enterprise Video', short: 'Video', icon: 'clapperboard', color: '#ff4d5e', group: 'Create', desc: 'Cut, trim, add titles, transitions and color.', load: () => import('./video/video.js') },
  { id: 'effects', name: 'Enterprise Effects', short: 'Effects', icon: 'wand-sparkles', color: '#d946ef', group: 'Create', desc: 'Green screen, AI effects, particles and keyframes.', load: () => import('./video/effects.js') },
  { id: 'photo', name: 'Enterprise Photo', short: 'Photo', icon: 'image', color: '#22c3ee', group: 'Create', desc: 'Layers, presets, retouching and AI Select.', load: () => import('./photo/photo.js') },
  { id: 'design', name: 'Enterprise Design', short: 'Design', icon: 'pen-tool', color: '#c084fc', group: 'Create', desc: 'Posters, social posts, logos and cards from 20 templates.', load: () => import('./design/design.js') },
  { id: '3d', name: 'Enterprise 3D', short: '3D', icon: 'box', color: '#f5c518', group: 'Create', desc: 'Model, light and render 3D scenes.', load: () => import('./three/studio3d.js') },
  { id: 'character', alias: ['characters', 'character-creator'], name: 'Enterprise Character', short: 'Character', icon: 'character', color: '#e0567a', group: 'Create', desc: 'Make people and fantasy characters with sliders: face, body, hair, skin, scars and clothes.', load: () => import('./character/character.js') },
  { id: 'texture', alias: ['texturing', 'textures', 'texture-painter'], name: 'Enterprise Texture', short: 'Texture', icon: 'texture', color: '#c8763f', group: 'Create', desc: 'Paint 3D models with smart materials, masks and brushes, then export maps for games, film and 3D.', load: () => import('./texture/texture.js') },
  { id: 'floorplan', alias: ['floor-plan'], name: 'Enterprise Floor Plan', short: 'Floor Plan', icon: 'floor-plan', color: '#0ea5a4', group: 'Create', desc: 'Draw homes and offices to scale, furnish them and walk through them in 3D.', load: () => import('./floorplan/floorplan.js') },
  { id: 'audio', alias: ['music'], name: 'Enterprise Music', short: 'Music', icon: 'piano', color: '#ec4899', group: 'Create', desc: 'Record, make beats and songs with 83 instruments, print sheet music and tabs.', load: () => import('./music/music.js') },

  { id: 'code', name: 'Enterprise Code', short: 'Code', icon: 'code', color: '#2dd4bf', group: 'Build', desc: 'Write and run code in any language, with an AI pair programmer.', load: () => import('./code/code.js') },
  { id: 'engine', name: 'Enterprise Engine', short: 'Engine', icon: 'gamepad-2', color: '#a3e635', group: 'Build', desc: 'Make games with code or visual scripting. Multiplayer ready.', load: () => import('./three/engine.js') },
  { id: 'server', name: 'Enterprise Server', short: 'Server', icon: 'server', color: '#b4c0d4', group: 'Build', desc: 'Host websites, run servers and multiplayer rooms.', load: () => import('./server.js') },

  { id: 'writings', name: 'Enterprise Writings', short: 'Writings', icon: 'feather', color: '#4f86ff', group: 'Work', desc: 'Documents with an AI writing coach.', load: () => import('./writings.js') },
  { id: 'sheets', name: 'Enterprise Spreadsheets', short: 'Sheets', icon: 'sheet', color: '#22c55e', group: 'Work', desc: 'Formulas, charts and data analysis.', load: () => import('./sheets/sheets.js') },
  { id: 'presents', name: 'Enterprise Presents', short: 'Presents', icon: 'presentation', color: '#ff7a45', group: 'Work', desc: 'Beautiful slide decks and presenting.', load: () => import('./presents.js') },
  { id: 'pdf', name: 'Enterprise PDF', short: 'PDF', icon: 'file-text', color: '#f05252', group: 'Work', desc: 'Read, mark up, fill in, sign, combine and protect PDFs.', load: () => import('./pdf/pdf.js') },
  { id: 'plan', name: 'Enterprise Plan', short: 'Plan', icon: 'kanban', color: '#34c38f', group: 'Work', desc: 'Plan projects, events and your week on boards, lists, timelines and calendars.', load: () => import('./plan/plan.js') },
  { id: 'diagrams', name: 'Enterprise Diagrams', short: 'Diagrams', icon: 'workflow', color: '#f59e0b', group: 'Work', desc: 'Flowcharts, mind maps, org charts and network diagrams with lines that route themselves.', load: () => import('./diagrams/diagrams.js') },
  { id: 'data', name: 'Enterprise Data', short: 'Data', icon: 'chart-column', color: '#6366f1', group: 'Work', desc: 'Open spreadsheets and CSV files, clean them up, ask questions in plain words and build charts and dashboards.', load: () => import('./data/data.js') },
  { id: 'learn', name: 'Enterprise Learn', short: 'Learn', icon: 'graduation-cap', color: '#e042c4', group: 'Work', desc: 'Courses and quizzes for anything: write the questions or let AI draft them, practise a little each day, and teach a class.', load: () => import('./learn/learn.js') },
];
export const appById = (id) => APPS.find((a) => a.id === id || a.alias?.includes(id));
