# Boson Golf

*Inspired by [Boson Basketball](https://github.com/neil-k-dave/boson-basketball).* built with this [prompt](./prompt.md)

[Try it Live](https://nsetzer.github.io/boson-golf/)

A mobile-first physics puzzle game for the browser. Drag positive charges, negative charges and metal onto the grass to bend the ball's path around obstacles and into the hole. There are ten holes, and you score more for a short path and fewer objects.

It is written in plain HTML5 canvas and JavaScript.

## Build and run

There is nothing to build or install. Serve the `golf` folder with any static web server:

```bash
python3 -m http.server 8000 --directory golf
```

Then open <http://localhost:8000>.

To run the tests (needs Node.js):

```bash
cd golf
npm test
```
