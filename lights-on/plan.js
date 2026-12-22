/* Turns homework into steps of ten minutes or less. No page in here, so it can be tested on its own. */
const Plan = (() => {
  const KINDS = {
    essay: { name: 'Essay or report', ask: 'How many pages?', usual: 2, most: 10 },
    problems: { name: 'Math or worksheet', ask: 'How many problems?', usual: 12, most: 60 },
    reading: { name: 'Reading', ask: 'How many pages?', usual: 24, most: 200 },
    test: { name: 'Study for a test', ask: 'How many topics?', usual: 4, most: 12 },
    project: { name: 'Project or poster', ask: 'How many parts?', usual: 4, most: 12 },
    other: { name: 'Something else', ask: 'How many pieces?', usual: 3, most: 20 },
  };

  // tiny is what to do when you're stuck. It should take a minute and feel almost too easy.
  const step = (minutes, text, tiny, more) => ({ minutes, text, tiny, done: false, ...more });
  const each = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1)).flat();
  const share = (total, among, k) => Math.floor(total / among) + (k <= total % among ? 1 : 0);
  const desk = () => step(2, "Put what you need on the desk. That's the whole step.", 'Find the assignment. Only that.');

  // Problems and pages are counted, so a step can say how far it gets you.
  const COUNTED = {
    problem: ['Do', 'Stuck on one? Circle it and move on.', 'Copy the first one onto your paper.'],
    page: ['Read', 'Then say what it was about in one sentence.', 'Read one paragraph out loud.'],
  };
  function counted(unit, minutes, amount, upTo, total) {
    const [verb, after, tiny] = COUNTED[unit];
    const far = upTo < total ? `That gets you to ${upTo} of ${total}.` : amount < total ? `That's all ${total}.` : '';
    return step(minutes, [`${verb} ${amount} ${unit}${amount === 1 ? '' : 's'}.`, far, after].filter(Boolean).join(' '), tiny, { unit, amount, upTo, total });
  }
  const handfuls = (unit, total, size) => each(Math.ceil(total / size), (k) => counted(unit, 10, Math.min(size, total - (k - 1) * size), Math.min(k * size, total), total));

  const MAKE = {
    essay(pages, pace) {
      const points = Math.min(6, pages + 1);
      const writing = Math.max(points, pages * [2, 3, 4][pace] - 2);
      const parts = Math.ceil(pages / 4);
      const bad = 'Write one bad sentence. You can fix it later.';
      return [
        desk(),
        step(10, 'Read the question twice. Then say what it wants in your own words.', 'Read the first line out loud.'),
        step(10, 'Write down every idea you have. Messy is fine.', 'Write one word about it. Any word.'),
        step(10, "Pick your best idea and make it one sentence. That's what your essay is about.", 'Finish this: "I think..."'),
        step(10, `Pick ${points} things that back it up. One short line each.`, 'Write down just one.'),
        ...each(points, (k) => step(10, `Find proof for point ${k} in your book or notes. Write down where it is.`, 'Open the book and look at one page.')),
        step(10, 'Write the beginning, 3 or 4 sentences. It can be rough.', bad),
        ...each(points, (k) => each(share(writing, points, k), (n) => step(10, n === 1 ? `Write about point ${k}. Don't fix anything yet.` : `Keep writing about point ${k}.`, bad))),
        step(10, 'Write the ending. Say your main idea again in new words.', 'Write "So..." and finish the sentence.'),
        ...each(parts, (k) => [
          step(10, `Read ${parts === 1 ? 'it' : `part ${k} of ${parts}`} out loud. Mark anything that sounds weird.`, 'Read the first two lines.'),
          step(10, 'Fix what you marked.', 'Fix the smallest one.'),
        ]),
        step(5, 'Check your name, the title and your sources. Then hand it in or put it in your bag.', 'Write your name on it.'),
      ];
    },
    problems: (n, pace) => [
      desk(),
      step(5, 'Find an example like these in your notes or book. Leave it open.', 'Open your notes to the last page you wrote.'),
      ...handfuls('problem', n, [6, 4, 2][pace]),
      step(10, 'Go back to the ones you circled and try each one again. Still stuck? Write down your question for the teacher.', 'Pick the one you almost had.'),
      step(5, 'Check your name and the problem numbers. Then put it in your bag.', 'Write your name on it.'),
    ],
    reading: (n, pace) => [
      step(2, 'Get the book and sit somewhere you like.', 'Find the book. Only that.'),
      ...handfuls('page', n, [12, 8, 5][pace]),
      step(5, 'Close the book. Write down three things you remember.', 'Say one thing out loud.'),
    ],
    test: (n, pace) => [
      desk(),
      step(5, n === 1 ? 'Write down what the test covers. Put a star next to what you know least.' : `Write your ${n} topics on a list. Put a star next to the ones you know least.`, 'Write down one topic.'),
      ...each(n, (k) => [
        ['Close the book and write down what you remember. Then check it.'],
        ['Close the book and write down everything you remember.', 'Open the book and add what you missed in another color.'],
        ['Close the book and write down everything you remember.', 'Open the book and add what you missed in another color.', 'Make up 3 test questions. Answer them without looking.'],
      ][pace].map((text) => step(10, `Topic ${k}. ${text}`, 'Write down one thing. It can be wrong.'))),
      step(10, 'Go back to the stars. Quiz yourself again with the book closed.', 'Do one star.'),
      step(5, 'Put what you need for the test in your bag.', 'Put in one pencil.'),
    ],
    project: (n, pace) => [
      desk(),
      step(10, 'Read the assignment and list what the project has to have.', 'Read the first line out loud.'),
      step(10, "List what you need, like paper, glue or pictures. Circle what you don't have and ask for it today.", 'Write down one thing you need.'),
      ...each(n, (k) => [['Make it.'], ['Make a rough version.', 'Make the real one.'], ['Make a rough version.', 'Make the real one.', 'Fix what bugs you.']][pace]
        .map((text) => step(10, `Part ${k}. ${text}`, 'Work on it for one minute. You can stop after that.'))),
      step(10, 'Put the parts together.', 'Lay them out on the floor.'),
      step(10, "Check it against your list and fix what's missing.", 'Check the first thing on the list.'),
      step(5, 'Put it by the door.', 'Pick it up.'),
    ],
    other: (n, pace) => [
      desk(),
      step(5, "Write down what it looks like when it's done.", 'Write one word.'),
      ...each(n, (k) => (pace === 2 ? [`Start piece ${k}.`, `Finish piece ${k}.`] : [`Do piece ${k}.`]).map((text) => step(10, text, 'Work on it for one minute. You can stop after that.'))),
      step(5, 'Check it against what you wrote down. Then put it in your bag.', 'Write your name on it.'),
    ],
  };

  const size = (kind, n) => Math.min(KINDS[kind].most, Math.max(1, Math.round(Number(n)) || 1));
  const make = (kind, n, pace) => MAKE[kind](size(kind, n), pace);

  const canSplit = (x) => x.minutes >= 4 && !x.done;
  function split(x) {
    const first = Math.ceil(x.minutes / 2);
    if (x.unit && x.amount > 1) {
      const half = Math.ceil(x.amount / 2);
      return [counted(x.unit, first, half, x.upTo - (x.amount - half), x.total), counted(x.unit, x.minutes - first, x.amount - half, x.upTo, x.total)].map((y) => ({ ...y, day: x.day }));
    }
    const text = x.text.replace(/^(First|Second) half: /, '');
    return [step(first, `First half: ${text}`, x.tiny, { day: x.day }), step(x.minutes - first, `Second half: ${text}`, x.tiny, { day: x.day })];
  }

  // Counts calendar days, so a clock change can't add or lose one.
  const dayNumber = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);

  // Shares what's left over the days before it's due. With three or more days to go the last one stays
  // free, because something always goes wrong. No day gets just one step unless there's only one left.
  function spread(steps, today, due) {
    const left = steps.filter((x) => !x.done);
    const first = dayNumber(today);
    const days = Math.max(1, dayNumber(due) - first || 1);
    const used = Math.max(1, Math.min(Math.floor(left.length / 2), days > 2 ? days - 1 : days));
    let at = 0;
    for (let d = 0; d < used; d++) for (let k = share(left.length, used, d + 1); k > 0; k--) left[at++].day = first + d;
    return steps;
  }

  const minutes = (steps) => steps.reduce((sum, x) => sum + x.minutes, 0);
  function say(total) {
    const h = Math.floor(total / 60), m = total % 60;
    return [h && `${h} hour${h === 1 ? '' : 's'}`, (m || !h) && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' ');
  }

  return { KINDS, make, size, canSplit, split, spread, dayNumber, minutes, say };
})();
if (typeof module === 'object') module.exports = Plan;
