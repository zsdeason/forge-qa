# Lights On

Homework, cut into steps of ten minutes or less. Every step you finish turns on a light.

**[Try it here](https://zsdeason.github.io/forge-qa/lights-on/)**

![A small apartment house at night with six of its seventeen windows lit. Below it is one step: find proof for point 2 in your book or notes. Six minutes left.](docs/lights.svg)

"Write your essay" is hard to start. "Read the question twice" isn't. Most planners give you a box to type the first one into. This one gives you the second.

## What it does

- You say what the homework is, how much there is and when it's due. It writes the steps.
- The first step takes two minutes. By the time you've thought about it, you've started.
- You see one step at a time. The moon is the timer, and it passes a star every minute.
- If you can't get going, press "I'm stuck". The step turns into something you can do in about a minute, like "Write one bad sentence. You can fix it later."
- The steps are spread over the days you have. With three days or more, the last one stays free. Miss a day and whatever is left gets spread out again.
- For a test, it has you close the book and write down what you remember, because [testing yourself works better than rereading](https://www.aft.org/ae/fall2013/dunlosky).
- You can reword, split, remove and add steps, or print the list.

## Put it on your own site

It's two files, `index.html` and `plan.js`. Copy them into a folder on your site and you're done. On Wix, add an ["Embed a site"](https://support.wix.com/en/article/wix-editor-embedding-a-site-or-a-widget) element and paste in the address.

Every step is a plain sentence in `plan.js`, so you can put them in your own words.

## What it can't do

- It hasn't read your assignment. The steps fit most homework, so change the ones that don't fit yours.
- It holds one assignment at a time.
- It saves in the browser you're using. There's no account, so your list won't show up on another device, and clearing your browsing data erases it. When the page sits inside another site, some browsers forget the list once you close them.
- The chime only plays while the page is open.

## Tests

They check things like this: no step is longer than ten minutes, every problem and page is in exactly one step, and nothing is planned for after the due date.

On a Mac you don't need to install anything:

```
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc plan.js tests/run.js
```

If you have Node, use `node tests/run.js`.
