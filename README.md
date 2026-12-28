# Brick Rally

Table tennis you play with your real arm, in front of a webcam. Your toy-brick player runs to the ball. You swing to hit it, and your timing decides where it goes. Teach it your own shots, then play the computer or a friend on another computer.

**Play it here: [https://tinytrex02.github.io/brick-rally/](https://tinytrex02.github.io/brick-rally/)**

Runs in a desktop browser. Use a webcam, or a mouse if you don't have one.

![A forehand smash flying over the net toward the opponent in a full stadium](docs/screenshot.jpg)

| | |
| --- | --- |
| ![Two rings closing around the spot where the ball will arrive](docs/timing.jpg) | ![The player celebrating as the beaten opponent breaks into bricks](docs/win.jpg) |
| **Timing:** swing when the yellow ring closes on the white one. | **Winning:** beaten opponents fall apart. |
| ![The menu, with Titan in a horned helmet chosen as the opponent](docs/opponents.jpg) | ![A friend in an orange number 11 shirt hitting the ball back](docs/friend.jpg) |
| **Opponents:** Pip, Ruby, Bolt and Titan, from Easy to Pro. | **Play a friend:** their player copies their real arms. |
| ![The shot training screen, with a card for each shot showing how often it is recognised](docs/training.jpg) | |
| **Shot training:** record your own shots and serves. | |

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

## Train your shots

Choose **Train my shots**. You record each shot eight times, and the game learns the difference between them.

| Group | Shots |
| --- | --- |
| Rally | Forehand, backhand, forehand chop, backhand chop, forehand smash, backhand smash |
| Serve | Normal, spin, fast |

Each card shows how often that shot is recognised, measured on swings left out of the training. Choose a card to record more of one shot. Without training, the game goes by the direction and speed of your swing.

Recordings are stored in your browser. Use **Save to a file** to move them to another browser or computer.

## Play a friend

1. Choose **Play with a friend**, then **Create a game**.
2. Send your friend the link, or read them the code.
3. Each of you chooses camera or mouse. The game starts when both are ready.

You each need your own computer. The delay between you is shown under the Pause button. Some school or office networks block direct connections.

## How it works

- **Tracking:** a pose model finds your shoulders and arm in each camera frame. It runs on its own thread so the game stays smooth.
- **Swings:** hand speed is measured from your chest in shoulder widths, so it works at different distances.
- **Warm-up:** four practice swings set how hard you hit. The game then adjusts to your timing as you play.
- **Shots:** a small neural network, trained in your browser on your recordings, names each swing from the path of your hand and elbow.
- **Multiplayer:** each computer decides its own player's hits, so your swings never wait for the internet. The ball slows slightly on its way to your friend to hide the delay.
- **Physics:** the table is full size, and the ball has drag, spin and bounce.
- **Privacy:** video is processed on your computer and never uploaded. In a game with a friend, names, shots, scores and arm positions are sent. A public PeerJS server connects the two computers, and relays the data if they can't connect directly. The pose model is downloaded from Google when the camera starts.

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
| `src/shots.js`, `src/training.js`, `src/train-worker.js` | Learning and recognising your shots |
| `src/duel.js`, `src/net.js` | Two-player rules and connection |
| `src/opponent.js` | Computer players and difficulty settings |
| `src/physics.js` | Ball flight, spin and bounce |
| `src/figure.js`, `src/scene.js` | Characters and stadium |
| `src/audio.js` | Sound effects and announcer |

## Credits

- [Three.js](https://threejs.org) for 3D graphics
- [MediaPipe](https://ai.google.dev/edge/mediapipe) for body tracking
- [PeerJS](https://peerjs.com) for connecting players
- Inspired by the table tennis in Kinect Sports and the tennis in Wii Sports
