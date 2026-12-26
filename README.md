# Brick Rally

Table tennis you play with your real arm, in front of a webcam. Your toy-brick player runs to the ball. You swing to hit it, and your timing decides where it goes.

**Play it here: [https://tinytrex02.github.io/brick-rally/](https://tinytrex02.github.io/brick-rally/)**

Runs in a desktop browser. Use a webcam, or a mouse if you don't have one.

![A smash sends toy bricks flying across the table in a full stadium](docs/screenshot.jpg)

| | |
| --- | --- |
| ![Two rings closing around the spot where the ball will arrive](docs/timing.jpg) | ![The player celebrating as the beaten opponent breaks into bricks](docs/win.jpg) |
| **Timing:** swing when the yellow ring closes on the white one. | **Winning:** beaten opponents fall apart. |
| ![The menu, with Titan in a horned helmet chosen as the opponent](docs/opponents.jpg) | |
| **Opponents:** Pip, Ruby, Bolt and Titan, from Easy to Pro. | |

## Controls

| Action | Camera | Mouse and keyboard |
| --- | --- | --- |
| Hit or serve | Swing your arm | Flick the mouse, or press Space |
| Hit harder | Swing faster | Flick faster |
| Topspin | Swing upward | Flick upward |
| Backspin | Swing downward | Flick downward |
| Smash | Swing hard, on time | Flick hard, on time |
| Aim | Swing early or late | Flick early or late |
| Pause | Esc, or step out of view | Esc |
| Press a button | Hold your hand over it | Click |

For the camera, stand where your upper body and arm are in view, with a light in front of you. Left and right hands both work.

## How it works

- **Tracking:** a pose model finds your shoulders and arm in each camera frame. It runs on its own thread so the game stays smooth.
- **Swings:** hand speed is measured from your chest in shoulder widths, so it works at different distances.
- **Warm-up:** four practice swings set how hard you hit. The game then adjusts to your timing as you play.
- **Physics:** the table is full size, and the ball has drag, spin and bounce.
- **Privacy:** video is processed on your computer and never uploaded. The pose model is downloaded from Google when the camera starts.

## Run locally

You need [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/TinyTrex02/brick-rally.git
cd brick-rally
npm install
npm run dev
```

Then open http://localhost:5173. On a Mac you can double-click `Play Brick Rally.command` instead, which opens the game in Chrome.

Run the tests with `npm test`.

## Code

| File | Purpose |
| --- | --- |
| `src/main.js` | Menus, warm-up and main loop |
| `src/tracker.js`, `src/pose-worker.js` | Webcam to arm position |
| `src/swing.js` | Finds swings, their direction and power |
| `src/game.js`, `src/rules.js` | Timing, shots and scoring |
| `src/opponent.js` | Computer players and difficulty settings |
| `src/physics.js` | Ball flight, spin and bounce |
| `src/figure.js`, `src/scene.js` | Characters and stadium |
| `src/audio.js` | Sound effects and announcer |

## Credits

- [Three.js](https://threejs.org) for 3D graphics
- [MediaPipe](https://ai.google.dev/edge/mediapipe) for body tracking
- Inspired by the table tennis in Kinect Sports and the tennis in Wii Sports
