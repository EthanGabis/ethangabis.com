# ethangabis.com

My personal site. You scroll into a painting: into the monitor on the desk, into a desert with a row of old computers, and into one of my projects on each screen.

**[ethangabis.com](https://ethangabis.com)**

![Four steps of the dive: the meadow, the monitor on the desk, the desert, and one of the computers](docs/dive.jpg)

## What is on the screens

- **[Engram](https://github.com/EthanGabis/ethans-engram):** long-term memory for AI agents. One screen opens its monitor, the other a demo with recorded agent runs.
- **[Mic](https://hebrew-tts.com):** Hebrew text to speech.

## How it works

The site is React and TypeScript, with a small WebGL2 engine written for it. It uses no 3D library for the paintings.

**A flat painting with depth.** Each painting is cut into planes. During a dive, every plane zooms at its own rate: `zoom^e`, where `e` is about 0.3 for the sky and 1 for the target. The ground has one rate per row, so the grass under the desk moves with the desk ([`shaders.ts`](src/dive/shaders.ts)).

**Focus follows depth.** The blur of a plane depends only on its distance from the target. One object is never half sharp.

**The screen becomes the page.** The monitor is painted at an angle. In the second half of a dive, a homography turns it square to the viewer until it is exactly the window. The next scene is already live on it, so there is no cut ([`DiveEngine.ts`](src/dive/DiveEngine.ts), [`math.ts`](src/dive/math.ts)).

**One scroll.** Wheel, touch, keys and clicks all move one progress value. It follows the hand with no smoothing, then glides to the next stop at the hand's own speed. One gesture is one step ([`scroll.ts`](src/scroll.ts)).

**Only what you see draws.** A page can hold six live canvases. Each one stops when something covers it, and a scene at rest draws 30 times a second. The render scale drops when frames are late. Add `?debug` to the address to see the numbers.

With "reduce motion" on, each scroll or click goes straight to the next picture.

**The page opens once.** Everything loads behind a dark screen. Then the page switches on like an old tube, over the live scene. There is no placeholder that a better picture replaces later ([`opening.ts`](src/opening.ts)).

**The desert grows with the list.** The computers are figures on one sheet, and the painting goes on to the right as its own reflection. A new project gets a place, a computer, a name behind the dunes and its texts from its entry in [`projects.tsx`](src/projects.tsx). A phone and a desktop show the same desert ([`field.ts`](src/scenes/field.ts)).

## Add a project

Add an entry to `PROJECTS` in [`src/projects.tsx`](src/projects.tsx):

```tsx
{
  id: 'thing', name: 'Thing', line: 'What it is, in a few words.',
  colors: ['#ffb36b', '#ff4d6d'],
  links: [{ href: 'https://thing.com', icon: 'out', label: 'thing.com' }],
  computers: [{ id: 'thing', tag: 'What it does, in one sentence.', text: 'Two or three sentences, for the view up close.' }],
}
```

Every screen has the same layout and the same movement: a title and the `tag`, then up close the name and the `text`. The title is the `label` of the computer, and “Website” without one. Keep the `tag` under 40 characters: it has three lines on the small screen.

A project can have two computers, side by side. A computer can bring its own page (`world`) and its own style for the name (`mark`). In a development build, `?projects=8` fills the desert with stand-ins.

## Run it

You need Node 22 or later.

```bash
npm install
npm run dev
```

`npm run build` makes the static site in `dist/`. `npm run lint` checks the code.

## Where things are

| Path | What |
|---|---|
| [`src/dive/`](src/dive) | the engine: planes, shaders, camera |
| [`src/projects.tsx`](src/projects.tsx) | the projects: the one list that the desert is made from |
| [`src/scenes/`](src/scenes) | the meadow and the desert |
| [`src/worlds/`](src/worlds) | what is behind each computer's screen |
| [`src/scroll.ts`](src/scroll.ts) | input |
| `public/demo`, `public/monitor` | copied from the Engram repository by `npm run sync`; change them there |
| [`tools/painting/`](tools/painting) | the scripts that cleaned the edges of the painting's planes |

## License

You can use the code for noncommercial purposes. The pictures and the text are not free to reuse. [LICENSE.md](LICENSE.md) has the details and the credits.
