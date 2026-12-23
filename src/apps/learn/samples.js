// Enterprise Learn: sample courses, written for Enterprise. Ready to learn from, and examples of what each question
// type can do. They are copied into the person's own courses when opened, so they can change anything.
import { rid, rng } from './quiz.js';
import { newCourse, newLesson } from './model.js';
import { fromCompact, fromPairs, mathSet } from './make.js';

function course(meta, units) {
  const c = newCourse(meta.title, { subject: meta.subject, level: meta.level, lang: meta.lang || 'en', target: meta.target || '' });
  c.desc = meta.desc || ''; if (meta.readAloud) c.readAloud = true; c.sample = meta.id;
  c.units = units.map(([title, lessons]) => ({
    id: rid('u'), title,
    lessons: lessons.map(([lt, qs, settings]) => { const l = newLesson(lt, settings); l.questions = qs.map((q) => (q && q.id && q.type ? q : fromCompact(q))).filter(Boolean).map(tidy); return l; }),
  }));
  return c;
}
const tidy = (q) => { delete q.made; delete q.ai; return q; }; // written and checked by hand

/* ============================== The Solar System ============================== */
const solar = () => course({ id: 'solar', title: 'The Solar System', subject: 'science', level: 'kids', readAloud: true, desc: 'The Sun, the planets, the Moon and a few big space words.' }, [
  ['Our star and its planets', [
    ['Meet the Sun', [
      { type: 'choice', prompt: 'What is the Sun?', answer: 'A star', wrong: ['A planet', 'A moon', 'A comet'], explain: 'The Sun is a star: a huge ball of hot, glowing gas that gives us light and heat.' },
      { type: 'truefalse', prompt: 'The Sun is the closest star to Earth.', answer: true, explain: 'The Sun is our very own star, much closer than any of the stars we see at night.' },
      { type: 'choice', prompt: 'About how long does sunlight take to reach Earth?', answer: 'About 8 minutes', wrong: ['About 8 seconds', 'About 8 hours', 'About 8 days'], explain: 'Light is very fast, but the Sun is so far away that its light takes about 8 minutes to get here.' },
      { type: 'truefalse', prompt: 'The Sun goes around the Earth.', answer: false, explain: 'It is the other way round: the Earth goes around the Sun, once every year.' },
      { type: 'number', prompt: 'How many planets go around the Sun?', answer: 8, explain: 'There are eight planets. Pluto is now called a dwarf planet.' },
      { type: 'blanks', text: 'The Earth takes one [year] to go around the Sun.', explain: 'One trip around the Sun takes about 365 days: one year.' },
      { type: 'type', prompt: 'What do we call the path a planet follows around the Sun?', answers: ['orbit', 'an orbit'], hint: 'It starts with “o”.' },
    ]],
    ['The planets', [
      { type: 'choice', prompt: 'Which planet is closest to the Sun?', answer: 'Mercury', wrong: ['Venus', 'Mars', 'Earth'] },
      { type: 'order', prompt: 'Put these planets in order, starting with the one nearest the Sun.', items: ['Mercury', 'Venus', 'Earth', 'Mars'] },
      { type: 'choice', prompt: 'Which is the biggest planet?', answer: 'Jupiter', wrong: ['Saturn', 'Earth', 'Neptune'], explain: 'Jupiter is so big that more than a thousand Earths could fit inside it.' },
      { type: 'choice', prompt: 'Which planet is known as the Red Planet?', answer: 'Mars', wrong: ['Venus', 'Jupiter', 'Mercury'], explain: 'Rusty dust on the ground makes Mars look red.' },
      { type: 'truefalse', prompt: 'Saturn is the only planet with rings.', answer: false, explain: 'Saturn’s rings are the easiest to see, but Jupiter, Uranus and Neptune have rings too.' },
      { type: 'match', prompt: 'Match each planet with a fact about it.', pairs: [['Mercury', 'Closest to the Sun'], ['Venus', 'The hottest planet'], ['Jupiter', 'The biggest planet'], ['Neptune', 'Farthest from the Sun']] },
      { type: 'sort', prompt: 'Rocky planet or giant planet?', groups: { 'Rocky planets': ['Mercury', 'Venus', 'Earth', 'Mars'], 'Giant planets': ['Jupiter', 'Saturn', 'Uranus', 'Neptune'] } },
    ]],
  ]],
  ['Moons and more', [
    ['The Moon', [
      { type: 'truefalse', prompt: 'The Moon makes its own light.', answer: false, explain: 'The Moon shines because sunlight bounces off it.' },
      { type: 'choice', prompt: 'About how long does the Moon take to go around the Earth?', answer: 'About a month', wrong: ['About a day', 'About a week', 'About a year'] },
      { type: 'blanks', text: 'In 1969, [Neil Armstrong] became the first person to walk on the Moon.' },
      { type: 'choice', prompt: 'Why does the Moon seem to change shape during the month?', answer: 'We see more or less of its sunlit side', wrong: ['Clouds cover parts of it', 'The Earth’s shadow covers it', 'It really gets bigger and smaller'], explain: 'Half of the Moon is always lit by the Sun. As it moves around us, we see different amounts of that lit half.' },
      { type: 'flashcard', front: 'Crater', back: 'A bowl-shaped hole made when a rock from space crashes into a moon or a planet.' },
      { type: 'truefalse', prompt: 'There is no air to breathe on the Moon.', answer: true, explain: 'That is why astronauts wear spacesuits with air inside.' },
    ]],
    ['Space words', [
      { type: 'match', prompt: 'Match each word with what it means.', pairs: [['Star', 'A huge ball of hot, glowing gas'], ['Planet', 'A large world that travels around a star'], ['Moon', 'A natural object that travels around a planet'], ['Comet', 'A ball of ice and dust with a glowing tail']] },
      { type: 'choice', prompt: 'What is the name of our galaxy?', answer: 'The Milky Way', wrong: ['Andromeda', 'The Solar System', 'The Big Dipper'] },
      { type: 'flashcard', front: 'Galaxy', back: 'A huge group of stars, gas and dust held together by gravity.' },
      { type: 'type', prompt: 'Which force keeps the planets moving around the Sun?', answers: ['gravity'], explain: 'The Sun’s gravity pulls on the planets and keeps them in their orbits.' },
      { type: 'truefalse', prompt: 'A light-year measures time.', answer: false, explain: 'A light-year is a distance: how far light travels in one year.' },
      { type: 'words', prompt: 'Build the sentence: what goes around what?', answer: 'The Earth goes around the Sun', extra: ['Moon', 'under'] },
    ]],
  ]],
]);

/* ============================== Spanish: first words ============================== */
const spanish = () => course({ id: 'spanish', title: 'Spanish: first words', subject: 'language', level: 'adults', lang: 'en', target: 'es', desc: 'Greetings, numbers, colours and food, with listening and speaking.' }, [
  ['Hello!', [
    ['Greetings', [
      { type: 'flashcard', front: 'hola', back: 'hello', say: 'hola' },
      { type: 'choice', prompt: 'What does “gracias” mean?', answer: 'thank you', wrong: ['please', 'goodbye', 'good morning'], say: 'gracias' },
      { type: 'match', prompt: 'Match the words', pairs: [['hola', 'hello'], ['adiós', 'goodbye'], ['por favor', 'please'], ['gracias', 'thank you']] },
      { type: 'type', prompt: 'Type what you hear', say: 'buenos días', listen: true, answers: ['buenos días'], explain: '“Buenos días” means “good morning”.' },
      { type: 'choice', prompt: 'How do you say “goodbye”?', answer: 'adiós', wrong: ['hola', 'gracias', 'buenas noches'] },
      { type: 'words', prompt: 'Translate: My name is Ana', answer: 'Me llamo Ana', extra: ['Yo', 'es'] },
      { type: 'truefalse', prompt: '“Buenas noches” means “good night”.', answer: true, say: 'buenas noches' },
      { type: 'speak', prompt: 'Say it out loud', answer: 'Buenos días' },
    ]],
    ['Numbers 1 to 10', [
      { type: 'match', prompt: 'Match the numbers', pairs: [['uno', '1'], ['dos', '2'], ['tres', '3'], ['cuatro', '4'], ['cinco', '5']] },
      { type: 'match', prompt: 'Match the numbers', pairs: [['seis', '6'], ['siete', '7'], ['ocho', '8'], ['nueve', '9'], ['diez', '10']] },
      { type: 'type', prompt: 'Write “three” in Spanish.', answers: ['tres'] },
      { type: 'choice', prompt: 'Which number is “siete”?', answer: '7', wrong: ['6', '8', '9'], say: 'siete' },
      { type: 'number', prompt: 'dos + tres = ?', answer: 5, explain: 'dos (2) + tres (3) = cinco (5).' },
      { type: 'type', prompt: 'Type the number you hear, as a word', say: 'ocho', listen: true, answers: ['ocho'] },
      { type: 'order', prompt: 'Put the numbers in order, smallest first.', items: ['uno', 'cuatro', 'seis', 'nueve'] },
    ]],
  ]],
  ['Around me', [
    ['Colours', [
      { type: 'match', prompt: 'Match the colours', pairs: [['rojo', 'red'], ['azul', 'blue'], ['verde', 'green'], ['amarillo', 'yellow']] },
      { type: 'choice', prompt: 'What colour is “negro”?', answer: 'black', wrong: ['white', 'brown', 'grey'], say: 'negro' },
      { type: 'blanks', prompt: 'The sky is blue.', text: 'El cielo es [azul].' },
      { type: 'type', prompt: 'How do you say “white”?', answers: ['blanco', 'blanca'] },
      { type: 'sort', prompt: 'Colour words or number words?', groups: { Colours: ['rojo', 'verde', 'blanco'], Numbers: ['dos', 'seis', 'diez'] } },
      { type: 'truefalse', prompt: '“Verde” means “green”.', answer: true, say: 'verde' },
    ]],
    ['Food and drink', [
      { type: 'match', prompt: 'Match the words', pairs: [['el agua', 'water'], ['el pan', 'bread'], ['la leche', 'milk'], ['la manzana', 'apple']] },
      { type: 'choice', prompt: 'What is “el queso”?', answer: 'cheese', wrong: ['fish', 'soup', 'chicken'], say: 'el queso' },
      { type: 'words', prompt: 'Translate: I want water, please', answer: 'Quiero agua por favor', extra: ['leche', 'tú'] },
      { type: 'type', prompt: 'How do you say “bread”?', answers: ['el pan', 'pan'] },
      { type: 'type', prompt: 'Type what you hear', say: 'la leche', listen: true, answers: ['la leche', 'leche'] },
      { type: 'choice', prompt: '“Tengo hambre” means…', answer: 'I’m hungry', wrong: ['I’m thirsty', 'I’m tired', 'I’m cold'], say: 'tengo hambre', explain: '“Tengo sed” is “I’m thirsty”; “tengo hambre” is “I’m hungry”.' },
    ]],
  ]],
]);

/* ============================== Math practice ============================== */
const math = () => {
  const r = rng(20261223); const set = (id, o) => mathSet(id, { rand: r, ...o });
  return course({ id: 'math', title: 'Math practice', subject: 'math', level: 'kids', desc: 'Times tables, adding and taking away, fractions and telling the time.' }, [
    ['Times tables', [
      ['2, 5 and 10', set('times', { tables: [2, 5, 10], count: 10, style: 'mixed' })],
      ['3 and 4', set('times', { tables: [3, 4], count: 10, style: 'mixed' })],
      ['6, 7 and 8', set('times', { tables: [6, 7, 8], count: 10, style: 'mixed' })],
      ['9, 11 and 12', set('times', { tables: [9, 11, 12], count: 10, style: 'mixed' })],
      ['Times tables test', set('times', { tables: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], count: 15, style: 'type' }), { mode: 'test', passMark: 80, timeLimit: 5 }],
    ]],
    ['More practice', [
      ['Adding and taking away', [...set('add', { max: 50, count: 5, style: 'type' }), ...set('subtract', { max: 50, count: 5, style: 'type' }), ...set('missing', { max: 30, count: 2 })], { shuffle: true }],
      ['Fractions', set('fractions', { count: 10, style: 'mixed' })],
      ['Telling the time', set('time', { count: 8, max: 20 })],
    ]],
  ]);
};

/* ============================== World capitals ============================== */
const CAPITALS = {
  Europe: [['France', 'Paris'], ['Germany', 'Berlin'], ['Italy', 'Rome'], ['Spain', 'Madrid'], ['Portugal', 'Lisbon'], ['Greece', 'Athens'], ['Poland', 'Warsaw'], ['Sweden', 'Stockholm'], ['Norway', 'Oslo'], ['Ireland', 'Dublin'], ['Austria', 'Vienna'], ['Hungary', 'Budapest']],
  Asia: [['Japan', 'Tokyo'], ['China', 'Beijing'], ['India', 'New Delhi'], ['South Korea', 'Seoul'], ['Thailand', 'Bangkok'], ['Vietnam', 'Hanoi'], ['Philippines', 'Manila'], ['Turkey', 'Ankara'], ['Saudi Arabia', 'Riyadh']],
  'The Americas': [['Canada', 'Ottawa'], ['United States', 'Washington, D.C.'], ['Mexico', 'Mexico City'], ['Brazil', 'Brasília'], ['Argentina', 'Buenos Aires'], ['Peru', 'Lima'], ['Chile', 'Santiago'], ['Colombia', 'Bogotá']],
  'Africa and Oceania': [['Egypt', 'Cairo'], ['Kenya', 'Nairobi'], ['Nigeria', 'Abuja'], ['Morocco', 'Rabat'], ['Ghana', 'Accra'], ['Ethiopia', 'Addis Ababa'], ['Australia', 'Canberra'], ['New Zealand', 'Wellington']],
};
const capitals = () => {
  const r = rng(7);
  const lessons = (name, list) => {
    const pairs = list.map(([a, b]) => ({ a, b })); const half = Math.ceil(pairs.length / 2);
    const parts = pairs.length > 9 ? [pairs.slice(0, half), pairs.slice(half)] : [pairs];
    return parts.map((part, i) => {
      const qs = fromPairs(part, { kinds: ['choice', 'match', 'type'], ask: 'What is the capital of {}?', rand: r, pool: pairs });
      for (const q of qs) if (q.type === 'type' && q.answers[0] === 'Washington, D.C.') q.answers.push('Washington', 'Washington DC');
      for (const q of qs) if (q.type === 'match') q.prompt = 'Match each country with its capital.';
      return [parts.length > 1 ? `${name} ${i + 1}` : name, qs, { shuffle: true }];
    });
  };
  return course({ id: 'capitals', title: 'World capitals', subject: 'geography', level: 'teens', desc: 'Capital cities around the world, continent by continent.' },
    Object.entries(CAPITALS).map(([name, list]) => [name, lessons(name, list)]));
};

/* ============================== Parts of speech ============================== */
const grammar = () => course({ id: 'grammar', title: 'Parts of speech', subject: 'reading', level: 'kids', desc: 'Nouns, verbs, adjectives, adverbs and pronouns.' }, [
  ['Word types', [
    ['Nouns, verbs and adjectives', [
      { type: 'flashcard', front: 'Noun', back: 'A word for a person, place, thing or idea: teacher, city, ball, happiness' },
      { type: 'flashcard', front: 'Verb', back: 'A doing or being word: run, think, is' },
      { type: 'flashcard', front: 'Adjective', back: 'A word that describes a noun: big, red, happy' },
      { type: 'sort', prompt: 'Sort the words', groups: { Nouns: ['dog', 'school', 'apple'], Verbs: ['jump', 'sing', 'write'], Adjectives: ['tall', 'green', 'noisy'] } },
      { type: 'choice', prompt: 'Which word is a verb?', answer: 'swim', wrong: ['blue', 'table', 'quickly'] },
      { type: 'choice', prompt: 'Which word is an adjective?', answer: 'shiny', wrong: ['shine', 'sun', 'slowly'] },
      { type: 'blanks', prompt: 'Choose the adjective that fits.', text: 'The [enormous] elephant drank from the river.', extra: ['quickly', 'jumped'], bank: true },
      { type: 'truefalse', prompt: '“Happiness” is a noun.', answer: true, explain: 'Happiness is an idea, and words for ideas are nouns.' },
    ]],
    ['Adverbs and pronouns', [
      { type: 'flashcard', front: 'Adverb', back: 'A word that tells how, when or where something happens: quickly, yesterday, outside' },
      { type: 'flashcard', front: 'Pronoun', back: 'A word used instead of a noun: he, she, it, they, we' },
      { type: 'choice', prompt: 'Which word is an adverb?', answer: 'loudly', wrong: ['loud', 'noise', 'listen'] },
      { type: 'sort', prompt: 'Pronoun or adverb?', groups: { Pronouns: ['she', 'they', 'it'], Adverbs: ['quietly', 'soon', 'here'] } },
      { type: 'blanks', prompt: 'Fill in the pronouns.', text: 'Sam lost [his] hat, so [he] looked everywhere for it.', extra: ['she', 'them'], bank: true },
      { type: 'type', prompt: 'Turn “careful” into an adverb.', answers: ['carefully'] },
      { type: 'order', prompt: 'Put the words in order to make a sentence.', items: ['The', 'cat', 'sleeps', 'peacefully'] },
    ]],
    ['Spot the word type', [
      { type: 'choice', prompt: 'In “The dog barked loudly”, which word is the verb?', answer: 'barked', wrong: ['dog', 'loudly', 'The'] },
      { type: 'choice', prompt: 'In “She wore a red coat”, which word is the adjective?', answer: 'red', wrong: ['wore', 'coat', 'She'] },
      { type: 'choice', prompt: 'In “We will meet tomorrow”, which word is the adverb?', answer: 'tomorrow', wrong: ['We', 'meet', 'will'] },
      { type: 'truefalse', prompt: 'In “They are singing”, the word “They” is a pronoun.', answer: true },
      { type: 'match', prompt: 'Match each word with its type.', pairs: [['beautiful', 'adjective'], ['river', 'noun'], ['whisper', 'verb'], ['gently', 'adverb']] },
      { type: 'sort', prompt: 'Noun or adjective?', groups: { Nouns: ['idea', 'Paris', 'bicycle'], Adjectives: ['brave', 'sticky', 'purple'] } },
    ]],
  ]],
]);

export const SAMPLES = [
  { id: 'solar', title: 'The Solar System', subject: 'science', desc: 'The Sun, the planets and the Moon.', build: solar },
  { id: 'spanish', title: 'Spanish: first words', subject: 'language', desc: 'Greetings, numbers, colours and food, with listening.', build: spanish },
  { id: 'math', title: 'Math practice', subject: 'math', desc: 'Times tables, fractions and telling the time.', build: math },
  { id: 'capitals', title: 'World capitals', subject: 'geography', desc: 'Capital cities, continent by continent.', build: capitals },
  { id: 'grammar', title: 'Parts of speech', subject: 'reading', desc: 'Nouns, verbs, adjectives and more.', build: grammar },
];
