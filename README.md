# There's nothing to read

A wall of books for people who want to wander into one.

Most shelves sort literature by what sold, or by a genre menu. This one puts 5,597 books from 164 countries on a single screen and lets you drift through them. Move the mouse and the covers swell under it. Or spin the globe, land on a country, and get the novels, poetry, and memoirs that place is known for: psychological fiction in Russia, court literature in Japan, sagas in Iceland.

Live at [nothing.nebiyu.et](https://nothing.nebiyu.et).

![Steering the lens across the library, then the globe, then France, then opening a book.](docs/demo.webp)

[The same clip as a video.](docs/demo.mp4)

![The whole library on one screen, with War and Peace under the lens.](docs/library.webp)

![The Count of Monte Cristo, opened. Its cover fills the wall and backs the glass card beside it.](docs/book.webp)

| Pick a country | Browse its shelf |
| --- | --- |
| ![The globe, with France under the pointer.](docs/globe.webp) | ![The shelf for France.](docs/covers.webp) |

## The idea

You land in the whole library at once: every book from every country, small as a dot, with a lens that swells the covers around one of them. Move the mouse and the lens follows. The book you stop on is big enough to read, and the ones around it give way, so you can see one without the rest disappearing.

Click it and the cover fills the screen. A glass card beside it, backed by the same cover, has the author, the year, and why that book belongs to that place.

If you would rather start from a place, **Browse by country** takes you to the globe. A list of countries asks you to already know where you want to go. A globe does not. You turn it, a place catches your eye, and you go in.

If you do not want to choose, press Space. On the globe it drops you on a random country. In the library or a country it opens a random book. Escape always brings you back.

## Why it is built this way

The globe is drawn from a world map, not a menu of flags. Dragging it is the way you browse. Clicking a country keeps the world behind you and opens that country's books, so leaving is one step, not a new page.

The cover field is a weighted Voronoi drawn in WebGL. Each book is a cell on a grid. A fisheye lens pushes the cells around the focused book outward and gives it more weight, so it grows while its neighbors compress. Small shelves repeat to fill the screen. Everything that moves is on a spring, so a change of direction bends the motion instead of restarting it. The field is an original shader. It is inspired by [nothing to watch](https://nothing-to-watch.port80.ch/), a gallery that lays film posters out the same way. That project's shaders are not used here.

Books without a usable cover are painted as jackets, with the title and author set on the cloth. A country should not look empty just because a cover file is missing.

The library itself lives in `public/data/geo-books.json`: a country, a short line about its literature, and a handful of books with genre, year, and a cover when one exists. Covers come from Open Library. The small ones for the full library are packed into `public/cover-sheets`; after changing covers, run `python3 scripts/build_cover_sheets.py <cache-dir>` again.

## Run it

```bash
pnpm install
pnpm dev
```

Then open [localhost:3000](http://localhost:3000).

| Key | What it does |
| --- | --- |
| Mouse | Steer the lens |
| Drag | Turn the globe, or push the field of covers |
| Scroll | Grow or shrink the lens |
| Click | Open a country, or the book under the mouse |
| Tap | Bring a book closer, then open it |
| Space | A country you did not pick, or a book you did not pick |
| Arrows | Move across the covers |
| Enter | Open the cover you are on |
| Escape | Close the book, then go to the globe |
